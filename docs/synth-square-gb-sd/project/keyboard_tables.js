// SPDX-License-Identifier: BSD-3-Clause
import {tableKind} from './paths.js';
import {legendRole,macroAddress} from './legend_tables.js';
import {readTable} from './files.js';
import {waveGraph} from '../wave_editor.js';
import {resizeStep,planCopies} from './resize_tables.js';
import {tableGraph} from '../table_editor.js';

// Stay within the selected stream. A file can contain several unrelated
// streams, and a jump can leave this file. Only the driver follows jumps.
export function keyboardTable(note,{tables,profile},kind){
  const first=profile==='ffl1',third=profile==='ffl3',volume=kind==='volume';
  if(kind==='wave'){
    if(note.ch!==3||note.wave===undefined)return;
    const base=note.wave,file=tables.find(first||third?'driver':'wave',base);
    if(!file||file.end<base+16||file.kind==='driver'&&legendRole(file.path)!=='wave')
      throw Error('No complete waveform at this address');
    return {base,file,bytes:tables.bank.slice(base,base+16)};
  }
  if(volume?note.ch===3&&!first:note.ch===4)return;
  const base=first?macroAddress(tables,volume?note.macros[0]:64+note.macros[1]):
    third?note[volume?'env':'mod']:note[kind];
  if(base===undefined)return;
  const file=tables.find(first||third?'driver':kind,base);
  if(!file||file.kind==='driver'&&legendRole(file.path)!==kind)
    throw Error('No dedicated '+kind+' table at this address');
  let end=base;
  while(end+1<file.end&&tables.bank[end])end+=2;
  if(end===base)throw Error('No complete duration/value pair here');
  const jumpSize=first?2:3;
  if(!tables.bank[end]&&end+jumpSize<=file.end)end+=jumpSize;
  return {file,base,bytes:tables.bank.slice(base,end)};
}

// Include relocated loops and macro pointers only when preview allocated them.
export function previewTables(plan,dirty){
  if(plan)return plan.files.map(({path,data})=>{
    const {base,bytes}=readTable(data,path);
    return {kind:tableKind(path),base,bytes:[...bytes]};
  });
  return [...dirty.values()].map(({file,base,bytes})=>({kind:file.kind,base,bytes:[...bytes]}));
}

export function bindKeyboardTables(root,onEdit){
  let context,bank,plan,error;
  const dirty=new Map(),markers=new Map();
  let version=0;
  function clearMarkers(){
    version++;
    for(const mark of markers.values())mark();
  }
  function load(note,data){
    clearMarkers();
    markers.clear();
    context=data;
    dirty.clear();
    bank=plan=error=null;
    root.replaceChildren();
    if(!note)return;
    for(const kind of ['wave','volume','vibrato']){
      const volume=kind==='volume';
      const panel=document.createElement('details'),title=document.createElement('summary');
      title.textContent=kind==='wave'?'Wave RAM':volume?'Volume':'Vibrato';
      panel.append(title);
      try{
        const stream=keyboardTable(note,data,kind);
        if(!stream)continue;
        const {file,base,bytes}=stream;
        title.textContent+=' · '+file.path;
        function edit(values){
          clearMarkers();
          const original=data.tables.bank;
          // A new jump can occupy the same space as a deleted pair in I.
          // Never apply a changed loop target to the shared file.
          const jump=kind==='wave'?-1:values.findIndex((v,i)=>i%2===0&&!v);
          const resized=values.length!==bytes.length||jump>=0&&
            values.subarray(jump).some((v,i)=>v!==original[base+jump+i]);
          if(resized||values.some((v,i)=>v!==original[base+i]))
            dirty.set(kind,{base,file,bytes:values,resized});
          else dirty.delete(kind);
          plan=error=null;
          if([...dirty.values()].some(s=>s.resized)){
            try{plan=planCopies(note,data,dirty);}catch(e){error=e;}
          }else{
            bank=data.tables.bank.slice();
            for(const s of dirty.values())bank.set(s.bytes,s.base);
          }
          onEdit();
        }
        if(kind==='wave'){
          const wave=document.getElementById('projectWave').cloneNode(true);
          const nodes={};
          for(const el of wave.querySelectorAll('[id]')){
            nodes[el.id]=el;
            el.removeAttribute('id');
          }
          wave.removeAttribute('id');
          wave.className='waveEdit';
          nodes.wavePrev.hidden=nodes.waveNext.hidden=true;
          wave.hidden=false;
          panel.append(wave);
          waveGraph(id=>nodes[id],edit).load(()=>bytes,base,true);
          root.append(panel);
          continue;
        }
        const graph=document.getElementById('projectGraph').cloneNode(true);
        graph.removeAttribute('id');
        const label=graph.querySelector('#projectValue');
        label.removeAttribute('id');
        label.textContent=volume?'Level':'Pitch offset';
        graph.hidden=false;
        panel.append(graph);
        const refresh=tableGraph(graph,edit,(values,index,delta)=>{
          const first=data.profile==='ffl1';
          try{
            const next=resizeStep(values,base,first,index,delta);
            if(next.length!==values.length+2*delta&&
              !confirm('No jump in this section. Loop the edited copy back to the first step?'))return;
            return next;
          }catch(e){alert(e.message);}
        });
        refresh(()=>bytes,base,volume,0,data.profile);
        const badge=document.createElement('span');
        badge.className='playingStep';
        title.append(badge);
        markers.set(kind,offset=>{
          const step=refresh.highlight(offset);
          badge.textContent=step?'Step '+step:offset===undefined?'':'Outside';
        });
      }catch(error){title.textContent+=' · '+error.message;}
      root.append(panel);
    }
  }
  return {load,monitor(){
      const start=version;
      let position={};
      return {
        onTableStep(kind,offset){
          if(markers.has(kind)&&position[kind]!==offset)position={...position,[kind]:offset};
        },
        read:()=>position,
        display(now={}){
          if(start!==version)return;
          for(const [kind,mark] of markers)mark(now[kind]);
        }
      };
    },get dirty(){return dirty.size>0;},
    get resized(){return !!(plan||error);},
    get copy(){return plan;},
    snapshot(){
      if(error)throw error;
      return previewTables(plan,dirty);
    },
    get tables(){
      if(error)throw error;
      if(plan)return plan.tables;
      return dirty.size?{...context.tables,bank}:context.tables;},
    apply(){
      if(plan||error||!dirty.size||!confirm('Update shared tables for all sequences and instruments?\n'+
        [...dirty.values()].map(s=>s.file.path).join('\n')))return false;
      context.tables=context.applyTables([...dirty.values()].map(s=>s.file),bank);
      dirty.clear();
      return true;
    }};
}
