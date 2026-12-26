// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {assemble,toSource} from './sequence_text.js';
import {traceFlow} from './flow.js';

test('all pitch, length, rest, hold and octave encodings round trip',()=>{
  const data=Uint8Array.from({length:224},(_,i)=>i);
  for(const ch of [1,2,3]){
    const text=toSource(data,ch,0x5000);
    assert.deepEqual(assemble(text,ch,0x5000),data);
    assert.match(text,/NOTE C#\+, 96\nHOLD 96\nREST 96/);
  }
});

test('forward break and backward repeat relocate together, preserving table addresses',()=>{
  const source='VIBRATO $5207\nCounter 3\nagain: note c#, 12 ; test\njumpif 1, exit\nrepeat AGAIN\nexit: end';
  for(const base of [0x5000,0x53fa]){
    const data=assemble(source,2,base);
    const addr=n=>[(base+n)&255,(base+n)>>8];
    assert.deepEqual(data,Uint8Array.of(228,7,82,227,3,129,235,1,...addr(13),226,...addr(5),255));
    assert.deepEqual(assemble(toSource(data,2,base),2,base),data);
    const flow=traceFlow(data,base);
    assert.equal(flow.reason,'END');
    assert.equal(flow.rows.filter(r=>r.op===129).length,3);
  }
});

test('both counters, jumps, channel-specific operands and bytes past END',()=>{
  for(const ch of [1,2,3]){
    const intro=ch===3?'WAVE $5510\nVOLUME $40':'DUTY $40\nVOLUME $5107';
    const data=assemble(intro+'\nSTEREO 3\nCOUNTER2 2\nloop: REST 8\nREPEAT2 loop\nJUMP done\nEND\ndone: END\nJUMP $1234',ch,0x5000);
    assert.deepEqual(data.slice(0,5),ch===3?Uint8Array.of(232,16,85,224,64):Uint8Array.of(229,64,224,7,81));
    assert.deepEqual(assemble(toSource(data,ch,0x5000),ch,0x5000),data);
    assert.equal(traceFlow(data,0x5000,ch).rows.at(-1).pc,0x5000+data.length-4);
  }
});

test('reject bad source and never truncate undecoded bytes',()=>{
  for(const cmd of ['JUMP missing','SHIFT 0','OCTAVE 8','NOTE C, 5','HOLD 0','REST','COUNTER 256',
    'VOLUME $10000','JUMPIF 1,','TEMPO 10','WAVE $5500','a: END\na: END','REPEAT a\na:'])
    assert.throws(()=>assemble('; comment\n'+cmd,2,0x5000),/Line [23]/);
  assert.throws(()=>assemble('DUTY 0',3,0),/CH3/);
  assert.throws(()=>assemble('VOLUME $5100',3,0),/255/);
  assert.throws(()=>assemble('END\nEND',2,65535),/limit/);
  assert.throws(()=>toSource(Uint8Array.of(255,231,128),2,0),/Unsupported/);
  assert.throws(()=>toSource(Uint8Array.of(225,0),2,0),/Truncated/);
});
