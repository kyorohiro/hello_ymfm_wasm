// SPDX-License-Identifier: BSD-3-Clause
const clock=4000000;

export function encodeMdxTimeline(timeline) {
  const chunks=mdxCommandChunks(timeline);
  const parts=[];
  let size=0,part=chunks.next();
  while (!part.done) {
    parts.push(part.value);
    size+=part.value.length;
    part=chunks.next();
  }
  const bytes=new Uint8Array(size);
  let offset=0;
  for (const chunk of parts) {bytes.set(chunk,offset);offset+=chunk.length;}
  const view=new DataView(bytes.buffer);
  view.setUint32(4,size-4,true);
  view.setUint32(0x18,part.value,true);
  return bytes;
}

export function* mdxCommandChunks({events,lastTick,usedSlots,samplesBySlot,stereo,finishPcm},maxSamples=44100*3600) {
  const hasPcm=usedSlots.size>0;
  const headerSize=hasPcm?256:64;
  const output=[],blocks=[],blockIds=new Map();
  const le32=n=>[n&255,n>>>8&255,n>>>16&255,n>>>24];
  let blockSize=0;
  for (const slot of usedSlots) {
    const data=samplesBySlot.get(slot);
    blockIds.set(slot,blockIds.size);
    blocks.push([0x67,0x66,4,...le32(data.length)],data);
    blockSize+=7+data.length;
    if (blockSize>16*1024*1024) throw Error('PDX samples exceed the playback size limit.');
  }
  const sides=stereo?[0,1]:[0];
  if (hasPcm) for(const side of sides) {
    output.push(0x90,side,0x17|(side<<7),0,1,0x91,side,4,1,0);
    if(stereo) output.push(0xb7,2|(side<<7),side+1);
  }
  let timer=200,tick=0,exact=0,samples=0;
  let byteRate=0,releaseLfo=Infinity;
  const ends=sides.map(()=>Infinity);
  const stopPcm=(side=0)=>{
    output.push(0x94,side,0xb7,side<<7,1);
    ends[side]=Infinity;
  };
  function rate(mode) {
    const hz=mode<2?4000000:8000000;
    const divider=[0,1,0,1,2][mode];
    const nextRate=hz/[1024,768,512][divider]/2;
    for(const side of sides) {
      if (ends[side]!==Infinity) ends[side]=samples+Math.ceil((ends[side]-samples)*byteRate/nextRate);
      le32(hz).forEach((v,i)=>output.push(0xb7,(8+i)|(side<<7),v));
      output.push(0xb7,12|(side<<7),divider,0x92,side,...le32(Math.round(nextRate)));
    }
    byteRate=nextRate;
  }
  if (hasPcm) rate(4);
  const result=new Uint8Array(headerSize+blockSize+output.length),view=new DataView(result.buffer);
  let at=headerSize;
  for (const block of blocks) {result.set(block,at);at+=block.length;}
  result.set(output,at);
  if (hasPcm) {view.setUint32(0x90,8000000|(stereo?0x40000000:0),true);result[0x94]=6;}
  result.set([86,103,109,32]);
  for (const [offset,value] of [[4,result.length-4],[8,hasPcm?0x171:0x150],[0x30,clock],[0x34,headerSize-0x34]])
    view.setUint32(offset,value,true);
  yield result;
  output.length=0;

  function waitUntil(frame) {
    let wait=frame-samples;
    while (wait>0) {
      const count=Math.min(65535,wait);
      output.push(0x61,count&255,count>>8);
      wait-=count;samples+=count;
    }
  }
  function advance(next) {
    exact+=(next-tick)*(256-timer)*1024*44100/clock;
    if (exact>maxSamples) throw Error('MDX exceeds the playback duration limit.');
    const frame=Math.round(exact);
    // ymfm clocks the shared LFO while rendering. Give its reset pulse one
    // VGM sample inside the existing wait so the MDX tick grid stays intact.
    let due;
    while ((due=Math.min(releaseLfo,...ends))<=frame) {
      waitUntil(due);
      if(releaseLfo===due) {output.push(0x54,1,0);releaseLfo=Infinity;}
      for(const side of sides) if(ends[side]===due) stopPcm(side);
    }
    waitUntil(frame);
    tick=next;
  }
  for (const e of events) {
    if (output.length>=512) {
      yield Uint8Array.from(output);
      output.length=0;
    }
    advance(e.tick);
    if (e.register===-1) timer=e.value;
    else if (e.register==='lfoReset') {
      output.push(0x54,1,2);
      releaseLfo=samples+1;
    }
    else if (e.register==='sample') {
      const side=e.side??0;
      stopPcm(side);
      output.push(0xb7,side<<7,2,0x95,side,blockIds.get(e.value)&255,blockIds.get(e.value)>>8,0);
      ends[side]=samples+Math.ceil(samplesBySlot.get(e.value).length*44100/byteRate);
    }
    else if (e.register==='stop') {if(ends[0]!==Infinity) stopPcm();}
    else if (e.register==='rate') {if(hasPcm) rate(e.value);}
    else if (e.register==='pan') {if(hasPcm) output.push(0xb7,2,[3,1,2,0][e.value]);}
    else if (typeof e.register==='number') {
      if (e.register===1) releaseLfo=Infinity;
      output.push(0x54,e.register,e.value);
    }
  }
  advance(lastTick);
  if(finishPcm && ends[0]!==Infinity) {
    // The sequencer has ended, but the single ADPCM transfer runs to completion.
    if(ends[0]>maxSamples) throw Error('MDX exceeds the playback duration limit.');
    waitUntil(ends[0]);
    stopPcm();
  }
  output.push(0x66);
  yield Uint8Array.from(output);
  return samples;
}
