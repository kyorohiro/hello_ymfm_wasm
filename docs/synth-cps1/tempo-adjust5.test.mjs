// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {createSequenceApi} from './sequencer/code-api.js';
import {updateMs5} from './sequencer/timer5.js';
import {PlaybackClock} from './sequencer/audition-clock.js';
import {Cps1Score} from './sequencer/score.js';

test('$FA replaces the music offset and wraps the effective 16-bit increment',()=>{
  const clock=new PlaybackClock();
  clock.tempo=0xff80;
  for(let value=0;value<=255;value++){
    const offset=3*value+Math.floor(105*value/256);
    assert.deepEqual(clock.setTempoAdjust5(value),{
      raw:0xff80,adjust:value,offset,effective:(0xff80+offset)%65536
    });
  }
  for(const value of [-1,256,1.5,'1',NaN])
    assert.throws(()=>clock.setTempoAdjust5(value),RangeError);
  assert.equal(clock.tempo,741);
  assert.equal(clock.setTempoAdjust5(0).effective,0xff80);
});

for(const version of ['5.00','5.02']){
  test(version+' Code reports $FA separately and keeps it through TEMPO changes',async()=>{
    const api=createSequenceApi({prepare(){},stop(){},write(){}});
    const song=api.sequence.create('TRACK FM1\nTEMPO 100\nREST 1\nTEMPO 400\nREST 1\nEND',
      {version,okiMode:'driver'});
    assert.equal(song.setTempoAdjust(13).offset,44);
    await song.stepInstruction();
    assert.deepEqual(song.getState().musicTempo5,{raw:100,adjust:13,offset:44,effective:144});
    await song.stepInstruction();
    const change=await song.stepInstruction();
    assert.equal(change.instructions[0].mnemonic,'TEMPO');
    assert.equal(Math.round(change.timeMs/updateMs5),6);
    assert.equal(song.getState().musicTempo5.effective,444);
    assert.equal(song.setTempoAdjust(0).effective,400);
    song.reset();
    assert.deepEqual(song.getState().musicTempo5,{raw:32,adjust:0,offset:0,effective:32});
  });

  test(version+' maximum adjustment permits one timed event per slot per driver pass',()=>{
    for(const single of [false,true]){
      const bytes=Uint8Array.of(5,0,100,7,8,45,46,47,48,49,50,51,52,53,54,224,23);
      const score=new Cps1Score([{slot:'FM1',bytes},{slot:'OKI1',bytes}],{version});
      const clock=new PlaybackClock();
      clock.setTempoAdjust5(255);
      const updates={FM1:[],OKI1:[]};
      for(let i=0;i<100 && updates.OKI1.length<11;i++){
        const frame=clock.advance(score,{single,live:!single});
        assert.equal(frame.fault,null);
        for(const row of frame.instructions)if(row.durationTicks!==undefined)
          updates[row.slot].push(Math.round(frame.timeMs/clock.updateMs));
      }
      for(const actual of Object.values(updates))
        assert.deepEqual(actual,[0,1,2,3,4,5,6,7,8,9,10]);
    }
  });
}

test('$FA is limited to 5.x driver mode',()=>{
  const api=createSequenceApi({});
  for(const options of [{version:'4.25',okiMode:'driver'},{version:'5.00'}]){
    const song=api.sequence.create('TRACK FM1\nEND',options);
    assert.throws(()=>song.setTempoAdjust(1),/5.x driver/);
  }
});
