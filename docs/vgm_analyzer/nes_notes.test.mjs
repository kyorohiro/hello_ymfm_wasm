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

test('pulse and triangle counters follow frame-mode changes, halt/reload and disable across uneven waits',async()=>{
 const {NesApuAudioEngine}=await import('../js/nesapuaudioengine.js');
 const {createNesFrameCounters,writeNesFrameCounter,advanceNesFrameCounters}=await import('./nes_frame_counters.js');
 for(const clock of [1789773,1662607]){
   const core=new NesApuAudioEngine({clock}),state=createNesFrameCounters(clock);
   const check=()=>{
     assert.deepEqual(state.remaining,[core.apu.square1.lengthCounter,core.apu.square2.lengthCounter]);
     const tri=core.apu.triangle;
     assert.deepEqual([state.triangle.length,state.triangle.linear,state.triangle.pending],
       [tri.lengthCounter,tri.linearCounter,tri.lcHalt]);
   };
   const write=(r,v)=>{core.writeNesApu(r,v);writeNesFrameCounter(state,r,v);check();};
   const advance=n=>{core.processFrames(n);advanceNesFrameCounters(state,n);check();};
   write(8,0x82);write(11,24);advance(51);write(21,7);write(11,24);write(0,0x18);write(4,0x38);write(3,0);write(7,0);
   advance(387);write(23,128);advance(1);advance(575);write(8,0);write(4,0x18);advance(44);
   write(23,0);advance(1799);write(0,0x38);advance(400);write(21,2);write(3,32);
   advance(1100);write(21,3);write(3,32);advance(501);write(21,7);write(8,1);write(11,32);write(23,128);advance(20000);
   core.dispose();
 }
});

test('triangle intervals match the playback core gate and the stopped waveform phase',async()=>{
 const {nesTriangleGateFixture}=await import('../../test/helpers/nes_triangle_gate_fixture.mjs');
 const {extractNesNotes}=await import('./nes_notes.js');
 const {NesApuAudioEngine}=await import('../js/nesapuaudioengine.js');
 const {first,secondNote,buffer}=nesTriangleGateFixture();
 const notes=extractNesNotes(buffer).channels[2].notes;
 assert.equal(notes.length,2);assert.equal(notes[0].midi,notes[1].midi);
 const core=new NesApuAudioEngine(),tri=core.apu.triangle;
 let frame=0;
 const advanceTo=end=>{const block=core.processFrames(end-frame);frame=end;return block.left;};
 for(const [i,n] of notes.entries()){
   advanceTo(i*44100);
   for(const [r,v] of i?secondNote:first)core.writeNesApu(r,v);
   advanceTo(n.start-1);assert.equal(tri.sampleCondition,false);
   advanceTo(n.start);assert.equal(tri.sampleCondition,true);
   const pcm=advanceTo(n.end-1);assert(Math.max(...pcm)-Math.min(...pcm)>.01);
   assert.equal(tri.sampleCondition,true);
   advanceTo(n.end);assert.equal(tri.sampleCondition,false);
   assert.equal(tri.linearCounter===0,i===0);assert.equal(tri.lengthCounter===0,i===1);
   const phase=tri.triangleCounter;advanceTo(n.end+100);assert.equal(tri.triangleCounter,phase);
 }
 core.dispose();
});

test('pulse sweep intervals match both playback oscillators, including opposite-direction overflow',async()=>{
 const {nesPulseSweepFixture}=await import('../../test/helpers/nes_pulse_sweep_fixture.mjs');
 const {extractNesNotes}=await import('./nes_notes.js');
 const {NesApuAudioEngine}=await import('../js/nesapuaudioengine.js');
 const {buffer,setup}=nesPulseSweepFixture();
 const channels=extractNesNotes(buffer).channels;
 const core=new NesApuAudioEngine();
 for(const [r,v] of setup)core.writeNesApu(r,v);
 let now=0;
 for(const [i,n] of channels[0].notes.filter(n=>n.key===1).entries()){
   core.processFrames(n.start-now);now=n.start;
   for(const [ch,square] of [core.apu.square1,core.apu.square2].entries()){
     const step=channels[ch].notes[i];
     assert.equal(step.start,now);
     assert(Math.abs(step.midi-(69+12*Math.log2(core.clock/(16*(square.progTimerMax+1)*440))))<1e-9);
   }
 }
 for(let ch=0;ch<2;ch++){
   core.reset();
   for(const [r,v] of setup)core.writeNesApu(r,v);
   core.setChannelMuted(ch,false);core.setChannelMuted(1-ch,true);
   core.processFrames(500);
   const pcm=core.processFrames(2500).left;
   const slope=pcm.map((v,i)=>i?v-pcm[i-1]:0),threshold=Math.max(...slope)*0.3,edges=[];
   for(let i=1;i<slope.length-1;i++){
     if(slope[i]>threshold && slope[i]>=slope[i-1] && slope[i]>slope[i+1])edges.push(i);
   }
   assert(edges.length>20);
   const hz=44100*(edges.length-1)/(edges.at(-1)-edges[0]);
   assert(Math.abs(hz-440*2**((channels[ch].notes[1].midi-69)/12))<0.5);
 }
 const monitor=createNesMonitor();
 for(const [r,v] of [[21,1],[0,0xb8],[1,0x81],[2,0],[3,14]])applyNesWrite(monitor,r,v);
 assert.equal(describeNesNotes(monitor)[0].keyOn,false);
 applyNesWrite(monitor,1,0x89);assert.equal(describeNesNotes(monitor)[0].keyOn,true);
 core.dispose();
});
