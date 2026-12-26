// SPDX-License-Identifier: BSD-3-Clause
import {pitchName,rollData} from './piano_roll.js';

const hex=v=>v===undefined?'—':v.toString(16).toUpperCase().padStart(2,'0');

// Track intent and CPU writes are independent. For example CH1 END writes CH2.
export function sequenceFrames(tracks,calls,reads=[]){
  const byCall=calls.map(()=>[]),lastRead={};
  for(const read of reads)byCall[read.call].push(read);
  const events=calls.map(()=>[]);
  for(const {channel,events:notes} of rollData(tracks).lanes){
    for(const {kind,start,pitch} of notes){
      const name=pitch===null?'':pitchName(pitch);
      events[start].push([channel,kind==='note'?name:kind==='rest'?'Rest':('Hold '+name).trim()]);
    }
  }
  for(const {channel,rows} of tracks)events[rows.at(-1).call].push([channel,'End']);
  const states=['—','—','—'],values=[];
  return calls.map((writes,i)=>{
    const touched=new Set(),changed=new Set(),triggers=new Set();
    for(const [ch,state] of events[i])states[ch-1]=state;
    for(const [r,v] of writes){
      touched.add(r);
      if(values[r]!==v)changed.add(r);
      values[r]=v;
      if((r===4||r===9||r===14)&&(v&128))triggers.add(r);
    }
    for(const read of byCall[i])lastRead[read.kind+read.channel]=read;
    return {tables:{...lastRead},states:states.slice(),values:values.slice(),touched,changed,triggers};
  });
}

export function bindSequenceMonitor(root){
  const tbody=root.querySelector('tbody'),regs=root.querySelector('.registers');
  const readouts=[];
  function cell(parent,tag,label){
    const item=document.createElement(tag);
    item.textContent=label;
    parent.append(item);
    return item;
  }
  for(let i=0;i<3;i++){
    const row=tbody.insertRow(),base=i*5;
    cell(row,'th','CH'+(i+1));
    function field(indices,format){readouts.push({el:row.insertCell(),indices,format});}
    field([],f=>f.states[i]);
    field([base+3,base+4],({values:v})=>v[base+3]===undefined||v[base+4]===undefined?
      '—':String(((v[base+4]&7)<<8)|v[base+3]));
    field([base+1],({values:v})=>i===2?'Wave':v[base+1]===undefined?'—':['12.5%','25%','50%','75%'][v[base+1]>>6]);
    field([base+2],({values:v})=>hex(v[base+2]));
    field([21],({values:v})=>['Off','R','L','LR'][((v[21]>>i)&1)|((v[21]>>(i+3))&2)]);
    field([],f=>f.triggers.has(base+4)?'Yes':'—');
  }
  for(const [label,start,count] of [['NR1',0,5],['NR2',6,4],['NR3',10,5],['NR5',20,3],['Wave',32,16]]){
    const group=cell(regs,'div','');
    for(let r=start;r<start+count;r++){
      const name=label==='Wave'?'FF'+hex(16+r):label+(r%5);
      const item=cell(group,'span',name+' ');
      readouts.push({el:cell(item,'b','—'),indices:[r],format:f=>hex(f.values[r])});
    }
  }
  const tableCells=[];
  for(let channel=1;channel<=3;channel++){
    const row=root.querySelector('.lookups tbody').insertRow();
    cell(row,'th','CH'+channel);
    for(const kind of ['volume','vibrato']){
      const el=row.insertCell();
      if(channel===3&&kind==='volume')el.textContent='NR32';
      else tableCells.push({el,key:kind+channel});
    }
  }
  const position=root.querySelector('.monitorPlay');
  return {
    clear(){root.hidden=true;},
    start(tracks,calls,reads){
      const frames=sequenceFrames(tracks,calls,reads);
      return call=>{
        const f=frames[call];
        root.hidden=false;
        position.textContent='PLAY '+call;
        for(const {el,key} of tableCells){
          const entry=f.tables[key];
          el.classList.toggle('read',entry?.call===call);
          if(!entry){el.textContent='—';continue;}
          const {kind,address,value,duration,attack}=entry;
          const data=kind==='volume'?'$'+hex(value):String(value);
          const label='$'+hex(address)+' '+data+(attack?' Attack':' ×'+duration)+' @'+entry.call;
          if(el.textContent!==label)el.textContent=label;
        }
        for(const {el,indices,format} of readouts){
          const value=format(f);
          if(el.textContent!==value)el.textContent=value;
          el.className=indices.some(r=>f.changed.has(r))?'changed':indices.some(r=>f.touched.has(r))?'repeated':'';
        }
      };
    }
  };
}
