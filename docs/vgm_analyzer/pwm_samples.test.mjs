import test from 'node:test';
import assert from 'node:assert/strict';
import {createPwmSamples,renderPwmPreview,pwmCaptureJson,pwmCaptureWav} from './pwm_samples.js';
import {extractSamples} from './sample_explorer.js';
test('PWM stereo writes, same-time updates and Cycle changes survive capture',()=>{
 const p=createPwmSamples();p.write(0,5,0);p.write(1,100,0);p.write(2,75,5);p.write(3,25,5);
 p.write(2,50,7);p.write(2,100,7);p.write(1,200,8);p.finish(10,'end');
 const s=p.samples[0],pcm=renderPwmPreview(s);
 assert.deepEqual([...pcm.left],[.5,.5,1,0,0]);assert.deepEqual([...pcm.right],[-.5,-.5,-.5,-.75,-.75]);
 const json=JSON.parse(pwmCaptureJson(s,5));assert.equal(json.initialState.cycle,100);assert.deepEqual(json.times,[0,0,2,2,3]);
 const wav=pwmCaptureWav(s),v=new DataView(wav.buffer);assert.equal(v.getUint16(22,true),2);assert.equal(v.getUint32(24,true),44100);assert.equal(v.getUint32(40,true),20);
 assert.equal(v.getInt16(44,true),16384);assert.equal(v.getInt16(46,true),-16384);
});
test('window boundary carries both held values and does not create empty tail',()=>{
 const p=createPwmSamples();p.write(1,100,0);p.write(4,75,0);p.advance(441000);p.write(4,25,441000);p.finish(441002,'end');
 assert.equal(p.samples.length,2);assert.equal(p.events[1].startTime,441000);
 assert.equal(renderPwmPreview(p.samples[0]).right.at(-1),.5);
 assert.deepEqual([...renderPwmPreview(p.samples[1]).left],[-.5,-.5]);
 const q=createPwmSamples();q.write(1,100,0);q.write(4,75,0);q.advance(441000);q.finish(441000,'end');assert.equal(q.samples.length,1);
});
function file(commands){const b=new Uint8Array(256+commands.length),v=new DataView(b.buffer);b.set([86,103,109,32]);v.setUint32(8,0x171,true);v.setUint32(0x34,0xcc,true);v.setUint32(0x70,23011361,true);b.set(commands,256);return b;}
test('extractor captures direct and stream PWM writes through the same target',async()=>{
 const r=await extractSamples(file([0xb2,0x10,100,0xb2,0x40,75,0x71,
  0x67,0x66,3,4,0,0,0,25,0,50,0,0x90,0,0x11,0,4,0x91,0,3,1,0,
  0x92,0,0x44,0xac,0,0,0x95,0,0,0,0,0x71,0x66]));
 assert.equal(r.samples.length,1);assert.equal(r.samples[0].kind,'pwm');assert.deepEqual([...renderPwmPreview(r.samples[0]).left],[.5,.5,-.5,0]);
 assert.equal(r.events[0].endTime,4);
});

test('PWM monitor follows separate pulse registers and timed mono writes across a backward seek',async()=>{
 const {createPwmCursor}=await import('./pwm_monitor.js');
 const cursor=createPwmCursor(file([0xb2,0,5,0xb2,0x10,100,0xb2,0x21,2,0xb2,0x32,3,0x71,
   0x67,0x66,3,4,0,0,0,25,0,50,0,0x90,0,0x11,0,4,0x91,0,3,1,0,
   0x92,0,0x44,0xac,0,0,0x95,0,0,0,0,0x71,0x66]));
 assert.deepEqual(cursor.read(1),{clock:23011361,control:5,cycle:100,pulses:[258,515,null]});
 assert.deepEqual(cursor.read(3).pulses,[258,515,50]);
 assert.deepEqual(cursor.read(0).pulses,[258,515,null]);
});

test('early PWM-only mono logs get playback routing while raw writes and explicit mutes are preserved',async()=>{
 const {Ym2612VGM}=await import('../js/ym2612vgm.js');
 for(const [laterControl,expected] of [[[],0x305],[[0xb2,0,5,0xb2,3,0],0x300]]){
   const bytes=file([0xb2,3,0,0x90,0,0x11,0,4,...laterControl,0x66]);
   new DataView(bytes.buffer).setUint32(8,0x160,true);
   for(const playback of [false,true]){
     const parser=new Ym2612VGM(bytes);
     let applied;
     const event=parser.playStep({pwm:{legacyMonoPlayback:playback,writeRegister:(_,v)=>{applied=v;}}});
     assert.equal(event.value,0x300);
     assert.equal(applied,playback?expected:0x300);
   }
 }
});

test('PWM waveform retains the last 4410 stereo frames and restores both sides after rewinding',async()=>{
 const {createPwmCursor}=await import('./pwm_monitor.js');
 const write=(r,v)=>[0xb2,(r<<4)|(v>>8),v&255], wait=[0x61,0x74,0x11];
 const cursor=createPwmCursor(file([...write(0,5),...write(1,1000),...write(2,750),...wait,
   ...write(2,500),...write(3,750),...wait,...write(4,250),...wait,0x66]),true);
 const at=frame=>{
   const wave=cursor.read(frame);
   return [wave.left,wave.right].map(side=>side[(wave.end-1)%side.length]);
 };
 assert.deepEqual(at(4410),[.5,0]);
 const transition=cursor.read(4500);
 assert.equal(transition.left[(transition.end+300)%4410],.5);
 assert.deepEqual(at(8820),[0,.5]);
 assert.deepEqual(at(13230),[-.5,-.5]);
 assert.deepEqual(at(4410),[.5,0]);
});
