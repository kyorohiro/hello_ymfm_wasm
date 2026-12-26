// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {captureWindow,gbsCursor,renderWindow} from './analyzer/gbs_playback.js';
import {createGbsDriver,captureGbs} from '../vgm_analyzer/gbs/driver.js';
import {Ym2612VGM} from '../js/ym2612vgm.js';
import {playAt} from './flow_player.js';

for(const timer of [false,true]){
  test('GBS preview matches every VGM write and timestamp · '+(timer?'timer':'VBlank'),async()=>{
    const bytes=new Uint8Array(144);
    bytes.set([71,66,83,1,1,1,0,4,0,4,16,4,254,255,128,timer?4:0]);
    bytes.set([62,128,224,18,62,128,224,20,201],112);
    bytes.set([4,120,224,19,201],128);
    const {trace}=captureWindow(createGbsDriver(bytes,1),3);
    const parser=new Ym2612VGM(captureGbs(bytes,1,3).buffer,{logger:null});
    const expected=[],actual=[];
    let sample=0;
    for(;;){
      const event=parser.step();
      if(event.type==='end')break;
      if(event.type==='wait')sample+=event.samples;
      else expected.push([sample,event.register,event.value]);
    }
    let offset=0;
    await renderWindow(trace,{
      writeGameboyApu(r,v){actual.push([offset,r,v]);},
      render(buffer,n,start){assert.equal(start,offset);offset+=n;}
    },{copyToChannel(n,ch,start){assert.equal(start+n,offset);}},()=>true);
    assert.equal(offset,3*44100);
    assert.deepEqual(actual,expected);
    const {frames}=trace;
    for(let i=0;i<frames.length;i++)
      assert.equal(playAt(frames[i],frames.length,k=>frames[k]),i+1);
  });
}

test('GBS cursor includes empty calls, same-sample writes, CH4 and power off',()=>{
  const w=(register,value)=>({register,value}),wait=samples=>({type:'wait',samples});
  const calls=[[w(22,128),w(20,119),w(21,255),w(18,25),w(19,128)],
    [wait(0),w(18,25),w(32,34)],[wait(200)],[wait(4),w(22,0)],[wait(44100)]];
  const {trace}=captureWindow(()=>calls.shift(),1);
  assert.deepEqual([...trace.frames],[0,0,200,204,44100]);
  const read=gbsCursor(trace);
  assert.deepEqual([...read(0).touched],[18,19]);
  assert(read(0).triggers.has(19));
  assert.deepEqual([...read(1).changed],[32]);
  assert.equal(read(2).touched.size,0);
  assert.equal(read(3).values[18],0);
  assert.equal(read(3).values[32],34);
  assert.equal(read(0).values[18],25);
  assert.equal(read(4).values[32],34);
});

import {linkFetches,describeInstruction} from './analyzer/gbs_sequence.js';

test('follow actual same-channel fetches across loops and stop at the window',()=>{
  const events=[1,2,1,1,2].map((channel,i)=>({channel,call:i>>1,address:[20,80,16,20,85][i]}));
  assert.deepEqual(linkFetches(events,2).map(e=>e.next),[16,undefined,20,undefined]);
  assert(!('next' in events[0]));
});

test('decode one fetched instruction without consuming adjacent data',()=>{
  const bytes=new Uint8Array(116);
  bytes.set([0xe2,0x45,0x50,0xeb],112);
  const row=describeInstruction(bytes,0x5010,'ffa',{address:0x5010,channel:1});
  assert.equal(row.name,'REPEAT');
  assert.deepEqual(row.args,[0x5045]);
});
