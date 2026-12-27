// SPDX-License-Identifier: BSD-3-Clause
import {resolvePath} from '../../js/tetorica_virtual_files/path.js';

export const extensions={volume:'vol',vibrato:'vib',wave:'wave',driver:'dat'};
export const tableKind=path=>Object.keys(extensions).find(k=>path.endsWith('.'+extensions[k]));
export const parentPath=p=>p.slice(0,p.lastIndexOf('/')+1);
export const instrumentPath=/^\/(?!project\.json$)(?:[^/]+\/)*[^/]+\.json$/u;
export const effectPath=/^\/(?:[^/]+\/)*[^/]+\.sfx$/u;

// User input is relative to the clicked directory unless it begins with /.
// Imported files must already be canonical, never resolve archive traversal.
export function checkPath(path){
  if(!path.startsWith('/')||path!==resolvePath(path)||path==='/'||
    path.split('/').some(part=>part==='.git'||/[\x00-\x1f:*?"<>|]/.test(part)||/[. ]$/.test(part)))
    throw Error('Invalid project file path: '+path);
  return path;
}
export function destination(dir,input,ext=''){
  const name=input.trim().normalize('NFC');
  if(!name||ext&&name.endsWith('/'))throw Error('Enter a name');
  const path=checkPath(resolvePath(name,dir));
  return ext&&!path.endsWith(ext)?path+ext:path;
}
