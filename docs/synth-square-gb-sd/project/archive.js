// SPDX-License-Identifier: BSD-3-Clause
import {zipSync,strToU8} from '../../playground/vendor/fflate.js';
import {loadPlaygroundCassette} from '../../playground/playground_cassette.js';
import {crc32} from '../../vgm_analyzer/stored_zip.js';
import {openProject,saveProject} from './files.js';

export function projectZip(fs){
  // Check that the file set meets the same limits as the JSON reader.
  const files=JSON.parse(saveProject(fs));
  return zipSync(Object.fromEntries(files.map(({path,data})=>[path.slice(1),strToU8(data)])),{level:6});
}

export async function importProject(bytes){
  const decoder=new TextDecoder('utf-8',{fatal:true});
  if(bytes[0]!==0x50||bytes[1]!==0x4b)return openProject(decoder.decode(bytes));
  const {files}=await loadPlaygroundCassette(bytes,{crc32});
  const paths=Array.from(files.keys()).filter(path=>!path.startsWith('__MACOSX/')&&!/(^|\/)\.DS_Store$/.test(path));
  const manifests=paths.filter(path=>/(^|\/)project\.json$/.test(path));
  const roots=manifests.filter(p=>paths.every(f=>f.startsWith(p.slice(0,-'project.json'.length))));
  if(roots.length!==1)throw Error('Expected one project.json in the ZIP');
  // Accept a single enclosing folder when a user re-zips the extracted tree.
  const prefix=roots[0].slice(0,-'project.json'.length);
  if(paths.length>512||paths.some(p=>!p.startsWith(prefix)))throw Error('Invalid project ZIP layout');
  const entries=paths.map(p=>({path:'/'+p.slice(prefix.length),data:decoder.decode(files.get(p))}));
  return openProject(JSON.stringify(entries));
}
