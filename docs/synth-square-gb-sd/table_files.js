// SPDX-License-Identifier: BSD-3-Clause
import {createVirtualFileSystem} from '../js/tetorica_virtual_files/filesystem.js';

import {checkName,savedFiles,bindFiles} from './file_controls.js';
const format='tetorica-square-gb-sd-tables-v1';

const kinds=['wave','volume','vibrato'];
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

export function tableFiles(storage,fs=createVirtualFileSystem()){
  function put(set){
    fs.writeFiles(kinds.map(kind=>({path:path(set.name,kind),data:set[kind]})));
  }
  return savedFiles(storage,{
    format,parse:parseSet,put,
    load(name){
      return tableSet(name,Object.fromEntries(kinds.map(kind=>[kind,fs.get(path(name,kind))?.data])));
    },
    remove(name){
      for(const kind of kinds)fs.remove(path(name,kind));
    }
  });
}

export function bindTableFiles(fs){
  const $=id=>document.getElementById(id);
  const fields={wave:$('waveBank'),volume:$('levels'),vibrato:$('offsets')};
  return bindFiles({
    id:'table',group:'Tables',target:'the Wave, Volume and Vibrato editor contents',
    openFiles:storage=>tableFiles(storage,fs),suffix:'.tables.json',limit:16384,parse:parseSet,
    capture:name=>tableSet(name,Object.fromEntries(kinds.map(k=>[k,fields[k].value]))),
    restore(set){
      for(const kind of kinds)fields[kind].value=set[kind];
      for(const field of Object.values(fields))field.dispatchEvent(new Event('input'));
    }
  });
}
