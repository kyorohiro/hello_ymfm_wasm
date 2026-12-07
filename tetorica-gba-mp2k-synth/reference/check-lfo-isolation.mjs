// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {captureTrace} from './trace.mjs';

const archive=process.argv[2];
if (!archive) throw Error('Pass the local Guilty Gear ZIP');
for (const timing of ['before','held']) {
  let control;
  for (const command of ['control','speed','depth','delay0','delay4','target0','target1','target2','vibrato','volume','pan']) {
    const trace=captureTrace(archive,'01 Soul Dealer.minigsf',1,'isolate-'+timing+'-'+command,36);
    const label=timing+' '+command;
    const samples=['A','B'].map(side=>Int8Array.from(trace[side],s=>s.value));
    if (command==='control') control=samples;
    const advances=['control','speed','depth','vibrato'].includes(command);
    const reads=trace.sequenceReads;
    const last=reads.at(-1);
    assert.equal(reads.some(row=>row[1]===0xcf),advances || timing==='held',label+' note command');
    assert.equal(reads.some(row=>row[1]===17),advances,label+' pan marker operand');
    if (!advances) {
      const opcode=command.startsWith('delay')?0xc3:0xc5;
      const offset=timing==='held'?12:8;
      assert.deepEqual(reads.at(-2).slice(0,2),[offset,opcode],label+' final opcode');
      assert.equal(last[0],offset+1,label+' operand address');
      assert.ok(last[2]>50000,label+' repeated reads');
      const active=timing==='held';
      assert.deepEqual(last.slice(3),active?[0x80,0x11,0x03000890]:[0x8f,0,0],label+' track and slot at end');
    }
    const gainPairs=trace.gains.map(row=>row.slice(2,4));
    const expected=advances?[[94,92],[24,161]]:timing==='held'?[[94,92]]:[];
    assert.deepEqual(gainPairs,expected,label+' voice gains and pan marker');
    for (const [i,side] of samples.entries()) {
      assert.equal(side.length,8768,label);
      if (advances) {
        assert.deepEqual(side,control[i],label);
        assert.ok(side.some(value=>value!==0),label);
      } else if (timing==='before') {
        assert.ok(side.every(value=>value===0),label);
      } else {
        const stop=side.findLastIndex(value=>value!==0)+1;
        assert.ok(stop>0 && stop<side.length,label);
        assert.deepEqual(side.subarray(0,stop),control[i].subarray(0,stop),label);
        assert.equal(side.filter(value=>value!==0).length,672,label);
      }
    }
    console.log(label+' passed');
  }
}
