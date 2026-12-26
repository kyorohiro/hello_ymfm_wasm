// SPDX-License-Identifier: BSD-3-Clause
import {compilePart,copySong} from './draft.js';

const signature='TETORICA Square GB SD 1';
export const maxBytes=1024*1024;
const normalize=text=>text.replace(/\r\n?/g,'\n');
function header({sequence,track,digest}){
  return [signature,'Driver '+sequence.profile,'Track '+track,'GBS '+digest];
}

export function compileSong(parts){
  const programs={};
  for(const ch of [1,2,3]){
    try{programs[ch]=compilePart(parts[ch],ch);}
    catch(error){throw Error('CH'+ch+' · '+error.message);}
  }
  if(parts.patches?.size)programs.patches=parts.patches;
  return programs;
}

const version2='TETORICA Square GB SD 2';
function validatePatch({bytes},pc,v){
  const load=bytes[6]|bytes[7]<<8;
  if(!Number.isInteger(pc)||pc<load||pc>=0x8000||112+pc-load>=bytes.length||
     !Number.isInteger(v)||v<0||v>255)throw Error('Invalid table byte');
}

export function encodeSequence(input,parts){
  const lines=header(input);
  if(parts.patches?.size){
    lines[0]=version2;
    const entries=[];
    for(const [pc,v] of [...parts.patches].sort(([a],[b])=>a-b)){
      validatePatch(input,pc,v);
      entries.push(pc.toString(16).padStart(4,'0')+'='+v.toString(16).padStart(2,'0'));
    }
    lines.push('Tables '+entries.join(' '));
  }
  for(const ch of [1,2,3])lines.push('[CH'+ch+']',normalize(parts[ch].text));
  const bytes=new TextEncoder().encode(lines.join('\n')+'\n');
  if(bytes.length>maxBytes)throw Error('Sequence exceeds 1 MiB');
  compileSong(parts);
  return bytes;
}

export function decodeSequence(input,bytes){
  if(bytes.length>maxBytes)throw Error('Sequence exceeds 1 MiB');
  const text=normalize(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  const [id,driver,track,gbs,...body]=text.replace(/\n$/,'').split('\n');
  const expected=header(input);
  if(id!==signature&&id!==version2)throw Error('Expected a Square GB SD .seq file');
  if(driver!==expected[1]||gbs!==expected[3])throw Error('Open the matching GBS first');
  if(!/^Track [1-9]\d{0,2}$/.test(track))throw Error('Invalid track number');
  if(track!==expected[2])throw Error('Select '+track+' before opening this sequence');
  // Addresses and allowed repeat exits always come from the verified GBS.
  const parts=copySong(input);
  if(id===version2){
    const [tag,...entries]=(body.shift()??'').split(' ');
    if(tag!=='Tables'||!entries.length)throw Error('Missing table edits');
    parts.patches=new Map();
    for(const token of entries){
      if(!/^[0-9a-f]{4}=[0-9a-f]{2}$/i.test(token))throw Error('Malformed table edit');
      const [pc,v]=token.split('=').map(x=>parseInt(x,16));
      validatePatch(input,pc,v);
      if(parts.patches.has(pc))throw Error('Duplicate table edit');
      parts.patches.set(pc,v);
    }
  }
  let ch=0;
  const sections=[[],[],[],[]];
  for(const line of body){
    if(/^\[CH\d+\]$/.test(line)){
      if(ch>=3||line!=='[CH'+(++ch)+']')throw Error('Expected CH1, CH2, CH3 in order');
    }else if(!ch)throw Error('Expected [CH1]');
    else sections[ch].push(line);
  }
  if(ch!==3)throw Error('Missing channel section');
  for(const n of [1,2,3])parts[n].text=sections[n].join('\n');
  compileSong(parts);
  return parts;
}
