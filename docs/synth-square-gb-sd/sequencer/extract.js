// SPDX-License-Identifier: BSD-3-Clause
import {readTrackStarts} from '../driver/sequence.js';
import {disassemble,controlOpcode} from '../sequence.js';
import {assemble,toSource} from '../sequence_text.js';

// Follow both conditional edges, never interpret gaps or table operands as code.
export function extractChannel(bytes,track,profile,channel){
  const starts=readTrackStarts(bytes,track,profile);
  const entry=starts['ch'+channel],pending=[entry],rows=new Map(),used=new Set();
  const boundaries=[];
  const offset=pc=>112+pc-starts.load;
  while(pending.length){
    const pc=pending.pop();
    if(rows.has(pc))continue;
    const at=offset(pc);
    if(at<112||at>=bytes.length||pc>=0x8000)throw Error('Branch outside GBS payload');
    const row=disassemble(bytes.subarray(at,at+4),channel,profile,1)[0];
    const op=controlOpcode(row.data[0],channel,profile);
    if(row.name==='UNKNOWN'||(op===0xe7&&channel!==2))throw Error('Unsupported opcode at $'+pc.toString(16));
    for(let i=pc;i<pc+row.data.length;i++){
      if(i>=0x8000||used.has(i))throw Error('Invalid or overlapping instructions');
      used.add(i);
    }
    rows.set(pc,row);
    if([0xe1,0xe2,0xe9,0xeb].includes(op))pending.push(row.args.at(-1));
    const next=pc+row.data.length;
    // FFA song table slot 3 has repeat tails adjacent to other tracks or
    // an E7 stall. Do not claim that the counter can never fall through.
    if((op===0xe2||op===0xe9)&&(
      [starts.ch1,starts.ch2,starts.ch3].some(a=>a!==entry&&a===next)||
      (profile==='ffa'&&channel!==2&&bytes[offset(next)]===0xe7))){
      boundaries.push(next);
    }else if(op!==0xff&&op!==0xe1)pending.push(next);
  }
  const blocks=[];
  for(const pc of [...rows.keys()].sort((a,b)=>a-b)){
    if(blocks.at(-1)?.end!==pc)blocks.push({base:pc});
    blocks.at(-1).end=pc+rows.get(pc).data.length;
  }
  for(const block of blocks){
    const {base,end}=block,raw=bytes.subarray(offset(base),offset(end));
    block.text=toSource(raw,channel,base,{driver:true,profile});
    const lines=new Map();
    const restored=assemble(block.text,channel,base,lines,{driver:true,profile});
    if(restored.length!==raw.length||raw.some((b,i)=>b!==restored[i]))throw Error('Byte mismatch');
    block.lines=lines;
  }
  return {channel,entry,blocks,boundaries,count:rows.size,size:used.size};
}
