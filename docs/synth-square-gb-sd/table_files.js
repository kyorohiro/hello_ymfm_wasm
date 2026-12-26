// SPDX-License-Identifier: BSD-3-Clause
import {createVirtualFileSystem} from '../js/tetorica_virtual_files/filesystem.js';

const format='tetorica-square-gb-sd-tables-v1';
const prefix=format+'/';
const kinds=['wave','volume','vibrato'];
function checkName(name){
  if(typeof name!=='string'||!/^[-_\p{L}\p{M}\p{N} ]{1,48}$/u.test(name)||name.trim()!==name)
    throw Error('Use 1–48 letters, digits, spaces, - or _ for the set name.');
  return name;
}
function path(name,kind){return '/tables/'+kind+'/'+checkName(name)+'.hex';}

// Keep the complete banks, including jump targets after the first table.
export function tableSet(name,values){
  const set={format,name:checkName(name)};
  for(const kind of kinds){
    const text=values?.[kind];
    const limit=kind==='wave'?1500:500;
    if(typeof text!=='string'||text.length>limit||!/^([a-f\d]{2})(\s+[a-f\d]{2})*$/i.test(text.trim()))
      throw Error('Check '+kind+' hex bytes (maximum '+limit+' characters).');
    const bytes=text.trim().toUpperCase().split(/\s+/);
    if(kind==='wave'&&bytes.length%16)throw Error('Wave bank needs 16 bytes per waveform.');
    set[kind]=bytes.map((b,i)=>(i?(kind==='wave'&&i%16===0?'\n':' '):'')+b).join('');
  }
  return set;
}
export function parseSet(text){
  const set=JSON.parse(text);
  if(set?.format!==format)throw Error('Expected a Square GB SD table set.');
  return tableSet(set.name,set);
}

export function tableFiles(storage){
  const fs=createVirtualFileSystem();
  function put(set){
    fs.writeFiles(kinds.map(kind=>({path:path(set.name,kind),data:set[kind]})));
  }
  let skipped=0;
  for(let i=0;i<storage.length;i++){
    const key=storage.key(i);
    if(!key?.startsWith(prefix))continue;
    try{
      const set=parseSet(storage.getItem(key));
      if(prefix+set.name!==key)throw Error('Name mismatch');
      put(set);
    }catch{skipped++;}
  }
  return {
    skipped,
    names:()=>fs.list().filter(f=>f.path.startsWith('/tables/wave/')).map(f=>f.path.split('/').pop().slice(0,-4)).sort(),
    load(name){
      return tableSet(name,Object.fromEntries(kinds.map(kind=>[kind,fs.get(path(name,kind))?.data])));
    },
    save(set){
      const checked=tableSet(set.name,set);
      storage.setItem(prefix+checked.name,JSON.stringify(checked));
      put(checked);
    },
    remove(name){
      storage.removeItem(prefix+checkName(name));
      for(const kind of kinds)fs.remove(path(name,kind));
    }
  };
}

export function bindTableFiles(){
  const $=id=>document.getElementById(id);
  const fields={wave:$('waveBank'),volume:$('levels'),vibrato:$('offsets')};
  const list=$('tableList'),name=$('tableName');
  const report=text=>{$('tableStatus').textContent=text;};
  const current=()=>tableSet(name.value.trim(),Object.fromEntries(kinds.map(k=>[k,fields[k].value])));
  let files;
  function refresh(selected){
    list.replaceChildren(...files.names().map(n=>new Option(n,n)));
    if(selected)list.value=selected;
    list.disabled=$('loadTables').disabled=$('deleteTables').disabled=!list.length;
  }
  function apply(set){
    if(!confirm('Replace the Wave, Volume and Vibrato editor contents with “'+set.name+'”?'))return;
    name.value=set.name;
    for(const kind of kinds)fields[kind].value=set[kind];
    for(const field of Object.values(fields))field.dispatchEvent(new Event('input'));
    report('Loaded '+set.name+' into the editors.');
  }
  function action(id,fn){
    $(id).onclick=()=>{try{fn();}catch(error){report(error.message);}};
  }
  try{
    files=tableFiles(window.localStorage);
    refresh();
    if(files.skipped)report('Skipped unreadable sets · '+files.skipped);
    action('saveTables',()=>{
      const set=current();
      if(files.names().includes(set.name)&&!confirm('Overwrite “'+set.name+'”?'))return;
      files.save(set);
      refresh(set.name);
      report('Saved '+set.name+' in this browser.');
    });
    action('loadTables',()=>apply(files.load(list.value)));
    action('deleteTables',()=>{
      if(!confirm('Delete saved set “'+list.value+'”?'))return;
      files.remove(list.value);
      refresh();
      report('Deleted saved set. Editors unchanged.');
    });
  }catch{
    $('localSets').hidden=$('saveTables').hidden=true;
    report('Browser storage unavailable. Use Export and Import.');
  }
  action('exportTables',()=>{
    const set=current(),link=document.createElement('a');
    link.download=set.name+'.tables.json';
    link.href=URL.createObjectURL(new Blob([JSON.stringify(set,null,2)],{type:'application/json'}));
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  });
  $('importTables').onclick=()=>$('tableInput').click();
  $('tableInput').onchange=async e=>{
    const [file]=e.target.files;
    if(!file)return;
    e.target.value='';
    try{
      if(file.size>16384)throw Error('Table set exceeds 16 KiB.');
      apply(parseSet(await file.text()));
    }catch(error){report(error.message);}
  };
}
