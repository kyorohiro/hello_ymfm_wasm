// SPDX-License-Identifier: BSD-3-Clause
import {parseSong,hex,decode} from './driver.js';
import {reachable,formatInstruction,encode,number} from './instructions.js';

export const headerSize=song=>6+4*song.bytes[2]+6*song.bytes[3];

// A track is an entry point. Shared subroutines must occupy only one range.
export function disassembleSource(song,length) {
  const rows=new Map(), labels=new Map(), targets=new Set();
  for(const track of song.tracks) {
    if(!labels.has(track.pc)) labels.set(track.pc,[]);
    labels.get(track.pc).push(track.label);
    for(const [pc,row] of reachable(song,track,song.base+length)) {
      if(!rows.has(pc)) rows.set(pc,row);
      if(row.target!=null) targets.add(row.target);
    }
  }
  for(const pc of targets) if(!labels.has(pc)) labels.set(pc,['L'+hex(pc,4)]);
  const lines=[];
  let offset=headerSize(song);
  function gap(end) {
    while(offset<end) {
      const part=song.bytes.subarray(offset,Math.min(end,offset+16));
      lines.push('    DATA '+Array.from(part,b=>'$'+hex(b)).join(', '));
      offset+=part.length;
    }
  }
  for(const [pc,row] of [...rows].sort(([a],[b])=>a-b)) {
    if(pc<song.base+offset) throw Error('Overlapping instructions. Use the fixed address view.');
    gap(pc-song.base);
    if(labels.has(pc)) {
      if(lines.length) lines.push('');
      for(const name of labels.get(pc)) lines.push(name+':');
    }
    lines.push('    '+formatInstruction(row,target=>labels.get(target)[0]));
    offset=row.next-song.base;
  }
  gap(length);
  return lines.join('\n');
}

export function assembleSource(song,length,text,addTrack) {
  const {base,bytes,voice}=song;
  if(voice && voice!==base+length) throw Error('Cannot relocate an external or ambiguous FM bank.');
  const output=Array.from(bytes.subarray(0,headerSize(song)));
  const tracks=song.tracks.map(t=>t.label);
  if(addTrack) {
    const fm=output[2], psg=output[3];
    if(addTrack==='FM' && fm>0 && fm<7) {
      if(fm===6 && song.dac) throw Error('FM6 replaces DAC. Keep this project at five FM tracks.');
      output.splice(6+4*fm,0,0,0,0,0);
      output[2]++;
      tracks.splice(fm,0,'FM'+fm);
    } else if(addTrack==='PSG' && psg<3) {
      output.push(0,0,0,0,0,0);
      output[3]++;
      tracks.push('PSG'+(psg+1));
    } else throw Error('No available '+addTrack+' slot.');
  }
  const labels=new Map(), refs=[], sizes=new Map();
  const bank=bytes.subarray(length);
  const identifier=/^[A-Z_][A-Z_0-9]*$/;
  for(const [i,line] of text.split('\n').entries()) {
    let code=line.split(';',1)[0].trim().toUpperCase();
    const pc=base+output.length;
    try {
      const match=/^([A-Z_][A-Z_0-9]*):/.exec(code);
      if(match) {
        const name=match[1];
        if(labels.has(name)) throw Error('Duplicate label '+name);
        labels.set(name,pc);
        code=code.slice(match[0].length).trim();
      }
      if(!code) continue;
      const [command,...args]=code.split(/\s*,\s*|\s+/);
      if(command==='DATA') {
        if(!args.length) throw Error('Expected data bytes.');
        for(const arg of args) output.push(number(arg));
      } else {
        if(['CALL','JUMP','LOOP'].includes(command)) {
          const name=args.at(-1);
          if(!name || !identifier.test(name)) throw Error('Use a label for the branch target.');
          args[args.length-1]='0';
          refs.push({name,index:output.length+(command==='LOOP'?3:1),line:i+1});
        }
        const data=encode(command,args,command==='DRUM'?'DAC':'FM');
        sizes.set(pc,{size:data.length,line:i+1,command});
        output.push(...data);
      }
      if(base+output.length+bank.length>65536) throw Error('Exceeds Z80 address space.');
    } catch(error) { throw Error('Line '+(i+1)+' · '+error.message); }
  }
  function pointer(index,value) {
    if(value>65535) throw Error('Pointer exceeds Z80 address space.');
    output[index]=value&255;
    output[index+1]=value>>8;
  }
  let index=6;
  for(const name of tracks) {
    refs.push({name,index});
    index+=name.startsWith('PSG')?6:4;
  }
  for(const {name,index,line} of refs) {
    const target=labels.get(name);
    if(!sizes.has(target)) throw Error((line?'Line '+line+' · ':'')+'Missing instruction at label '+name);
    pointer(index,target);
  }
  const limit=base+output.length;
  if(voice) pointer(0,limit);
  const result=new Uint8Array(output.length+bank.length);
  result.set(output);
  result.set(bank,output.length);
  const next={...song,...parseSong(result,'',base),origin:song.origin};
  for(const [pc,{size,line}] of sizes) {
    if(decode(next,pc).raw.length!==size) throw Error('Line '+line+' · Ambiguous duration. Put it on the event line.');
  }
  const owners=new Map();
  for(const track of next.tracks) {
    for(const [pc,row] of reachable(next,track,limit)) {
      if(!sizes.has(pc)) throw Error('Execution enters DATA at $'+hex(pc,4));
      if(!owners.has(pc)) owners.set(pc,new Set());
      owners.get(pc).add(row.name);
    }
  }
  for(const [pc,names] of owners) {
    const {command,line}=sizes.get(pc);
    if(!names.has(command.replaceAll('_',' '))) throw Error('Line '+line+' · Expected '+[...names].join(' or '));
  }
  return {song:next,length:output.length};
}
