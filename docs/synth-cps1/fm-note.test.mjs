// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {PlaybackClock,scheduleGates} from './sequencer/audition-clock.js';
import {fmGateWindow} from './sequencer/fm-note.js';
import {assembleSong} from './sequencer/assembler.js';
import {eventsForTick} from './sequencer/dispatch.js';
import {Cps1Score} from './sequencer/score.js';

function load(source) {
  const options = {version:'4.25', base:0x4000};
  return Cps1Score.fromBinary(assembleSong(source,options),options);
}

test('neutral CH2 note reproduces the three pitch/key bytes observed in the VGM window', () => {
  const frame = load('TRACK FM2\nOCTAVE 3\nNOTE 4, 1\nEND\nTRACK OKI2\nNOTE 4, 1\nEND').stepTick();
  assert.equal(frame.instructions[1].pc,0x401b);
  assert.deepEqual(frame.instructions[1].fmPreview.writes, [
    {register:0x29,value:0x32},{register:0x31,value:0},{register:0x08,value:0x79}
  ]);
  assert.equal(frame.instructions[0].fmPreview,undefined);
  assert.equal(frame.instructions[2].fmPreview,undefined);
});

test('each note uses current local and score-global transpose in slot order', () => {
  const score = load('TRACK FM1\nGLOBAL_TRANSPOSE $FF\nEND\nTRACK FM8\nOCTAVE 1\nTRANSPOSE 1\nNOTE 1, 1\nEND');
  const frame = score.stepTick();
  assert.deepEqual(frame.instructions.at(-1).fmPreview.writes, [
    {register:0x2f,value:0x0e},{register:0x37,value:0},{register:8,value:0x7f}
  ]);
  score.reset();
  assert.deepEqual(score.stepTick(),frame);
});

test('5.x maps pitch index zero to KC zero', () => {
  for (const version of ['5.00','5.02']) {
    const options={version,base:0x4000};
    const frame=Cps1Score.fromBinary(assembleSong('TRACK FM1\nNOTE 1, 1\nEND',options),options).stepTick();
    assert.equal(frame.fault,null);
    assert.deepEqual(frame.instructions.at(-1).fmPreview.writes.map(w=>w.value),[0,0,120]);
  }
});

test('FM gate expiry links back to each note instance and stays separate from opcode fetches', () => {
  const score = load('TRACK FM8\nriff:\nNOTE 13, 1\nLOOP 0, 1, riff\nEND');
  for (let tick=0; tick<=6; tick++) {
    const frame = score.stepTick();
    if ([1,4].includes(tick)) {
      assert.equal(frame.instructions.length === 0, tick % 3 !== 0);
      assert.deepEqual(frame.gateReleases, [
        {slot:'FM8',notePc:0x4019,noteTick:tick<4?0:3,write:{register:8,value:7}}
      ]);
    } else assert.deepEqual(frame.gateReleases, []);
  }
});

test('two FM gates can expire together; reset clears outstanding notes', () => {
  const score = load('TRACK FM1\nGATE 128\nNOTE 13, 2\nEND\nTRACK FM7\nGATE 128\nNOTE 14, 2\nEND\nTRACK OKI1\nREST 1\nEND');
  score.stepTick();
  score.stepTick();
  score.reset();
  for(let tick=0;tick<3;tick++) assert.deepEqual(score.stepTick().gateReleases,[]);
  const frame = score.stepTick();
  assert.deepEqual(frame.gateReleases.map(e=>[e.slot,e.write]),[
    ['FM1',{register:8,value:0}],['FM7',{register:8,value:6}]
  ]);
  assert.deepEqual(frame.instructions.map(e=>[e.slot,e.mnemonic]),[['OKI1','END']]);
});

test('rests and tied notes produce no speculative key-off', () => {
  for (const part of ['TOGGLE_TIE\nNOTE 13, 1','REST 1']) {
    const score = load('TRACK FM2\n'+part+'\nEND');
    while (!score.ended) assert.deepEqual(score.stepTick().gateReleases, []);
  }
});

test('4.25 bends use signed KF steps at attack, carry into KC and preserve raw low bits', () => {
  for (const [raw,kc,kf] of [[0,0x10,0],[3,0x10,3],[4,0x10,4],[127,0x10,127],
    [128,0x0e,128],[252,0x0e,252],[255,0x0e,255]]) {
    const rows = load('TRACK FM8\nOCTAVE 1\nBEND '+raw+'\nNOTE 2, 1\nEND').stepTick().instructions;
    assert.equal(rows[1].fmPreview,undefined);
    assert.deepEqual(rows[2].fmPreview.writes,[{register:47,value:kc},{register:55,value:kf},{register:8,value:127}]);
  }
});

test('held bend ends at gate release and does not leak to other tracks or after reset', () => {
  const score = load('TRACK FM1\nBEND 8\nNOTE 13, 1\nBEND 4\nEND\nTRACK FM2\nBEND 128\nEND');
  const first = score.stepTick();
  assert.equal(first.instructions.at(-2).fmPreview,undefined);
  assert.equal(score.stepTick().gateReleases.length,1);
  score.stepTick();
  assert.equal(score.stepTick().instructions[0].fmPreview,undefined);
  score.reset();
  assert.deepEqual(score.stepTick(),first);
});

test('5.x applies the raw fractional bend at attack', () => {
  for (const version of ['5.00','5.02']) {
    const options={version,base:0x4000};
    const image=assembleSong('TRACK FM1\nBEND 4\nNOTE 13, 1\nEND',options);
    assert.deepEqual(Cps1Score.fromBinary(image,options).stepTick().instructions[1].fmPreview.writes.map(w=>w.value),[14,4,120]);
  }
});

test('gate expiry precedes a simultaneous attack on a different track',()=>{
  const score=load('TRACK FM1\nGATE 128\nNOTE 13, 2\nEND\nTRACK FM2\nREST 1\nNOTE 14, 1\nEND');
  for(let i=0;i<3;i++) score.stepTick();
  const frame=score.stepTick();
  assert.equal(frame.tick,3);
  assert.deepEqual(frame.gateReleases.map(e=>e.write),[{register:8,value:0}]);
  const keys=eventsForTick(frame).flatMap(row=>row.fmPreview?.writes??[]).filter(w=>w.register===8);
  assert.deepEqual(keys.map(w=>w.value),[0,121]);
});

test('tie changes pitch without retrigger and normal key timing returns',()=>{
  for(const pitch of [13,14]){
    const score=load('TRACK FM1\nTOGGLE_TIE\nNOTE 13, 1\nTOGGLE_TIE\nNOTE '+pitch+', 1\nNOTE 13, 1\nEND');
    const keys=[];
    while(!score.ended){
      const frame=score.stepTick();
      for(const e of frame.gateReleases) keys.push([frame.tick,e.write.value]);
      for(const row of frame.instructions)
        for(const w of row.fmPreview?.writes??[]) if(w.register===8) keys.push([frame.tick,w.value]);
    }
    assert.deepEqual(keys,[[0,120],[4,0],[6,120],[7,0]]);
  }
});

for(const version of ['2.00','3.50','4.25']){
  const options={version,base:0x4000};
  const create=text=>Cps1Score.fromBinary(assembleSong(text,options),options);
  test(version+' BEND latches all 256 values until NOTE, including tied octave crossings',()=>{
    for(let raw=0;raw<256;raw++){
      const score=create(`TRACK FM1
TOGGLE_TIE
NOTE 14, 1
BEND ${raw}
TOGGLE_TIE
NOTE 14, 1
END`);
      assert.equal(score.stepTick().instructions.at(-1).fmPreview.writes.length,3);
      score.stepTick();
      score.stepTick();
      const rows=score.stepTick().instructions;
      assert.equal(rows[0].fmPreview,undefined);
      assert.deepEqual(rows[2].fmPreview.writes,[{register:40,value:raw<128?16:14},{register:48,value:raw}]);
    }
  });
  test(version+' glide across octave, instruction stepping and reset',()=>{
    const score=create(`TRACK FM1
OCTAVE 3
PORTAMENTO 128
TOGGLE_TIE
NOTE 15, 1
TOGGLE_TIE
NOTE 13, 3
END`);
    function render(single){
      const writes=[];
      while(!score.ended){
        const frame=single?score.stepInstruction():score.stepTick();
        for(const row of eventsForTick(frame)){
          for(const w of row.fmPreview?.writes??[]) writes.push([row.tick??frame.tick,w.register,w.value]);
        }
      }
      return writes;
    }
    const writes=render(false);
    assert.deepEqual(writes.filter(w=>w[1]===40).map(w=>w[2]),version==='2.00'
      ? [65,65,64,62,61,60,58,57,56,54,53,52,50] : [65,65,64,62,62]);
    score.reset();
    assert.deepEqual(render(true),writes);
  });
}

test('fixed tempo gate windows include zero, carry and repeated releases',()=>{
  assert.deepEqual(fmGateWindow(0,3,0,256),{attack:0,first:1,last:1});
  assert.deepEqual(fmGateWindow(0,3,86,64),{attack:0,first:4,last:8});
  assert.deepEqual(fmGateWindow(3,6,170,512),{attack:2,first:4,last:4});
  assert.deepEqual(fmGateWindow(3,6,85,320),{attack:3,first:4,last:4});
  assert.throws(()=>fmGateWindow(0,3,0,0),RangeError);
});

for(const version of ['2.00','4.25','3.50','5.00','5.02']){
  test(version+' zero gate and positive gate before a repeated attack',()=>{
    const options={version,base:0x4000};
    const bytes=assembleSong('TRACK FM1\nGATE 0\nNOTE 13, 1\nGATE 255\nNOTE 13, 1\nNOTE 14, 1\nEND',options);
    const score=Cps1Score.fromBinary(bytes,options);
    const keys=[];
    while(!score.ended){
      const frame=score.stepTick();
      for(const event of eventsForTick(frame))
        for(const w of event.fmPreview?.writes??[]) if(w.register===8)keys.push([frame.tick,w.value]);
    }
    assert.deepEqual(keys,['2.00','3.50','4.25'].includes(version)
      ? [[0,120],[1,0],[3,120],[5,0],[6,0],[6,120],[8,0],[9,0]]
      : [[0,120],[3,120],[6,0],[6,120],[9,0]]);
  });
}

test('1941 and SF2CE reset FM gate to zero until GATE is executed',()=>{
  for(const version of ['2.00','3.50','4.25']){
    const options={version,base:0x4000};
    for(const factor of [null,0,255]){
      const lines=['TRACK FM1','TEMPO 256'];
      if(factor!==null) lines.push('GATE '+factor);
      for(let i=1;i<=4;i++) lines.push('NOTE 13, '+i);
      lines.push('REST 1','END');
      const score=Cps1Score.fromBinary(assembleSong(lines.join('\n'),options),options);
      const releases=[];
      while(!score.ended){
        const frame=score.stepTick();
        for(const release of frame.gateReleases) releases.push(frame.tick);
      }
      assert.deepEqual(releases,factor===255?[2,3,8,9,20,21,44,45]:[1,4,10,22]);
      score.reset();
      assert.equal(score.getState().tracks.FM1.gateFactor,0);
    }
  }
});

test('LOOP_BREAK bit 7 suppresses this attack, bit 6 controls the next one',()=>{
  for(const version of ['2.00','4.25'])for(const take of [true,false]){
    for(const prior of [false,true])for(const operand of [0,64,128,192]){
      const options={version,base:0x4000};
      const source=`TRACK FM1
GATE 192
${prior?'TOGGLE_TIE':''}
NOTE 13, 2
${take?'LOOP 0, 1, setup':''}
setup:
LOOP_BREAK 0, ${operand}, next
next:
NOTE 14, 2
NOTE_STATE 0
NOTE 15, 2
NOTE 16, 2
REST 2
END`;
      const score=Cps1Score.fromBinary(assembleSong(source,options),options);
      const attacks=[], releases=[], pitches=[];
      while(!score.ended){
        const frame=score.stepTick();
        assert.equal(frame.fault,null);
        for(const row of eventsForTick(frame)){
          for(const write of row.fmPreview?.writes??[]){
            if(write.register===8)(write.value?attacks:releases).push(frame.tick);
            if(write.register===0x28)pitches.push(frame.tick);
          }
        }
      }
      const pending=prior || (take && (operand&128));
      const tie=take?operand&64:prior;
      assert.deepEqual(attacks,[0,...(pending?[]:[6]),...(tie?[]:[12]),18]);
      assert.deepEqual(releases,[...(prior?[]:[4,5]),...(tie?[]:[10,11]),16,17,22,23]);
      assert.deepEqual(pitches,[0,6,12,18]);
    }
  }
});

test('1941 emits two transient KC values below the pitch floor before returning to target',()=>{
  for(const version of ['2.00','4.25']){
    const options={version,base:0x4000};
    const source=`TRACK FM1
OCTAVE 0
PORTAMENTO 128
NOTE 5, 2
BEND 255
NOTE 3, 4
END`;
    const score=Cps1Score.fromBinary(assembleSong(source,options),options);
    const trace=[];
    while(!score.ended){
      const frame=score.stepTick();
      assert.equal(frame.fault,null);
      for(const row of eventsForTick(frame)){
        if(row.mnemonic==='Glide')
          trace.push([frame.tick,...row.fmPreview.writes.map(w=>w.value)]);
      }
    }
    assert.deepEqual(trace,version==='2.00'
      ? [[7,1,255],[8,0,255],[9,0,255],[10,15,255],[11,0,255]]
      : [[7,2,0],[8,1,0],[9,0,255]]);
  }
});

test('driver range handling precedes BEND and preserves the attack at edge notes',()=>{
  for(const [source,early,late,kf] of [
    ['NOTE 1, 1',0,0,0],
    ['BEND 128\nNOTE 2, 1',0,0,128],
    ['BEND 128\nNOTE 1, 1',0x0f,0x0d,128],
    ['TRANSPOSE 254\nBEND 255\nNOTE 2, 1',0x38,0x71,255],
    ['OCTAVE 8\nNOTE 2, 1',0x7e,0x3a,0],
    ['OCTAVE 8\nBEND 255\nNOTE 2, 1',0x7d,0x7e,255],
    ['OCTAVE 8\nNOTE 3, 1',0x7e,0x71,0],
    ['GLOBAL_TRANSPOSE 128\nTRANSPOSE 127\nBEND 128\nNOTE 2, 1',0x0f,0x0d,128],
  ])for(const [version,kc] of [['2.00',early],['3.50',late===0x3a?0x3e:late],['4.25',late]]){
    const options={version,base:0x4000};
    const score=Cps1Score.fromBinary(assembleSong('TRACK FM1\n'+source+'\nEND',options),options);
    const frame=score.stepTick();
    assert.equal(frame.fault,null);
    assert.deepEqual(frame.instructions.at(-1).fmPreview.writes,[
      {register:40,value:kc},{register:48,value:kf},{register:8,value:120}
    ],version+' '+source);
  }
});

test('upper limit changes the slide destination before choosing the direction',()=>{
  for(const version of ['2.00','4.25']){
    const options={version,base:0x4000};
    const source=`TRACK FM1
OCTAVE 7
NOTE 10, 2
PORTAMENTO 128
TRANSPOSE 5
NOTE 10, 3
END`;
    const score=Cps1Score.fromBinary(assembleSong(source,options),options);
    const kc=[];
    while(!score.ended){
      const frame=score.stepTick();
      assert.equal(frame.fault,null);
      for(const row of eventsForTick(frame))
        for(const w of row.fmPreview?.writes??[])if(w.register===40)kc.push(w.value);
    }
    assert.deepEqual(kc,version==='2.00'?[122,122,124,125,126]:[122,122,121,120,118,117,116,114,113,113]);
  }
});

test('live FM release hints stop before another track can change tempo',()=>{
  const plan=(extra='',live=true,tie='',duration=1)=>{
    const score=load('TRACK FM1\nTEMPO 48\nGATE 255\n'+tie+'NOTE 1, '+duration+'\nEND\n'+extra);
    return new PlaybackClock().advance(score,{live});
  };
  const frame=plan();
  const writes=[{register:8,value:120},{register:8,value:0},{register:8,value:121}];
  assert.deepEqual(scheduleGates(writes,frame),[{...writes[0],gateMs:176},writes[1],writes[2]]);
  assert.equal(writes[0].gateMs,undefined);
  assert.equal(plan('',false).gateMs,undefined);
  assert.equal(plan('',true,'TOGGLE_TIE\n').gateMs,undefined);
  assert.equal(plan('TRACK FM2\nREST 1\nTEMPO 96\nEND',true,'',2).gateMs,undefined);
});

test('mixed attacks can recover after a finished sample without REST, unless tied',()=>{
  function next(other,options={}) {
    const score=load('TRACK FM1\nTEMPO 48\nREST 1\nNOTE 1, 1\nEND\nTRACK OKI1\n'+other+'\nEND');
    const clock=new PlaybackClock();
    for(let i=0;i<64;i++){
      const frame=clock.advance(score,{live:true,okiIdle:true,...options});
      if(frame.instructions?.some(row=>row.fmPreview)){
        const writes=[{register:8,value:120},{register:8,value:0}];
        const scheduled=scheduleGates(writes,frame);
        assert.equal(writes[0].fmRecoveryAllowed,undefined);
        assert.equal(scheduled[1].fmRecoveryAllowed,undefined);
        return !!scheduled[0].fmRecoveryAllowed;
      }
    }
    assert.fail('missing attack');
  }
  assert.equal(next('REST 1'),true);
  assert.equal(next('NOTE 2, 1'),true);
  assert.equal(next('TOGGLE_TIE\nNOTE 2, 1'),false);
  assert.equal(next('NOTE 2, 1',{okiIdle:false}),false);
  assert.equal(next('REST 1',{effectMask:1}),false);
  assert.equal(next('REST 1',{okiIdle:false}),false);
  assert.equal(next('REST 1',{live:false}),false);
});

test('live glide planning stops before another fetch and preserves manual writes',()=>{
  for(const live of [true,false]){
    const score=load('TRACK FM1\nTEMPO 24\nOCTAVE 3\nTOGGLE_TIE\nNOTE 13, 1\nPORTAMENTO 24\nNOTE 19, 2\nEND\nTRACK FM2\nREST 1\nREST 1\nTEMPO 48\nEND');
    const clock=new PlaybackClock();
    let planned=false,updates=0;
    while(!score.ended){
      const frame=clock.advance(score,{live});
      for(const row of eventsForTick(frame)){
        if(row.slot!=='FM1')continue;
        const writes=row.fmPreview?.writes;
        if(row.fmPreview?.slide){
          const [kc]=scheduleGates(writes,frame);
          assert.equal(kc.glide?.length,live?31:undefined);
          assert.equal(writes[0].glide,undefined);
          planned=true;
        }
        if(row.mnemonic==='Glide'){
          assert.equal(writes.length,2);
          const scheduled=scheduleGates(writes,frame);
          assert.equal(scheduled.length,live && row.timeMs<1024?0:2);
          updates++;
        }
      }
    }
    assert.ok(planned);
    assert.equal(updates,32);
  }
});

test('untied glide queues releases once while keeping the complete register trace',()=>{
  const score=load('TRACK FM1\nTEMPO 24\nINSTR 1\nOCTAVE 3\nGATE 128\nNOTE 13, 1\nPORTAMENTO 24\nNOTE 19, 1\nEND');
  const clock=new PlaybackClock();
  let count=0;
  while(!score.ended){
    const frame=clock.advance(score,{live:true});
    const writes=eventsForTick(frame).flatMap(e=>e.fmPreview?.writes??[]);
    const scheduled=scheduleGates(writes,frame);
    if(frame.timeMs===512){
      const {glide}=scheduled.find(w=>w.glide);
      assert.equal(glide.length,31);
      assert.deepEqual(glide.flatMap((p,i)=>p[2]?[i+1]:[]),[11,12,13,14,15,16,17,18,19,20,21,22]);
    }else if(frame.timeMs>512 && frame.timeMs<1024){
      count+=writes.length;
      assert.deepEqual(scheduled,[]);
    }
  }
  assert.equal(count,31*2+12);
});

for (const version of ['5.00','5.02']) {
  test(version+' software vibrato follows waiting updates, reset and rest in both playback modes',()=>{
    const bytes=Uint8Array.of(9,3,27,69,29,97,30,1,45,45,32,23);
    for (const mode of [{live:true},{},{single:true}]) {
      const clock=new PlaybackClock();
      clock.tempo=128;
      const score=new Cps1Score([{slot:'FM1',bytes},{slot:'FM2',bytes:Uint8Array.of(9,3,45,23)},
        {slot:'OKI1',bytes}],{version});
      const pitch=[];
      for (let frame; (frame=clock.advance(score,mode));) {
        for (const event of eventsForTick(frame)) {
          if (event.mnemonic!=='Vibrato') continue;
          assert.equal(event.slot,'FM1');
          assert.deepEqual(event.fmPreview.writes.map(w=>w.register),[40,48]);
          pitch.push([event.timeMs,...event.fmPreview.writes.map(w=>w.value)]);
        }
      }
      const first=[98,197,223,124,26];
      assert.deepEqual(pitch,[...first.map((kf,i)=>[i+1,62,kf]),...first.map((kf,i)=>[i+7,62,kf]),
        ...[185,87,6,104,203].map((kf,i)=>[i+13,61,kf])].map(([n,...rest])=>[n*clock.updateMs,...rest]));
    }
  });
}

test('3.50 slides from the last target only across integer pitch boundaries',()=>{
  const options={version:'3.50',base:0x4000};
  const score=Cps1Score.fromBinary(assembleSong(`TRACK FM1
OCTAVE 3
PORTAMENTO 1
NOTE 13, 1
BEND 32
NOTE 13, 1
BEND 255
NOTE 13, 1
NOTE 14, 1
END`,options),options);
  const trace=[];
  while(!score.ended){
    const frame=score.stepTick();
    for(const row of eventsForTick(frame)){
      if(row.mnemonic==='NOTE'||row.mnemonic==='Glide')
        trace.push([frame.tick,...row.fmPreview.writes.slice(0,2).map(w=>w.value)]);
    }
  }
  assert.deepEqual(trace,[
    [0,62,0],[3,62,32],[6,62,32],[7,62,30],[8,62,28],
    [9,61,255],[10,62,1],[11,62,3]
  ]);
});

for (const version of ['5.00','5.02']) {
  function trace(tempo,track,mode) {
    const bytes=Uint8Array.from([...track,23]);
    const score=new Cps1Score([{slot:'FM1',bytes}],{version});
    const clock=new PlaybackClock();
    clock.tempo=tempo;
    const result=[];
    for(let frame; (frame=clock.advance(score,mode));) {
      for(const row of eventsForTick(frame)) {
        if (row.fmPreview) result.push([Math.round((row.timeMs??frame.timeMs)/clock.updateMs),...row.fmPreview.writes.map(w=>w.value)]);
      }
    }
    return result;
  }

  test(version+' scales remaining fractional wait and expires each nonzero gate once',()=>{
    for(const mode of [{live:true},{},{single:true}])
      assert.deepEqual(trace(100,[6,192,45,46,6,1,45,32],mode),[
        [0,14,0,120],[6,0],[8,16,0,120],[14,0],[16,14,0,120],[17,0]
      ]);
  });

  test(version+' suppresses tied attacks, stops on exact landings and wraps doubled rates',()=>{
    for(const mode of [{live:true},{},{single:true}])
      assert.deepEqual(trace(128,[9,3,13,64,1,45,46,1,45,13,128,46,13,129,45],mode),[
        [0,62,0,120],[6,62,0],[7,62,128],[8,64,0],[12,64,0],[13,62,128],[14,62,0],
        [18,64,0,120],[24,64,0,120],[25,62,254],[26,62,252],[27,62,250],[28,62,248],[29,62,246]
      ]);
  });

  test(version+' adds software vibrato to each slide step without resetting phase on legato',()=>{
    const rows=trace(128,[9,3,27,69,29,97,30,1,13,64,1,45,46,1,45],{live:true});
    assert.deepEqual(rows.slice(6,12),[
      [6,62,0],[7,62,57],[8,62,87],[9,62,6],[10,62,104],[11,62,203]
    ]);
  });
}
