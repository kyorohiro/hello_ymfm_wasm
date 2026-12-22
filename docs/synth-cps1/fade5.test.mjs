// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {MusicFade5} from './sequencer/fade5.js';
import {createSequenceApi} from './sequencer/code-api.js';

test('5.x preserves both phase bytes on reversal and handles speed zero by direction',()=>{
  const f=new MusicFade5();
  f.send(249,255);
  f.advance(127);
  assert.equal(f.state.phase,33150);
  f.send(248,1);
  f.advance(3);
  assert.equal(f.state.phase,33153);
  f.send(248,0);
  f.advance(500);
  assert.equal(f.state.phase,33153);
  f.send(249,0);
  f.advance(1);
  assert.equal(f.state.gain,0);
  assert.ok(f.state.active);
  f.send(248,255);
  f.advance(257);
  assert.equal(f.state.phase,65535);
  assert.equal(f.state.gain,255);
  f.advance(1);
  assert.equal(f.state.phase,0);
  assert.equal(f.state.gain,256);
  assert.equal(f.state.active,false);
  assert.throws(()=>f.send(248,256),RangeError);
});

for(const version of ['5.00','5.02']){
  test(version+' scales new FM carrier levels and suppresses zero-level OKI starts',async()=>{
    const api=createSequenceApi({prepare(){},stop(){},write(){}});
    const bank=new Uint8Array(32);
    bank[0]=120;
    bank[7]=196;
    bank.set([3,25,67,132],28);
    const song=api.sequence.create(`TRACK FM1
TEMPO 256
INSTR 0
VOL 127
NOTE 12, 1
NOTE 12, 1
NOTE 12, 1
END
TRACK OKI1
VOL 8
NOTE 12, 1
NOTE 12, 1
NOTE 12, 1
END`,{version,okiMode:'driver',fmInstrumentTable:bank});
    const levels=frame=>frame.instructions.find(r=>r.slot==='FM1'&&r.mnemonic==='NOTE').fmPreview.writes.slice(0,4).map(w=>w.value);
    const initial=levels(await song.step());
    assert.deepEqual(initial,[3,25,67,4]);
    const before=song.getTrace();
    song.fade(249,0);
    assert.deepEqual(song.getTrace(),before);
    const next=async()=>{await song.step();await song.step();return song.step();};
    assert.deepEqual(levels(await next()),[3,25,127,4]);
    assert.ok(song.getTrace().some(e=>e.mnemonic==='NOTE skipped · fade'));
    song.fade(248,255);
    const frame=await next();
    assert.equal(song.getState().fade.phase,1530);
    assert.deepEqual(levels(frame),[3,25,126,4]);
    song.reset();
    assert.equal(song.getState().fade.gain,256);
  });
}
