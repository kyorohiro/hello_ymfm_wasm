// SPDX-License-Identifier: BSD-3-Clause
import {openProject,linkTables,readTable,tableText} from './files.js';

export const parentPath=p=>p.slice(0,p.lastIndexOf('/')+1);
const entries=fs=>new Map(fs.list().map(f=>[f.path,f.data]));
const inside=(p,target)=>target.endsWith('/')?p.startsWith(target):p===target;

// Validate a separate file set before swapping the Project. History retains
// only touched files so unrelated text edits survive Undo.
function apply(fs,remove,add){
  const files=entries(fs);
  for(const [path,data] of remove){
    if(files.get(path)!==data)throw Error('Changed since the file operation · '+path);
    files.delete(path);
  }
  const names=new Set([...files.keys()].map(p=>p.toLowerCase()));
  for(const [path,data] of add){
    if(names.has(path.toLowerCase()))throw Error('Name already in use · '+path);
    files.set(path,data);
    names.add(path.toLowerCase());
  }
  if(![...files.keys()].some(p=>p.endsWith('.seq')))throw Error('Keep at least one sequence');
  const next=openProject(JSON.stringify([...files].map(([path,data])=>({path,data}))));
  if([...add.keys()].some(p=>p.startsWith('/tables/')))linkTables(next);
  return next;
}

export function fileChange(fs,{action,from,to,data}){
  const remove=new Map(),add=new Map();
  if(action==='create')add.set(to,data);
  else{
    if(from==='/project.json'||from==='/index.js'&&action!=='duplicate'||
      from.endsWith('/')&&from.split('/').length<4)throw Error('Required Project path');
    for(const [p,text] of entries(fs)){
      if(!inside(p,from))continue;
      if(action!=='duplicate')remove.set(p,text);
      if(action!=='delete')add.set(to+p.slice(from.length),text);
    }
    if(!remove.size&&!add.size)throw Error('Missing file');
    if(action==='duplicate'&&from.startsWith('/tables/')){
      const {base,bytes}=readTable(add.get(to),from);
      let start=0x4000;
      for(const file of linkTables(fs).files.sort((a,b)=>a.base-b.base)){
        if(start+bytes.length<=file.base)break;
        start=Math.max(start,file.end);
      }
      if(start+bytes.length>32768)throw Error('No free table space');
      // Only the typed streams have known absolute loop operands.
      if(/\.(vol|vib)$/.test(from)){
        for(let i=0;i+2<bytes.length;){
          if(bytes[i]){i+=2;continue;}
          const dest=(bytes[i+1]|bytes[i+2]<<8)-base;
          if(dest>=0&&dest<bytes.length)bytes.set([(start+dest)&255,(start+dest)>>8],i+1);
          i+=3;
        }
      }
      add.set(to,tableText(start,bytes));
    }
  }
  return {fs:apply(fs,remove,add),undo:current=>apply(current,add,remove)};
}
