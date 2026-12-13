// SPDX-License-Identifier: BSD-3-Clause
import {decodeOki6258,encodeOki6258} from '../js/okim6258synth.js';

// Relative gains measured with MXDRVg. See REFERENCES.md for fixture and scope.
const volumeSteps=[2,3,4,5,6,8,10,12,16,20,24,32,40,48,64,80];
const speed=[1/4,1/3,1/2,2/3,1];
const hz=15625;
const maxFrames=0x2000000;

// Render the parts routed to this output. Flush on an idle
// boundary so rests take no sample storage and paused audition selects the phrase.
export function mixPcm8(input,samples,lastTick,panMask=3) {
  const phrases=[],decoded=new Map();
  const lanes=Array.from({length:8},()=>({pcm:null,position:0,rate:4,volume:8,pan:3}));
  let decodedFrames=0;
  let timer=200,tick=0,phraseTick=0,phraseEnd=0,length=0,total=0;
  let buffer=new Float32Array(4096);
  function flush(){
    if (!length) return;
    if (phrases.length>=65536) throw Error('Too many PCM8 phrases.');
    const encoded=encodeOki6258({channels:[buffer.subarray(0,length)],sampleRate:hz},hz);
    phrases.push({tick:phraseTick,endTick:phraseEnd,bytes:encoded.bytes});
    total+=length;length=0;
  }
  function render(until) {
    const frames=(until-tick)*4*(256-timer);
    if (!frames) return;
    let count=0;
    for(const lane of lanes) if (lane.pcm && (lane.pan&panMask)) {
      count=Math.max(count,Math.min(frames,Math.ceil((lane.pcm.length-lane.position)/speed[lane.rate])));
    }
    if (count) {
      if (total+length+count>maxFrames) throw Error('PCM8 mix exceeds 16 MiB of ADPCM.');
      if (!length) phraseTick=tick;
      if (length+count>buffer.length) {
        const larger=new Float32Array(Math.min(maxFrames,Math.max(buffer.length*2,length+count)));
        larger.set(buffer);buffer=larger;
      }
      buffer.fill(0,length,length+count);
      for(const lane of lanes) if (lane.pcm && (lane.pan&panMask)) {
        const step=speed[lane.rate],gain=lane.pan?volumeSteps[lane.volume]/80:0;
        for(let i=0;i<count && lane.position<lane.pcm.length;i++,lane.position+=step)
          buffer[length+i]+=lane.pcm[Math.floor(lane.position)]*gain;
        if(lane.position>=lane.pcm.length) lane.pcm=null;
      }
      // A short sample can finish between MDX events, or between two ticks.
      phraseEnd=tick+count/(4*(256-timer));
      length+=count;
    }
    for(const lane of lanes) if(lane.pcm && !(lane.pan&panMask)) {
      lane.position+=frames*speed[lane.rate];
      if(lane.position>=lane.pcm.length) lane.pcm=null;
    }
    if (!lanes.some(l=>l.pcm && (l.pan&panMask))) flush();
    tick=until;
  }
  for(const e of input) {
    render(e.tick);
    if (e.channel===undefined) {
      if(e.register===-1) timer=e.value;
      continue;
    }
    const lane=lanes[e.channel];
    switch(e.register) {
      case 'sample':
        if (!decoded.has(e.value)) {
          const data=samples.get(e.value);
          decodedFrames+=2*data.length;
          if (decodedFrames>maxFrames) throw Error('PCM8 input samples exceed 16 MiB of ADPCM.');
          decoded.set(e.value,decodeOki6258(data));
        }
        lane.pcm=decoded.get(e.value);lane.position=0;break;
      case 'stop': lane.pcm=null;break;
      case 'volume':
        lane.volume=e.value;break;
      case 'rate': lane.rate=e.value;break;
      case 'pan': lane.pan=e.value;break;
    }
    if (!lanes.some(l=>l.pcm && (l.pan&panMask))) flush();
  }
  render(lastTick);flush();
  return phrases;
}
