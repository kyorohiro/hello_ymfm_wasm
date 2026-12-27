// SPDX-License-Identifier: BSD-3-Clause
import {layouts} from './effect_layouts.js';
import {decodeEffectStream} from '../sfx.js';

// Called only for revisions identified by the GBS worker. Preserve request
// numbers even for silent IDs, shared streams and the incomplete final ID.
export function importEffects(bytes,profile){
  const [,pulse,noise]=layouts[profile],count=(noise-pulse)/2;
  const offset=112-(bytes[6]|bytes[7]<<8);
  function channel(id,ch,table){
    const pos=offset+table+2*(id-1),base=bytes[pos]|bytes[pos+1]<<8;
    if(!base&&profile==='ffl3')return [];
    if(base<noise+2*count||base>=0x8000||base+offset>=bytes.length)
      throw Error('Invalid SFX pointer for ID '+id);
    const data=bytes.subarray(base+offset,0x8000+offset);
    const prefix='CH'+ch+' ';
    // II ends exactly after one pulse record. Keep the complete row for
    // inspection but never supply a speculative terminator for playback.
    if(profile==='ffl2'&&id===57&&ch===1&&data.length===6)
      return [row(data[0],data.subarray(1)),prefix+'INCOMPLETE'];
    const records=decodeEffectStream({base,bytes:data},profile,ch);
    function row(duration,values){
      return prefix+duration+' '+Array.from(values,v=>v.toString(16).toUpperCase().padStart(2,'0')).join(' ');
    }
    if(!records.length)return [prefix+'END'];
    const starts=new Map();
    for(const {repeat} of records)if(repeat)starts.set(repeat.index,repeat.count);
    const lines=[];
    for(const [i,r] of records.entries()){
      if(starts.has(i))lines.push(prefix+'LOOP '+(starts.get(i)===Infinity?'FOREVER':starts.get(i)));
      lines.push(row(r.duration,r.data));
      if(r.repeat)lines.push(prefix+'ENDLOOP');
    }
    return lines;
  }
  return Array.from({length:count},(_,i)=>{
    const id=i+1,lines=[...channel(id,1,pulse),...channel(id,4,noise)];
    return {path:'/sfx/'+String(id).padStart(3,'0')+'.sfx',data:lines.join('\n')+'\n'};
  });
}
