// SPDX-License-Identifier: BSD-3-Clause
export function checkName(name){
  if(typeof name!=='string'||!/^[-_\p{L}\p{M}\p{N} ]{1,48}$/u.test(name)||name.trim()!==name)
    throw Error('Use 1–48 letters, digits, spaces, - or _ for the set name.');
  return name;
}

export function savedFiles(storage,{format,parse,put,load,remove}){
  const prefix=format+'/';
  const names=new Set();
  let skipped=0;
  for(let i=0;i<storage.length;i++){
    const key=storage.key(i);
    if(!key?.startsWith(prefix))continue;
    try{
      const set=parse(storage.getItem(key));
      if(prefix+set.name!==key)throw Error('Name mismatch');
      put(set);
      names.add(set.name);
    }catch{skipped++;}
  }
  return {
    skipped,
    names:()=>[...names].sort(),
    has:name=>storage.getItem(prefix+checkName(name))!==null,
    load:name=>load(checkName(name)),
    save(set){
      const checked=parse(JSON.stringify(set));
      storage.setItem(prefix+checked.name,JSON.stringify(checked));
      put(checked);
      names.add(checked.name);
    },
    remove(name){
      storage.removeItem(prefix+checkName(name));
      remove(name);
      names.delete(name);
    }
  };
}

export function bindFiles({id,group,target,openFiles,capture,restore,suffix,limit,parse}){
  const $=key=>document.getElementById(key);
  const list=$(id+'List'),name=$(id+'Name');
  const report=text=>{$(id+'Status').textContent=text;};
  let files;
  function refresh(selected){
    list.replaceChildren(...files.names().map(n=>new Option(n,n)));
    if(selected)list.value=selected;
    list.disabled=$('load'+group).disabled=$('delete'+group).disabled=!list.length;
  }
  function apply(set){
    if(!confirm('Replace '+target+' with “'+set.name+'”?'))return;
    restore(set);
    name.value=set.name;
    report('Loaded '+set.name+' into the editors.');
  }
  function action(id,fn){
    $(id).onclick=()=>{try{fn();}catch(error){report(error.message);}};
  }
  try{
    files=openFiles(window.localStorage);
    refresh();
    if(files.skipped)report('Skipped unreadable files · '+files.skipped);
    action('save'+group,()=>{
      const set=capture(name.value.trim());
      if(files.has(set.name)&&!confirm('Overwrite “'+set.name+'”?'))return;
      files.save(set);
      refresh(set.name);
      report('Saved '+set.name+' in this browser.');
    });
    action('load'+group,()=>apply(files.load(list.value)));
    action('delete'+group,()=>{
      if(!confirm('Delete saved file “'+list.value+'”?'))return;
      files.remove(list.value);
      refresh();
      report('Deleted saved file. Editors unchanged.');
    });
  }catch{
    $('local'+group).hidden=$('save'+group).hidden=true;
    report('Browser storage unavailable. Use Export and Import.');
  }
  action('export'+group,()=>{
    const set=capture(name.value.trim()),link=document.createElement('a');
    link.download=set.name+suffix;
    link.href=URL.createObjectURL(new Blob([JSON.stringify(set,null,2)],{type:'application/json'}));
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  });
  $('import'+group).onclick=()=>$(id+'Input').click();
  $(id+'Input').onchange=async e=>{
    const [file]=e.target.files;
    if(!file)return;
    e.target.value='';
    try{
      if(file.size>limit)throw Error('File exceeds '+limit/1024+' KiB.');
      apply(parse(await file.text()));
    }catch(error){report(error.message);}
  };
  return files;
}
