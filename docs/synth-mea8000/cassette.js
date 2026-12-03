// SPDX-License-Identifier: BSD-3-Clause
import {createPlaygroundCassetteZip,loadPlaygroundCassette} from '../playground/playground_cassette.js';
import {createVirtualFileWorkspace} from '../js/tetorica_virtual_files/workspace.js';
import {validatePreset} from './project.js';

// Accepted files stay directly editable in the ZIP. Metadata only adds working-copy differences.
export function exportCassette(workspace,instrument,script,volume,masterVolume=100) {
  const {working,saved,autoSave}=workspace.snapshot();
  const baseline=new Map(saved.files.map(f=>[f.path,f.data]));
  const edits=working.files.filter(f=>baseline.get(f.path)!==f.data);
  const deleted=saved.files.filter(f=>!workspace.working.has(f.path)).map(f=>f.path);
  return createPlaygroundCassetteZip(saved.files,{directories:saved.directories,metadata:{
    mea8000:{version:1,autoSave,instrument,script,volume,masterVolume,edits,deleted,directories:working.directories}
  }});
}

export async function importCassette(bytes) {
  const archive=await loadPlaygroundCassette(bytes);
  const meta=archive.metadata.mea8000;
  if (meta?.version!==1 || typeof meta.autoSave!=='boolean' || !Array.isArray(meta.edits) ||
      !Array.isArray(meta.deleted) || !Array.isArray(meta.directories) ||
      (meta.masterVolume!==undefined && (!Number.isInteger(meta.masterVolume)||meta.masterVolume<0||meta.masterVolume>480)) ||
      !Number.isInteger(meta.volume) || meta.volume<0 || meta.volume>480)
    throw Error('Choose a Tetorica MEA8000 cassette.');
  function checkFile(path,text) {
    if (typeof path!=='string' || !path.startsWith('/') || path.split('/').slice(1).some(s=>!s||s==='.'||s==='..') ||
        typeof text!=='string' || !/\.(json|js|md)$/.test(path)) throw Error('Invalid cassette file.');
    if (path.endsWith('.json')) validatePreset(JSON.parse(text));
  }
  const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
  const files=[];
  for(const [name,content] of archive.files) {
    if(name==='metadata.json') continue;
    const data=decoder.decode(content), path='/'+name;
    checkFile(path,data);
    files.push({path,type:'text',data});
  }
  const working=new Map(files.map(f=>[f.path,f]));
  const changed=new Set(meta.deleted);
  for(const path of meta.deleted) if(!working.delete(path)) throw Error('Invalid cassette deletion.');
  for(const edit of meta.edits) {
    checkFile(edit.path,edit.data);
    if(changed.has(edit.path)||edit.type!=='text') throw Error('Invalid cassette edit.');
    changed.add(edit.path);
    working.set(edit.path,edit);
  }
  const workspace=createVirtualFileWorkspace();
  workspace.restore({version:1,autoSave:meta.autoSave,
    saved:{version:1,files,directories:['/',...archive.directories]},
    working:{version:1,files:[...working.values()],directories:meta.directories}});
  if (!workspace.saved.has('/index.js') || !workspace.working.has('/index.js') ||
      !working.has(meta.instrument)||!meta.instrument.endsWith('.json') ||
      !working.has(meta.script)||!meta.script.endsWith('.js')) throw Error('Missing cassette instrument or script.');
  return {snapshot:workspace.snapshot(), instrument:meta.instrument, script:meta.script, volume:meta.volume, masterVolume:meta.masterVolume??100};
}
