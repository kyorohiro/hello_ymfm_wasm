// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {compareFetches,runSequence} from './driver/sequence.js';

function fixture(profile='ffa'){
  const bytes=new Uint8Array(112+0x1200);
  const offset=addr=>112+addr-0x4000;
  bytes[4]=2;
  bytes[7]=0x40;
  bytes.set([2,1],112+14);
  bytes.set([0,0x50,0,0x51,0,0x51],offset(profile==='ffa'?0x4a12:0x49f5)+6);
  bytes[offset(0x5100)]=0xff;
  return (...commands)=>{
    bytes.set(commands,offset(0x5000));
    return bytes;
  };
}

for(const profile of ['ffa','ffl2']){
  test(profile+' follows the wrapper map, CH order, odd durations and counted branch',()=>{
    const bytes=fixture(profile)(0xe7,128,0xe3,2,0xcf,0xe2,4,0x50,0xff);
    const seq=runSequence(bytes,1,profile,10);
    assert.equal(seq.slot,2);
    assert.deepEqual(seq.events.map(e=>[e.channel,e.call,e.address&255]),[
      [2,1,0],[2,1,2],[2,1,4],[1,1,0],[3,1,0],[2,3,5],[2,3,4],[2,7,5],[2,7,8]]);
    seq.events[5].call++;
    assert.equal(compareFetches(bytes,1,{...seq,profile},10).matched,5);
  });
}

test('tempo 0 stalls all tracks and invalid streams fail within bounds',()=>{
  const make=fixture();
  assert.equal(runSequence(make(0xe7,0,0xcf,0xff),1,'ffa',400).events.length,4);
  assert.throws(()=>runSequence(make(0xe1,0,0x50),1,'ffa',5),/Instruction limit/);
  assert.throws(()=>runSequence(make(0xe1,0,0x30),1,'ffa',5),/PC outside/);
  assert.throws(()=>runSequence(make(0xfd),1,'ffa',5),/CH2 \$5000 .*\$fd/);
});
