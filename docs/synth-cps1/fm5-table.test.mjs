// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {createSequenceApi} from './sequencer/code-api.js';
import {suggestions} from './sequencer/language.js';
import {scoreWrites} from '../../scripts/compare_cps1_sequence.mjs';
import {demoFmBank, demoLfoBank, fm5Levels, fm5Master, readFm32Table} from './sequencer/fm-audition.js';
import {Cps1Score} from './sequencer/score.js';
import {dispatch} from './sequencer/dispatch.js';
import {explainEvent} from './sequencer/inspection.js';

test('5.x carrier flags in YM slot order, TL high bit, saturation and wrapping',()=>{
  const record=new Uint8Array(32);
  record.set([1,2,3,4],28);
  for(let alg=0;alg<8;alg++){
    record[7]=alg;
    const expected=[1,2,3,4].map((v,i)=>i<([3,3,3,3,2,1,1,0][alg])?v:v+63);
    assert.deepEqual(fm5Levels(7,record,64).map(w=>w.value),expected);
  }
  record[31]=0x88;
  assert.deepEqual(fm5Levels(0,record,0).map(w=>w.value),[127,127,127,8]);
  assert.deepEqual(fm5Levels(0,record,255),fm5Levels(0,record,0));
  assert.equal(fm5Master(64),128);
  assert.equal(fm5Master(255),254);
});

for(const version of ['5.00','5.02']){
  function render(track,bank=demoFmBank(version)){
    const score=new Cps1Score([{slot:'FM8',bytes:Uint8Array.from([...track,23])}],{version,fmInstrumentTable:bank});
    const audible=new Set(),rows=[];
    while(!score.ended){
      const frame=score.stepTick();
      assert.equal(frame.fault,null);
      for(const row of frame.instructions){
        const result=dispatch(row,audible,version,[]);
        rows.push({op:row.mnemonic,writes:result.writes.map(w=>[w.register,w.value]),reason:explainEvent(row,result,version)});
      }
    }
    return rows;
  }

  test(version+' 32-byte patch writes skip TL and use raw routing and operator mask',()=>{
    const bank=demoFmBank(version).slice();
    bank[0]=40;
    const rows=render([8,0,45,7,64,46,26,64,45],bank);
    assert.equal(rows[0].writes.length,22);
    assert.deepEqual(rows[0].writes.slice(0,2),[[63,0],[39,199]]);
    assert.deepEqual(rows[0].writes.slice(2).map(w=>w[0]),[71,79,87,95,135,143,151,159,167,175,183,191,199,207,215,223,231,239,247,255]);
    assert.match(rows[1].reason,/VOL 127/);
    assert.deepEqual(rows[1].writes.at(-1),[8,47]);
    assert.deepEqual(rows.filter(r=>r.op==='NOTE').map(r=>r.writes[0]),[[103,127],[103,81],[103,113]]);
    assert.deepEqual(rows[2].writes,[]);
    assert.deepEqual(rows[4].writes,[]);
    assert.throws(()=>render([8,0,45],bank.slice(1)),/32-byte/);
    assert.equal(readFm32Table(bank).length,2);
  });

  test(version+' hardware LFO reset precedes Key On and skips tied retrigger',()=>{
    const rows=render([7,127,8,1,1,45,1,46,8,2,45],demoLfoBank(version,'vibrato'));
    assert.deepEqual(rows[1].writes.slice(0,6),[[24,200],[25,176],[25,0],[27,2],[63,80],[39,196]]);
    assert.deepEqual(rows[3].writes.slice(-3),[[1,2],[1,0],[8,127]]);
    assert.deepEqual(rows[5].writes.map(w=>w[0]),[103,111,119,127,47,55]);
    assert.deepEqual(rows[6].writes,[[8,7]]);
    assert.deepEqual(rows[7].writes,[]);
  });
}

test('5.x Code, completion and offline replay agree on the original demo pair',async()=>{
  const source='TRACK FM1\nINSTR 1\nVOL 64\nNOTE 13, 1\nEND';
  for(const version of ['5.00','5.02']){
    const options={version,fmInstrumentTable:demoFmBank(version)};
    const choices=suggestions(['TRACK FM1','INSTR '],1,'INSTR ',options);
    assert.deepEqual(choices.map(c=>c.detail),['FM · Alg 7 · FB 0','FM · Alg 4 · FB 0']);
    const writes=[];
    const {sequence}=createSequenceApi({prepare(){},stop(){},write:batch=>writes.push(...batch)});
    const song=sequence.create(source,{version});
    await song.step();
    const pairs=rows=>rows.map(w=>[w.register,w.value]);
    assert.deepEqual(pairs(writes).slice(-7,-3),[[96,28],[104,127],[112,81],[120,127]]);
    assert.deepEqual(pairs(scoreWrites(source,{version,ticks:1}).writes),pairs(writes));
    song.stop();
  }
});
