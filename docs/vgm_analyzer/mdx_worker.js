// SPDX-License-Identifier: BSD-3-Clause
import {prepareMdxPlayback} from '../synth-x-fm2151/mdx-playback.js';
import {encodeMdxTimeline,repeatedEvents} from '../synth-x-fm2151/mdx-encoder.js';

self.onmessage=async ({data})=>{
  try {
    const song=await prepareMdxPlayback(data.bytes,data.bank);
    const plan=song.repeat;
    const bytes=plan?encodeMdxTimeline({...plan.timeline,events:repeatedEvents(plan),
      lastTick:plan.timeline.lastTick+plan.extra*plan.period},plan.frames+1,64*1024*1024):song.bytes;
    const titleEnd=data.bytes.findIndex((b,i)=>b===13 && data.bytes[i+1]===10 && data.bytes[i+2]===26);
    const sourceHeader={format:'MDX',title:new TextDecoder('shift_jis').decode(data.bytes.subarray(0,titleEnd)),pdx:data.bankName};
    if(data.bankName)sourceHeader.adpcm='MSM6258 output after PCM8 mixing when used';
    self.postMessage({buffer:bytes.buffer,sourceHeader},[bytes.buffer]);
  } catch(error){self.postMessage({error:error.message});}
};
