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
  return programs;
}

export function encodeSequence(input,parts){
  const lines=header(input);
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
  if(id!==signature)throw Error('Expected a Square GB SD v1 .seq file');
  if(driver!==expected[1]||gbs!==expected[3])throw Error('Open the matching GBS first');
  if(!/^Track [1-9]\d{0,2}$/.test(track))throw Error('Invalid track number');
  if(track!==expected[2])throw Error('Select '+track+' before opening this sequence');
  // Addresses and allowed repeat exits always come from the verified GBS.
  const parts=copySong(input);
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
