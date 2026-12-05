// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {compileSong} from './pcm-song.mjs';

const track=(channel,notes)=>({channel,notes});
const note=(tick,duration,pitch=60)=>({tick,duration,note:pitch});

test('tempo segments carry sub-frame time across a long score',()=>{
  const changes=Array.from({length:4000},(_,i)=>({tick:i*480,bpm:i%2 ? 60 : 120}));
  const song={version:1,ppq:480,tempos:changes,endTick:1920000,tracks:[
    track(0,[note(1919520,480)]),track(1,[note(0,1919520)])
  ]};
  for (const length of [96,224,704]) {
    const {events,endFrame}=compileSong(song,length);
    const toFrame=seconds=>Math.ceil(seconds*16777216/280896);
    assert.equal(endFrame,toFrame(3000));
    assert.deepEqual(events.map(e=>[e.frame,e.track,!!e.off]),[
      [0,1,false],[toFrame(2999),1,true],[toFrame(2999),0,false],[endFrame,0,true]]);
  }
});

test('round only after sorting by tick, release before retrigger at the same tick',()=>{
  const score={version:1,ppq:1000,bpm:1000,tracks:[track(0,[note(1,2),note(2,3),note(3,1)])]};
  const {events}=compileSong(score);
  assert.deepEqual(events.map(e=>[e.frame,e.noteId,!!e.off]),[
    [1,0,false],[1,1,false],[1,0,true],[1,2,false],[1,2,true],[1,1,true]]);
});

test('invalid input and premature song endings report the failing field',()=>{
  for (const [patch,reason] of [[{version:2},/version/],[{tempos:[{tick:1,bpm:0}]},/tempo 0/],
    [{tracks:[track(0,[note(0,0)])]},/track 0 note 0 duration/],
    [{tracks:[track(0,[note(0,1,'H3')])]},/track 0 note 0 pitch/],
    [{tracks:[track(0,[]),track(0,[])]},/duplicates/],
    [{endTick:2,tracks:[track(0,[note(1,2)])]},/endTick/]]) {
    assert.throws(()=>compileSong({version:1,tracks:[],...patch}),reason);
  }
  assert.equal(compileSong({version:1,tracks:[],endTick:24}).endFrame,30);
});

test('worklet completes on the same update at 44.1, 48 and 96 kHz',async()=>{
  let Processor;
  globalThis.AudioWorkletProcessor=class {port={postMessage(){}}};
  globalThis.registerProcessor=(_,value)=>{Processor=value;};
  await import('./worklet.mjs');
  const {events,endFrame}=compileSong({version:1,endTick:24,tracks:[track(0,[note(0,8),note(4,12)])]});
  for (const rate of [44100,48000,96000]) {
    const processor=new Processor();
    const buffer=[new Float32Array(128),new Float32Array(128)];
    const released=[];
    let done=false;
    processor.port.postMessage=message=>{if(message.sequence===1) done=true;};
    processor.startSequence({sequence:1,owner:1,endFrame,events:events.map(e=>({...e,id:1+e.noteId,key:e.note}))});
    globalThis.sampleRate=rate;
    let update=-1;
    const advance=processor.chip.advance.bind(processor.chip);
    processor.chip.advance=()=>{
      update++;
      advance();
      if (update===events[2].frame || update===events[3].frame)
        released.push(processor.chip.slots.filter(v=>v && !v.releasing).map(v=>v.id));
    };
    for (globalThis.currentFrame=0;!done && currentFrame<rate;globalThis.currentFrame+=128)
      processor.process([],[buffer]);
    assert.equal(done,true);
    assert.equal(update,endFrame);
    assert.deepEqual(released,[[2],[]]);
  }
});

test('ties span tempo changes and preserve the original attack within a chord',()=>{
  const score=notes=>({version:1,tempos:[{tick:24,bpm:72}],tracks:[track(0,notes),track(1,[note(24,12)])]});
  const joined=[{...note(24,12,'C4'),tie:true},{...note(36,4),tie:true}];
  assert.deepEqual(compileSong(score([...joined,{...note(0,24),velocity:88},note(0,9,67)])),
    compileSong(score([{...note(0,40),velocity:88},note(0,9,67)])));
  const tie={...note(4,2),tie:true};
  for (const notes of [[tie],[note(0,3),tie],[note(0,4,61),tie],[note(0,4),note(1,3),tie],
    [note(0,4),tie,tie],[note(0,4),{...tie,velocity:80}],[{...tie,tie:'yes'}]]) {
    assert.throws(()=>compileSong(score(notes)),/track 0 note \d+ tie/);
  }
});
