// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {PlaybackClock} from './sequencer/audition-clock.js';
import {Cps1Score} from './sequencer/score.js';
import {assembleSong} from './sequencer/assembler.js';
import {demoFm425} from './sequencer/fm-audition.js';
import {dispatch, duetTable, eventsForTick} from './sequencer/dispatch.js';
import {explainEvent, trackFields} from './sequencer/inspection.js';
import {createSequenceApi} from './sequencer/code-api.js';

function scoreFor(source) {
  const options = {version:'4.25',base:0x4000,fmInstrumentTable:demoFm425,okiInstrumentTable:duetTable};
  return Cps1Score.fromBinary(assembleSong(source,options),options);
}

test('selected track inspection preserves raw zero, signed transpose and one-shot duration',()=>{
  const score = scoreFor(`TRACK FM1
GLOBAL_TRANSPOSE $FF
END
TRACK FM2
OCTAVE 2
TOGGLE_OCTAVE
TOGGLE_TABLE
NEXT_TABLE
GATE 64
TRANSPOSE $FE
BEND 128
VOL 0
PAN 0
MASTER_VOL 0
NOTE 13, 3
END`);
  const read = ()=>trackFields(score.getState().tracks.FM2,score.globalTranspose);
  assert.equal(read().Volume,null);
  for (let i=0;i<12;i++) score.stepInstruction();
  assert.deepEqual(read(),{
    Instrument:null, Octave:2, 'Octave +2':'On','Octave offset':48,Tie:'Off',
    'Duration table':0,'Next table':2,'Gate factor':64,Transpose:-2,'Global cmd':null,
    'Global FM':-1,'Bend raw':128,Portamento:null,Volume:0,'Pan cmd':0,'TL bias':127,'Master cmd':0
  });
  score.stepTick();
  assert.equal(read()['Next table'],'Off');
  assert.equal(score.getState().tracks.FM2.wait,18);
  assert.equal(score.getState().tracks.FM2.gate,4);
  score.reset();
  assert.equal(read()['Global FM'],0);
  assert.equal(read()['Gate factor'],0);
});

test('browser explanations distinguish suppressed previews from writes in the Code trace',async()=>{
  const source = `TRACK FM1
MASTER_VOL 0
NOTE 13, 1
END
TRACK FM2
INSTR 0
TOGGLE_TIE
NOTE 13, 1
TOGGLE_TIE
NOTE 13, 1
PORTAMENTO 4
NOTE 13, 1
END
TRACK FM3
INSTR 1
NOTE 13, 1
END
TRACK OKI1
INSTR 1
NOTE 12, 1
END`;
  const {sequence} = createSequenceApi({prepare(){},write(){},stop(){}});
  const song = sequence.create(source,{sampleBank:new Uint8Array(1024)});
  const score = scoreFor(source), active = new Set(), sent = [], reasons = [];
  const clock = new PlaybackClock();
  while (!score.ended) {
    const frame = clock.advance(score);
    assert.equal(frame.fault,null);
    for (const item of eventsForTick(frame)) {
      const result = dispatch(item,active,'4.25',[],1,1);
      const reason = explainEvent(item,result,'4.25');
      if (result.writes.length || result.commands.length) {
        sent.push({tick:item.tick??frame.tick,timeMs:item.timeMs ?? frame.timeMs,slot:item.slot,pc:item.pc,mnemonic:item.mnemonic,
          writes:result.writes,commands:result.commands});
      } else {
        assert.ok(reason);
        reasons.push(reason);
      }
    }
    await song.step();
  }
  for (const fragment of ['Shared level stored for next FM','no active FM patch','Phrase 11 · Empty'])
    assert.ok(reasons.some(r=>r.includes(fragment)),fragment);
  assert.deepEqual(sent,song.getTrace());
  assert.deepEqual(sent.filter(g=>g.mnemonic==='NOTE').map(g=>g.slot),['FM2','FM3','FM2','FM2']);
});

test('trace explains a pitch write without retrigger after a forced break tie',()=>{
  const score=scoreFor(`TRACK FM1
INSTR 0
LOOP 0, 1, setup
setup:
LOOP_BREAK 0, $80, tied
tied:
NOTE 13, 1
END`);
  const active=new Set();
  const frame=score.stepTick();
  for(const row of frame.instructions){
    const result=dispatch(row,active,'4.25',[],1,1);
    if(row.mnemonic==='NOTE'){
      assert.ok(result.writes.some(w=>w.register===0x28));
      assert.ok(!result.writes.some(w=>w.register===8));
      assert.match(explainEvent(row,result,'4.25'),/Tie.*without Key On/);
    }
  }
  assert.equal(frame.instructions.at(-1).mnemonic,'NOTE');
});
