// SPDX-License-Identifier: BSD-3-Clause
import {tableGraph} from '../table_editor.js';
import {macroAddress} from './legend_tables.js';

// Stay within the selected stream. A file can contain several unrelated
// streams, and a jump can leave this file. Only the driver follows jumps.
export function keyboardTable(note,{tables,profile},kind){
  const first=profile==='ffl1',third=profile==='ffl3',volume=kind==='volume';
  if(volume?note.ch===3&&!first:note.ch===4)return;
  const base=first?macroAddress(tables,volume?note.macros[0]:64+note.macros[1]):
    third?note[volume?'env':'mod']:note[kind];
  if(base===undefined)return;
  const file=tables.find(first||third?'driver':kind,base);
  if(!file||file.kind==='driver'&&!file.path.startsWith('/tables/driver/'+kind+'_'))
    throw Error('No dedicated '+kind+' table at this address');
  let end=base;
  while(end+1<file.end&&tables.bank[end])end+=2;
  if(end===base)throw Error('No complete duration/value pair here');
  const jumpSize=first?2:3;
  if(!tables.bank[end]&&end+jumpSize<=file.end)end+=jumpSize;
  return {file,base,bytes:tables.bank.slice(base,end)};
}

export function bindKeyboardTables(root,onEdit){
  let context,bank;
  const dirty=new Set();
  function load(note,data){
    context=data;
    dirty.clear();
    bank=null;
    root.replaceChildren();
    if(!note)return;
    for(const kind of ['volume','vibrato']){
      const volume=kind==='volume';
      const panel=document.createElement('details'),title=document.createElement('summary');
      title.textContent=volume?'Volume':'Vibrato';
      panel.append(title);
      try{
        const stream=keyboardTable(note,data,kind);
        if(!stream)continue;
        const {file,base,bytes}=stream;
        title.textContent+=' · '+file.path;
        const graph=document.getElementById('projectGraph').cloneNode(true);
        graph.removeAttribute('id');
        const label=graph.querySelector('#projectValue');
        label.removeAttribute('id');
        label.textContent=volume?'Level':'Pitch offset';
        graph.hidden=false;
        panel.append(graph);
        const refresh=tableGraph(graph,values=>{
          // Keep a held key on the snapshot it started with.
          bank=(bank??data.tables.bank).slice();
          bank.set(values,base);
          if(values.some((v,i)=>v!==data.tables.bank[base+i]))dirty.add(file);
          else dirty.delete(file);
          onEdit();
        });
        refresh(()=>bytes,base,volume,0,data.profile);
      }catch(error){title.textContent+=' · '+error.message;}
      root.append(panel);
    }
  }
  return {load,get dirty(){return dirty.size>0;},
    get tables(){return dirty.size?{...context.tables,bank}:context.tables;},
    apply(){
      if(!dirty.size||!confirm('Update shared tables for all sequences and instruments?\n'+
        [...dirty].map(f=>f.path).join('\n')))return false;
      context.tables=context.applyTables([...dirty],bank);
      dirty.clear();
      return true;
    }};
}
