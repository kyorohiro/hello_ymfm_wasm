// SPDX-License-Identifier: BSD-3-Clause
import {decodeSonic3,sonic3Commands,sonic3Meta} from './sonic3.js';
import {decode,flags,hex,noteName,pitchClasses} from './driver.js';

const names=flags.map(([name])=>name.replaceAll(' ','_'));
const address=pc=>'$'+hex(pc,4);
const byte=n=>'$'+hex(n);

// Follow both loop edges and both the callee and continuation of a call.
// One row per address, even for recursive or endlessly looping input.
export function reachable(song,track,limit) {
  const rows=new Map(), pending=[track.pc];
  while(pending.length) {
    const pc=pending.pop();
    if(rows.has(pc)) continue;
    const s3=song.profile==='sonic3';
    const row=(s3?decodeSonic3:decode)(song,pc,track.label);
    if(s3 && row.op===0xfd) throw Error('RAW MODE at '+address(pc)+' requires Hex editing.');
    if(row.next>limit) throw Error('Instruction overlaps FM bank at '+address(pc));
    rows.set(pc,row);
    if(row.target!=null) pending.push(row.target);
    const ends=s3?[0xe3,0xf2,0xf6,0xf9]:[0xe3,0xe4,0xf2,0xf6];
    if(!ends.includes(row.op) && !(song.profile==='sonic1' && row.op===0xee)) pending.push(row.next);
  }
  return rows;
}

export function formatInstruction({op,raw,target,name},resolve=address) {
  const args=Array.from(raw.slice(1),byte);
  if(target!=null) args.splice(-2,2,resolve(target));
  if(op<128) args.push(String(op));
  else if(op<224) {
    if(args.length) args[0]=String(raw[1]);
    if(op!==128) args.unshift(name==='NOTE' ? noteName(op) : byte(op));
  }
  return name.replaceAll(' ','_')+(args.length?' '+args.join(', '):'');
}

export function number(token,max=255) {
  const n=/^\$[0-9a-f]+$/i.test(token) ? parseInt(token.slice(1),16)
    : /^\d+$/.test(token) ? Number(token) : NaN;
  if(!Number.isInteger(n) || n>max) throw Error('Expected 0–'+max+' or $hex.');
  return n;
}

function noteCode(token) {
  if(/^[$0-9]/.test(token)) return number(token,223);
  const match=/^([A-G])([#B]?)([0-7])$/i.exec(token);
  if(match) {
    const [,letter,accidental,octave]=match;
    const delta=accidental==='#'?1:accidental?-1:0;
    const op=0x81+12*Number(octave)+pitchClasses.indexOf(letter.toUpperCase())+delta;
    if(op>=0x81 && op<=0xdf) return op;
  }
  throw Error('Expected a note from C0 to A#7 (C4, F#4, Bb3) or $81–$DF.');
}

// Header pointers are offsets, but 68000 branches count from the low byte.
export function branchBytes(song,index,target) {
  if(song?.profile!=='sonic1') return [target&255,target>>8];
  const delta=target-(index+1);
  if(delta < -32768 || delta > 32767) throw Error('Branch exceeds signed 16-bit range.');
  return [(delta>>8)&255,delta&255];
}

function encodeSonic3(command,args) {
  const name=command.replaceAll('_',' ');
  const meta=sonic3Meta.findIndex(([n])=>n===name);
  const index=sonic3Commands.findIndex(([n])=>n===name);
  if(meta<0 && (index<0 || index===31)) throw Error('Unknown Sonic 3 command '+command);
  const op=meta>=0?255:224+index;
  const bytes=meta>=0?[op,meta]:[op];
  const branch=[0xeb,0xf6,0xf7,0xf8,0xfc].includes(op);
  const target=branch?number(args.pop(),65535):null;
  for(const arg of args) bytes.push(number(arg));
  if(branch) bytes.push(target&255,target>>8);
  let size=(meta>=0?sonic3Meta[meta]:sonic3Commands[index])[1];
  if(op===0xef && bytes[1]>=128) size++;
  if(meta===3) size+=bytes[4]??0;
  if(bytes.length!==size) throw Error('Wrong operand count for '+command);
  return bytes;
}

export function encode(command,args,label,song,pc) {
  if(song?.profile==='sonic3' && !['NOTE','REST','DRUM','DURATION'].includes(command))
    return encodeSonic3(command,args);
  if(song?.profile==='sonic1') {
    if(!args.length && command==='CLEAR_PUSH') return [0xed];
    if(!args.length && command==='STOP_SPECIAL_FM4') return [0xee];
    if(['UNUSED_ED','UNUSED_EE'].includes(command)) throw Error('Invalid Sonic 1 command.');
  }
  const index=names.indexOf(command);
  if(index>=0) {
    const op=224+index;
    const branch=op>=0xf6 && op<=0xf8;
    if(args.length!==flags[index][1]-1-Number(branch)) throw Error('Wrong operand count for '+command);
    const target=branch ? number(args.pop(),65535) : null;
    const bytes=[op,...args.map(x=>number(x))];
    if(branch) {
      // Source labels are patched after layout. Fixed-address rows resolve now.
      bytes.push(...(pc==null ? [target&255,target>>8] : branchBytes(song,pc+bytes.length,target)));
    }
    return bytes;
  }
  if(command==='DURATION' && args.length===1) return [number(args[0],127)];
  const event=label==='DAC'?'DRUM':'NOTE';
  if(command!=='REST' && command!==event) throw Error('Unknown or invalid command '+command+' on '+label);
  const op=command==='REST'?128:command==='NOTE'?noteCode(args.shift()):number(args.shift(),223);
  if(op<129 && command!=='REST') throw Error(event+' requires $81–$DF.');
  if(args.length>1) throw Error('Expected at most one duration.');
  return args.length ? [op,number(args[0],127)] : [op];
}

export function instructionView(song,label,length) {
  const limit=song.base+length;
  const owners=new Map(), all=new Map();
  for(const track of song.tracks) {
    const rows=reachable(song,track,limit);
    all.set(track.label,rows);
    for(const pc of rows.keys()) {
      if(!owners.has(pc)) owners.set(pc,[]);
      owners.get(pc).push(track.label);
    }
  }
  const selected=all.get(label);
  if(!selected) throw Error('Unknown track.');
  const rows=[...selected.values()].sort((a,b)=>a.pc-b.pc);
  const text=rows.map(row=>{
    const shared=owners.get(row.pc).filter(t=>t!==label);
    // The meta mnemonic already identifies the subcommand byte.
    const formatted=song.profile==='sonic3' && row.op===0xff?{...row,raw:row.raw.subarray(1)}:row;
    return address(row.pc)+'  '+formatInstruction(formatted)+(shared.length?'  ; shared with '+shared.join(', '):'');
  }).join('\n');
  return {label,text,draft:text,assemble,linesByPC:new Map(rows.map((row,i)=>[row.pc,i+1]))};

  function assemble(input) {
    const bytes=new Uint8Array(song.bytes);
    let index=0;
    for(const [line,source] of input.split('\n').entries()) {
      const code=source.split(';',1)[0].trim();
      if(!code) continue;
      try {
        const [pc,command,...args]=code.toUpperCase().split(/\s*,\s*|\s+/);
        const row=rows[index++];
        if(!row || pc!==address(row.pc)) throw Error('Keep the original addresses and order.');
        const data=encode(command,args,label,song,row.pc);
        if(data.length!==row.raw.length) throw Error('Keep '+row.raw.length+' bytes at '+pc+'.');
        bytes.set(data,row.pc-song.base);
      } catch(error) { throw Error('Line '+(line+1)+' · '+error.message); }
    }
    if(index!==rows.length) throw Error('Missing instruction at '+address(rows[index].pc));
    // A following duration byte can silently change the preceding note's size.
    const next={...song,bytes};
    for(const track of song.tracks) {
      const previous=all.get(track.label);
      for(const [pc,row] of reachable(next,track,limit)) {
        if(previous.get(pc)?.next!==row.next)
          throw Error(track.label+' · Changed instruction boundary at '+address(pc));
      }
    }
    return bytes.subarray(0,length);
  }
}
