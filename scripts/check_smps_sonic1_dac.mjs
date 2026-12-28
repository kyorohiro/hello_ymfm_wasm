// SPDX-License-Identifier: BSD-3-Clause
// Compare the local Z80 bus and the actual JS rendering path without saving audio.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {sonic1DAC} from '../docs/synth-smps/sonic1_banks.js';
import {triggerDAC,renderDAC,dacClock} from '../docs/synth-smps/dac.js';

const [root,helper]=process.argv.slice(2);
const input=readFileSync(join(root,'Z80Drv.bin'));
const bank=sonic1DAC([81,82,83].map(n=>readFileSync(join(root,'DAC','DAC_'+n+'.bin'))));
const rates=[dacClock,44100,48000];
let total=0;
for(const [id,sample] of bank) {
  const trace=request=>execFileSync(helper,[id,request],{input});
  const ref=trace(10000);
  assert.equal(ref.length,sample.pcm.length*3);
  const shifted=trace(10017);
  // The idle poll phase can change the first latency. Compare from first write.
  assert.ok(ref.subarray(2).equals(shifted.subarray(2)),'Unstable stream after first write');
  const gaps=new Set();
  for(let i=3;i<ref.length;i+=3) gaps.add(ref.readUInt16LE(i));
  for(const rate of rates) {
    let offset=0,cycle=0,count=0;
    const stream={bank,write(reg,value,port) {
      assert.equal(reg,0x2a);
      assert.equal(port,0);
      if(count) cycle+=ref.readUInt16LE(count*3);
      assert.equal(offset,Math.ceil(cycle*rate/dacClock),'Timing mismatch at write '+count);
      assert.equal(value,ref[count*3+2],'Value mismatch at write '+count);
      count++;
    }};
    const left=new Float32Array(257),right=new Float32Array(257);
    const chip={generateStereoView(n) { offset+=n; return {left,right}; }};
    triggerDAC(stream,id);
    while(stream.active && offset<6000000) renderDAC(stream,chip,257,rate);
    assert.equal(count,ref.length/3);
  }
  total+=ref.length/3;
  console.log(id.toString(16),{writes:ref.length/3,gaps:[...gaps],first:[ref.readUInt16LE(0),shifted.readUInt16LE(0)]});
}
console.log({total,rates});
