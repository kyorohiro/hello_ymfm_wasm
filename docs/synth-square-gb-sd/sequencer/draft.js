// SPDX-License-Identifier: BSD-3-Clause
import {controlOpcode} from '../sequence.js';
import {assemble} from '../sequence_text.js';
import {extractChannel} from './extract.js';

export function copySong({bytes,track,sequence}){
  const parts={};
  for(const ch of [1,2,3]){
    const {entry,blocks,boundaries}=extractChannel(bytes,track,sequence.profile,ch);
    if(blocks.length!==1||blocks[0].base!==entry)throw Error('Cannot edit disconnected blocks');
    parts[ch]={driverProfile:sequence.profile,base:entry,text:blocks[0].text,bounded:boundaries.length>0};
  }
  return parts;
}

export function compilePart({text,base,bounded,resolveTable,driverProfile},channel){
  const lines=new Map();
  const bytes=assemble(text,channel,base,lines,{driver:true,profile:driverProfile,resolveTable});
  if(base+bytes.length>0x8000)throw Error('Track exceeds address limit');
  let op,line;
  for(const [pc,n] of lines){
    const i=pc-base;
    op=controlOpcode(bytes[i],channel,driverProfile);line=n;
    if([0xe1,0xe2,0xe9,0xeb].includes(op)){
      const j=i+(op===0xeb?2:1);
      if(!lines.has(bytes[j]|bytes[j+1]<<8))throw Error('Line '+n+' · Target must be a command in this channel');
    }
    if(op===0xe6&&bytes[i+1]>3)throw Error('Line '+n+' · STEREO expects 0–3');
  }
  if(op!==0xff&&op!==0xe1&&!(bounded&&(op===0xe2||op===0xe9)))
    throw Error('Line '+line+' · End with END or JUMP');
  return {base,bytes,lines};
}
