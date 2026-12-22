// SPDX-License-Identifier: BSD-3-Clause
import {eventsForTick} from './sequencer/dispatch.js';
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

test('FM glide follows driver updates through key off and rest in live and stepped playback',()=>{
  for(const version of ['2.00','4.25'])for(const tempo of [192,256,320]){
    const options={version,base:0x4000};
    const {bytes}=assembleSongWithLines(`TRACK FM1
TEMPO ${tempo}
OCTAVE 3
GATE 192
PORTAMENTO 32
TOGGLE_TIE
NOTE 13, 2
TOGGLE_TIE
NOTE 16, 3
NOTE 13, 2
REST 2
END`,options);
    function render(mode){
      const score=Cps1Score.fromBinary(bytes,options),clock=new PlaybackClock();
      const trace=[];
      while(!score.ended){
        const frame=clock.advance(score,mode);
        assert.ok(!frame.fault);
        for(const row of eventsForTick(frame)){
          for(const {register,value} of row.fmPreview?.writes??[])
            trace.push([(row.timeMs??frame.timeMs)/16,register,value]);
        }
      }
      return trace;
    }
    const live=render({live:true});
    assert.deepEqual(render({}),live);
    assert.deepEqual(render({single:true}),live);
    const start=Math.ceil(6*256/tempo), down=Math.ceil(18*256/tempo);
    const rest=Math.ceil(24*256/tempo);
    const kf=new Map(live.filter(([,r])=>r===48).map(([t,,v])=>[t,v]));
    assert.equal(kf.get(start+1),64);
    assert.equal(kf.get(down+1),192);
    assert.equal(kf.has(rest),false);
    assert.equal(kf.get(rest+1),(-64*(rest-down))&255);
    assert.ok(!live.some(([t,r])=>t===start && r===8));
  }
});

test('1941 re-bends the start of an interrupted glide while SF2CE keeps the previous bent target',()=>{
  for(const version of ['2.00','4.25']){
    const options={version,base:0x4000};
    const {bytes}=assembleSongWithLines(`TRACK FM1
TEMPO 256
OCTAVE 3
PORTAMENTO 32
TOGGLE_TIE
NOTE 13, 2
BEND 127
NOTE 16, 3
BEND 128
NOTE 13, 2
END`,options);
    const score=Cps1Score.fromBinary(bytes,options),clock=new PlaybackClock();
    const pitch=[];
    while(!score.ended){
      const frame=clock.advance(score,{live:true});
      for(const row of eventsForTick(frame)){
        const writes=row.fmPreview?.writes;
        if(writes) pitch[frame.timeMs/16]=writes.filter(w=>w.register>=40).map(w=>w.value);
      }
    }
    const expected=version==='2.00'
      ? [[62,127],[62,191],[66,63],[65,128],[65,64]]
      : [[62,0],[62,64],[65,192],[66,127],[66,63]];
    assert.deepEqual([6,7,17,18,19].map(t=>pitch[t]),expected);
  }
});

test('a second FM track changes tempo twice without restarting the glide',()=>{
  for(const version of ['2.00','4.25']){
    const options={version,base:0x4000};
    const {bytes}=assembleSongWithLines(`TRACK FM1
TEMPO 192
REST 2
REST 1
TEMPO 320
REST 2
TEMPO 192
REST 1
REST 2
END
TRACK FM2
TEMPO 192
OCTAVE 3
GATE 192
PORTAMENTO 1
NOTE 13, 2
NOTE 19, 3
REST 2
END`,options);
    for(const mode of [{live:true},{},{single:true}]){
      const score=Cps1Score.fromBinary(bytes,options),clock=new PlaybackClock();
      const kf=[], tempo=[];
      while(!score.ended){
        const frame=clock.advance(score,mode);
        assert.ok(!frame.fault);
        for(const row of eventsForTick(frame)){
          const update=(row.timeMs??frame.timeMs)/16;
          if(row.mnemonic==='TEMPO')tempo.push(update);
          for(const write of row.fmPreview?.writes??[])
            if(write.register===49)kf.push([update,write.value]);
        }
      }
      assert.deepEqual(tempo,[0,0,12,17]);
      const updates=[8,9,10,11,12,13,14,15,16,17,18,19,20,22,23,24,25,26,27,28];
      assert.deepEqual(kf,[[0,0],...updates.map((u,i)=>[u,2*i])]);
    }
  }
});

for(const version of ['5.00','5.02']){
  test(version+' zero waits keep local phase and the next FM key mask',()=>{
    // Timed fetch updates captured by scripts/probe_cps1_zero5.py.
    const cases=[
      [100,[0,1,9,10,17,18,19,25,32,33,34,40,48]],
      [128,[0,1,7,8,14,15,16,22,28,29,30,36,42]],
      [256,[0,1,4,5,8,9,10,13,16,17,18,21,24]],
      [400,[0,1,3,4,5,6,7,8,9,10,11,12,13]]
    ];
    for(const [tempo,expected] of cases)for(const single of [false,true]){
      const bytes=Uint8Array.of(7,8,9,3,2,45,46,2,224,47,2,32,2,237,48,49,2,45,2,224,50,51,192,23);
      const score=new Cps1Score([{slot:'FM1',bytes},{slot:'OKI1',bytes},
        {slot:'FM2',bytes:Uint8Array.of(45,46,47,48,23)}],{version});
      const clock=new PlaybackClock();
      clock.tempo=tempo;
      const fetches={FM1:[],FM2:[],OKI1:[]};
      for(let i=0;i<200 && !score.ended;i++){
        const frame=clock.advance(score,{single,live:!single});
        assert.equal(frame.fault,null);
        if(single)assert.equal(frame.instructions.length,1);
        for(const row of frame.instructions){
          if(row.durationTicks===undefined)continue;
          fetches[row.slot].push(Math.round(frame.timeMs/clock.updateMs));
          if(row.slot==='FM1' && row.mnemonic==='NOTE')
            assert.equal(row.fmPreview.writes.find(w=>w.register===8).value,120);
        }
      }
      assert.ok(score.ended);
      assert.deepEqual(fetches.FM1,expected);
      assert.deepEqual(fetches.OKI1,expected);
      assert.deepEqual(fetches.FM2,[0,1,2,3].map(i=>Math.ceil(i*768/tempo)));
    }
  });
}

for(const version of ['5.00','5.02']){
  test(version+' music TEMPO changes around zero waits preserve both slot countdowns',()=>{
    // Full music pass, updates 0–39. See scripts/probe_cps1_zero5.py.
    const cases=[
      [[192,null,null],[0,8,12,16,20,24,28,32,36]],
      [[null,64,null],[0,8,19,31]],
      [[null,null,400],[0,8,12,14,16,18,20,21,23,25,27]],
      [[400,64,128],[0,8,13,19,25,31,37]]
    ];
    for(const [changes,peerUpdates] of cases)for(const leader of ['FM1','OKI1']){
      const peer=leader==='FM1'?'OKI1':'FM1';
      const tempo=i=>changes[i]===null?'':'TEMPO '+changes[i];
      const options={version,base:0x4000};
      const {bytes}=assembleSongWithLines(`TRACK ${leader}
VOL 8
OCTAVE 3
NOTE 13, 1
${tempo(0)}
NEXT_TABLE
NOTE 14, 1
${tempo(1)}
NEXT_TABLE
REST 7
${tempo(2)}
NOTE 15, 1
NOTE 16, 1
REST 7
END
TRACK ${peer}
VOL 8
OCTAVE 3
${Array.from({length:10},(_,i)=>'NOTE '+(13+i)+', 1').join('\n')}
REST 7
END`,options);
      for(const single of [false,true]){
        const score=Cps1Score.fromBinary(bytes,options);
        const clock=new PlaybackClock();
        clock.tempo=100;
        const fetches={FM1:[],OKI1:[]},writes=[];
        for(let i=0;i<128 && !score.ended;i++){
          const frame=clock.advance(score,{single,live:!single});
          assert.equal(frame.fault,null);
          const update=Math.round(frame.timeMs/clock.updateMs);
          if(update>=40)break;
          for(const row of frame.instructions){
            if(row.mnemonic==='TEMPO')writes.push([update,clock.tempo]);
            if(row.durationTicks!==undefined)fetches[row.slot].push(update);
          }
        }
        assert.deepEqual(writes,changes.flatMap((v,i)=>v===null?[]:[[8+i,v]]));
        assert.deepEqual(fetches[leader],[0,8,9,10,peerUpdates[2],peerUpdates[3]]);
        assert.deepEqual(fetches[peer],peerUpdates);
      }
    }
  });
}
