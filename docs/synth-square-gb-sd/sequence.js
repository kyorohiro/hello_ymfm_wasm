// SPDX-License-Identifier: BSD-3-Clause
import {lengthUnits} from './timing.js';
// Static evidence only. No inferred execution or bank translation.
export function songEntry(bytes,offset=0){
  if(!Number.isInteger(offset)||offset<0||offset+6>bytes.length)throw Error('Need a six-byte entry');
  const v=new DataView(bytes.buffer,bytes.byteOffset+offset,6);
  return {ch1:v.getUint16(2,true),ch2:v.getUint16(0,true),ch3:v.getUint16(4,true)};
}
const controls=new Map([
  [0xe1,['JUMP',2]],[0xe2,['REPEAT',2]],[0xe3,['COUNTER',1]],
  [0xe9,['REPEAT 2',2]],[0xea,['COUNTER 2',1]],
  [0xe4,['VIBRATO',2]],[0xe5,['DUTY',1]],[0xe6,['STEREO',1]],
  [0xe7,['TEMPO',1]],[0xe8,['WAVE',2]],[0xeb,['JUMPIF',3]],[0xff,['END',0]]
]);
// Preserve raw bytes for source round trips. Only normalize verified channel pairs.
export function controlOpcode(op,ch,profile){
  if((profile!=='ffa'&&profile!=='ffl2')||op<0xf0||op>0xfb)return op;
  if((op===0xf5&&ch===3)||(op===0xf7&&ch!==2)||(op===0xf8&&ch!==3))return op;
  return op-16;
}
function decode(op,ch,profile){
  if(profile==='ffa'&&ch===2&&(op===0xec||op===0xfc))
    return [op===0xec?'CONTROL_EC':'CONTROL_FC',1];
  if(op<0xd0){
    const key=op&15;
    return [`${key===15?'REST':key===14?'W ?':'NOTE +'+key} · length code ${op>>4}${ch===2&&key===0?' · '+lengthUnits(op>>4)+' units':''}`,0];
  }
  if(op<0xd8)return ['OCTAVE '+(op&7),0];
  if(op<0xe0)return ['SHIFT '+(op<0xdc?'+':'-')+((op&3)+1),0];
  if(op===0xe0)return ['VOLUME',ch===3?1:2];
  return controls.get(op)??['UNKNOWN',0];
}
export function disassemble(bytes,ch,profile='unknown',limit=Infinity){
  if(!['unknown','ffa','ffl2'].includes(profile))throw Error('Unsupported GBS profile');
  if(![1,2,3].includes(ch))throw Error('Select CH1–3');
  const rows=[];
  for(let pc=0;pc<bytes.length&&rows.length<limit;){
    const op=controlOpcode(bytes[pc],ch,profile);
    if(op===0xe7&&ch!==2){
      const name={ffa:'SELF LOOP at $4361 · decoding stopped',
        ffl2:'IGNORED · next byte starts a command',
        unknown:'E7 depends on GBS profile · decoding stopped'}[profile];
      rows.push({pc,data:bytes.slice(pc,pc+1),name,args:[]});
      if(profile!=='ffl2')break;
      pc++;
      continue;
    }
    const [name,n]=decode(op,ch,profile);
    if(pc+n>=bytes.length)throw Error('Truncated operand at +'+pc);
    const data=bytes.slice(pc,pc+n+1);
    const args=n===3?[data[1],data[2]|data[3]<<8]:n===2?[data[1]|data[2]<<8]:n?[data[1]]:[];
    rows.push({pc,data,name,args});
    if(op===0xe1||op===0xff||name==='UNKNOWN')break;
    pc+=n+1;
  }
  return rows;
}
