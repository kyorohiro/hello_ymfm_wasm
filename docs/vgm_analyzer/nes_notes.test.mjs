import {isOpl} from './opl_notes.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {createNesMonitor,applyNesWrite,describeNesNotes} from './nes_notes.js';
import {createGameboyMonitor,describeGameboyNotes} from './gameboy_notes.js';

test('NES live notes report pulse A4, preserve repeated keys and honor channel disable',()=>{
 const s=createNesMonitor();applyNesWrite(s,0x15,1);applyNesWrite(s,0,0xbf);applyNesWrite(s,2,253);applyNesWrite(s,3,8);
 const n=describeNesNotes(s)[0];assert(Math.abs(n.midi-69)<.05);assert.equal(n.trigger,1);
 applyNesWrite(s,3,8);assert.equal(describeNesNotes(s)[0].trigger,2);
 applyNesWrite(s,0x15,0);assert.equal(describeNesNotes(s)[0].midi,null);
});
test('Browser APU Note-ish reset and update support both NES and GB labels',()=>{
 const source=readFileSync(new URL('./vgm_analyzer.js',import.meta.url),'utf8');
 const start=source.indexOf('function updateApuNoteMonitor(');
 const end=source.indexOf('\n}',source.indexOf('function resetApuNoteChannels()'))+2;
 assert(start>0&&end>start);
 for(const chip of ['nes','gameboy']){
  const c=vm.createContext({isOpl,nesChannelMutes:Array(5).fill(false),currentChipKind:chip,apuNoteChannels:[],apuNoteMonitor:null,
   createNesMonitor,describeNesNotes,createGameboyMonitor,describeGameboyNotes,
   noteishHeader:{nesApuClock:1790000},songTimeMs:()=>0,pruneChannelNoteHistory(){},requestNoteishRender(){},
   buildMonitorChannel:()=>({noteHistory:[],noteMinMidi:null,noteMaxMidi:null})});
  vm.runInContext(source.slice(start,end),c);c.resetApuNoteChannels();
  assert.equal(c.apuNoteChannels[0].label,chip==='nes'?'NES CH1':'GB CH1');
  assert.equal(c.apuNoteChannels[2].apuType,chip==='nes'?'Triangle':'Wave');
  if(chip==='nes'){
   for(const [r,v] of [[0x15,1],[0,0xbf],[2,253],[3,8]])applyNesWrite(c.apuNoteMonitor,r,v);
   c.updateApuNoteMonitor();
   const expected=69+12*Math.log2(1790000/(16*254)/440);
   assert.equal(c.apuNoteChannels[0].toneMidi,expected);
  }
 }
});
test('FDS live UI adds its note row and sixth mute, then returns to standard APU',()=>{
 const source=readFileSync(new URL('./vgm_analyzer.js',import.meta.url),'utf8');
 const start=source.indexOf('function updateApuNoteMonitor('),end=source.indexOf('\n}',source.indexOf('function resetApuNoteChannels()'))+2;
 const c=vm.createContext({isOpl,currentChipKind:'nes',nesChannelMutes:Array(5).fill(false),apuNoteChannels:[],apuNoteMonitor:null,
  createNesMonitor,describeNesNotes,noteishHeader:{nesApuClock:(1789773|0x80000000)>>>0},
  songTimeMs:()=>0,pruneChannelNoteHistory(){},requestNoteishRender(){},buildMonitorChannel:()=>({noteHistory:[],noteMinMidi:null,noteMaxMidi:null})});
 vm.runInContext(source.slice(start,end),c);c.resetApuNoteChannels();
 assert.equal(c.apuNoteChannels.length,4);assert.equal(c.apuNoteChannels[3].label,'FDS');assert.equal(c.nesChannelMutes.length,6);
 for(const [r,v] of [[0x20,0xa0],[0x22,7],[0x23,4]])applyNesWrite(c.apuNoteMonitor,r,v);
 c.updateApuNoteMonitor();assert(Math.abs(c.apuNoteChannels[3].toneMidi-69)<.02);
 c.resetApuNoteChannels();assert.equal(c.apuNoteChannels[3].toneMidi,null);
 c.noteishHeader.nesApuClock=1789773;c.resetApuNoteChannels();assert.equal(c.apuNoteChannels.length,3);assert.equal(c.nesChannelMutes.length,5);
});

test('pulse expiry agrees with rendered APU samples; halted pulse sustains', async()=>{
 const {nesPulseLengthFixture}=await import('../../test/helpers/nes_pulse_length_fixture.mjs');
 const {NesApuAudioEngine}=await import('../js/nesapuaudioengine.js');
 const {extractNesNotes}=await import('./nes_notes.js');
 const {buffer,setup}=nesPulseLengthFixture(),[first,held]=extractNesNotes(buffer).channels;
 const engine=new NesApuAudioEngine();
 for(const [r,v] of setup)engine.writeNesApu(r,v);
 const end=first.notes[0].end;
 engine.processFrames(end-1);assert.equal(engine.apu.square1.lengthCounter,1);
 engine.processFrames(1);assert.equal(engine.apu.square1.lengthCounter,0);
 engine.processFrames(2000);
 assert.equal(engine.apu.square2.lengthCounter,40);
 assert.equal(engine.apu.square1.sampleValue,0);
 const pcm=engine.processFrames(1000).left;
 assert(Math.max(...pcm)-Math.min(...pcm)>.01);
 assert.deepEqual(held.notes.map(n=>[n.start,n.end]),[[0,88200]]);
 engine.dispose();
});

test('pulse counters follow frame-mode changes, halt/resume and disable across uneven waits',async()=>{
 const {NesApuAudioEngine}=await import('../js/nesapuaudioengine.js');
 const {createPulseLengths,writePulseLength,advancePulseLengths}=await import('./nes_pulse_length.js');
 for(const clock of [1789773,1662607]){
   const core=new NesApuAudioEngine({clock}),state=createPulseLengths(clock);
   const check=()=>assert.deepEqual(state.remaining,[core.apu.square1.lengthCounter,core.apu.square2.lengthCounter]);
   const write=(r,v)=>{core.writeNesApu(r,v);writePulseLength(state,r,v);check();};
   const advance=n=>{core.processFrames(n);advancePulseLengths(state,n);check();};
   write(21,3);write(0,0x18);write(4,0x38);write(3,0);write(7,0);
   advance(387);write(23,128);advance(1);advance(575);write(4,0x18);advance(44);
   write(23,0);advance(1799);write(0,0x38);advance(400);write(21,2);write(3,32);
   advance(1100);write(21,3);write(3,32);advance(501);write(23,128);advance(20000);
   core.dispose();
 }
});
