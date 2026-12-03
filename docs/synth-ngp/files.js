// SPDX-License-Identifier: BSD-3-Clause
import {renderFileTree} from '../playground/playground_file_tree.js';

const entries=new Map(), expanded=new Map();
let selectedPath='/index.js',pending=false;
function refresh(){
  if(pending)return;
  pending=true;
  queueMicrotask(()=>{
    pending=false;
    const root=document.getElementById('file-tree');
    renderFileTree(root,Array.from(entries.keys(),path=>({path})),{
      selectedPath,expanded,onOpen(path){selectFile(path);entries.get(path)?.();}
    });
  });
}
export function registerFile(path,open){entries.set(path,open);refresh();}
export function removeFile(path){entries.delete(path);refresh();}
export function selectFile(path){
  selectedPath=path;
  const folder=path.slice(0,path.lastIndexOf('/'));
  if(folder)expanded.set(folder,true);
  refresh();
}
