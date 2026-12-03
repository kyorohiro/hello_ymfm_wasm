// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {parsePocketVgm} from './vgm.js';

globalThis.AudioWorkletProcessor=class {port={postMessage(){}}};
globalThis.sampleRate=44100;
globalThis.currentFrame=0;
let Processor;
globalThis.registerProcessor=(_,ctor)=>{Processor=ctor;};
await import('./worklet.js');

function fixture(loopByte){
  // Two volume writes at tick 3 straddle the loop point. Only the second
  // belongs to the loop. A tick alone cannot distinguish their positions.
  const data=[0x50,0x95,0x72,0x50,0x96,0x50,0x97,0x73,0x66];
  const bytes=new Uint8Array(64+data.length),v=new DataView(bytes.buffer);
  bytes.set([86,103,109,32]);v.setUint32(12,0xc02ee000,true);
  if(loopByte!==null)v.setUint32(28,64+loopByte-28,true);
  bytes.set(data,64);return parsePocketVgm(bytes);
}
test('loop points resolve to command boundaries before end',()=>{
  assert.deepEqual(fixture(5).loop,{tick:3,cursor:4});
  for(const offset of [null,6,8,200])assert.equal(fixture(offset).loop,null);
});
test('intro plays once, repeat replays only loop writes, disabling repeat finishes the pass',()=>{
  const p=new Processor(),track=fixture(5),writes=[];
  const write=p.write.bind(p);p.write=(port,value)=>{writes.push(value);write(port,value);};
  const render=n=>p.renderTrack(new Float32Array(n),new Float32Array(n),0,n);
  p.port.onmessage({data:{type:'start-vgm',track,range:{start:track.loop}}});
  render(12);
  assert.deepEqual(writes,[0x95,0x96,0x97,0x97,0x97]);
  p.port.onmessage({data:{type:'vgm-range',range:null}});
  render(4);assert.equal(p.playing,false);
});
