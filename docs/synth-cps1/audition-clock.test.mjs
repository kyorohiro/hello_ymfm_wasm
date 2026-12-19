// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import test from 'node:test';
import {AuditionClock, PlaybackClock} from './sequencer/audition-clock.js';
import {assembleSongWithLines} from './sequencer/assembler.js';
import {Cps1Score} from './sequencer/score.js';

test('tempo changes preserve fractional ticks from the preceding interval', () => {
  const options = {version:'4.25',base:0x4000};
  const {bytes} = assembleSongWithLines('TRACK FM1\nTEMPO 100\nNOTE 13, 1\nTEMPO 160\nNOTE 14, 1\nEND',options);
  const score = Cps1Score.fromBinary(bytes,options), clock = new AuditionClock();
  const elapsed = [], notes = [];
  let ms = 0;
  while (!score.ended) {
    const frame = score.stepTick();
    elapsed.push(ms);
    if (frame.instructions.some(row=>row.mnemonic === 'NOTE')) notes.push([frame.tick,ms]);
    ms += clock.nextDelay(frame.instructions);
  }
  assert.deepEqual(elapsed,[0,48,96,128,160,176,208]);
  assert.deepEqual(notes,[[0,0],[3,128]]);
});

test('preview handles multiple ticks on an iteration and a zero increment', () => {
  const clock = new AuditionClock();
  const tempo = value => [{mnemonic:'TEMPO',bytes:[5,value>>8,value&255]}];
  assert.equal(clock.nextDelay(tempo(512)),16);
  assert.equal(clock.nextDelay([]),0);
  assert.equal(clock.nextDelay(tempo(0)),Infinity);
});

test('partial ticks latch tempo once and skipped waits preserve fractional clock carry',()=>{
  const a=new AuditionClock(), b=new AuditionClock();
  const tempo=[{mnemonic:'TEMPO',bytes:[5,0,97]}];
  assert.equal(a.frameDelay({tick:0,instructions:tempo,tickComplete:false}),0);
  assert.equal(a.frameDelay({tick:0,instructions:[],tickComplete:true}),b.nextDelay(tempo));
  for(let i=1;i<6;i++)b.nextDelay([]);
  assert.equal(a.frameDelay({tick:6,instructions:[],tickComplete:true}),b.nextDelay([]));
  assert.equal(a.carry,b.carry);
});

// Deliberately declare the tracks backwards. The driver determines
// the traversal order even if the source lists an OKI track before FM.
for (const version of ['2.00','4.25']) {
  test(version+' simultaneous TEMPO writes follow slot order in both stepping modes',()=>{
    const all=['FM1','FM2','FM3','FM4','FM5','FM6','FM7','FM8','OKI1','OKI2','OKI3','OKI4'];
    if(version==='4.25') {
      all.splice(0,12,'OKI1','FM1','FM2','OKI2','FM3','FM4','OKI3','FM5','FM6','OKI4','FM7','FM8');
    }
    for (const [slots,values,second,end] of [
      ...[['FM1','FM8'],['FM3','FM4'],version==='4.25'?['OKI1','FM8']:['FM8','OKI1'],['OKI1','OKI4']].flatMap(pair=>[
        [pair,[64,320],8,56], [pair,[320,64],27,37]
      ]),
      [['FM1','FM4','FM8'],[128,256,384],7,31],
      [['FM1','FM4','FM8'],[384,256,128],15,23],
      [all,all.map((_,i)=>80+i*16),9,48],
      [all,all.map((_,i)=>256-i*16),23,35]
    ]) {
      const source=slots.map((slot,i)=>[
        'TRACK '+slot,'TEMPO 320','REST 1','TEMPO '+values[i],
        'REST 2','TEMPO '+values.at(-1-i),'REST 3','END'
      ].join('\n')).reverse().join('\n');
      const options={version,base:0x4000};
      const {bytes}=assembleSongWithLines(source,options);
      for (const single of [false,true]) {
        const score=Cps1Score.fromBinary(bytes,options), clock=new PlaybackClock();
        const changes=[];
        while (!score.ended) {
          const frame=clock.advance(score,{single});
          assert.equal(frame.fault,null);
          if (frame.tickComplete && [3,9,21].includes(frame.tick))
            changes.push([frame.timeMs/16,clock.tempo]);
        }
        assert.deepEqual(changes,[[3,values.at(-1)],[second,values[0]],[end,values[0]]]);
      }
    }
  });
}

for (const single of [false,true]) {
  test(`SF2CE zero waits resume on the next driver update without advancing FM2 (single=${single})`,()=>{
    const options={version:'4.25',base:0x4000};
    const {bytes}=assembleSongWithLines(`TRACK FM1
TEMPO 128
GATE 128
REST 1
NEXT_TABLE
REST 7
NEXT_TABLE
NOTE 13, 1
NOTE 14, 1
NOTE 15, 1
REST 1
END
TRACK FM2
REST 2
NOTE 13, 1
END`,options);
    const score=Cps1Score.fromBinary(bytes,options), clock=new PlaybackClock();
    const notes=[];
    while (!score.ended) {
      const frame=clock.advance(score,{single});
      for (const row of frame.instructions) if (row.mnemonic==='NOTE') {
        notes.push([row.slot,frame.timeMs/16,row.fmPreview.writes.find(w=>w.register===8).value]);
      }
    }
    assert.deepEqual(notes,[['FM1',7,0],['FM1',8,0],['FM2',12,121],['FM1',14,120]]);
  });
}
