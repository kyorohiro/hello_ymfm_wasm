// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import factory from '../generated/huc6280_wasm.js';
import {Huc6280AudioEngine} from '../js/huc6280audioengine.js';
import {Huc6280Synth, Huc6280DirectTransport, HUC6280_CLOCK} from '../js/huc6280synth.js';
import {Huc6280Instrument} from './instrument.js';
import {waveShape, presetToCode} from './preset.js';
import {encodeDdaData} from './dda_pcm.js';

const wasmBinary=await readFile(new URL('../generated/huc6280_wasm.wasm',import.meta.url));
async function setup(t,rate=48000) {
  const core=await Huc6280AudioEngine.create({moduleFactory:()=>factory({wasmBinary}),clock:HUC6280_CLOCK,outputSampleRate:rate});
  const writes=[],original=core.writeHuc6280.bind(core);
  core.writeHuc6280=(register,value)=>{writes.push([register,value]);return original(register,value);};
  const instrument=new Huc6280Instrument(core);t.after(()=>instrument.dispose());
  return {instrument,core,writes};
}
const peak=data=>data.reduce((value,sample)=>Math.max(value,Math.abs(sample)),0);
const audible=pcm=>{assert(pcm.left.every(Number.isFinite));assert(peak(pcm.left)>.001);};
const period=(state,channel)=>(state.registers[channel][2]|state.registers[channel][3]<<8)||4096;
function noEnvelope(instrument) {const preset=instrument.read().preset;preset.envelope.enabled=false;instrument.loadPreset(preset);return preset;}
function recordedPreset(instrument,{reset=false,mainVolume=24}={}) {
  const preset=instrument.read().preset;preset.envelope.enabled=false;preset.volume=mainVolume;
  Object.assign(preset.lfo,{enabled:true,mode:'recorded',carrierPeriod:700,modulatorPeriod:913,frequency:7,depth:2,reset,
    output:{enabled:true,volume:19,pan:{left:13,right:15}}});
  return preset;
}

test('real WASM six-voice round robin steals oldest owner and ignores late releases',async t=>{
  const {instrument}=await setup(t);noEnvelope(instrument);
  assert.equal(peak(instrument.generateStereo(128).left),0);assert.equal(instrument.read().capacity,6);
  for(let ch=0;ch<6;ch++)assert.deepEqual(instrument.noteOn(`note${ch}`,60+ch),{channel:ch,stolenId:null});
  audible(instrument.generateStereo(4096));
  assert.deepEqual(instrument.noteOn('new',72),{channel:0,stolenId:'note0'});
  const before=instrument.read();assert.equal(instrument.noteOff('note0'),false);assert.deepEqual(instrument.read(),before);
  instrument.noteOff('note2');assert.deepEqual(instrument.noteOn('replacement',66),{channel:2,stolenId:null});
  assert.throws(()=>instrument.noteOn('new',70),/already active/);
  instrument.stop();assert.deepEqual(instrument.read().voices,[]);assert.equal(peak(instrument.generateStereo(128).left),0);
});

test('all edits validate before touching hardware, while extreme notes reach hardware endpoints',async t=>{
  const {instrument,writes}=await setup(t);noEnvelope(instrument);instrument.noteOn('held',60);
  const before=instrument.read(),count=writes.length;
  const invalid=structuredClone(before.preset);invalid.wave[31]=32;
  assert.throws(()=>instrument.setPreset(invalid));assert.throws(()=>instrument.loadPreset(invalid));
  assert.throws(()=>instrument.noteOn('',60));assert.throws(()=>instrument.noteOn('bad',128));assert.throws(()=>instrument.setPitch(Infinity));
  assert.equal(writes.length,count);assert.deepEqual(instrument.read(),before);
  instrument.stop();instrument.noteOn('lowest',0);instrument.setPitch(-24);
  assert.equal(instrument.read().registers[0][2],0);assert.equal(instrument.read().registers[0][3],0,'period0 encodes4096');
  instrument.stop();instrument.noteOn('highest',127);instrument.setPitch(24);audible(instrument.generateStereo(1024));
});

test('real hardware Noise is only CH5/CH6 and ignores chromatic key pitch',async t=>{
  const a=await setup(t),b=await setup(t);
  const preset=noEnvelope(a.instrument);preset.source='noise';a.instrument.loadPreset(preset);b.instrument.loadPreset(preset);
  assert.equal(a.instrument.read().capacity,2);
  assert.deepEqual(a.instrument.noteOn('low',12),{channel:4,stolenId:null});
  b.instrument.noteOn('high',100);a.instrument.setPitch(2);
  const first=a.instrument.generateStereo(4096),second=b.instrument.generateStereo(4096);audible(first);assert.deepEqual(first,second);
  assert.deepEqual(a.instrument.noteOn('two',64),{channel:5,stolenId:null});
  assert.deepEqual(a.instrument.noteOn('three',67),{channel:4,stolenId:'low'});assert.equal(a.instrument.noteOff('low'),false);
  const owners=a.instrument.read().voices;preset.noise.frequency=29;a.writes.length=0;a.instrument.setPreset(preset);
  assert.deepEqual(a.instrument.read().voices,owners);assert(a.writes.every(([register])=>register===0||register===7));
  audible(a.instrument.generateStereo(4096));
});

test('hardware LFO is CH2 to CH1 with muted modulator, pitch tracking and real PCM difference',async t=>{
  const plain=await setup(t),modulated=await setup(t);
  noEnvelope(plain.instrument);const preset=noEnvelope(modulated.instrument);preset.lfo.enabled=true;preset.lfo.depth=2;preset.lfo.frequency=32;
  modulated.instrument.loadPreset(preset);assert.equal(modulated.instrument.read().capacity,1);
  plain.instrument.noteOn('carrier',60);assert.deepEqual(modulated.instrument.noteOn('carrier',60),{channel:0,stolenId:null});
  const before=modulated.instrument.read();assert.equal(before.registers[1][4]&31,0);assert.equal(before.registers[1][4]&128,0);
  assert.deepEqual(before.registers[1].slice(2,4),before.registers[0].slice(2,4));
  const straight=plain.instrument.generateStereo(10000),vibrato=modulated.instrument.generateStereo(10000);audible(vibrato);assert.notDeepEqual(straight.left,vibrato.left);
  modulated.instrument.setPitch(2);const pitched=modulated.instrument.read();assert.deepEqual(pitched.voices,before.voices);
  assert.deepEqual(pitched.registers[1].slice(2,4),pitched.registers[0].slice(2,4));
  preset.lfo.frequency=8;preset.lfo.depth=3;modulated.instrument.setPreset(preset);assert.equal(modulated.instrument.read().voices.length,1);
  assert.deepEqual(modulated.instrument.noteOn('new',64),{channel:0,stolenId:'carrier'});assert.equal(modulated.instrument.noteOff('carrier'),false);
  modulated.instrument.stop();assert.equal(peak(modulated.instrument.generateStereo(128).left),0);
  preset.source='noise';modulated.instrument.loadPreset(preset);assert.equal(modulated.instrument.read().globals[9],0,'inactive LFO retained in preset but disabled for Noise');
});

test('live volume/pan/pitch preserve held channels, and combined wave/volume replacement still stops them',async t=>{
  const {instrument}=await setup(t);const preset=noEnvelope(instrument);instrument.noteOn('held',60);
  const owners=instrument.read().voices;preset.pan={left:15,right:0};preset.volume=18;instrument.setPreset(preset);instrument.setPitch(2);
  assert.deepEqual(instrument.read().voices,owners);const pcm=instrument.generateStereo(2048);audible(pcm);assert.equal(peak(pcm.right),0);
  preset.volume=0;instrument.setPreset(preset);assert.equal(peak(instrument.generateStereo(1024).left),0);
  preset.volume=24;preset.wave=waveShape('square');instrument.setPreset(preset);assert.deepEqual(instrument.read().voices,[]);
  assert.equal(instrument.noteOff('held'),false);instrument.noteOn('square',60);audible(instrument.generateStereo(1024));
});

test('32-point wave edits preserve held owners, pitch and running software attack/release in actual WASM',async t=>{
  const {instrument,writes}=await setup(t),preset=instrument.read().preset;
  preset.envelope={enabled:true,attack:.1,decay:0,sustain:1,release:.08};instrument.loadPreset(preset);
  instrument.noteOn('held',60);instrument.noteOn('other',67);instrument.setPitch(2);
  instrument.generateStereo(2400);const owners=instrument.read().voices;
  const slots=instrument.slots.slice(),before=slots.map(voice=>voice&&({...voice,envelope:{...voice.envelope}}));
  const frame=instrument.frame,cursor=instrument.cursor,sequence=instrument.sequence,periods=instrument.read().registers.map(r=>r.slice(2,4));
  // The original logical noteOn must not be called as an upload workaround.
  instrument.noteOn=()=>{throw new Error('A wave edit must not create a new logical note');};
  preset.wave=waveShape('square');writes.length=0;instrument.setPreset(preset);
  assert.deepEqual(instrument.read().voices,owners);assert.equal(instrument.frame,frame);
  assert.equal(instrument.cursor,cursor);assert.equal(instrument.sequence,sequence);
  assert.equal(instrument.pitch,2);assert.deepEqual(instrument.read().registers.map(r=>r.slice(2,4)),periods);
  for(let channel=0;channel<6;channel++) {
    assert.equal(instrument.slots[channel],slots[channel]);assert.deepEqual(instrument.slots[channel],before[channel]);
    assert.equal(instrument.read().registers[channel][4]&128,channel<2?128:0);
  }
  assert(!writes.some(([register])=>[2,3,7,8,9].includes(register)),'no retune or Noise/LFO reset');
  const level=instrument.read().registers[0][4]&31;
  assert(level>0&&level<31);audible(instrument.generateStereo(4800));
  assert((instrument.read().registers[0][4]&31)>level,'attack proceeds from the original start time');
  instrument.noteOff('held');instrument.noteOff('other');instrument.generateStereo(960);
  const release=instrument.slots.map(voice=>voice&&({...voice,envelope:{...voice.envelope}}));
  preset.wave=waveShape('triangle');instrument.setPreset(preset);
  assert.deepEqual(instrument.slots,release,'release age and level are retained');
  assert.equal(instrument.read().tails.length,2);audible(instrument.generateStereo(960));instrument.generateStereo(4000);
  assert.equal(instrument.read().tails.length,0);assert.equal(peak(instrument.generateStereo(128).left),0);
  preset.wave=waveShape('saw');instrument.setPreset(preset);
  assert.equal(instrument.read().voices.length,0);assert(instrument.read().registers.slice(0,6).every(r=>!(r[4]&128)));
  assert.equal(peak(instrument.generateStereo(128).left),0,'an edit cannot resurrect completed tails');
});

test('LFO carrier/modulator wave edits restore only prior pair gates and leave the other waveform channel alone',async t=>{
  for(const outputEnabled of [false,true]) {
    const {instrument,writes}=await setup(t),preset=recordedPreset(instrument);
    preset.envelope={enabled:true,attack:0,decay:0,sustain:.7,release:.04};
    preset.lfo.output.enabled=outputEnabled;instrument.loadPreset(preset);instrument.noteOn('pair',60);instrument.generateStereo(1024);
    const owner=instrument.slots[0],before={...owner,envelope:{...owner.envelope}},state=instrument.read();
    for(const target of ['modulator','carrier']) {
      if(target==='modulator')preset.lfo.wave=waveShape('square');else preset.wave=waveShape('triangle');
      const selectedBefore=instrument.synth._getState().selectedChannel;
      writes.length=0;instrument.setPreset(preset);
      assert.equal(instrument.slots[0],owner);assert.deepEqual(owner,before);
      assert.equal(instrument.read().registers[0][4]&128,128);
      assert.equal(instrument.read().registers[1][4]&128,outputEnabled?128:0);
      assert.deepEqual(instrument.read().globals.slice(1),state.globals.slice(1));assert.deepEqual(instrument.read().registers.map(r=>r.slice(2,4)),state.registers.map(r=>r.slice(2,4)));
      let selected=selectedBefore,uploads=[];
      // Derive upload targets from channel selects before wave-data writes.
      for(const [register,value] of writes){if(register===0)selected=value&7;else if(register===6)uploads.push(selected);}
      assert(uploads.length>0);
      if(target==='modulator')assert(uploads.every(channel=>channel===1));
      else assert(uploads.every(channel=>channel!==1));
      audible(instrument.generateStereo(512));
    }
    instrument.noteOff('pair');instrument.generateStereo(256);
    preset.lfo.wave=waveShape('saw');instrument.setPreset(preset);assert.equal(instrument.read().tails.length,1);
    instrument.generateStereo(3000);assert.equal(instrument.read().tails.length,0);
    assert.equal(instrument.read().registers[1][4]&128,0);assert.equal(peak(instrument.generateStereo(128).left),0);
  }
});

test('dormant wave changes do not touch active Noise or a disabled LFO wave, and invalid edits do not gate held notes',async t=>{
  for(const source of ['wave','noise']) {
    const {instrument,writes}=await setup(t),preset=noEnvelope(instrument);preset.source=source;instrument.loadPreset(preset);
    instrument.noteOn('owner',60);instrument.generateStereo(1024);const voices=instrument.read().voices;
    preset.lfo.wave=waveShape('square');if(source==='noise')preset.wave=waveShape('triangle');
    writes.length=0;instrument.setPreset(preset);assert.deepEqual(writes,[]);assert.deepEqual(instrument.read().voices,voices);
    const before=instrument.read(),invalid=structuredClone(preset);invalid.lfo.wave[2]=32;
    assert.throws(()=>instrument.setPreset(invalid));assert.deepEqual(instrument.read(),before);assert.deepEqual(writes,[]);
    instrument.noteOff('owner');assert.equal(peak(instrument.generateStereo(128).left),0);
  }
});

test('wave upload does not resurrect an expired release between envelope quanta or a disabled gate',async t=>{
  const {instrument}=await setup(t),preset=instrument.read().preset;
  preset.envelope={enabled:true,attack:0,decay:0,sustain:1,release:.001};instrument.loadPreset(preset);
  instrument.noteOn('short',60);instrument.generateStereo(1);instrument.noteOff('short');instrument.generateStereo(48);
  assert.equal(instrument.read().tails.length,1,'retirement waits for the next 16-frame envelope quantum');
  const frame=instrument.frame;preset.wave=waveShape('square');instrument.setPreset(preset);
  assert.equal(instrument.frame,frame);assert.equal(instrument.read().tails.length,0);
  assert.equal(instrument.read().registers[0][4]&128,0);assert.equal(peak(instrument.generateStereo(128).left),0);
  preset.envelope.enabled=false;instrument.loadPreset(preset);instrument.noteOn('disabled',60);instrument.synth.keyOff(0);
  const owner=instrument.read().voices;preset.wave=waveShape('saw');instrument.setPreset(preset);
  assert.deepEqual(instrument.read().voices,owner);assert.equal(instrument.read().registers[0][4]&128,0);
  assert.equal(peak(instrument.generateStereo(128).left),0);assert.equal(instrument.noteOff('disabled'),true);
});

test('dormant Wave edits retain active DDA position and never restart an ended one-shot',async t=>{
  const {instrument,writes}=await setup(t),preset=noEnvelope(instrument);
  preset.source='dda';preset.dda.data=encodeDdaData(Uint8Array.from({length:16},(_,i)=>i&1?31:0));
  preset.dda.sampleRate=5512.5;preset.dda.loop=true;instrument.loadPreset(preset);instrument.noteOn('pcm',60);
  instrument.generateStereo(37);const slot=instrument.slots[0],before=structuredClone(slot),frame=instrument.frame;
  preset.wave=waveShape('triangle');preset.lfo.wave=waveShape('square');writes.length=0;instrument.setPreset(preset);
  assert.equal(instrument.slots[0],slot);assert.deepEqual(slot,before);assert.equal(instrument.frame,frame);assert.deepEqual(writes,[]);
  audible(instrument.generateStereo(512));instrument.stop();
  preset.dda.loop=false;instrument.loadPreset(preset);instrument.noteOn('ended',60);instrument.generateStereo(1000);
  assert.equal(instrument.read().dda.voices[0].ended,true);const ended=structuredClone(instrument.slots[0]);
  preset.wave=waveShape('saw');writes.length=0;instrument.setPreset(preset);
  assert.deepEqual(instrument.slots[0],ended);assert.deepEqual(writes,[]);assert.equal(instrument.read().registers[0][4]&128,0);
  assert.equal(peak(instrument.generateStereo(128).left),0);assert.equal(instrument.noteOff('ended'),true);
});

test('software ADSR releases held owners with an audible tail, then reaches exact silence',async t=>{
  const {instrument}=await setup(t);const preset=instrument.read().preset;
  preset.envelope={enabled:true,attack:.02,decay:.03,sustain:.25,release:.1};instrument.loadPreset(preset);instrument.noteOn('soft',60);
  const attack=instrument.generateStereo(960).left;assert(peak(attack.slice(0,100))<peak(attack.slice(800))*.7);
  instrument.generateStereo(1600);const sustain=instrument.generateStereo(1024).left;assert(peak(sustain)<peak(attack)*.5);
  instrument.noteOff('soft');assert.equal(instrument.read().voices.length,0);assert.equal(instrument.read().tails.length,1);
  audible(instrument.generateStereo(1024));instrument.generateStereo(5000);assert.equal(instrument.read().tails.length,0);
  assert.equal(peak(instrument.generateStereo(128).left),0);
});

test('software envelope uses a fixed render timeline across arbitrary chunk sizes and reused IDs',async t=>{
  const a=await setup(t),b=await setup(t);const preset=a.instrument.read().preset;
  preset.envelope={enabled:true,attack:.015,decay:.025,sustain:.4,release:.05};a.instrument.loadPreset(preset);b.instrument.loadPreset(preset);
  a.instrument.noteOn('id',60);b.instrument.noteOn('id',60);
  const all=a.instrument.generateStereo(4096).left,part=new Float32Array(4096);
  let offset=0;while(offset<part.length){const n=Math.min(7,part.length-offset);part.set(b.instrument.generateStereo(n).left,offset);offset+=n;}
  assert.deepEqual(part,all);
  a.instrument.noteOff('id');a.instrument.noteOn('id',64);a.instrument.generateStereo(4096);
  assert.equal(a.instrument.read().voices[0].id,'id','retiring an earlier tail cannot remove new ID ownership');
  const exported=a.instrument.read().preset;exported.wave[0]=31;assert.notEqual(a.instrument.read().preset.wave[0],31);
  a.instrument.dispose();assert.throws(()=>a.instrument.read(),/disposed/);assert.equal(a.core.handle,0);
});

test('recorded LFO pairs render exact raw-register PCM at C4, including held reset and independent CH2 output',async t=>{
  for(const reset of [false,true]) for(const mainVolume of [24,0]) {
    const {instrument}=await setup(t),preset=recordedPreset(instrument,{reset,mainVolume});
    const raw=await Huc6280AudioEngine.create({moduleFactory:()=>factory({wasmBinary}),clock:HUC6280_CLOCK,outputSampleRate:48000});
    t.after(()=>raw.dispose());
    const write=(register,value)=>raw.writeHuc6280(register,value);
    write(1,255);
    for(const [channel,wave,level,pan,step] of [[0,preset.wave,preset.volume,preset.pan,700],
      [1,preset.lfo.wave,19,preset.lfo.output.pan,913]]) {
      write(0,channel);write(4,64);write(4,0);
      for(const sample of wave)write(6,sample);
      write(5,pan.left<<4|pan.right);write(2,step&255);write(3,step>>8);write(4,level);
    }
    write(8,7);write(9,2|(reset?128:0));
    write(0,1);write(4,147);write(0,0);write(4,128|mainVolume);
    instrument.loadPreset(preset);instrument.noteOn('recorded',60);
    const actual=instrument.generateStereo(4096),expected=raw.processFrames(4096);
    assert.deepEqual(actual,expected);
    if (reset && mainVolume === 0) assert.equal(peak(actual.left),0,'reset holds the centered first modulator sample');
    else audible(actual);
    const state=instrument.read();assert.equal(period(state,0),700);assert.equal(period(state,1),913);
    assert.equal(state.registers[1][4],147);assert.equal(state.globals[9],2|(reset?128:0));
    instrument.noteOff('recorded');assert.equal(peak(instrument.generateStereo(128).left),0);
    assert.equal(instrument.read().registers[1][4]&128,0);
  }
});

test('recorded periods transpose only the carrier, update live and encode 4096 as register zero',async t=>{
  const {instrument}=await setup(t),preset=recordedPreset(instrument);
  instrument.loadPreset(preset);instrument.noteOn('owner',60);
  const owner=instrument.read().voices;
  instrument.setPitch(12);let state=instrument.read();assert.equal(period(state,0),350);assert.equal(period(state,1),913);
  instrument.setPitch(0);preset.lfo.carrierPeriod=800;preset.lfo.modulatorPeriod=4096;
  preset.lfo.frequency=9;preset.lfo.depth=3;preset.lfo.reset=true;
  preset.lfo.output.volume=14;preset.lfo.output.pan={left:0,right:15};instrument.setPreset(preset);
  state=instrument.read();assert.deepEqual(state.voices,owner);
  assert.equal(period(state,0),800);assert.deepEqual(state.registers[1].slice(2,4),[0,0]);
  assert.equal(state.globals[8],9);assert.equal(state.globals[9],131);
  assert.equal(state.registers[1][4],142);assert.equal(state.registers[1][5],15);
  preset.lfo.carrierPeriod=4096;instrument.setPreset(preset);
  assert.deepEqual(instrument.read().registers[0].slice(2,4),[0,0]);
  instrument.setPitch(-24);assert.equal(period(instrument.read(),0),4096);
  instrument.stop();instrument.noteOn('octave',72);
  assert.equal(period(instrument.read(),0),4096,'negative two-octave bend is retained');
  instrument.setPitch(0);assert.equal(period(instrument.read(),0),2048);assert.equal(period(instrument.read(),1),4096);
});

test('paired CH2 owner follows stealing and software release without a stuck modulator or obsolete release',async t=>{
  const {instrument}=await setup(t),preset=recordedPreset(instrument,{mainVolume:0});
  preset.envelope={enabled:true,attack:0,decay:0,sustain:1,release:.04};instrument.loadPreset(preset);
  instrument.noteOn('old',60);audible(instrument.generateStereo(1024));
  assert.deepEqual(instrument.noteOn('new',64),{channel:0,stolenId:'old'});
  assert.equal(instrument.noteOff('old'),false);assert.equal(instrument.read().registers[1][4]&128,128);
  instrument.noteOff('new');assert.equal(instrument.read().voices.length,0);assert.equal(instrument.read().tails.length,1);
  audible(instrument.generateStereo(256));instrument.generateStereo(2048);
  assert.equal(instrument.read().tails.length,0);assert.equal(instrument.read().registers[1][4]&128,0);
  assert.equal(peak(instrument.generateStereo(128).left),0);
  instrument.noteOn('stop',60);instrument.stop();assert.equal(instrument.read().registers[1][4]&128,0);
  assert.equal(peak(instrument.generateStereo(128).left),0);
});

test('LFO mode and CH2 output routing edits stop both voices while v1 playback keeps the old follow behavior',async t=>{
  const {instrument}=await setup(t),preset=recordedPreset(instrument);
  instrument.loadPreset(preset);instrument.noteOn('recorded',60);
  preset.lfo.mode='follow';instrument.setPreset(preset);assert.equal(instrument.read().voices.length,0);
  assert.equal(instrument.read().registers[1][4]&128,0);
  instrument.noteOn('follow',69);assert.equal(period(instrument.read(),0),period(instrument.read(),1));
  preset.lfo.output.enabled=false;instrument.setPreset(preset);assert.equal(instrument.read().voices.length,0);
  instrument.noteOn('muted',60);assert.equal(instrument.read().registers[1][4]&128,0);
  preset.lfo.enabled=false;instrument.setPreset(preset);instrument.noteOn('plain0',60);instrument.noteOn('plain1',64);
  assert.equal(instrument.read().voices.length,2);assert.equal(instrument.read().registers[1][4]&128,128);
  instrument.noteOff('plain0');assert.equal(instrument.read().registers[1][4]&128,128,'ordinary CH2 keeps its own owner');
  const old=instrument.read().preset;old.version=1;delete old.dda;old.lfo={enabled:true,frequency:32,depth:1,wave:waveShape('sine')};
  instrument.loadPreset(old);instrument.noteOn('legacy',60);instrument.setPitch(2);
  assert.equal(period(instrument.read(),0),period(instrument.read(),1));assert.equal(instrument.read().registers[1][4]&128,0);
});

test('copied recorded LFO JavaScript reproduces the paired instrument PCM through the actual chip API',async t=>{
  for(const reset of [false,true]) {
    const {instrument}=await setup(t),preset=recordedPreset(instrument,{reset});
    preset.wave=waveShape('triangle');preset.lfo.wave=waveShape('square');preset.lfo.carrierPeriod=4096;
    instrument.loadPreset(preset);instrument.noteOn('copy-reference',60);
    const core=await Huc6280AudioEngine.create({moduleFactory:()=>factory({wasmBinary}),clock:HUC6280_CLOCK,outputSampleRate:48000});
    const pce=new Huc6280Synth({transport:new Huc6280DirectTransport(core)});pce.initialize();
    t.after(()=>{pce.dispose();core.dispose();});
    const code=presetToCode(preset);vm.runInNewContext(code,{pce});
    assert.deepEqual(core.processFrames(4096),instrument.generateStereo(4096));
    pce.keyOff(0);pce.keyOff(1);assert.equal(peak(core.processFrames(128).left),0);
  }
});

test('Overview preserves 32 actual DDA writes per channel, independent of wave RAM',async t=>{
  const {instrument}=await setup(t);
  instrument.synth.setDda(1,true);
  for(let i=0;i<40;i++)instrument.synth.writeDda(1,i&31);
  const snapshot=instrument.observeEditor();
  assert.deepEqual(snapshot.dacHistory[1],Array.from({length:32},(_,i)=>(8+i)&31));
  assert.deepEqual(snapshot.dacHistory[2],[]);
  instrument.synth.setDda(1,false);assert.equal(instrument.observeEditor().dacHistory,undefined);
});

test('keyboard tremolo uses audio frames, keeps CH and cancels on release during gap',async t=>{
  const {instrument:i}=await setup(t);noEnvelope(i);
  i.setKeyboardTremolo({mode:'on-off',onMs:20,offMs:10});
  i.noteOn('held',60,3);
  const gate=()=>Boolean(i.observeEditor().registers[3][4]&128);
  i.generateStereo(960);assert(gate());
  i.generateStereo(1);assert(!gate());
  i.generateStereo(479);assert(!gate());
  i.generateStereo(1);assert(gate());
  i.generateStereo(960);assert(!gate());
  assert(i.noteOff('held'));i.generateStereo(3000);assert(!gate());assert.equal(i.voices.size,0);
});

test('Key On omits key off and zero gap writes off then on in the same frame',async t=>{
  const {instrument:i,writes}=await setup(t);noEnvelope(i);
  for(const mode of ['on','on-off']){
    i.setKeyboardTremolo({mode,onMs:20,offMs:0});
    i.noteOn('held',60);writes.length=0;
    i.generateStereo(961);
    assert.deepEqual(writes.filter(([reg])=>reg===4).map(([,v])=>v>>7),mode==='on'?[1]:[0,1]);
    i.stop();writes.length=0;i.generateStereo(2000);assert.equal(writes.length,0);
  }
});

test('tremolo restarts a finished DDA one-shot and Normal cancels future triggers',async t=>{
  const {instrument:i}=await setup(t);const p=noEnvelope(i);p.source='dda';p.dda.loop=false;
  p.dda.data=encodeDdaData(Uint8Array.of(31,0,31,0));i.loadPreset(p);
  i.setKeyboardTremolo({mode:'on-off',onMs:20,offMs:10});
  i.noteOn('held',60);i.generateStereo(1440);assert(i.slots[0].ended);
  i.generateStereo(1);assert(!i.slots[0].ended);
  i.setKeyboardTremolo({mode:'normal',onMs:20,offMs:10});
  i.generateStereo(1440);assert(i.slots[0].ended);
});

test('Code takeover and blur cancel keyboard repeats without touching Code notes',async t=>{
  const {instrument:i,writes}=await setup(t);noEnvelope(i);
  const {session}=i.beginCode();
  i.setKeyboardTremolo({mode:'on-off',onMs:20,offMs:10});
  i.noteOn('held',60,0);i.generateStereo(1000);
  i.code(session,'noteOn',[0,64]);assert(!i.noteOff('held'));
  i.noteOn('other',62,1);i.releaseKeyboard();writes.length=0;
  i.generateStereo(5000);
  assert(!writes.some(([reg])=>reg===4));assert(i.read().registers[0][4]&128);
});

test('held Auto noise follows frequency and volume while source changes cancel repetition',async t=>{
  const {instrument:i}=await setup(t);const p=noEnvelope(i);p.source='noise';i.loadPreset(p);
  i.setKeyboardTremolo({mode:'on-off',onMs:20,offMs:10});
  i.noteOn('held',60);p.noise.frequency=17;p.volume=13;i.setPreset(p);
  const r=i.read().registers[4];assert.equal(r[7]&31,17);assert.equal(r[4]&31,13);
  i.generateStereo(961);assert(!(i.read().registers[4][4]&128));
  p.source='wave';i.setPreset(p);i.generateStereo(1440);
  assert.equal(i.voices.size,0);assert(!(i.read().registers[4][4]&128));
});

test('paired LFO repeats reopen both gates and a Wave upload leaves the gap closed',async t=>{
  const {instrument:i}=await setup(t);const p=noEnvelope(i);p.lfo.enabled=true;p.lfo.output.enabled=true;i.loadPreset(p);
  i.setKeyboardTremolo({mode:'on-off',onMs:20,offMs:10});i.noteOn('held',60);
  const gates=()=>i.read().registers.slice(0,2).map(r=>r[4]>>7);
  i.generateStereo(961);assert.deepEqual(gates(),[0,0]);
  p.wave[0]^=1;i.setPreset(p);assert.deepEqual(gates(),[0,0]);
  i.generateStereo(480);assert.deepEqual(gates(),[1,1]);
  i.noteOff('held');i.generateStereo(1500);assert.deepEqual(gates(),[0,0]);
});

test('DDA preview reads only the selection, moves its loop live and leaves keyboard playback intact',async t=>{
  const {instrument,writes}=await setup(t),preset=noEnvelope(instrument);
  preset.source='dda';
  Object.assign(preset.dda,{data:encodeDdaData([1,2,3,4,5,6,7,8]),sampleRate:48000,rootNote:60,speed:1,loop:false});
  instrument.loadPreset(preset);
  const range={start:2,end:5,loop:true};
  for(const invalid of [{start:-1},{end:9},{start:5},{end:3.2},{loop:1}]){
    assert.throws(()=>instrument.noteOn('bad',60,undefined,{...range,...invalid}),/preview range/);
  }
  writes.length=0;
  instrument.noteOn('preview',60,undefined,range);
  instrument.generateStereo(5);
  assert.deepEqual(writes.filter(([reg])=>reg===6).map(([,value])=>value),[3,4,5,3,4]);
  const position=()=>instrument.read().dda.voices.find(v=>v.id==='preview')?.position;
  assert.equal(position(),4);
  instrument.updateDdaPreview('preview',{...range,start:3});
  assert.equal(position(),4);
  instrument.updateDdaPreview('preview',{...range,start:6,end:8});
  assert.equal(position(),6);
  instrument.noteOn('held',60);
  instrument.updateDdaPreview('preview',{start:6,end:8,loop:false});
  instrument.generateStereo(2);
  assert.equal(instrument.updateDdaPreview('preview',range),false);
  assert.equal(instrument.updateDdaPreview('held',range),false);
  assert.equal(position(),undefined);
  assert.equal(instrument.read().dda.voices[0].position,2);
  assert.deepEqual(instrument.read().preset,preset);
});
