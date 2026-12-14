// SPDX-License-Identifier: BSD-3-Clause
// Run with an optional local copy of the reference AudioWorklet (see REFERENCES.md).
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {decodeOki6258,encodeOki6258} from '../docs/js/okim6258synth.js';
import {compileMdxTimeline,encodeMdxTimeline,mdxPlayback} from '../docs/synth-x-fm2151/mdx-playback.js';
import {VgmPlayer} from '../docs/js/vgmplayer.js';
import {Oki6258AudioEngine} from '../docs/js/okim6258audioengine.js';
import factory from '../docs/generated/okim6258_wasm.js';

const rate=15625,outputRate=44100,frames=540*128;
const parts=[0,1].map(part=>{
  const wave=Float32Array.from({length:rate},(_,i)=>{
    const t=i/rate;
    return part ? 0.035*Math.sin(2*Math.PI*98*t)*Math.exp(-2*t)
      : 0.018*(Math.sin(2*Math.PI*957*t)+Math.sin(2*Math.PI*1403*t))*Math.exp(-1.2*t);
  });
  return encodeOki6258({channels:[wave],sampleRate:rate},rate).bytes;
});
// Exactly 160 periods and an even number of ADPCM nibbles.
parts.push(encodeOki6258({channels:[Float32Array.from({length:4000},
  (_,i)=>0.08*Math.sin(2*Math.PI*i/25))],sampleRate:rate},rate).bytes);
const bank=new Uint8Array(768+parts.reduce((sum,b)=>sum+b.length,0));
let address=768;
parts.forEach((bytes,i)=>{
  const table=new DataView(bank.buffer);
  table.setUint32(8*i,address);table.setUint32(8*i+4,bytes.length);
  bank.set(bytes,address);address+=bytes.length;
});
function score(variant,second=9,volume=15,pPan=3,qPan=3){
  const end=[0xf1,0],rest=[95,...end],tracks=Array.from({length:16},()=>rest);
  tracks[0]=[0xe8,0xff,216,...rest];
  const setup=pan=>[0xfb,volume,0xfc,pan,0xed,4,0xf8,8];
  if(variant.includes('p')) tracks[8]=[...setup(pPan),0x80,79,15,...end];
  if(variant.includes('q')) tracks[second]=[...setup(qPan),19,0x81,19,55,...end];
  return assemble(tracks);
}
function assemble(tracks){
  const tableSize=2*(1+tracks.length);
  const header=[80,81,13,10,26,75,73,84,0],bytes=Uint8Array.from([...header,...new Uint8Array(tableSize),...tracks.flat()]);
  const view=new DataView(bytes.buffer,header.length);
  let offset=tableSize;
  tracks.forEach((track,i)=>{view.setUint16(2+2*i,offset);offset+=track.length;});
  view.setUint16(0,offset);
  return bytes;
}
async function render(bytes,id,pdx=bank){
  return renderVgm(mdxPlayback(bytes,pdx));
}
async function renderVgm(data){
  const create=()=>Oki6258AudioEngine.create({moduleFactory:factory,clock:8000000,flags:6,outputSampleRate:outputRate});
  const engine=await create();
  const extra=(new DataView(data.buffer).getUint32(0x90,true)&0x40000000) ? await create() : null;
  const target=chip=>({writeRegister:(r,v)=>chip.writeOki6258(r,v)});
  const rightTarget=extra && target(extra);
  const playback=extra ? {
    reset(){engine.reset();extra.reset();},sampleRate:()=>outputRate,
    vgmTargets:{okim6258:target(engine),resolveChip:(name,index)=>name==='okim6258' && index===1 ? rightTarget : undefined},
    processFrames(n){
      const out=engine.processFrames(n),r=extra.processFrames(n);
      for(let i=0;i<n;i++) out.right[i]+=r.right[i];
      return out;
    }
  } : engine;
  try {
    const player=new VgmPlayer(playback),left=new Float32Array(frames),right=new Float32Array(frames);
    player.load(data);player.play();
    for(let i=0;i<frames;i+=128) player.process(left.subarray(i,i+128),right.subarray(i,i+128),128);
    return [left,right];
  } finally {extra?.dispose();engine.dispose();}
}
async function reference(bytes,id,pdx=bank){
  let Processor;
  const {promise,resolve}=Promise.withResolvers();
  const context=vm.createContext({sampleRate:outputRate,console,TextDecoder,performance,
    Module:{onRuntimeInitialized:resolve},AudioWorkletProcessor:class {port={postMessage(){}};},
    registerProcessor:(name,ctor)=>{Processor=ctor;}});
  // The worklet has one ESM export for the browser. Evaluate its embedded WASM in
  // a fresh worklet-like realm per run, with its public message/render interface.
  const glue=readFileSync(process.argv[2],'utf8').replace('export default WASMAudioBuffer;','');
  vm.runInContext(glue,context,{filename:'reference-'+id});
  await promise;
  const processor=new Processor(),send=data=>processor.port.onmessage({data});
  send('KIT.PDX');send(pdx.buffer.slice(pdx.byteOffset,pdx.byteOffset+pdx.byteLength));send('MDX');send(bytes.buffer);send('REPLAY');
  const left=new Float32Array(frames),right=new Float32Array(frames);
  for(let i=0;i<frames;i+=128) processor.process([],[[left.subarray(i,i+128),right.subarray(i,i+128)]]);
  return [left,right];
}
function rms(wave,from,to){
  let sum=0;
  for(let i=from;i<to;i++) sum+=wave[i]*wave[i];
  return Math.sqrt(sum/(to-from));
}
async function compare(label,play){
  const [p]=await play(score('p'),'p'),[q]=await play(score('q'),'q');
  const [pq]=await play(score('pq'),'pq');
  const onset=w=>w.findIndex(v=>Math.abs(v)>0.002);
  const delay=onset(q)-onset(p);
  assert.ok(Math.abs(delay-0.2048*outputRate)<16);
  const residual=pq.map((v,i)=>v-p[i]-q[i]);
  const rows=[];
  for(const [from,to] of [[0.08,0.16],[0.28,0.37],[0.52,0.73]]){
    const values=[p,q,pq,residual].map(w=>rms(w,Math.round(from*outputRate),Math.round(to*outputRate)));
    rows.push(values);console.log(label,from,to,...values.map(v=>v.toFixed(6)));
  }
  assert.ok(rows[1][1]>0.005 && rows[1][3]<0.001);
  assert.ok(rows[2][0]>0.005 && rows[2][1]<0.0001 && rows[2][3]<0.001);
  console.log(label,'P to Q onset (frames)',delay);
}
await compare('Tetorica',render);
assert.deepEqual(await render(score('pq',15)),await render(score('pq',9)));
// Check single-part pan through the existing MSM6258 path.
for(const pan of [1,2]) {
  const sides=await render(score('p',9,15,pan));
  const levels=sides.map(w=>rms(w,12500,16200));
  assert.ok(levels[pan-1]>0.005);
  assert.equal(levels[2-pan],0);
  console.log('Tetorica single-part pan',pan,...levels.map(v=>v.toFixed(6)));
}
if(process.argv[2]) {
  await compare('MXDRVg',reference);
  const stereo=(variant,pPan,qPan)=>reference(score(variant,9,15,pPan,qPan),variant);
  const [p,mutedRight]=await stereo('p',1,2);
  const [mutedLeft,q]=await stereo('q',1,2);
  const [left,right]=await stereo('pq',1,2);
  const [swappedLeft,swappedRight]=await stereo('pq',2,1);
  for(const silent of [mutedLeft,mutedRight]) assert.ok(silent.every(v=>v===0));
  assert.deepEqual(left,p);
  assert.deepEqual(right,q);
  assert.deepEqual(swappedLeft,q);
  assert.deepEqual(swappedRight,p);
  const levels=[left,right].map(w=>rms(w,12500,16200));
  assert.ok(levels.every(v=>v>0.005));
  console.log('MXDRVg split P/Q RMS (L/R), frames 12500..16199',...levels.map(v=>v.toFixed(6)));
}

const [left,right]=await render(score('pq',9,15,1,2));
const [isolatedP,silentRight]=await render(score('pq',9,15,1,0));
const [silentLeft,isolatedQ]=await render(score('pq',9,15,0,2));
const [swapLeft,swapRight]=await render(score('pq',9,15,2,1));
assert.deepEqual(left,isolatedP);
assert.deepEqual(right,isolatedQ);
assert.deepEqual(swapLeft,right);
assert.deepEqual(swapRight,left);
assert.ok(silentLeft.every(v=>v===0) && silentRight.every(v=>v===0));
assert.ok([left,right].every(w=>rms(w,12500,16200)>0.001));
console.log('Tetorica stereo overlap and swapped pan verified');

function rateScore(mode,change=false){
  const end=[0xf1,0],rest=[127,20,...end];
  const tracks=Array.from({length:16},()=>rest);
  tracks[0]=[0xe8,0xff,216,...rest];
  tracks[8]=[0xfb,15,0xfc,1,0xed,4,0x80,127,...end];
  const start=[0xfb,15,0xfc,2,0xed,mode];
  tracks[9]=change ? [...start,0xf7,0x82,7,0xed,0,0x82,101,0x82,30,...end]
    : [...start,0x82,109,0x82,30,...end];
  return assemble(tracks);
}
function frequency(w,from,to){
  const crossings=[];
  let armed=false;
  for(let i=Math.round(from*outputRate);i<to*outputRate;i++){
    if(w[i]<-0.003) armed=true;
    if(armed && w[i]>0.003) {crossings.push(i);armed=false;}
  }
  return (crossings.length-1)*outputRate/(crossings.at(-1)-crossings[0]);
}
function bounds(w){
  const region=w.subarray(0,Math.round(1.10*outputRate));
  const audible=v=>Math.abs(v)>0.003;
  return [region.findIndex(audible),region.findLastIndex(audible)];
}
async function measureRates(label,play){
  let baseline;
  const ratios=[1/4,1/3,1/2,2/3,1];
  for(const [mode,ratio] of ratios.entries()){
    const channels=await play(rateScore(mode),'F'+mode),w=channels[1];
    const [first,last]=bounds(w);
    const pitch=frequency(w,.05,.18),duration=(last-first)/outputRate;
    assert.ok(Math.abs(pitch-625*ratio)<1,label+' F'+mode+' pitch');
    assert.ok(first>=0 && Math.abs(duration-4000/(rate*ratio))<.001,label+' F'+mode+' duration');
    console.log(label,'F'+mode,pitch.toFixed(2)+' Hz',duration.toFixed(6)+' s');
    if(mode===4) baseline=channels;
  }
  const [left,right]=await play(rateScore(4,true),'switch');
  // The F0 command at tick 8 is under a tie. Compare every frame through
  // the first sample's natural end and the rest before the tick-110 retrigger.
  const nextNote=Math.round(110*.01024*outputRate);
  assert.deepEqual(right.subarray(0,nextNote),baseline[1].subarray(0,nextNote));
  assert.ok(Math.abs(frequency(right,1.19,1.35)-156.25)<1,label+' next note uses F0');
  assert.deepEqual(left,baseline[0]);
  console.log(label,'F4 held sample unchanged, next note F0, left output unchanged');

  // P and Q exchange rates under ties, then retrigger on different ticks.
  // Moving each rate write to just before its retrigger must give identical audio.
  function exchangeRates(defer) {
    const end=[0xf1,0],tracks=Array.from({length:16},()=>end);
    tracks[0]=[0xe8,0xff,216,...end];
    for(const [part,pan,initial,next,tick] of [[8,1,0,4,24],[9,2,4,0,40]]) {
      const change=[0xed,next];
      tracks[part]=[0xfb,15,0xfc,pan,0xed,initial,0xf7,0x82,7,
        ...(defer?[]:change),0x82,tick-9,...(defer?change:[]),0x82,63,...end];
    }
    return assemble(tracks);
  }
  const swapped=await play(exchangeRates(false),'rate-exchange');
  assert.deepEqual(swapped,await play(exchangeRates(true),'rate-at-retrigger'));
  for(const [side,from,to,expected] of [
    [0,.05,.18,156.25],[1,.05,.18,625], // includes the tick-8 writes
    [0,.28,.38,625],[1,.46,.60,156.25],
  ]) {
    const hz=frequency(swapped[side],from,to);
    assert.ok(Math.abs(hz-expected)<1,label+' rate exchange: '+hz+' Hz, expected '+expected);
    console.log(label,'stereo rate exchange',side?'R':'L',from,to,hz.toFixed(2)+' Hz');
  }
}
await measureRates('Tetorica',render);
if(process.argv[2]) await measureRates('MXDRVg',reference);

function controlScore(heldCommand=[],nextCommand=[],fade=false){
  const end=[0xf1,0],rest=[95,...end],tracks=Array.from({length:16},()=>rest);
  tracks[0]=[0xe8,0xff,216,...(fade?[3,0xe7,1,0]:[]),...rest];
  tracks[8]=[0xfb,15,0xfc,1,0xed,4,0x80,95,...end];
  tracks[9]=[0xfb,15,0xfc,2,0xed,4,0xf7,0x82,7,...heldCommand,0x82,23,...nextCommand,0x82,63,...end];
  return assemble(tracks);
}
async function measureControls(label,play){
  const baseline=await play(controlScore(),'baseline');
  for(const [name,cmd] of [['volume',[0xfb,8]],['pan',[0xfc,3]]]){
    const held=await play(controlScore(cmd),name);
    const deferred=await play(controlScore([],cmd),name+'-next');
    // The held command is at tick 8. The control sets it just before tick 32's
    // new note. Both renders must agree, including the intervening release.
    assert.deepEqual(held,deferred,label+' '+name+' applies at retrigger');
    const nextNote=Math.round(32*.01024*outputRate);
    for(let side=0;side<2;side++)
      assert.deepEqual(held[side].subarray(0,nextNote),baseline[side].subarray(0,nextNote));
    if(name==='volume'){
      assert.deepEqual(held[0],baseline[0]);
      const ratio=rms(held[1],18000,21000)/rms(baseline[1],18000,21000);
      assert.ok(Math.abs(ratio-.2)<.01,label+' v8/v15 RMS');
      console.log(label,'Q v8/v15 RMS',ratio.toFixed(4));
    } else {
      assert.deepEqual(held[1],baseline[1]);
      const residual=held[0].map((v,i)=>v-baseline[0][i]-held[1][i]);
      // Allow ADPCM re-encoding error, small relative to even the quieter P.
      assert.ok(rms(residual,18000,21000)<.2*rms(baseline[0],18000,21000),label+' centered Q adds to P');
      console.log(label,'Q right to center: P + Q on left, Q unchanged on right');
    }
  }
}
await measureControls('Tetorica',render);
if(process.argv[2]) await measureControls('MXDRVg',reference);

async function compareFadingControls(label,play) {
  const changes=[[0xfb,8],[0xfc,3],[0xed,1]];
  for (const delay of [0,5]) {
    const keyDelay=[0xf0,delay];
    const baseline=await play(controlScore([],keyDelay,true),'fade-baseline');
    for (let mask=1;mask<8;mask++) {
      const commands=changes.flatMap((command,index)=>mask&(1<<index)?command:[]);
      const held=await play(controlScore(commands,keyDelay,true),'fade-held-controls');
      const deferred=await play(controlScore([],[...commands,...keyDelay],true),'fade-next-controls');
      const context=label+' fade controls '+[mask,delay].join('/');
      assert.deepEqual(held,deferred,context+' defer until next note');
      assert.ok(held.some((wave,side)=>wave.some((v,i)=>v!==baseline[side][i])),context+' controls audible');
    }
  }
}
await compareFadingControls('Tetorica',render);
if (process.argv[2]) await compareFadingControls('MXDRVg',reference);

// A panned song using only part P also needs the PCM8 volume curve.
const [soloQuiet]=await render(score('p',9,8,1));
const [soloLoud]=await render(score('p',9,15,1));
assert.ok(Math.abs(rms(soloQuiet,12500,16200)/rms(soloLoud,12500,16200)-.2)<.01);

// Each lower bound was measured by sweeping $80..$FF on Q in MXDRVg.
async function compareFineVolume(label,play){
  const starts=[0x80,0x83,0x86,0x89,0x8b,0x8e,0x91,0x93,0x96,0x99,0x9b,0x9e,0xa1,0xa3,0xa6,0xa9,0xab];
  const fixture=volume=>{
    const end=[0xf1,0],rest=[95,...end],tracks=Array.from({length:16},()=>rest);
    tracks[0]=[0xe8,0xff,216,...rest];
    tracks[8]=[0xfb,15,0xfc,1,0x80,79,...end];
    tracks[9]=[0xfb,volume,0xfc,2,0x81,39,...end];
    return assemble(tracks);
  };
  const coarse=[];
  for(let level=0;level<=15;level++) coarse.push(await play(fixture(level),'v'+level));
  const silent=new Float32Array(frames);
  for(let value=128;value<=255;value++){
    const level=15-starts.findLastIndex(start=>value>=start);
    const [left,right]=await play(fixture(value),'fine'+value);
    assert.deepEqual(left,coarse[15][0],label+' independent P, '+value);
    assert.deepEqual(right,level<0?silent:coarse[level][1],label+' Q level, '+value);
  }
  console.log(label,'128 fine volume values matched the coarse or silent control');
}
await compareFineVolume('Tetorica',render);
if(process.argv[2]) await compareFineVolume('MXDRVg',reference);

function pcmFadeScore(fade,volume){
  const end=[0xf1,0], tracks=Array.from({length:16},()=>[127,30,...end]);
  tracks[0]=[0xe8,0xff,216,7,...(fade?[0xe7,1,0]:[]),127,30,...end];
  tracks[8]=[0xfb,15,0xfc,1,0xed,0,0xf8,8,0x80,127,30,...end];
  const attenuation=volume>=128 ? volume-128 : [42,40,37,34,32,29,26,24,21,18,16,13,10,8,5,2][volume];
  const notes=[];
  for(let tick=0;tick<128;tick+=4){
    const loss=Math.max(0,Math.floor((tick-8)/2));
    notes.push(0xfb,fade?volume:128+Math.min(127,attenuation+loss),0x82,3);
  }
  tracks[9]=[0xfc,2,0xed,4,0xf8,8,...notes,31,...end];
  return assemble(tracks);
}

async function compareFade(label,play){
  // P sustains before the fade. Q retriggers every four ticks. Compare against
  // explicit fine-volume commands up to tick 124, before the fade ends the song.
  for(const volume of [15,8,0,0x84]){
    const faded=await play(pcmFadeScore(true,volume),'fade');
    const control=await play(pcmFadeScore(false,volume),'explicit');
    for(let side=0;side<2;side++)
      assert.deepEqual(faded[side].subarray(0,56000),control[side].subarray(0,56000),label+' PCM8 fade');
  }
}
await compareFade('Tetorica',render);
if(process.argv[2]) await compareFade('MXDRVg',reference);

// P is already sounding. Q's note is read at tick 8 but keys on after one or
// more fade steps. The second fade command at tick 12 changes the step interval.
function delayedFadeScore(delay,base,explicit) {
  const end=[0xf1,0],tracks=Array.from({length:16},()=>[95,...end]);
  tracks[0]=[0xe8,0xff,216,3,...(explicit?[]:[0xe7,1,0]),7,...(explicit?[]:[0xe7,1,6]),79,...end];
  tracks[8]=[0xfc,1,0xfb,15,0xed,0,0x80,63,...end];
  const onset=8+delay;
  const loss=Math.floor((Math.min(onset,12)-4)/2)+Math.floor(Math.max(0,onset-12)/5);
  const note=explicit?[onset-1,0xfb,128+base+loss,0x82,31-delay]:
    [7,0xfb,128+base,0xf0,delay,0x82,31];
  tracks[9]=[0xfc,2,0xf8,8,...note,...end];
  return assemble(tracks);
}
async function compareDelayedFade(label,play) {
  for (const base of [16,37]) for (const delay of [3,4,5,8,9,10,14]) {
    const actual=await play(delayedFadeScore(delay,base,false),'pending-fade');
    const control=await play(delayedFadeScore(delay,base,true),'explicit-fade');
    // Both samples overlap here, except at tick 22 with base 37: attenuation
    // reaches 43 and Q falls below the PCM8 volume table.
    assert.ok(rms(actual[0],12500,15000)>.001,label+' held P remains audible');
    const right=rms(actual[1],12500,15000);
    if (base===37 && delay===14) assert.equal(right,0,label+' Q muted at attenuation 43');
    else assert.ok(right>.0001,label+' Q still audible');
    for (const [side,wave] of actual.entries())
      assert.ok(wave.every((v,i)=>v===control[side][i]),label+' delayed fade '+[base,delay,side]);
  }
}
await compareDelayedFade('Tetorica',render);
if (process.argv[2]) await compareDelayedFade('MXDRVg',reference);

function pcmFadeEndScore(parts,duration,commands=[],partSettings=null,timer=236,gateTail=0) {
  const end=[0xf1,0],idle=[127,127,...end],tracks=Array(16).fill(idle);
  tracks[0]=[0xe8,0xff,timer,3,...commands,...idle];
  for (const part of parts) {
    const side=part%2;
    const pan=partSettings?.swapPan ? 2-side : side+1;
    const settings=partSettings?.side===side ? partSettings : {};
    const {start=0,mode=0,slot=side}=settings;
    tracks[8+part]=[...(start?[start-1]:[]),0xfb,15,0xfc,pan,0xed,mode,0xf8,gateTail?256-gateTail:8,
      0x80+slot,duration+gateTail-start-1,31,...end];
  }
  return assemble(tracks);
}
async function comparePcmFadeEnd(label,play) {
  for (const parts of [[0],[1],[7],[0,1],[0,1,2,3,4,5,6,7]]) for (const speed of [0,2]) {
    const stop=4+63*((speed>>1)+2);
    const actual=await play(pcmFadeEndScore(parts,220,[0xe7,1,speed]),'pcm8-fade-end');
    for (const offset of [-1,0,1]) {
      const control=await play(pcmFadeEndScore(parts,stop+offset),'explicit-stop');
      for (const [side,wave] of actual.entries()) {
        const same=wave.length===control[side].length && wave.every((v,i)=>v===control[side][i]);
        assert.equal(same,offset===0 || !parts.some(part=>part%2===side),
          label+' fade stop '+[parts,speed,offset,side].join('/'));
      }
    }
  }
}
await comparePcmFadeEnd('Tetorica',render);
if (process.argv[2]) await comparePcmFadeEnd('MXDRVg',reference);

// Tick 128 is fade step 62. Tick 130 is the original end (step 63).
async function compareLateFadeSpeed(label,play) {
  const parts=[0,7],controls=new Map();
  async function explicitStop(tick) {
    if (!controls.has(tick)) controls.set(tick,await play(pcmFadeEndScore(parts,tick),'explicit-stop'));
    return controls.get(tick);
  }
  for (const [at,speed,stop] of [
    [127,6,137],[128,6,133],[129,6,134],[130,6,130],[131,6,130],
    [127,0,131],[128,0,130],[129,0,131]
  ]) {
    const commands=[0xe7,1,0,at-5,0xe7,1,speed];
    const actual=await play(pcmFadeEndScore(parts,220,commands),'late-fade-speed');
    for (const offset of [-1,0,1]) {
      const expected=await explicitStop(stop+offset);
      for (const [side,wave] of actual.entries()) {
        const same=wave.length===expected[side].length && wave.every((v,i)=>v===expected[side][i]);
        assert.equal(same,offset===0,label+' late fade speed '+[at,speed,stop,offset,side].join('/'));
      }
    }
  }
}
await compareLateFadeSpeed('Tetorica',render);
if (process.argv[2]) await compareLateFadeSpeed('MXDRVg',reference);

// Timer B changes the time between ticks while PCM8 continues reading at F0.
async function compareFadeTempo(label,play) {
  const score=(length,commands)=>pcmFadeEndScore([0,7],length,commands);
  const unchanged=await play(score(130,[]),'constant-tempo');
  for (const at of [64,129,130]) for (const tempo of [226,246]) {
    const tempoChange=[at-5,0xff,tempo];
    const faded=await play(score(220,[0xe7,1,0,...tempoChange]),'tempo-during-fade');
    for (const [side,wave] of faded.entries())
      assert.equal(wave.every((v,i)=>v===unchanged[side][i]),at===130,
        label+' tempo changes elapsed playback '+[at,tempo,side].join('/'));
    for (const stop of [129,130,131]) {
      const control=await play(score(stop,tempoChange),'tempo-explicit-stop');
      for (const [side,wave] of faded.entries()) {
        const same=wave.length===control[side].length && wave.every((v,i)=>v===control[side][i]);
        assert.equal(same,stop===130,label+' fade tempo '+[at,tempo,stop,side].join('/'));
      }
    }
  }
}
await compareFadeTempo('Tetorica',render);
if (process.argv[2]) await compareFadeTempo('MXDRVg',reference);

async function compareNaturalEndDuringFade(label,play) {
  for (const side of [0,1]) for (const mode of [0,1,2,3,4]) {
    const score=(duration,commands)=>pcmFadeEndScore([0,7],duration,commands,{side,mode,slot:2});
    const faded=await play(score(220,[0xe7,1,0]),'fade-with-short-sample');
    const gated=await play(score(130,[]),'explicit-gate');
    const sustained=await play(score(220,[]),'sustained-control');
    for (const [output,wave] of faded.entries()) {
      const context=label+' short PCM8 sample '+[side,mode,output].join('/');
      assert.ok(rms(wave,1000,4000)>.001,context+' sounds');
      const gateWave=gated[output];
      if (play===reference && output===side && mode===1) {
        // MXDRVg's global fade stop and a track gate differ briefly at F1.
        assert.deepEqual(wave.subarray(0,29987),gateWave.subarray(0,29987),context+' before stop');
        assert.notDeepEqual(wave.subarray(29987,30052),gateWave.subarray(29987,30052),context+' at stop');
        assert.deepEqual(wave.subarray(30052),gateWave.subarray(30052),context+' after stop');
      } else {
        assert.deepEqual(wave,gateWave,context+' gate at tick 130');
      }
      // At F2–F4 the short sample has ended before the fade reaches step 63.
      assert.equal(wave.every((v,i)=>v===sustained[output][i]),output===side && mode>=2,context);
    }
  }
}
await compareNaturalEndDuringFade('Tetorica',render);
if (process.argv[2]) await compareNaturalEndDuringFade('MXDRVg',reference);

// First frame that differs from a sustained note, measured at 44.1 kHz.
async function compareStopTiming(label,play) {
  const zero=[0,0,0,0,0];
  // For each PDX slot/rate, rows are Timer B 236, 240, 244; columns are onset ticks 0–4.
  for (const [slot,mode,rows] of [
    [2,1,[[11,0,5,10,0],[4,0,20,4,0],zero]],
    [0,0,[zero,zero,zero]],
    [0,1,[[16,0,10,6,0],[-1,0,12,13,0],zero]],
    [0,2,[zero,zero,zero]],
    [0,3,[[1,0,6,4,0],[8,0,0,5,0],zero]],
    [0,4,[zero,zero,zero]]
  ]) for (const [row,timer] of [236,240,244].entries()) {
    for (const [start,offset] of rows[row].entries()) {
      const score=(end,commands,gateTail=0)=>pcmFadeEndScore([0,7],end,commands,{side:0,mode,start,slot},timer,gateTail);
      const faded=await play(score(220,[0xe7,1,0]),'rate-fade');
      const gated=await play(score(130,[]),'rate-gate');
      const sustained=await play(score(220,[]),'rate-sustained');
      const firstChange=wave=>wave.findIndex((value,i)=>value!==sustained[0][i]);
      const fadeFrame=firstChange(faded[0]),gateFrame=firstChange(gated[0]);
      const context=label+' PCM8 stop timing '+[slot,mode,timer,start].join('/');
      if (slot===0 && (mode===1 || mode===3)) {
        const reversed=(duration,commands)=>pcmFadeEndScore([0,7],duration,commands,
          {side:0,mode,start,slot,swapPan:true},timer);
        const reversedFade=await play(reversed(220,[0xe7,1,0]),'swapped-fade');
        const reversedGate=await play(reversed(130,[]),'swapped-gate');
        for (const side of [0,1]) {
          assert.deepEqual(reversedFade[1-side],faded[side],context+' swapped fade '+side);
          assert.deepEqual(reversedGate[1-side],gated[side],context+' swapped gate '+side);
        }
        for (const part of [0,2]) {
          const solo=(duration,commands)=>pcmFadeEndScore([part],duration,commands,{side:0,mode,start,slot},timer);
          const soloFade=await play(solo(220,[0xe7,1,0]),'solo-fade');
          const soloGate=await play(solo(130,[]),'solo-gate');
          assert.ok(soloFade[1].every(v=>v===0) && soloGate[1].every(v=>v===0),context+' silent right');
          if (part===2 || play===reference) {
            assert.deepEqual(soloFade[0],faded[0],context+' solo left fade');
            assert.deepEqual(soloGate[0],gated[0],context+' solo left gate');
          } else {
            // Synth plays isolated, hard-panned P at full volume through its direct ADPCM path.
            assert.ok(rms(soloGate[0],2000,4000)>.001,context+' direct P sounds');
            assert.deepEqual(soloFade[0],soloGate[0],context+' direct P fade and gate');
          }
        }
        // Keep the track on this note until tick 138, but key off at tick 130.
        const shortened=await play(score(130,[],8),'absolute-gate');
        assert.deepEqual(shortened[0],gated[0],context+' absolute gate on the left');
        assert.deepEqual(shortened[1],gated[1],context+' absolute gate on the right');
      }
      assert.ok(fadeFrame>0 && gateFrame>0,context+' both stops are audible');
      assert.equal(gateFrame-fadeFrame,play===reference?offset:0,context);
      // The first departure can coincide even when the rest of the stop transient differs.
      const laterDifference=play===reference && slot===0 && mode===3 && timer===240 && start===2;
      assert.equal(faded[0].every((v,i)=>v===gated[0][i]),
        gateFrame===fadeFrame && !laterDifference,context+' whole waveform');
      assert.deepEqual(faded[1],gated[1],context+' held F0 on the right');
    }
  }
}
await compareStopTiming('Tetorica',render);
if (process.argv[2]) await compareStopTiming('MXDRVg',reference);

async function compareShiftedFadeEnd(label,play) {
  for (const [mode,moveNote,offsets] of [
    [1,false,[16,6,0,13,8,0,22,2]], [1,true,[16,17,16,14,13,13,16,15]],
    [3,false,[1,5,0,16,5,0,4,2]], [3,true,[1,3,0,5,3,2,1,4]]
  ]) for (const [delay,referenceOffset] of offsets.entries()) {
    if (delay===0 && moveNote) continue; // Same score as the fixed-onset baseline.
    const part={side:0,mode,slot:0,start:moveNote?delay:0};
    const score=(duration,commands)=>pcmFadeEndScore([0,7],duration,commands,part);
    const wait=delay?[delay-1]:[];
    const faded=await play(score(220,[...wait,0xe7,1,0]),'shifted-fade');
    const gated=await play(score(130+delay,[]),'shifted-gate');
    const sustained=await play(score(220,[]),'shifted-sustained');
    const firstChange=wave=>wave.findIndex((v,i)=>v!==sustained[0][i]);
    const fadeFrame=firstChange(faded[0]),gateFrame=firstChange(gated[0]);
    const context=label+' shifted fade '+[mode,moveNote,delay].join('/');
    assert.ok(fadeFrame>0 && gateFrame>0,context+' both stops are audible');
    assert.equal(gateFrame-fadeFrame,play===reference?referenceOffset:0,context);
    // At F3 with both starts shifted two ticks the stop transients diverge later.
    const same=play!==reference || (!moveNote && referenceOffset===0);
    assert.equal(faded[0].every((v,i)=>v===gated[0][i]),same,context+' left waveform');
    assert.deepEqual(faded[1],gated[1],context+' right F0');
  }
}
await compareShiftedFadeEnd('Tetorica',render);
if (process.argv[2]) await compareShiftedFadeEnd('MXDRVg',reference);

async function compareFadeDurations(label,play) {
  for (const mode of [1,3]) {
    const score=(commands,duration=220)=>pcmFadeEndScore([0,7],duration,commands,{side:0,mode,slot:0},240);
    const sustained=await play(score([]),'no-fade');
    for (let delay=0;delay<8;delay++) {
      // 63 steps of 3 ticks from tick 4, or 63 steps of 2 ticks from tick 67.
      const early=await play(score([...(delay?[delay-1]:[]),0xe7,1,2]),'early-slow-fade');
      const late=await play(score([62+delay,0xe7,1,0]),'late-fast-fade');
      const endTick=193+delay;
      const gated=await play(score([],endTick),'gate-at-fade-end');
      const context=label+' PCM8 fade duration '+[mode,endTick].join('/');
      for (const [side,wave] of early.entries()) {
        assert.deepEqual(wave,late[side],context+' same end tick, side '+side);
        assert.ok(wave.some((value,i)=>value!==sustained[side][i]),context+' audible cutoff, side '+side);
        const sameGate=side===1 || play!==reference || endTick===195 || endTick===198;
        assert.equal(wave.every((v,i)=>v===gated[side][i]),sameGate,context+' explicit gate, side '+side);
      }
    }
  }
}
await compareFadeDurations('Tetorica',render);
if (process.argv[2]) await compareFadeDurations('MXDRVg',reference);

function singleAdpcmScore(notes,fadeSpeed){
  const end=[0xf1,0],tracks=Array.from({length:9},()=>[127,63,...end]);
  tracks[0]=[0xff,216,3,...(fadeSpeed===undefined?[]:[0xe7,1,fadeSpeed]),127,63,...end];
  tracks[8]=[0xfc,3,0xf8,8,...notes,...end];
  return assemble(tracks);
}

async function compareSingleAdpcmFade(label,play){
  for(const speed of [0,4]){
    const cutoff=4+11*((speed>>1)+2);
    for(const volume of [15,0,0xab]){
      // One note starts immediately before the cutoff, the next exactly on it.
      const prefix=[0xfb,volume,0xed,4,cutoff-2,0x82,0];
      const faded=await play(singleAdpcmScore([...prefix,0x82,15],speed),'cutoff');
      const control=await play(singleAdpcmScore([...prefix,15]),'cutoff-control');
      const start=Math.round((cutoff-1)*.01024*outputRate);
      assert.ok(rms(faded[0],start,start+900)>.001,label+' last admitted note sounds');
      for(let side=0;side<2;side++)
        assert.deepEqual(faded[side].subarray(0,48000),control[side].subarray(0,48000),label+' new note cutoff');
    }
  }
  for(const duration of [40,128]){
    const notes=[0xed,0,11,0x80,duration-1];
    const [faded]=await play(singleAdpcmScore(notes,0),'held');
    const [control]=await play(singleAdpcmScore(notes),'held-control');
    assert.deepEqual(faded.subarray(0,56000),control.subarray(0,56000),label+' held level and gate');
    if(duration===128) assert.ok(rms(faded,66000,68000)>.001,label+' held tail past sequencer end');
  }
}
await compareSingleAdpcmFade('Tetorica',render);
if(process.argv[2]) await compareSingleAdpcmFade('MXDRVg',reference);

// Bank 1, note 0 aliases bank 0, note 1. The two source samples sound different.
async function compareBankSwitch(label,play){
  const extended=new Uint8Array(bank.length+768),table=new DataView(extended.buffer);
  extended.set(bank.subarray(768),1536);
  for(let slot=0;slot<parts.length;slot++){
    table.setUint32(slot*8,new DataView(bank.buffer).getUint32(slot*8)+768);
    table.setUint32(slot*8+4,parts[slot].length);
  }
  extended.set(extended.subarray(8,16),96*8);
  function fixture(trackCount,control){
    const end=[0xf1,0],tracks=Array.from({length:trackCount},()=>[95,...end]);
    tracks[0]=[...(trackCount===16?[0xe8]:[]),0xff,216,95,...end];
    tracks[8]=[0xfb,15,0xfc,1,0x80,23,0xfd,control?0:1,
      control && trackCount===16?0x81:0x80,23,0xfd,0,0x80,23,23,...end];
    if(trackCount===16) tracks[9]=[0xfb,15,0xfc,2,0x80,71,23,...end];
    return assemble(tracks);
  }
  for(const count of [9,16]){
    const switched=await play(fixture(count,false),'bank-switch',extended);
    const control=await play(fixture(count,true),'bank-control',extended);
    for(let side=0;side<2;side++) assert.deepEqual(switched[side],control[side],label+' bank selection');
    assert.ok(rms(switched[0],12500,16500)>.001,label+' bank note sounds');
  }

  // Both parts use note 0. During the tie they exchange banks, then
  // retrigger independently. The alias control never issues a bank command.
  function tiedBanks(selection) {
    const end=[0xf1,0],tracks=Array.from({length:16},()=>[95,...end]);
    tracks[0]=[0xe8,0xff,216,95,...end];
    for (const [part,pan,initial,tick] of [[8,1,0,24],[9,2,1,40]]) {
      const next=1-initial, alias=selection==='aliases';
      const bankChange=[0xfd,next];
      tracks[part]=[0xfb,15,0xfc,pan,...(alias?[]:[0xfd,initial]),
        0xf7,0x80+(alias?initial:0),7,...(selection==='held'?bankChange:[]),
        0x80+(alias?initial:0),tick-9,...(selection==='retrigger'?bankChange:[]),
        0x80+(alias?next:0),47,...end];
    }
    return assemble(tracks);
  }
  const held=await play(tiedBanks('held'),'held-bank',extended);
  const retrigger=await play(tiedBanks('retrigger'),'deferred-bank',extended);
  const aliases=await play(tiedBanks('aliases'),'bank-note-aliases',extended);
  assert.deepEqual(held,retrigger,label+' held sample survives bank change');
  assert.deepEqual(held,aliases,label+' each retrigger selects the new bank sample');
  const unchanged=await play(tiedBanks('unchanged'),'fixed-banks',extended);
  for (const [side,from,to] of [[0,.28,.38],[1,.46,.60]]) {
    const start=Math.round(from*outputRate),end=Math.round(to*outputRate);
    assert.ok(rms(held[side],start,end)>.001);
    assert.notDeepEqual(held[side].subarray(start,end),unchanged[side].subarray(start,end));
  }
  console.log(label,'tied PCM8 bank exchange matched deferred and note-alias controls');

  // P switches during a fade while Q keeps its original sample on the right.
  // Bank 1 note 0 aliases bank 0 note 1; bank 1 note 1 is empty.
  for (const note of [0,1]) for (const delay of [0,5]) {
    function fadingBank(selection) {
      const end=[0xf1,0],tracks=Array.from({length:16},()=>[95,...end]);
      tracks[0]=[0xe8,0xff,216,3,0xe7,1,0,95,...end];
      tracks[9]=[0xfc,2,0xfb,15,0xed,0,0x80,95,...end];
      const held=selection==='held',deferred=selection==='deferred';
      const attack=held || deferred?[0x80+note,23]:selection==='alias' && note===0?[0x81,23]:[23];
      tracks[8]=[0xfc,1,0xfb,15,0xed,1,0xf7,0x80,7,...(held?[0xfd,1]:[]),
        0x80,15,...(deferred?[0xfd,1]:[]),0xf0,delay,...attack,0xf0,0,0xfd,0,0x80,47,...end];
      return assemble(tracks);
    }
    const run=selection=>play(fadingBank(selection),'fading-bank-'+selection,extended);
    const actual=await run('held');
    assert.deepEqual(actual,await run('deferred'),label+' bank latched on attack');
    assert.deepEqual(actual,await run('alias'),label+' bank sample or rest');
    const rest=await run('rest');
    assert.deepEqual(actual[1],rest[1],label+' other part retains its bank');
    assert.equal(actual[0].every((v,i)=>v===rest[0][i]),note===1,label+' bank slot audibility');
    assert.ok(rms(actual[0],24000,27000)>.0001,label+' original bank plays after return');
  }

  // An empty slot can start a tie chain even though it emits no PCM bytes.
  for (const trackCount of [9,16]) {
    function emptySlotScore(mode) {
      const end=[0xf1,0],tracks=Array.from({length:trackCount},()=>[95,...end]);
      const pcm8=trackCount===16;
      tracks[0]=[...(pcm8?[0xe8]:[]),0xff,216,95,...end];
      const first=mode==='rests'?[7]:[...(mode==='tied'?[0xf7]:[]),pcm8?0x81:0x83,7];
      tracks[8]=[0xfb,15,0xfc,1,0xfd,pcm8?1:0,...first,
        ...(mode==='rests'?[23]:[0x80,23]),0x80,31,...end];
      if (pcm8) tracks[9]=[0xfb,15,0xfc,2,0x82,63,...end];
      return assemble(tracks);
    }
    const tied=await play(emptySlotScore('tied'),'empty-tie',extended);
    const rests=await play(emptySlotScore('rests'),'empty-rests',extended);
    const untied=await play(emptySlotScore('untied'),'empty-untied',extended);
    assert.deepEqual(tied,rests,label+' empty tied slot stays silent until retrigger');
    assert.ok(rms(tied[0],16500,18000)>.001,label+' audible retrigger');
    assert.ok(rms(untied[0],6000,8000)>.001,label+' empty untied slot permits the next note');
  }
}
await compareBankSwitch('Tetorica',render);
if(process.argv[2]) await compareBankSwitch('MXDRVg',reference);

// Q4 gates an eight-tick note at tick 4. Use explicit rests, ties and Q8
// notes as controls so the expected score does not depend on key-on delay.
async function compareKeyDelay(label,play) {
  for (const count of [9,16]) {
    function fixture(notes) {
      const end=[0xf1,0],tracks=Array.from({length:count},()=>[95,...end]);
      tracks[0]=[...(count===16?[0xe8]:[]),0xff,216,95,...end];
      tracks[8]=[0xfb,15,0xfc,1,...notes,0x80,31,...end];
      if (count===16) tracks[9]=[0xfb,15,0xfc,2,0x81,63,...end];
      return assemble(tracks);
    }
    assert.deepEqual(await play(fixture([0xf8,8,0xf7,0x82,7,7,7]),'tied-rest'),
      await play(fixture([0xf8,8,0x82,15,7]),'explicit-tied-rest'),label+' held sample through first rest');
    for (const delay of [8,9,15,16,17,23,24,25]) {
      const restEnd=delay<16?16:24;
      const explicit=delay>=24?[23]:[delay-1,0x82,restEnd-delay-1,...(restEnd===16?[7]:[])];
      const actual=await play(fixture([0xf8,8,0xf0,delay,0x82,7,7,7,0xf0,0]),'rest-delay');
      const expected=await play(fixture([0xf8,8,...explicit]),'explicit-rest-delay');
      assert.ok(actual.every((wave,side)=>wave.length===expected[side].length &&
        wave.every((sample,i)=>sample===expected[side][i])),label+' rest delay='+delay+' tracks='+count);
    }
    // At tick 8 a second delayed note replaces the first. Its own deadline
    // can fall inside the note (tick 12) or in the following rest (tick 17).
    for (const nextDelay of [4,9]) {
      const start=8+nextDelay,stop=nextDelay<8?16:24;
      for (const slot of [1,3]) { // Slot 1 has a sample, slot 3 is empty.
        const explicit=slot===3?[23]:[start-1,0x80+slot,stop-start-1,...(stop===16?[7]:[])];
        const expected=await play(fixture([0xf8,8,...explicit]),'explicit-replacement');
        for (const firstDelay of [8,start-1,start,start+1,25]) {
          const phrase=[0xf8,8,0xf0,firstDelay,0x82,7,0xf0,nextDelay,0x80+slot,7,7,0xf0,0];
          const actual=await play(fixture(phrase),'pending-replacement');
          for (const [side,wave] of actual.entries()) {
            assert.ok(wave.length===expected[side].length && wave.every((v,i)=>v===expected[side][i]),
              label+' replacement: tracks='+count+' slot='+slot+' delays='+firstDelay+'/'+nextDelay+' side='+side);
          }
        }
      }
    }
    for (const tied of [false,true]) for (const delay of [3,4,5,7,8,9]) {
      const notes=[0xf8,4,0xf0,delay,...(tied?[0xf7]:[]),0x82,7,0xf0,0,0xf8,8,0x81,23];
      let control;
      if (delay>=8) control=[7,0x81,23];
      else if (!tied && delay<4) control=[delay-1,0x82,4-delay-1,3,0x81,23];
      else control=[delay-1,0xf7,0x82,8-delay-1,0x81,23];
      assert.deepEqual(await play(fixture(notes),'delayed-key'),
        await play(fixture([0xf8,8,...control]),'explicit-key'),
        label+' tracks='+count+' delay='+delay+' tie='+tied);
    }
  }
}
await compareKeyDelay('Tetorica',render);
if(process.argv[2]) await compareKeyDelay('MXDRVg',reference);

// Part P reads its settings at tick 9. Part Q stays on the right throughout.
async function comparePendingPcm8Settings(label,play) {
  function fixture(phrase) {
    const end=[0xf1,0],tracks=Array.from({length:16},()=>[95,...end]);
    tracks[0]=[0xe8,0xff,216,95,...end];
    tracks[8]=[0xfb,15,0xfc,1,0xed,4,0xf8,8,...phrase,...end];
    tracks[9]=[0xfb,15,0xfc,2,0x81,63,...end];
    return assemble(tracks);
  }
  const unchanged=await play(fixture([8,0x82,14]),'unchanged');
  for (const [name,settings] of [
    ['volume',[0xfb,8]],['pan',[0xfc,2]],['rate',[0xed,1]],
    ['combined',[0xfb,8,0xfc,2,0xed,1]]
  ]) {
    const waiting=await play(fixture([0xf0,9,0x82,7,...settings,15]),'pending-'+name);
    const explicit=await play(fixture([8,...settings,0x82,14]),'explicit-'+name);
    for (const [side,wave] of waiting.entries()) {
      assert.ok(wave.length===explicit[side].length && wave.every((v,i)=>v===explicit[side][i]),
        label+' pending '+name+' side '+side);
    }
    assert.ok(waiting.some((wave,side)=>wave.some((v,i)=>v!==unchanged[side][i])),
      label+' audible change to '+name);
  }
}
await comparePendingPcm8Settings('Tetorica',render);
if (process.argv[2]) await comparePendingPcm8Settings('MXDRVg',reference);

// P waits while either an earlier FM track or the later PCM8 Q track signals it.
// R supplies an independent right-side control even when P remains blocked.
function syncFixture(sender,send,receive,expectedTick){
  const end=[0xf1,0],tracks=Array.from({length:16},()=>[95,...end]);
  tracks[sender]=[...send,79,...end];
  tracks[0]=[0xe8,0xff,216,...tracks[0]];
  const note=[0x82,7];
  let phrase=[...receive,...note];
  if(expectedTick===null) phrase=[];
  else if(expectedTick!==undefined) phrase=[...(expectedTick?[expectedTick-1]:[]),...note];
  tracks[8]=[0xfb,15,0xfc,1,0xed,4,...phrase,63,...end];
  tracks[10]=[0xfb,15,0xfc,2,0x81,63,...end];
  return assemble(tracks);
}
async function compareSync(label,play){
  for(const sender of [0,9]){
    const next=Number(sender>8),signal=[0xef,8],wait=0xee;
    const cases=[
      ['late',[7,...signal],[wait],8+next],
      ['early',signal,[7,wait],8],
      ['same tick',signal,[wait],next],
      ['two early signals',[...signal,...signal],[7,wait,wait],null],
      ['two simultaneous signals',[7,...signal,...signal],[wait,wait],null],
      ['separate signals',[7,...signal,3,...signal],[wait,wait],12+next],
      ['no signal',[],[wait],null]
    ];
    // Sync blocks the score reader at tick 8, but the sample timer keeps running.
    const resume=16+next,end=resume+8;
    for (const delay of [8,13,resume,resume+2]) {
      const actual=await play(syncFixture(sender,[15,...signal],[0xf0,delay,0x82,7,wait,7,0xf0,0]),'pending-sync');
      const direct=await play(syncFixture(sender,[],[delay-1,0x82,end-delay-1]),'direct-sync');
      for (const [side,wave] of actual.entries())
        assert.ok(wave.every((v,i)=>v===direct[side][i]),label+' sync delay '+delay+' sender '+sender);
    }
    const blocked=await play(syncFixture(sender,[],[0xf0,13,0x82,7,wait]),'blocked-delay');
    const sustained=await play(syncFixture(sender,[],[12,0x82,50],undefined),'natural-end');
    // Compare through the natural sample end, before the control's next note.
    for (const [side,wave] of blocked.entries())
      assert.ok(wave.subarray(0,24000).every((v,i)=>v===sustained[side][i]),label+' unsignalled pending sample');
    for(const [name,send,receive,tick] of cases){
      const actual=await play(syncFixture(sender,send,receive),name);
      const expected=await play(syncFixture(sender,[],[],tick),'control');
      for(let side=0;side<2;side++) assert.deepEqual(actual[side],expected[side],label+' '+name+' '+sender);
    }
  }
}
await compareSync('Tetorica',render);
if(process.argv[2]) await compareSync('MXDRVg',reference);

// Compare onsets independently of loudness. Use the same PDX attack for all
// notes and leave a rest longer than its gate before measuring the next one.
if (process.argv[2]) {
  for (const timer of [200,229,248]) {
    const end=[0xf1,0], tracks=Array.from({length:16},()=>end);
    tracks[0]=[0xe8,0xff,timer,...end];
    tracks[9]=[0xfb,11,0xed,4,0xfc,2,...Array(3).fill([0x82,7,23]).flat(),...end];
    const bytes=assemble(tracks);
    const onsets=[];
    for (const play of [render,reference]) {
      const [,right]=await play(bytes,'onsets-'+timer);
      const times=[];
      let previous=-outputRate;
      for (let i=0;i<right.length;i++) {
        if (Math.abs(right[i])<=0.001) continue;
        if (i-previous>outputRate*0.02) times.push(i);
        previous=i;
      }
      assert.equal(times.length,3);
      onsets.push(times);
    }
    const offsets=onsets[1].map((at,i)=>at-onsets[0][i]);
    assert.ok(Math.max(...offsets)-Math.min(...offsets)<=4);
    console.log('Timer B',timer,'MXDRVg minus Synth onset (frames)',offsets);
  }

  const tracks=Array.from({length:16},()=>[0xf1,0]);
  tracks[0]=[0xe8,0xff,229,0xf1,0];
  tracks[9]=[0xfb,11,0xed,4,0xfc,2,0x80,95,95,0xf1,0];
  const single=Array.from({length:9},()=>[0xf1,0]);
  single[0]=tracks[0].slice(1); // Omit the PCM8 enable command.
  single[8]=tracks[9];
  const routes=[["PCM8 Q",tracks],["ADPCM P",single]];
  function sineBank(hz,amplitude) {
    const wave=Float32Array.from({length:rate},(_,i)=>amplitude*Math.sin(2*Math.PI*i*hz/rate));
    const encoded=encodeOki6258({channels:[wave],sampleRate:rate},rate).bytes;
    const pdx=new Uint8Array(768+encoded.length),table=new DataView(pdx.buffer);
    table.setUint32(0,768);
    table.setUint32(4,encoded.length);
    pdx.set(encoded,768);
    return pdx;
  }
  // The 200 ms RMS window contains whole cycles at these frequencies.
  // Use one midband reference for each engine and playback route.
  const response=new Map();
  for (const hz of [20,25,40,50,80,100,125,160,200,250,275,300,310,320,330,340,350,375,400,500,625,800,1000,1250,2500]) {
    const pdx=sineBank(hz,0.04);
    const volumes=hz===625 ? Array.from({length:16},(_,i)=>i) : [11];
    for (const volume of volumes) {
      tracks[9][1]=volume; // Both scores use the same ADPCM note commands.
      const levels=[];
      for (const [name,trackList] of routes) {
        const bytes=assemble(trackList),pair=[];
        for (const play of [render,reference]) {
          const [,right]=await play(bytes,'gain-'+hz+'-v'+volume,pdx);
          const first=right.findIndex(value=>Math.abs(value)>0.0001);
          assert.ok(first>=0 && first+13230<=right.length);
          const level=rms(right,first+4410,first+13230);
          assert.ok(level>0);
          pair.push(level);
        }
        levels.push(pair);
        console.log(name,hz,'Hz v'+volume,'Synth / MXDRVg levels',...pair,'MXDRVg / Synth RMS',pair[1]/pair[0]);
      }
      if(volume===11) response.set(hz,levels);
      console.log('PCM8 / single',hz,'Hz v'+volume,'Synth',levels[0][0]/levels[1][0],'MXDRVg',levels[0][1]/levels[1][1]);
    }
  }

  for (const [hz,levels] of response) {
    for (const [index,[name]] of routes.entries()) {
      const db=levels[index].map((value,i)=>20*Math.log10(value/response.get(1250)[index][i]));
      console.log('response',name,hz,'Hz relative to 1250 Hz (dB): Synth, MXDRVg',...db);
    }
  }

  // Q and R start the same sample on the same tick and pan to the right.
  // Compare each engine to its own solo, including raw output rail hits.
  for (const amplitude of [0.04,0.4]) {
    const pdx=sineBank(625,amplitude);
    for (let volume=0;volume<=15;volume++) {
      tracks[9][1]=volume;
      // The generated VGM uses 10-bit OKI output; the reference exports signed 16-bit audio.
      for (const [engine,play,min,max] of [['Synth',render,-512/2048,511/2048],
                                           ['MXDRVg',reference,-1,32767/32768]]) {
        const levels=[];
        for (const voices of [1,2]) {
          tracks[10]=voices===2 ? tracks[9] : [0xf1,0];
          const [,right]=await play(assemble(tracks),'clip-'+voices,pdx);
          const first=right.findIndex(value=>Math.abs(value)>0.0001);
          assert.ok(first>=0 && first+13230<=right.length);
          const window=right.subarray(first+4410,first+13230);
          const level=rms(window,0,window.length);
          assert.ok(level>0);
          levels.push(level);
          const rails=window.reduce((n,v)=>n+Number(v<=min || v>=max),0);
          console.log('clip',engine,amplitude,volume,voices,Math.min(...window),Math.max(...window),rails,level/levels[0]);
        }
      }
    }
  }

  // For this single sustained phrase, changing the summed PCM before encoding
  // isolates pre-gain. Keep MDX timing and the actual VGM/WASM decoder.
  for (const hz of [100,625,1250]) for (const amplitude of [0.04,0.4]) {
    const pdx=sineBank(hz,amplitude);
    const source=decodeOki6258(pdx.subarray(768));
    for (const [volume,step] of [[8,16],[11,32],[15,80]]) for (const voices of [1,2]) {
      tracks[9][1]=volume;
      tracks[10]=voices===2 ? tracks[9] : [0xf1,0];
      const bytes=assemble(tracks),timeline=compileMdxTimeline(bytes,pdx);
      assert.equal(timeline.samplesBySlot.size,1);
      const [[slot,original]]=timeline.samplesBySlot;
      const [,ref]=await reference(bytes,'gain-placement',pdx);
      const refStart=ref.findIndex(v=>Math.abs(v)>0.0001);
      assert.ok(refStart>=0);
      const refLevel=rms(ref,refStart+4410,refStart+13230);
      for (const pre of [1,1.25,2.5,5]) {
        const post=5/pre;
        const mix=Float32Array.from(source,v=>Math.fround(v*step/80)*voices*pre);
        const encoded=encodeOki6258({channels:[mix],sampleRate:rate},rate).bytes.subarray(0,original.length);
        // Gate truncation can pad the final nibble. The measured window ends well before it.
        if(pre===1) assert.deepEqual(encoded.subarray(0,2500),original.subarray(0,2500));
        timeline.samplesBySlot.set(slot,encoded);
        const [,right]=await renderVgm(encodeMdxTimeline(timeline));
        const first=right.findIndex(v=>Math.abs(v)>0.0001);
        assert.ok(first>=0 && first+13230<=right.length);
        const window=right.slice(first+4410,first+13230);
        let clipped=0;
        for(let i=0;i<window.length;i++) {
          const scaled=window[i]*post;
          if(Math.abs(scaled)>=1) clipped++;
          window[i]=Math.max(-1,Math.min(1,scaled));
        }
        console.log('placement',hz,amplitude,volume,voices,pre,post,refLevel,rms(window,0,window.length),clipped);
      }
    }
  }
}
