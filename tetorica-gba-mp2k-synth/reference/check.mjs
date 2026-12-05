// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {captureTrace} from './trace.mjs';
import {createSampleVoice, createLoopVoice, keyFrequency} from '../pcm-voice.mjs';
import {wave, loopWave, loopStart, pitchKeys, envelopeWaits, envelopeBytes} from './stimulus.mjs';
import {mixPcm8} from '../pcm-mixer.mjs';

import {pcmVoiceVolumes, pcmEnvelopeGains} from '../pcm-gain.mjs';
import {resolveSplit} from '../pcm-files.mjs';
import {Mp2kInstrument,frameLength} from '../instrument.mjs';
import {PcmReverb} from '../pcm-reverb.mjs';
import {allocationCases, allocationEvents} from './allocation.mjs';
import {choosePcmSlot} from '../pcm-allocation.mjs';
import {PcmChannel} from '../pcm-channel.mjs';
import {PcmEnvelope} from '../pcm-envelope.mjs';

const archive = process.argv[2];
if (!archive) throw Error('Pass the local Klonoa GSF ZIP path');
function capture(voices,mode,blocks=12,expectedSamples) {
  const fifo=captureTrace(archive,'01b Title.minigsf',voices,mode,blocks);
  for (const bytes of [fifo.A,fifo.B]) assert.equal(bytes.length,expectedSamples ?? (mode.startsWith('f352-') ? 10240 : blocks === 60 ? 34080 : 6528));
  return fifo;
}

const centerVolumes = pcmVoiceVolumes(127,64);
const centerGains = pcmEnvelopeGains(centerVolumes,255,15);
for (const [length,divider,start] of [[96,2926,208],[132,2128,292],[264,1064,552],[304,924,640],[352,798,736],
    [448,627,928],[528,532,1088],[608,462,1248],[672,418,1376],[704,399,1440]]) {
  for (const mode of ['high','off-decay','reverb']) {
    const fifo=captureTrace(archive,'01b Title.minigsf',1,'f'+length+'-'+mode,12);
    assert.ok(fifo.A.length>start+20*length);
    const mostFrequent=[...fifo.readIntervals.entries()].sort((a,b)=>b[1]-a[1])[0];
    assert.equal(mostFrequent[0],divider);
    const chip=new Mp2kInstrument();
    chip.setFrameLength(length);
    chip.reverbDepth=mode==='reverb' ? 64 : 0;
    const samples=mode==='high' ? Int8Array.from([...loopWave,99]) : new Int8Array(257);
    if (mode==='off-decay') samples.fill(127);
    if (mode==='reverb') samples[0]=127;
    chip.sample={samples,rate:mode==='high' ? 13379 : Math.round(16777216/divider),rootKey:60,loop:mode!=='reverb',
      loopStart:mode==='high' ? loopStart : 0,adsr:mode==='off-decay' ? {attack:64,decay:192,sustain:80,release:128}
        : {attack:255,decay:255,sustain:255,release:128}};
    chip.noteOn(1,0,mode==='high' ? 67 : 60,8,127);
    const a=new Int8Array(fifo.A.length),b=new Int8Array(a.length);
    const split=start+6*length;
    chip.render(a.subarray(start,split),b.subarray(start,split));
    if (mode==='off-decay') chip.noteOff(1);
    chip.render(a.subarray(split),b.subarray(split));
    assert.deepEqual(a,Int8Array.from(fifo.A,e=>e.value));
    assert.deepEqual(b,Int8Array.from(fifo.B,e=>e.value));
    console.log(length+' samples/update: '+mode+' matches both FIFOs.');
  }
}
// The final interpolation neighbour (99) differs from the loop start (53).
for (const [mode,key] of pitchKeys) {
  const fifo = capture(1,'f176-'+mode,12,5120);
  const chip = new Mp2kInstrument();
  chip.setFrameLength(176);
  chip.reverbDepth = 0;
  chip.sample = {samples:Int8Array.from([...loopWave,99]),rate:13379,rootKey:60,
    loop:true,loopStart,adsr:{attack:255,decay:255,sustain:255,release:128}};
  chip.noteOn(1,0,key,8,127);
  const a = new Int8Array(fifo.A.length), b = new Int8Array(fifo.B.length);
  chip.render(a.subarray(384),b.subarray(384));
  assert.deepEqual(a,Int8Array.from(fifo.A,e=>e.value),'176 FIFO A, key '+key);
  assert.deepEqual(b,Int8Array.from(fifo.B,e=>e.value),'176 FIFO B, key '+key);
  console.log('176 samples/update: key '+key+' matches both FIFOs, including loop boundaries.');
}
// Isolate the shared reverb by feeding its independently captured dry output
// through the two delays measured at 176 samples per update.
{
  const dry = capture(1,'f176-impulse',60,26768);
  const wet = capture(1,'f176-reverb',60,26768);
  const [divider] = [...wet.readIntervals].sort((a,b)=>b[1]-a[1])[0];
  assert.equal(divider,1596);
  const right = Int8Array.from(dry.A,e=>e.value);
  const left = Int8Array.from(dry.B,e=>e.value);
  for (const [input,output,amplitude] of [[right,wet.A,62],[left,wet.B,61]]) {
    const direct = input.findIndex(v=>v!==0);
    assert.equal(direct,384);
    assert.equal(input[direct],amplitude);
    assert.equal(input.filter(v=>v!==0).length,1);
    const arrivals = [];
    for (let i=direct+1; arrivals.length<2 && i<output.length; i++) {
      if (output[i].value) arrivals.push([i-direct,output[i].value]);
    }
    assert.deepEqual(arrivals,[[1408,15],[1584,15]]);
  }
  new PcmReverb(64,1408,1584).process(right,left);
  assert.deepEqual(right,Int8Array.from(wet.A,e=>e.value));
  assert.deepEqual(left,Int8Array.from(wet.B,e=>e.value));
  console.log('176 samples/update: both reverb taps and all 53536 wet FIFO bytes match.');
}
// Fixed one-shot with BENDR 12 and opposite bends while the note is held.
for (const [length,start,total] of [[176,384,5120],[224,480,6528],[352,736,10240]]) {
  const prefix = length === 224 ? '' : 'f'+length+'-';
  for (const key of [48,60,72]) {
    const fifo=capture(1,prefix+'fixed-hit-'+key,12,total);
    const chip=new Mp2kInstrument();
    chip.setFrameLength(length);
    chip.reverbDepth=0;
    const samples=Int8Array.from({length:2049},(_,i)=>wave[i%256]);
    chip.sample={samples,rate:13379,rootKey:60,playbackRate:'fixed',loop:false,
      adsr:{attack:255,decay:255,sustain:255,release:128}};
    chip.trackControls[0].bendRange=12;
    chip.noteOn(1,0,key,8,127);
    const a=new Int8Array(fifo.A.length),b=new Int8Array(a.length);
    let pos=start;
    for (const bend of [63,-64]) {
      const end=pos+2*length;
      chip.render(a.subarray(pos,end),b.subarray(pos,end));
      chip.trackControls[0].bend=bend;
      pos=end;
    }
    chip.render(a.subarray(pos),b.subarray(pos));
    assert.deepEqual(a,Int8Array.from(fifo.A,e=>e.value));
    assert.deepEqual(b,Int8Array.from(fifo.B,e=>e.value));
    for (const [output,gain] of [[a,centerGains.right],[b,centerGains.left]]) {
      for (let i=0;i<2048;i++) assert.equal(output[start+i],samples[i]*gain >> 8);
      assert.ok(output.subarray(start+2048).every(x=>x===0));
    }
  }
}
console.log('Fixed-rate one-shot: three keys and three mixer rates match both FIFOs through bend and sample end.');

// Fixed reader: two intro bytes, then five repeating bytes, including after key-off.
for (const [length,start,total] of [[176,384,5120],[224,480,6528],[352,736,10240]]) {
  const prefix = length === 224 ? '' : 'f'+length+'-';
  const fifo = capture(1,prefix+'fixed-loop-release',12,total);
  const chip = new Mp2kInstrument();
  chip.setFrameLength(length);
  chip.reverbDepth = 0;
  chip.sample = {samples:Int8Array.from([...loopWave,99]),rate:13379,rootKey:60,playbackRate:'fixed',
    loop:true,loopStart,adsr:{attack:255,decay:255,sustain:255,release:128}};
  chip.noteOn(1,0,60,8,127);
  const a = new Int8Array(total), b = new Int8Array(total);
  const off = start+3*length;
  chip.render(a.subarray(start,off),b.subarray(start,off));
  chip.noteOff(1);
  chip.render(a.subarray(off),b.subarray(off));
  assert.deepEqual(a,Int8Array.from(fifo.A,e=>e.value));
  assert.deepEqual(b,Int8Array.from(fifo.B,e=>e.value));
  const releaseLevels = [127,63,31,15,7,3,1];
  assert.deepEqual(fifo.state.filter(e=>e.status & 64).map(e=>e.level),releaseLevels);
  assert.equal(fifo.state.at(-1).status,0);
  for (let i=start;i<total;i++) {
    const n = i-start;
    const index = n<loopStart ? n : loopStart+(n-loopStart)%(loopWave.length-loopStart);
    const level = i<off ? 255 : releaseLevels[Math.floor((i-off)/length)] ?? 0;
    const gain = pcmEnvelopeGains(centerVolumes,level,15);
    assert.equal(a[i],loopWave[index]*gain.right >> 8);
    assert.equal(b[i],loopWave[index]*gain.left >> 8);
  }
  console.log(length+' samples/update: fixed loop and release match both FIFOs.');
}

for (const voices of [1,2,3]) {
  const fifo = capture(voices,'fixed');
  const samples = Array(voices);
  const gains = {A:Array(voices).fill(centerGains.right), B:Array(voices).fill(centerGains.left)};
  for (const side of ['A','B']) {
    fifo[side].forEach(({clock,value},index) => {
      samples.fill(index < 480 ? 0 : wave[(index-480)%wave.length]);
      const predicted = mixPcm8(samples,gains[side]);
      assert.equal(predicted,value,`${voices} voices: FIFO ${side} byte ${index}, tick ${clock}, predicted ${predicted}, observed ${value}`);
    });
  }
  console.log(`${voices} voice(s): all 13056 FIFO writes match.`);
}

// Regression witnesses from the reference. These do not implement the effects.
for (const mode of ['attack','half','impulse','reverb']) {
  const fifo = capture(1,mode);
  for (const side of ['A','B']) {
    const values = fifo[side].map(event => event.value);
    const isA = side === 'A';
    if (mode === 'attack') {
      const levels = isA ? [7,15,23,31,38,46,54,62] : [7,15,22,30,38,46,53,61];
      values.forEach((value,i) => assert.equal(value,i<480 ? 0 : levels[Math.min(7,Math.floor((i-480)/224))]));
    } else if (mode === 'half') {
      const cycle = isA ? [-40,-1,38,0] : [-39,-1,37,0];
      assert.deepEqual(values.slice(480,496),Array(4).fill(cycle).flat());
    } else {
      const expected = Array(values.length).fill(0);
      expected[480] = isA ? 62 : 61;
      if (mode === 'reverb') {
        for (const [i,level] of [[1824,15],[2048,15],[3168,3],[3392,7],[3616,3],[4736,2],[4960,2],[6304,1]]) expected[i] = level;
      }
      assert.deepEqual(values,expected);
    }
  }
  console.log(mode+' reference observation reproduced.');
}

for (const length of [7,250]) {
  const fifo = capture(1,length === 7 ? 'oneshot-short' : 'oneshot-long');
  const bytes = Int8Array.from({length:length+1}, (_,i) => i === length ? 99 : loopWave[i % loopWave.length]);
  const next = createSampleVoice(bytes,null,keyFrequency(13379*1024,53,60),627);
  for (let i=0;i<fifo.A.length;i++) {
    const sample = i < 480 ? 0 : next();
    assert.equal((sample*centerGains.right)>>8,fifo.A[i].value,'one-shot A byte '+i);
    assert.equal((sample*centerGains.left)>>8,fifo.B[i].value,'one-shot B byte '+i);
  }
  assert.deepEqual(fifo.state.map(e=>e.status),length === 7 ? [0,0] : [0,2,0]);
  assert.ok(next.finished);
}

// Compare the whole capture including initial silence, the attack and wraps.
for (const [mode,key] of pitchKeys) {
  const fifo = capture(1,mode);
  const frequency = keyFrequency(13379*1024,key,60);
  const next = createLoopVoice(Int8Array.from([...loopWave,99]),loopStart,frequency,627);
  for (let index = 0; index < fifo.A.length; index++) {
    const sample = index < 480 ? 0 : next();
    for (const [side,gain] of [['A',centerGains.right],['B',centerGains.left]]) {
      const event = fifo[side][index];
      assert.equal(mixPcm8([sample],[gain]),event.value,
        `Key ${key}, FIFO ${side} byte ${index}, tick ${event.clock}`);
    }
  }
  console.log(`Key ${key} (${frequency} Hz): all 13056 FIFO writes match.`);
}

for (const [key,secondKey,offKey] of [[60,60],[62,60],[62,67],[62,60,62],[62,60,60]]) {
  const mode = 'kit-'+key+'-'+secondKey+(offKey===undefined ? '' : '-off-'+offKey);
  const fifo=capture(1,mode);
  const sample={samples:Int8Array.from([...loopWave,99]),rate:13379,rootKey:60,loop:true,loopStart,
    adsr:{attack:255,decay:255,sustain:255,release:128}};
  const chip=new Mp2kInstrument();
  chip.reverbDepth=0;
  chip.trackSamples[0]={keys:{60:{sample,playKey:60},62:{sample,playKey:secondKey}}};
  chip.noteOn(1,0,key,8,127);
  const a=new Int8Array(fifo.A.length), b=new Int8Array(a.length);
  let pos = 480;
  if (offKey!==undefined) {
    const releaseFrame = offKey===key ? 3 : 12;
    const startClock = fifo.state.find(e=>e.status!==0).clock;
    const clockAt = frame=>startClock+280896*frame;
    assert.equal(fifo.state.find(e=>e.status & 64).clock,clockAt(releaseFrame));
    assert.equal(fifo.state.at(-1).status,0);
    assert.equal(fifo.state.at(-1).clock,clockAt(releaseFrame+7));
    // The instrument accepts note IDs. The browser resolves IDs by input key.
    for (const [frame,releasedKey] of [[3,offKey],[12,key]]) {
      const end = 480+224*frame;
      chip.render(a.subarray(pos,end),b.subarray(pos,end));
      if (releasedKey===key) chip.noteOff(1);
      pos = end;
    }
  }
  chip.render(a.subarray(pos),b.subarray(pos));
  assert.deepEqual(a,Int8Array.from(fifo.A,e=>e.value),mode+' FIFO A');
  assert.deepEqual(b,Int8Array.from(fifo.B,e=>e.value),mode+' FIFO B');
}
console.log('Drum input/play keys and both key-off comparisons match both FIFOs.');

// Two tied D4s in one track, both playing C4. Velocity identifies each in the mix.
{
  const fifo=capture(1,'kit-62-60-repeat');
  const chip=new Mp2kInstrument();
  chip.reverbDepth=0;
  const sample={samples:Int8Array.from([...loopWave,99]),rate:13379,rootKey:60,loop:true,loopStart,
    adsr:{attack:255,decay:255,sustain:255,release:128}};
  chip.trackSamples[0]={keys:{62:{sample,playKey:60}}};
  const a=new Int8Array(fifo.A.length), b=new Int8Array(fifo.B.length);
  let pos=480;
  function until(end) {
    chip.render(a.subarray(pos,end),b.subarray(pos,end));
    pos=end;
  }
  chip.noteOn(1,0,62,0,48);
  until(480+3*224);
  chip.noteOn(2,0,62,0,112);
  until(480+7*224);
  chip.releaseNotes(0,0,62);
  until(480+10*224);
  chip.releaseNotes(0,0,62);
  until(a.length);
  assert.deepEqual(fifo.slotEvents.filter(row=>row[2]===81 && row[5]===127).map(row=>row[1]),[1,0]);
  assert.deepEqual(a,Int8Array.from(fifo.A,e=>e.value));
  assert.deepEqual(b,Int8Array.from(fifo.B,e=>e.value));
  console.log('Repeated D4: newest then oldest release; all 13056 FIFO bytes match.');
}

for (const key of [58,59,60,61]) {
  const fifo=capture(1,'split-'+key);
  const chip=new Mp2kInstrument();
  const ranges=[{low:0,high:59,preset:'lower'},{low:60,high:127,preset:'upper'}];
  chip.trackSamples[0]=resolveSplit({version:1,ranges},path=>({
    samples:Int8Array.from([...loopWave,99],v=>path==='lower' ? v : -v),
    rate:13379,rootKey:60,loop:true,loopStart,drumPan:127,
    adsr:{attack:255,decay:255,sustain:255,release:128}
  }));
  chip.reverbDepth=0;
  chip.noteOn(1,0,key,8,127);
  const a=new Int8Array(fifo.A.length),b=new Int8Array(a.length);
  chip.render(a.subarray(480),b.subarray(480));
  assert.deepEqual(a,Int8Array.from(fifo.A,e=>e.value));
  assert.deepEqual(b,Int8Array.from(fifo.B,e=>e.value));
}
console.log('Four split boundary notes match both FIFOs.');

// Sweep held keys and live bends through the same instrument used by the worklet.
for (const [length,start,total] of [[176,384,5120],[224,480,6528],[352,736,10240]]) {
  const prefix = length===224 ? '' : 'f'+length+'-';
  for (const [key,mode] of [[36,'held'],[84,'held'],[36,'bend'],[84,'bend'],[60,'bend'],
      [60,'range-up'],[60,'range-down'],[60,'range-wide']]) {
    const name = prefix+(key===60 ? mode : 'key-'+key+'-'+mode);
    const fifo = capture(1,name,12,total);
    const chip = new Mp2kInstrument();
    chip.setFrameLength(length);
    chip.reverbDepth = 0;
    chip.sample = {samples:Int8Array.from([...loopWave,99]),rate:13379,rootKey:60,loop:true,loopStart,
      adsr:{attack:255,decay:255,sustain:255,release:128}};
    chip.noteOn(1,0,key,8,127);
    const a = new Int8Array(total), b = new Int8Array(total);
    let pos = start;
    const bends = mode==='bend' ? [0,32,-17,63,-64,0] :
      mode==='held' ? [0] : Array(6).fill(mode==='range-wide' ? 1 : mode==='range-up' ? 32 : -32);
    const widths = [2,12,0,1,mode==='range-wide' ? 127 : 24,2];
    for (const [i,bend] of bends.entries()) {
      chip.trackControls[0].bend=bend;
      chip.trackControls[0].bendRange=mode.startsWith('range-') ? widths[i] : 2;
      const end = pos+2*length;
      chip.render(a.subarray(pos,end),b.subarray(pos,end));
      pos=end;
    }
    chip.render(a.subarray(pos),b.subarray(pos));
    const anomalous = key===36 && mode==='bend';
    if (anomalous) assert.deepEqual(fifo.pitch,[3344,3543,10062575,3747,6850048,3344]);
    for (const [side,output] of [['A',a],['B',b]]) {
      const mismatch=output.findIndex((v,i)=>v!==fifo[side][i].value);
      if (anomalous) assert.ok(mismatch>=start+4*length && mismatch<start+5*length,name+' divergence at negative bend');
      else assert.equal(mismatch,-1,name+' FIFO '+side+' first mismatch');
    }
  }
  console.log(length+' samples/update: seven pitch cases match both FIFOs; C2 negative bend divergence reproduced.');
}

const tails = ['32-4','32-0','1-1','64-7','40-4-natural'].map(args=>['tail-'+args,args.endsWith('natural') ? null : 6]);
for (const [mode,offFrame] of [...envelopeWaits,...tails]) {
  const tail = mode.startsWith('tail-');
  const startSample = tail ? 928 : 480;
  const fifo = capture(1, mode);
  const [attack,decay,sustain,release] = mode.endsWith('-natural') ? [255,128,0,128] : envelopeBytes(mode);
  const env = new PcmEnvelope({attack,decay,sustain,release},tail ? {level:+mode.split('-')[1],frames:+mode.split('-')[2]} : undefined);
  const events = fifo.state;
  assert.equal(events[0].status,0);
  const startClock = events[1].clock;
  let cursor = 1;
  for (let i = 0; i < fifo.A.length; ++i) {
    if (i >= startSample && (i-startSample)%224 === 0) {
      const frame = (i-startSample)/224;
      if (frame === offFrame) env.keyOff();
      env.advance();
      const clock = startClock + frame*280896;
      if (cursor+1 < events.length && events[cursor+1].clock <= clock) {
        ++cursor;
        assert.equal(events[cursor].clock,clock);
      }
      const {status,level} = events[cursor];
      const stage = status === 0 ? 'idle' : status & 4 ? 'tail' : status & 64 ? 'release' : ['','sustain','decay','attack'][status & 3];
      assert.equal(env.stage,stage,`${mode} stage at frame ${frame}`);
      if (status !== 0) assert.equal(env.level,level,`${mode} level at frame ${frame}`);
    }
    const gains = pcmEnvelopeGains(centerVolumes,env.level,15);
    for (const [side,gain] of [['A',gains.right],['B',gains.left]]) {
      const expected = mixPcm8([127],[gain]);
      assert.equal(expected,fifo[side][i].value,`${mode}: FIFO ${side} byte ${i}`);
    }
  }
  assert.equal(cursor,events.length-1);
  assert.equal(env.stage,offFrame === null && !tail ? 'sustain' : 'idle');
  console.log(`${mode}: envelope state and all 13056 FIFO writes match.`);
}

// The private tail fixture waits two extra updates before starting the note.
for (const [length,divider,firstNote,total] of [[224,1254,928,11232],[352,798,1440,17632]]) {
  const fifo = capture(1,(length === 352 ? 'f352-' : '')+'tail-48-24',20,total);
  const chip = new Mp2kInstrument();
  chip.setFrameLength(length);
  chip.reverbDepth = 0;
  chip.sample = {samples:new Int8Array(257).fill(127),rate:13379,rootKey:60,
    loop:true,loopStart:0,playbackRate:'fixed',adsr:{attack:64,decay:192,sustain:80,release:128}};
  chip.trackControls[0].pseudoEcho = {level:48,frames:24};
  chip.noteOn(1,0,60,8,127);
  const a = new Int8Array(total), b = new Int8Array(total);
  const off = firstNote + 6*length;
  chip.render(a.subarray(firstNote,off),b.subarray(firstNote,off));
  chip.noteOff(1);
  chip.render(a.subarray(off),b.subarray(off));
  const [observedDivider] = [...fifo.readIntervals].sort((a,b)=>b[1]-a[1])[0];
  assert.equal(observedDivider,divider);
  assert.ok(fifo.state.some(event=>(event.status & 4) && event.level===48));
  for (const [side,actual] of [['A',a],['B',b]]) {
    const bytes = Int8Array.from(fifo[side],e=>e.value);
    assert.deepEqual(actual,bytes);
    const start = bytes.indexOf(11,off);
    assert.equal(start,off+length);
    const end = bytes.findIndex((v,i)=>i>=start && v!==11);
    assert.equal(bytes[end],0);
    assert.equal(end-start,24*length);
  }
  console.log(`Pseudo echo at ${length} samples/update: ${24*length} samples held, ${25*length} from key-off to silence per FIFO.`);
}

// Calibration points plus independent off-center, low-level and velocity cases.
const controls = [
  [127,0,15], [127,63,15], [127,64,15], [127,65,15], [127,127,15],
  [64,32,15], [127,64,0], [127,64,7], [127,64,14],
  [83,97,5], [41,9,11,73], [106,116,2,101], [2,33,4], [0,70,15],
];
for (const [volume,pan,master,velocity=127] of controls) {
  const mode = ['gain',volume,pan,master,velocity].join('-');
  const fifo = capture(1,mode);
  const volumes = pcmVoiceVolumes(volume,pan,velocity);
  const envelope = new PcmEnvelope({attack:37,decay:255,sustain:255,release:128});
  let gains = {right:0,left:0};
  let observation = 0;
  for (let i=0; i<fifo.A.length; i++) {
    if (i >= 480 && (i-480)%224 === 0) {
      const previous = envelope.level;
      envelope.advance();
      gains = pcmEnvelopeGains(volumes,envelope.level,master);
      if (previous !== envelope.level) {
        assert.deepEqual(fifo.gains[observation++],
          [master,envelope.level,volumes.right,volumes.left,gains.right,gains.left],mode);
      }
    }
    assert.equal(fifo.A[i].value,mixPcm8([127],[gains.right]),mode+' FIFO A byte '+i);
    assert.equal(fifo.B[i].value,mixPcm8([127],[gains.left]),mode+' FIFO B byte '+i);
  }
  assert.equal(observation,fifo.gains.length);
}
console.log(controls.length+' volume/pan/master cases match voice RAM and both FIFOs.');

// One fixed-rate ramp note, including two fully muted frames. Continuing to
// advance the reader during mute matters when the same note becomes audible.
for (const [mode,drumPan] of [
  ['live-gain',64],['direct-pan-128',64],['direct-pan-255',64],
  ['drum-pan-63',64],['drum-pan-128',0],['drum-pan-160',32],['drum-pan-192',64],['drum-pan-255',127],
]) {
  const fifo = capture(1,mode);
  const edits = new Map([[2,{volume:75}], [8,{pan:0}], [9,{pan:127}],
    [11,{volume:0}], [13,{volume:98,pan:46}]]);
  let position = 0;
  const channel = new PcmChannel(() => wave[position++ % wave.length],
    {attack:37,decay:255,sustain:255,release:128}, {volume:127,pan:64,drumPan});
  const a = new Int8Array(fifo.A.length);
  const b = new Int8Array(fifo.B.length);
  let previousRow;
  let observation = 0;
  for (let start=480, frame=0; start<a.length; start+=224, frame++) {
    channel.advanceFrame(edits.get(frame));
    const volumes=pcmVoiceVolumes(channel.volume,channel.pan,127,drumPan);
    const row=[15,channel.envelope.level,volumes.right,volumes.left,channel.gains.right,channel.gains.left];
    if (!previousRow || row.some((value,i)=>value!==previousRow[i])) {
      previousRow=row;
      assert.equal(fifo.gainClocks[observation],fifo.gainClocks[0]+frame*280896);
      assert.deepEqual(fifo.gains[observation],row,mode);
      observation++;
    }
    channel.renderInto(a.subarray(start,start+224),b.subarray(start,start+224));
  }
  assert.equal(observation,fifo.gains.length);
  for (let i=0;i<a.length;i++) {
    assert.equal(a[i],fifo.A[i].value,'live gain: FIFO A byte '+i);
    assert.equal(b[i],fifo.B[i].value,'live gain: FIFO B byte '+i);
  }
  console.log(mode+': all gain transitions and 13056 FIFO bytes match through mute and restore.');
}

// Same-track overlaps keep each child's pan and release by input key.
{
  const fifo=capture(1,'drum-pair-keys');
  const chip=new Mp2kInstrument();
  chip.reverbDepth=0;
  const sample={samples:new Int8Array(257).fill(127),rate:13379,rootKey:60,loop:true,loopStart:0,
    playbackRate:'fixed',adsr:{attack:255,decay:255,sustain:255,release:128}};
  chip.sample={keys:{60:{playKey:60,sample:{...sample,drumPan:32}},
    62:{playKey:60,sample:{...sample,drumPan:96}}}};
  chip.trackControls[0].volume=119;
  const a=new Int8Array(fifo.A.length),b=new Int8Array(a.length);
  for (let frame=0,pos=480;pos<a.length;frame++,pos+=224) {
    if (frame===0) chip.noteOn(1,0,60,8,117);
    if (frame===4) chip.noteOn(2,0,62,8,117);
    if (frame===8) chip.releaseNotes(0,0,60);
    if (frame===12) chip.releaseNotes(0,0,62);
    chip.render(a.subarray(pos,pos+224),b.subarray(pos,pos+224));
  }
  assert.deepEqual(a,Int8Array.from(fifo.A,e=>e.value),'same-track drum pan FIFO A');
  assert.deepEqual(b,Int8Array.from(fifo.B,e=>e.value),'same-track drum pan FIFO B');
  console.log('Same-track PCM drum pans match 13,056 FIFO bytes through both releases.');
}
// Compare each drum separately before testing the signed sum of their outputs.
{
  const recordings = {};
  for (const mix of ['left','right','both']) {
    const fifo = capture(1,'drum-pair-'+mix);
    recordings[mix] = fifo;
    const chip = new Mp2kInstrument();
    chip.reverbDepth = 0;
    const sample = {samples:new Int8Array(257).fill(127),rate:13379,rootKey:60,
      loop:true,loopStart:0,playbackRate:'fixed',adsr:{attack:255,decay:255,sustain:255,release:128}};
    chip.sample = {keys:{
      60:{sample:{...sample,drumPan:32},playKey:60},
      62:{sample:{...sample,drumPan:96},playKey:60}
    }};
    chip.trackControls[0].volume = mix==='right' ? 0 : 119;
    chip.trackControls[1].volume = mix==='left' ? 0 : 119;
    chip.trackControls[1].pan = 80;
    chip.noteOn(1,0,60,8,117);
    chip.noteOn(2,1,62,8,111);
    const a = new Int8Array(fifo.A.length), b = new Int8Array(a.length);
    let pos = 480;
    for (const [frame,pan] of [[3,17],[7,107],[11,64]]) {
      const end = 480 + frame*224;
      chip.render(a.subarray(pos,end),b.subarray(pos,end));
      chip.trackControls[0].pan = pan;
      pos = end;
    }
    chip.render(a.subarray(pos),b.subarray(pos));
    assert.deepEqual(a,Int8Array.from(fifo.A,e=>e.value),mix+' FIFO A');
    assert.deepEqual(b,Int8Array.from(fifo.B,e=>e.value),mix+' FIFO B');
  }
  for (const side of ['A','B']) {
    const sum = Int8Array.from(recordings.left[side],(e,i)=>e.value+recordings.right[side][i].value);
    assert.deepEqual(sum,Int8Array.from(recordings.both[side],e=>e.value));
  }
  assert.equal(recordings.both.A[2048].value,-118);
  console.log('Two drum pans: isolated tracks and their wrapped sum match all 39168 FIFO bytes.');
}

// Isolate each side, then combine both signs, dry voices and delayed output.
// Run beyond the last reflection by at least one full delay line.
for (const [mode,depth,pan,amplitude,offset] of [
  ['echo-0-0-127',0,0,127,0], ['echo-64-0-127',64,0,127,0],
  ['echo-64-127--128',64,127,-128,0], ['echo-32-127--1',32,127,-1,0],
  ['echo-127-64--128',127,64,-128,0], ['echo-73-37--91-239',73,37,-91,239],
  ['dense-echo',91,64,0,0],
]) {
  const voices = mode === 'dense-echo' ? 3 : 1;
  const fifo = capture(voices,mode,60);
  const right = new Int8Array(fifo.A.length);
  const left = new Int8Array(fifo.B.length);
  const gain = pcmEnvelopeGains(pcmVoiceVolumes(127,pan),255,15);
  for (let i=0; i<(voices === 3 ? 2304 : 1); i++) {
    const sample = voices === 3 ? wave[i % 256] : amplitude;
    right[480+offset+i] = voices * ((sample*gain.right) >> 8);
    left[480+offset+i] = voices * ((sample*gain.left) >> 8);
  }
  const reverb = new PcmReverb(depth);
  for (let i=0;i<right.length;i+=317) {
    reverb.process(right.subarray(i,i+317),left.subarray(i,i+317));
  }
  for (let i=0;i<right.length;i++) {
    assert.equal(right[i],fifo.A[i].value,mode+' FIFO A byte '+i);
    assert.equal(left[i],fifo.B[i].value,mode+' FIFO B byte '+i);
  }
  assert.ok(right.subarray(-1568).every(x=>x===0) && left.subarray(-1568).every(x=>x===0));
  console.log(mode+': 68160 FIFO writes match through silence.');
}

// Measure the PCM master on one continuously sounding note.
{
  const fifo=capture(1,'live-master');
  assert.deepEqual(fifo.depths,[0,7,15]);
  const chip=new Mp2kInstrument();
  chip.reverbDepth=0;
  chip.sample={samples:new Int8Array(257).fill(127),rootKey:60,rate:13379,loop:true,
    adsr:{attack:37,decay:255,sustain:255,release:128}};
  chip.noteOn(1,0,60,8,127);
  const a=new Int8Array(fifo.A.length),b=new Int8Array(a.length);
  let at=480;
  for (const [frame,master] of [[6,0],[7,7],[12,15]]) {
    const end=480+frame*frameLength+1;
    chip.render(a.subarray(at,end),b.subarray(at,end));
    chip.pcmMaster=master;
    at=end;
  }
  chip.render(a.subarray(at),b.subarray(at));
  for (const [side,actual] of [['A',a],['B',b]]) {
    assert.equal(actual.findIndex((v,i)=>v!==fifo[side][i].value),-1,'live master FIFO '+side);
  }
  console.log('Live PCM master: 15 → 0 → 7 → 15 matches both FIFOs.');
}

// Change the shared depth after renders 6, 7 and 12 of a single impulse.
{
  const fifo=capture(1,'live-reverb',60);
  assert.deepEqual(fifo.depths,[0,127,32]);
  const chip=new Mp2kInstrument();
  const samples=new Int8Array(257);
  samples[0]=127;
  chip.sample={samples,rootKey:60,rate:13379,loop:false,adsr:{attack:255,decay:255,sustain:255,release:128}};
  chip.noteOn(1,0,60,8,127);
  const a=new Int8Array(fifo.A.length), b=new Int8Array(a.length);
  let pos=480;
  function until(end) {
    while (pos<end) {
      const next=Math.min(end,pos+317);
      chip.render(a.subarray(pos,next),b.subarray(pos,next));
      pos=next;
    }
  }
  for (const [frame,depth] of [[6,0],[7,127],[12,32]]) {
    until(480+frame*frameLength+1);
    chip.reverbDepth=depth;
  }
  until(a.length);
  assert.deepEqual(a,Int8Array.from(fifo.A,e=>e.value));
  assert.deepEqual(b,Int8Array.from(fifo.B,e=>e.value));
  console.log('Live reverb depth: 68160 FIFO writes match through mute, restore and decay.');
}

// Compare the complete sequence of physical note assignments and the mix,
// including a rejected request (no new slot and no change in its FIFO bytes).
const slotCases = [...allocationCases.map(name=>({name,limit:8})),
  ...['low','equal','high','tail','per-note','silent-release','just-idle','stolen-repeat'].map(name=>({name,limit:4}))];
for (let limit=1;limit<=12;limit++) {
  if (limit!==4 && limit!==8) for (const name of ['low','equal','high']) slotCases.push({name,limit});
}
for (const {name,limit} of slotCases) {
  const fifo = capture(1,'alloc'+(limit===8?'':limit)+'-'+name);
  const notes = allocationEvents(name,limit);
  const releaseBoundary = name === 'silent-release' || name === 'just-idle';
  if (releaseBoundary) {
    const newNote = fifo.slotEvents.find(row=>row[2]===18 && row[3]===72);
    assert.deepEqual(newNote,[4,name==='silent-release' ? 3 : 0,18,72,1,255]);
    const firstSlot = fifo.slotEvents.filter(row=>row[1]===0 && row[3]===48);
    assert.deepEqual(firstSlot.slice(-2).map(row=>[row[2],row[5]]),[[81,1],[0,1]]);
  }
  if (name === 'stolen-repeat') {
    const slotKeys = fifo.slotEvents.filter(row=>row[2]===18).map(row=>[row[1]+1,row[3]]);
    assert.deepEqual(slotKeys,[[1,62],[2,48],[3,55],[4,62],[4,72]]);
    const releasing = fifo.slotEvents.filter(row=>row[2] & 64);
    assert.deepEqual(releasing.map(row=>[row[1]+1,row[3],row[5]]),
      [127,63,31,15,7,3,1].map(level=>[1,62,level]));
    assert.deepEqual(fifo.slotEvents.filter(row=>row[2]===0).map(row=>row[1]+1),[1]);
  }
  if (name === 'per-note' || releaseBoundary || name === 'stolen-repeat' || (limit!==4 && limit!==8)) {
    const chip = new Mp2kInstrument();
    chip.setVoiceLimit(limit);
    chip.reverbDepth = 0;
    chip.sample = {samples:new Int8Array(5).fill(127),rate:13379,rootKey:60,playbackRate:'fixed',
      loop:true,loopStart:0,adsr:{attack:255,decay:255,sustain:255,release:128}};
    const a = new Int8Array(fifo.A.length), b = new Int8Array(fifo.B.length);
    let pos = 928;
    for (const e of notes) {
      const end = 928 + e.frame*frameLength;
      chip.render(a.subarray(pos,end),b.subarray(pos,end));
      if (e.off) chip.releaseNotes(0,e.track,e.key);
      else chip.noteOn(e.frame,e.track,e.key,e.priority,e.velocity);
      pos = end;
    }
    chip.render(a.subarray(pos),b.subarray(pos));
    assert.deepEqual(a,Int8Array.from(fifo.A,e=>e.value));
    assert.deepEqual(b,Int8Array.from(fifo.B,e=>e.value));
  }
  const slots = Array(limit).fill(null);
  const assignments = [];
  let right = 0, left = 0;
  for (let i=0; i<fifo.A.length; ++i) {
    if (i >= 928 && (i-928)%224 === 0) {
      const frame = (i-928)/224;
      for (const event of notes.filter(e=>e.frame === frame)) {
        if (event.off) {
          const voice = slots.find(v=>v && v.track===event.track && v.key===event.key);
          assert.ok(voice);
          voice.releasing = true;
          voice.env.keyOff();
        } else {
          const slot = choosePcmSlot(slots,event.track,event.priority);
          if (slot < 0) continue;
          slots[slot] = {...event, releasing:false, volumes:pcmVoiceVolumes(127,64,event.velocity),
            env:new PcmEnvelope({attack:255,decay:255,sustain:255,release:128},name==='tail' && event.track===2 ? {level:64,frames:12} : undefined)};
          assignments.push([limit,slot,18,event.key,event.priority,255]);
        }
      }
      right = left = 0;
      for (const [slot,v] of slots.entries()) {
        if (!v) continue;
        const gains = pcmEnvelopeGains(v.volumes,v.env.advance(),15);
        right += (127 * gains.right) >> 8;
        left += (127 * gains.left) >> 8;
        if (v.env.stage === 'idle') slots[slot] = null;
      }
    }
    assert.equal(fifo.A[i].value,(right<<24)>>24,name+' A byte '+i);
    assert.equal(fifo.B[i].value,(left<<24)>>24,name+' B byte '+i);
  }
  assert.deepEqual(assignments,fifo.slotEvents.filter(row=>row[2]===18),name+' assignments');
}
console.log(slotCases.length+' allocation cases match physical assignments and FIFO A/B.');
