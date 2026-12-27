// SPDX-License-Identifier: BSD-3-Clause
import {openProject,linkTables,readTable,tableText} from './files.js';

import {legendRole,allocateLegend} from './legend_tables.js';
import {tableKind} from './paths.js';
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
  if([...add.keys()].some(tableKind))linkTables(next);
  return next;
}

export function fileChange(fs,{action,from,to,data}){
  const remove=new Map(),add=new Map();
  const {profile}=JSON.parse(fs.get('/project.json').data);
  const legend=profile==='ffl1'||profile==='ffl3';
  const role=p=>legend&&tableKind(p)==='driver'&&['volume','vibrato','wave'].includes(legendRole(p))?legendRole(p):null;
  if(action==='create')add.set(to,data);
  else if(action==='newTable'){
    if(!role(to))throw Error('Expected a volume_, vibrato_ or wave_ table');
    add.set(to,placeLegend(profile,role(to),linkTables(fs).files,add));
  }
  else{
    if(from==='/project.json'||from==='/index.js'&&action!=='duplicate'||
      from==='/')throw Error('Required Project path');
    for(const [p,text] of entries(fs)){
      if(!inside(p,from))continue;
      if(action!=='duplicate')remove.set(p,text);
      if(action!=='delete')add.set(to+p.slice(from.length),text);
    }
    if(!remove.size&&!add.size)throw Error('Missing file');
    const regions=action==='duplicate'&&[...add.keys()].some(tableKind)?linkTables(fs).files:[];
    for(const [destPath,content] of [...add]){
      if(action!=='duplicate'||!tableKind(destPath))continue;
      const {base,bytes}=readTable(content,destPath);
      if(role(destPath)){
        add.set(destPath,placeLegend(profile,role(destPath),regions,add,{base,bytes}));
        continue;
      }
      let start=0x4000;
      for(const file of regions.sort((a,b)=>a.base-b.base)){
        if(start+bytes.length<=file.base)break;
        start=Math.max(start,file.end);
      }
      if(start+bytes.length>32768)throw Error('No free table space');
      if(/\.(vol|vib)$/.test(destPath))relocateLoops(bytes,base,start);
      add.set(destPath,tableText(start,bytes));
      regions.push({base:start,end:start+bytes.length});
    }
  }
  return {fs:apply(fs,remove,add),undo:current=>apply(current,add,remove)};
}

// Reserve I's fixed pointer and wave areas before placing variable streams.
// Pointer files participate in the same file operation and Undo as the data.
function placeLegend(profile,role,regions,add,source){
  const first=profile==='ffl1',wave=role==='wave';
  const size=source?.bytes.length??(wave?16:first?4:5);
  const {base,pointer}=allocateLegend(regions,first,role,size);
  if(pointer!==undefined){
    add.set('/tables/driver/pointer_'+pointer.toString(16)+'.dat',tableText(pointer,[base&255,base>>8]));
    regions.push({base:pointer,end:pointer+2});
  }
  regions.push({base,end:base+size});
  const bytes=source?.bytes??(wave?new Uint8Array(16):[8,role==='volume'?0x80:0,0,...(first?[0]:[base&255,base>>8])]);
  if(source&&!first&&!wave)relocateLoops(bytes,source.base,base);
  return tableText(base,bytes);
}

function relocateLoops(bytes,base,start){
  for(let i=0;i+2<bytes.length;){
    if(bytes[i]){i+=2;continue;}
    const dest=(bytes[i+1]|bytes[i+2]<<8)-base;
    if(dest>=0&&dest<bytes.length)bytes.set([(start+dest)&255,(start+dest)>>8],i+1);
    i+=3;
  }
}
