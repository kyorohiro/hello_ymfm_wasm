// SPDX-License-Identifier: BSD-3-Clause
const clock=4000000;

// One Timer B count lasts 1024 clocks at 4 MHz.
export function timerCountsToSamples(counts) {
  return counts*(1024*44100/clock);
}

export function timelineTimerCounts({events,lastTick}) {
  let counts=0,tick=0,timer=200;
  for (const event of events) {
    if (event.register!==-1) continue;
    counts+=(event.tick-tick)*(256-timer);
    tick=event.tick;
    timer=event.value;
  }
  return counts+(lastTick-tick)*(256-timer);
}

export function* repeatedEvents({timeline,start,period,extra,parts}) {
  if (parts) {
    // Stable merge: the lower-numbered track writes first on the same tick.
    const readers=parts.map(part=>repeatedEvents(part));
    const heads=readers.map(reader=>reader.next().value);
    for (;;) {
      let next=-1;
      for (let ch=0;ch<heads.length;ch++) {
        if (heads[ch] && (next<0 || heads[ch].tick<heads[next].tick)) next=ch;
      }
      if (next<0) return;
      yield heads[next];
      heads[next]=readers[next].next().value;
    }
  }
  const events=timeline.events;
  if (extra===0) {yield* events;return;}
  let first=0;
  while (first<events.length && events[first].tick<start) first++;
  let end=first;
  while (end<events.length && events[end].tick<start+period) end++;
  for (let i=0;i<end;i++) yield events[i];
  for (let pass=1;pass<=extra;pass++) {
    for (let i=first;i<end;i++) yield {...events[i],tick:events[i].tick+pass*period};
  }
  for (let i=end;i<events.length;i++) yield {...events[i],tick:events[i].tick+extra*period};
}

export function encodeMdxTimeline(timeline,maxSamples,maxBytes=Infinity) {
  const chunks=mdxCommandChunks(timeline,maxSamples);
  const parts=[];
  let size=0,part=chunks.next();
  while (!part.done) {
    parts.push(part.value);
    size+=part.value.length;
    if(size>maxBytes)throw Error('Expanded MDX exceeds the analysis byte limit ('+maxBytes+' bytes).');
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

const pcmClock=mode=>mode<2?4000000:8000000;
const pcmDivider=[0,1,0,1,2];
const pcmByteRate=mode=>pcmClock(mode)/[1024,768,512][pcmDivider[mode]]/2;
const sampleEnd=(frame,length,rate)=>frame+Math.ceil(length*44100/rate);
const retimedEnd=(frame,end,oldRate,newRate)=>frame+Math.ceil((end-frame)*oldRate/newRate);

// The final transfer on either output may outlive the last rounded tick.
export function fadePlaybackFrames(plan,sequenceFrames) {
  const {timeline}=plan;
  if (!timeline.usedSlots.size || !(timeline.finishPcm || (timeline.fadeEnded && timeline.mixParts)))
    return sequenceFrames;
  const events=timeline.events.filter(e=>[-1,'rate','stop','sample'].includes(e.register));
  let tick=0,counts=0,timer=200,rate=pcmByteRate(4);
  const ends=timeline.stereo?[0,0]:[0];
  for (const e of repeatedEvents({...plan,timeline:{events}})) {
    counts+=(e.tick-tick)*(256-timer);
    tick=e.tick;
    const frame=Math.round(timerCountsToSamples(counts)),side=e.side??0;
    if (e.register===-1) timer=e.value;
    else if (e.register==='rate') {
      const next=pcmByteRate(e.value);
      for (let i=0;i<ends.length;i++)
        if (ends[i]>frame) ends[i]=retimedEnd(frame,ends[i],rate,next);
      rate=next;
    } else if (e.register==='sample') ends[side]=sampleEnd(frame,timeline.samplesBySlot.get(e.value).length,rate);
    else ends[side]=0;
  }
  return Math.max(sequenceFrames,...ends);
}

export function* mdxCommandChunks({events,lastTick,usedSlots,samplesBySlot,stereo,mixParts,finishPcm,fadeEnded},maxSamples=44100*3600) {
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
  let timer=200,tick=0,timerCounts=0,samples=0;
  let byteRate=0,releaseLfo=Infinity;
  const ends=sides.map(()=>Infinity);
  // A mixed phrase is clocked at 15625 nibbles/s. VGM stream rates are
  // integer bytes/s; rounding up throughout a long phrase overflows the FIFO.
  const rateChange=sides.map(()=>Infinity),roundUp=sides.map(()=>true);
  function setMixRate(side,up) {
    roundUp[side]=up;
    output.push(0x92,side,...le32(up?7813:7812));
  }
  const stopPcm=(side=0)=>{
    output.push(0x94,side,0xb7,side<<7,1);
    ends[side]=Infinity;rateChange[side]=Infinity;
  };
  function rate(mode) {
    const hz=pcmClock(mode);
    const divider=pcmDivider[mode];
    const nextRate=pcmByteRate(mode);
    for(const side of sides) {
      if (ends[side]!==Infinity) ends[side]=retimedEnd(samples,ends[side],byteRate,nextRate);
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
    timerCounts+=(next-tick)*(256-timer);
    const exact=timerCountsToSamples(timerCounts);
    if (exact>maxSamples) throw Error('MDX exceeds the playback duration limit.');
    const frame=Math.round(exact);
    // ymfm clocks the shared LFO while rendering. Give its reset pulse one
    // VGM sample inside the existing wait so the MDX tick grid stays intact.
    let due;
    while ((due=Math.min(releaseLfo,...ends,...rateChange))<=frame) {
      waitUntil(due);
      if(releaseLfo===due) {output.push(0x54,1,0);releaseLfo=Infinity;}
      for(const side of sides) {
        if(ends[side]===due) stopPcm(side);
        else if(rateChange[side]===due) {
          setMixRate(side,!roundUp[side]);
          rateChange[side]+=44100;
        }
      }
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
      if(mixParts) {
        if(!roundUp[side]) setMixRate(side,true);
        rateChange[side]=samples+44100;
      }
      output.push(0xb7,side<<7,2,0x95,side,blockIds.get(e.value)&255,blockIds.get(e.value)>>8,0);
      ends[side]=sampleEnd(samples,samplesBySlot.get(e.value).length,byteRate);
    }
    else if (e.register==='stop') {if(ends[0]!==Infinity) stopPcm();}
    else if (e.register==='rate') {if(hasPcm) rate(e.value);}
    else if (e.register==='pan') {if(hasPcm) output.push(0xb7,2,[3,1,2,0][e.value]);}
    else if (e.register==='voiceOperators') {
      for (const group of [0,2,3,4,5]) for (let slot=0;slot<4;slot++)
        output.push(0x54,0x40+32*group+8*slot+e.value,e.patch[3+group*4+slot]);
    }
    else if (e.levelSequence) {
      for (const word of e.levelSequence) for (let slot=0;slot<4;slot++)
        output.push(0x54,e.register+8*slot,(word>>>(slot*8))&127);
    }
    else if (e.operatorLevels) {
      e.operatorLevels.forEach((level,slot)=>output.push(0x54,e.register+8*slot,level));
    }
    else if (typeof e.register==='number') {
      if (e.register===1) releaseLfo=Infinity;
      output.push(0x54,e.register,e.value);
      if (e.keyFraction!==undefined) output.push(0x54,e.register+8,e.keyFraction);
    }
  }
  advance(lastTick);
  // The mixed phrases already end at the fade cutoff. Their final ADPCM
  // byte can finish just after that tick rounds to a VGM output frame.
  if (fadeEnded && mixParts) {
    for (const side of sides.slice().sort((a,b)=>ends[a]-ends[b])) {
      if (ends[side]===Infinity) continue;
      if (ends[side]>maxSamples) throw Error('MDX exceeds the playback duration limit.');
      waitUntil(ends[side]);
      stopPcm(side);
    }
  }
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
