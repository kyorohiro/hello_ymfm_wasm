// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {disassemble,songEntry} from './sequence.js';
import {pulse} from './instrument.js';
import {observe,analyze} from './observe.js';
import {captureGbs} from '../vgm_analyzer/gbs/driver.js';
import {Ym2612VGM} from '../js/ym2612vgm.js';

test('song pointer order and subarray offset',()=>{
  assert.deepEqual(songEntry(Uint8Array.of(0,1,2,3,4,5,6).subarray(1)),{ch2:513,ch1:1027,ch3:1541});
  assert.throws(()=>songEntry(new Uint8Array(5)));
});
test('channel determines E0 size and unknown bytes stop decoding',()=>{
  const data=Uint8Array.of(224,1,211,255);
  assert.deepEqual(disassemble(data,3).map(r=>r.pc),[0,2,3]);
  assert.deepEqual(disassemble(data,1)[0].args,[54017]);
  assert.equal(disassemble(Uint8Array.of(236,255),2).length,1);
  assert.throws(()=>disassemble(Uint8Array.of(233,255),2),/Truncated/);
  assert.deepEqual(disassemble(Uint8Array.of(234,3,233,2,80),2).map(r=>r.args),[[3],[0x5002]]);
  assert.throws(()=>disassemble(Uint8Array.of(235,0,2),1));
  assert.deepEqual(disassemble(Uint8Array.of(235,1,2,3),2)[0].args,[1,770]);
});
test('pulse generates a CH2 trigger and DAC cut',()=>{
  const log=[],i=pulse((r,v)=>log.push([r,v]));
  i.noteOn(69);i.noteOff();
  assert.deepEqual(log,[[6,128],[7,131],[8,214],[9,134],[7,0]]);
  assert.throws(()=>i.noteOn(200));
});
test('exclude same timestamp and writes after DAC off',()=>{
  const w=(register,value)=>({register,value}),wait={type:'wait',samples:441};
  const events=[[w(22,128),w(20,119),w(21,255),w(2,240),w(4,128),w(3,1)],
    [wait,w(1,64),w(3,2),w(2,0),w(3,3),w(32,0)],[{type:'wait',samples:44100}]];
  const a=observe(()=>events.shift(),1);
  assert.deepEqual(a.channels[0],{triggers:1,after:3,duty:1,levelWrites:1,pitch:1,firstPitch:441});
  assert.equal(a.waveBytes,1);
  const part=a.intervals[0][0];
  assert.equal(part.reason,'DAC off');
  assert.equal(part.after,3);
  assert.deepEqual(part.changes.map(x=>[x.dt,x.period,x.level]),[[0,1,15],[441,2,0]]);
});
test('synthetic GBS agrees with existing captured VGM register order and frame timing',()=>{
  const bytes=new Uint8Array(128);
  bytes.set([71,66,83,1,1,1,0,4,0,4,1,4,254,255]);
  bytes.set([201,4,120,224,19,201],112);
  const trace=analyze({bytes,track:1},3);
  const parser=new Ym2612VGM(captureGbs(bytes,1,3).buffer,{logger:null});
  let frame=0;const writes=[];
  for(;;){
    const e=parser.step();
    if(e.type==='end')break;
    if(e.type==='wait')frame+=e.samples;
    else writes.push({frame,address:0xff10+e.register,value:e.value});
  }
  assert.equal(trace.recent.length,64);
  assert.deepEqual(trace.recent,writes.slice(-64));
});

test('E7 operand width follows track and observed GBS profile',()=>{
  const bytes=Uint8Array.of(0xe7,0x8f,0xff);
  for(const ch of [1,3]){
    assert.equal(disassemble(bytes,ch).length,1);
    assert.match(disassemble(bytes,ch,'ffa')[0].name,/SELF LOOP/);
    const rows=disassemble(bytes,ch,'ffl2');
    assert.deepEqual(rows.map(row=>row.pc),[0,1,2]);
    assert.match(rows[1].name,/REST/);
  }
  for(const profile of ['ffa','ffl2','unknown']){
    assert.deepEqual(disassemble(bytes,2,profile)[0].args,[143]);
    assert.throws(()=>disassemble(bytes.slice(0,1),2,profile),/Truncated/);
  }
});
