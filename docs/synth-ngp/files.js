// SPDX-License-Identifier: BSD-3-Clause
import {renderFileTree} from '../playground/playground_file_tree.js';

const entries=new Map(), expanded=new Map();
let selectedPath='/index.js',pending=false;
export const workingKey='tetorica-ngp-t6w28:working-text';
const autoKey='tetorica-ngp-t6w28:auto-apply';
const el=id=>document.getElementById(id);
const toggle=el('auto-apply'),writers=new Map(),restorers=new Map();
let pendingText=new Map();
try{
  pendingText=new Map(JSON.parse(localStorage.getItem(workingKey)??'[]'));
  toggle.checked=localStorage.getItem(autoKey)!=='off';
}catch{ /* Files remain available with browser storage disabled. */ }
export function registerWriter(extension,writer,restore){writers.set(extension,writer);restorers.set(extension,restore);}
export function workingText(path,saved){return pendingText.get(path)??saved;}
export function modified(path){return pendingText.has(path);}
function persistDrafts(){
  localStorage.setItem(workingKey,JSON.stringify([...pendingText]));
}
export function saveText(path){
  if(!modified(path))return;
  const writer=writers.get(path.slice(path.lastIndexOf('.')));
  if(!writer)throw Error('Cannot save '+path);
  writer(path,pendingText.get(path));
  pendingText.delete(path);persistDrafts();updateSaveControls();
}
export function editText(path,text,saved){
  if(text===saved&&!modified(path))return;
  if(text===saved)pendingText.delete(path);
  else pendingText.set(path,text);
  if(toggle.checked&&modified(path))saveText(path);
  else {persistDrafts();updateSaveControls();}
}
function saveAll(){for(const path of [...pendingText.keys()])saveText(path);}
function report(action){
  try{action();el('script-status').textContent='';}
  catch(error){el('script-status').textContent=error.message;}
}
el('file-save').onclick=()=>report(()=>saveText(selectedPath));
el('file-discard').onclick=()=>report(()=>{
  const path=selectedPath;
  if(!modified(path))return;
  const text=pendingText.get(path);
  pendingText.delete(path);
  try{persistDrafts();}catch(error){pendingText.set(path,text);throw error;}
  updateSaveControls();
  restorers.get(path.slice(path.lastIndexOf('.')))(path);
});
el('file-save-all').onclick=()=>report(saveAll);
toggle.onchange=()=>report(()=>{
  try{if(toggle.checked)saveAll();localStorage.setItem(autoKey,toggle.checked?'on':'off');}
  catch(error){toggle.checked=false;throw error;}
});
function updateSaveControls(){
  for(const button of el('file-tree').querySelectorAll('.file-entry'))button.toggleAttribute('data-dirty',modified(button.dataset.filePath));
  el('file-discard').disabled=el('file-save').disabled=!modified(selectedPath);
  el('file-save-all').disabled=!pendingText.size;
}
function refresh(){
  if(pending)return;
  pending=true;
  queueMicrotask(()=>{
    pending=false;
    const root=document.getElementById('file-tree');
    renderFileTree(root,Array.from(entries.keys(),path=>({path})),{
      selectedPath,expanded,onOpen(path){selectFile(path);entries.get(path)?.();}
    });
    updateSaveControls();
  });
}
export function registerFile(path,open){entries.set(path,open);refresh();}
export function removeFile(path){entries.delete(path);if(pendingText.delete(path))persistDrafts();refresh();}
export function selectFile(path){
  selectedPath=path;
  const folder=path.slice(0,path.lastIndexOf('/'));
  if(folder)expanded.set(folder,true);
  refresh();
}
