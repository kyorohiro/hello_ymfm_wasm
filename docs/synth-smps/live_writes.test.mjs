// SPDX-License-Identifier: BSD-3-Clause
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {liveWrites,formatWrites} from './live_writes.js';

test('live chip traces isolate FM key masks and PSG attenuation across render frames',()=>{
  const a=liveWrites(()=>{}),b=liveWrites(()=>{});
  a.start();
  b.start();
  a.fm(0x28,0xf4);
  a.fm(0x28,0xf0);
  a.advance();
  a.fm(0x28,0);
  a.fm(0xa0,0x25,1);
  b.psg(0xb6);
  b.psg(0x18);
  assert.equal(a.summary,'FM4 On');
  assert.equal(b.summary,'PSG2 Att. 6');
  assert.match(formatWrites(a.writes),/1  YM1  \$A0  \$25/);
  a.clear();
  assert.equal(a.active,false);
  assert.equal(a.writes.length,0);
  assert.equal(b.writes.length,2);
});
test('DAC writes only update a counter once per block and preserve the last 24 registers',()=>{
  let calls=0;
  const trace=liveWrites(()=>calls++);
  trace.start();
  for(let i=0;i<40;i++) trace.fm(0x40,i);
  calls=0;
  for(let i=0;i<512;i++) trace.fm(0x2a,i&255);
  trace.advance();
  trace.advance();
  assert.equal(calls,1);
  assert.equal(trace.summary,'DAC bytes 512');
  assert.equal(trace.writes.length,24);
  assert.deepEqual(trace.writes[0],[0,0,0x40,16]);
  trace.start();
  assert.equal(trace.summary,'No keys held');
});

test('visual register state survives log rotation, with a bounded immutable DAC history',()=>{
  const trace=liveWrites(()=>{});
  trace.start();
  trace.fm(0xb0,5);
  trace.fm(0x28,0xf0);
  trace.psg(0x92);
  for(let i=0;i<32;i++) trace.fm(0x40,i);
  for(let i=0;i<600;i++) trace.fm(0x2a,i&255);
  const {fm,psg,history}=trace.chip;
  assert.equal(fm.channels[0].gate,true);
  assert.equal(fm.channels[0].preset.algorithm,5);
  assert.equal(psg.channels[0].attenuation,2);
  assert.equal(history.length,512);
  assert.equal(history[0],88);
  assert.equal(history.at(-1),87);
  trace.fm(0x2a,1);
  assert.equal(history.at(-1),87);
  trace.clear();
  assert.equal(trace.chip.history.length,0);
});
