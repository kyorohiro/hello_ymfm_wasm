// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {assembleSong} from './sequencer/assembler.js';
import {Cps1Score} from './sequencer/score.js';
import {PlaybackClock} from './sequencer/audition-clock.js';
import {dispatchTick,duetTable} from './sequencer/dispatch.js';
import {OkiSlots425} from './sequencer/oki-audition.js';
import {trackFields,explainEvent} from './sequencer/inspection.js';

function play(version,body,slot='OKI1') {
  const options={version,base:0x4000,okiInstrumentTable:duetTable};
  const text=['TRACK '+slot,'TEMPO 256','INSTR 1',...body,'REST 1','END'].join('\n');
  const score=Cps1Score.fromBinary(assembleSong(text,options),options);
  const early=version==='2.00', clock=new PlaybackClock(early);
  const slots=early?null:new OkiSlots425(), events=[], states=[];
  while(!score.ended) {
    const frame=clock.advance(score,{live:true});
    assert.ifError(frame.fault);
    for(const [item,result] of dispatchTick(frame,new Set(),version,[1,11],1,0,slots)){
      events.push({tick:frame.tick,op:item.mnemonic,...result,reason:explainEvent(item,result,version,true)});
    }
    states.push(score.getState().tracks[slot]);
  }
  return {states,events,commands:events.filter(e=>e.commands.length).map(e=>e.tick)};
}

for(const version of ['2.00','4.25']) {
  const early=version==='2.00';
  test(version+' OKI tie across a rest, continued notes and another toggle',()=>{
    const {states,events,commands}=play(version,['TOGGLE_TIE','NOTE 13, 1','REST 1',
      'NOTE 14, 1','NOTE 15, 1','TOGGLE_TIE','NOTE 13, 1','NOTE 13, 1']);
    assert.equal(states[3].okiTiePending,true);
    assert.equal(trackFields(states[3]).Tie,early?'Off · hold':'On · hold');
    assert.deepEqual(events.filter(e=>e.reason.startsWith('Tie ·')).map(e=>e.tick),early?[6,15]:[6,9,12]);
    // 1941 stop then deferred start. SF2CE start plus retry, even after a long tie.
    assert.deepEqual(commands,early?[0,1,9,10,12,13]:[0,0,15,15]);
  });
  test(version+' OKI controls do not retune or gate the sample',()=>{
    const {states,events}=play(version,['GATE 255','OCTAVE 6','TOGGLE_OCTAVE','BEND 128',
      'TRANSPOSE 255','PORTAMENTO 20','GLOBAL_TRANSPOSE 3','NOTE 31, 2']);
    const t=states[0];
    assert.equal(t.gateFactor,early?255:null);
    assert.equal(t.okiOctave,early?6:null);
    assert.equal(t.bendRaw,early?128:null);
    assert.equal(t.transposeRaw,early?255:null);
    assert.equal(t.portamentoRate,early?20:null);
    assert.equal(t.globalTransposeRaw,3);
    assert.ok(states.every(s=>s.gate===0));
    assert.deepEqual(events.flatMap(e=>e.commands),early?[8,129,16]:[139,16,139,16]);
  });
  test(version+' OKI PAN writes KC only on 1941, even without an FM score',()=>{
    for(let v=1;v<=4;v++){
      const {events}=play(version,['PAN 69','PAN 128'],'OKI'+v);
      const register=0x27+v;
      assert.deepEqual(events.flatMap(e=>e.writes),early?[{register,value:69},{register,value:133}]:[]);
      assert.equal(events.find(e=>e.op==='PAN').reason,early?'1941 · FM'+v+' pitch':'SF2CE · skipped on OKI');
    }
  });
}

test('1941 consumes a blocked tie without queuing a delayed start or muting another slot',()=>{
  const options={base:0x4000,version:'2.00'};
  const text=['OKI1','OKI2'].map(slot=>'TRACK '+slot+'\nTEMPO 256\nINSTR 1\nTOGGLE_TIE\nNOTE 13, 1\nNOTE 14, 1\nNOTE 15, 1\nEND').join('\n');
  const score=Cps1Score.fromBinary(assembleSong(text,options),options);
  const clock=new PlaybackClock(true), events=[];
  for(let u=0;u<8;u++){
    const frame=clock.advance(score,{live:true,effectMask:u===0?1:0});
    for(const [,group] of dispatchTick(frame,new Set(),options.version,[1],1,0,null)){
      if(group.commands.length) events.push([u,...group.commands]);
    }
  }
  assert.deepEqual(events,[[0,16],[1,129,32],[6,8],[6,16],[7,129,16],[7,129,32]]);
});
