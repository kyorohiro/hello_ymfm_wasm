// SPDX-License-Identifier: BSD-3-Clause
import {legendInstruction,legendReaders} from '../analyzer/legend.js';
import {hex} from '../sequencer/tables.js';

// The low nibble is a duration index, not a tick count. Keep both
// encodings of III noise controls so compilation preserves the opcode.
function dialect(profile,ch){
  const names=new Map(),codes=[];
  const buffer=new Uint8Array(8);
  for(let op=0;op<256;op++){
    buffer[0]=op;
    const row=legendInstruction(buffer,profile,ch);
    if(row.name==='UNKNOWN'||(profile==='ffl1'&&op<224&&(op&15)===15))continue;
    let name=row.name.split(' ·')[0].replace(/ \+/,' ').replace('SHIFT code','SHIFT')
      .replace('REPEAT 2','REPEAT2').replace('COUNTER 2','COUNTER2')
      .replace('JUMP IF ZERO','JZ').replace('JUMP IF EQUAL','JEQ')
      .replace('CONTROL F5','CONTROL_F5').replace('WAVE LEVEL','WAVE_LEVEL');
    if(ch===4&&op>=224&&op<240)name='E_'+name;
    const [key,arg]=name.split(' ');
    const embedded=arg===undefined?[]:[Number(arg)];
    if(op<224)embedded.push(op&15);
    const entry={key,embedded,op,size:row.data.length,branch:row.branch,count:embedded.length+row.args.length};
    if(!names.has(key))names.set(key,[]);
    names.get(key).push(entry);
    codes[op]=entry;
  }
  return {names,codes};
}

export function legendParts(bytes,profile,events){
  const parts={},load=bytes[6]|bytes[7]<<8;
  for(const ch of legendReaders[profile].channels){
    const {codes}=dialect(profile,ch);
    const seen=new Set(events.filter(e=>e.channel===ch).map(e=>e.address));
    const start=seen.values().next().value;
    const labels=new Set(),rows=[];
    const label=a=>'L'+hex(a).slice(1);
    const sorted=[...seen].sort((a,b)=>a-b);
    if(sorted[0]!==start)labels.add(start);
    for(const a of sorted){
      const data=bytes.subarray(112+a-load);
      const {args,branch}=legendInstruction(data,profile,ch);
      const {key,embedded}=codes[data[0]];
      const values=args.map(v=>hex(v,2));
      if(branch){
        const dest=args.at(-1);
        if(!seen.has(dest))throw Error('Unobserved branch '+hex(dest));
        labels.add(dest);values[values.length-1]=label(dest);
      }
      const bounded=key!=='END'&&key!=='JUMP'&&!seen.has(a+codes[data[0]].size);
      rows.push({a,bounded,text:[key,[...embedded,...values].join(', ')].join(' ').trim()});
    }
    const lines=sorted[0]===start?[]:['ENTRY '+label(start)];
    for(const {a,bounded,text} of rows){
      if(labels.has(a))lines.push(label(a)+':');
      lines.push(text);
      if(bounded)lines.push('LIMIT ; end of observed path');
    }
    parts[ch]={base:sorted[0],bounded:rows.some(r=>r.bounded),text:lines.join('\n')};
  }
  return parts;
}

export function compileLegend(part,ch,profile){
  const {names}=dialect(profile,ch);
  const lines=new Map(),labels=new Map(),rows=new Map();
  let pc=part.base,entry;
  const fail=(n,msg)=>{throw Error('Line '+n+' · '+msg);};
  for(const [i,raw] of part.text.split('\n').entries()){
    const line=raw.split(';')[0].trim().toUpperCase(),n=i+1;
    if(!line)continue;
    if(/^[A-Z_]\w*:$/.test(line)){
      const k=line.slice(0,-1);
      if(labels.has(k))fail(n,'Duplicate label');
      labels.set(k,pc);continue;
    }
    const [key,...tokens]=line.split(/[\s,]+/);
    if(key==='ENTRY'&&!entry&&!rows.size&&tokens.length===1){entry=tokens[0];continue;}
    // Keep shortened paths from falling through into another block.
    if(key==='LIMIT'&&!tokens.length){pc++;continue;}
    const args=tokens.map(t=>/^\$[A-F\d]{1,2}$/.test(t)?parseInt(t.slice(1),16):/^\d+$/.test(t)?Number(t):t);
    const def=names.get(key)?.find(d=>d.count===args.length&&d.embedded.every((v,j)=>args[j]===v));
    if(!def)fail(n,'Invalid instruction or operands for CH'+ch);
    const operands=args.slice(def.embedded.length);
    const target=def.branch?operands.pop():null;
    if(operands.some(v=>!Number.isInteger(v)||v>255))fail(n,'Expected a byte');
    if(pc+def.size>32768)fail(n,'Sequence outside bank');
    lines.set(pc,n);
    rows.set(pc,{op:def.op,args:operands,target,size:def.size});
    pc+=def.size;
  }
  const resolve=(k,n)=>{
    const a=labels.get(k);
    if(!rows.has(a))fail(n,'Missing target '+k);
    return a;
  };
  for(const [a,row] of rows)if(row.target!==null)row.args.push(resolve(row.target,lines.get(a)));
  if(!rows.size)fail(1,'Empty channel');
  return {rows,lines,base:entry?resolve(entry,1):part.base};
}
