// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {traceFlow} from './flow.js';
import {prepareSequence,renderSequence,sequenceVgm} from './sequence_vgm.js';
import {outputEngine} from './output.mjs';
import {Ym2612VGM} from '../js/ym2612vgm.js';
import {VgmPlayer} from '../js/vgmplayer.js';
import {prepareGameboySongSource} from '../synth-dmg/song_preview.js';

const track=(channel,...data)=>({channel,...traceFlow(Uint8Array.from(data),0x5000,channel)});
const settings={
  volume:{address:0x5100,bytes:Uint8Array.of(1,242,1,146,0,0,81)},
  vibrato:{address:0x5200,bytes:Uint8Array.of(3,255,1,1,0,0,82)},
  wave:{address:0x5500,bytes:Uint8Array.from({length:16},(_,i)=>i*17)}
};
const trio=()=>prepareSequence([
  track(2,0x90,0x9e,0x9f,255),
  track(1,0xe6,1,0x90,255),
  track(3,232,0,85,224,64,144,255)
],settings);

test('DMG importer and parser retain every write, including simultaneous writes and END',async()=>{
  const calls=trio();
  assert.deepEqual(calls[0],[[22,128],[20,119],[21,34],[21,255],[1,128],[6,128]]);
  const bytes=sequenceVgm(calls);
  const view=new DataView(bytes.buffer);
  assert.equal(view.getUint32(4,true),bytes.length-4);
  assert.equal(view.getUint32(8,true),0x161);
  const {totalSamples}=await prepareGameboySongSource(bytes);
  assert.equal(totalSamples,view.getUint32(0x18,true));
  const parser=new Ym2612VGM(bytes,{logger:null});
  let elapsed=0;
  for(const [i,writes] of calls.entries()){
    for(const [register,value] of writes)
      assert.deepEqual(parser.step(),{type:'gameboy-dmg-write',register,value,chipIndex:0});
    if(i>0&&i<calls.length-1){
      const event=parser.step();
      assert.equal(event.type,'wait');
      elapsed+=event.samples;
      assert.equal(elapsed,Math.round(i*70224*44100/4194304));
    }
  }
  assert.equal(elapsed,totalSamples);
  assert.equal(parser.step().type,'end');
});

test('VGM playback matches both preview channels sample for sample',async t=>{
  const calls=trio(),bytes=sequenceVgm(calls);
  const {totalSamples}=await prepareGameboySongSource(bytes);
  const apu=await outputEngine(44100),replay=await outputEngine(44100);
  t.after(()=>{apu.dispose();replay.dispose();});
  const left=new Float32Array(totalSamples),right=new Float32Array(totalSamples);
  const player=new VgmPlayer(replay);
  player.load(bytes);
  player.play();
  assert.equal(player.process(left,right,totalSamples),totalSamples);
  assert(left.some((v,i)=>v!==right[i]));
  apu.reset();
  renderSequence(calls,(r,v)=>apu.writeGameboyApu(r,v),(count,offset)=>{
    const pcm=apu.processFrames(count);
    for(const [expected,actual] of [[pcm.left,left],[pcm.right,right]])
      assert(expected.every((v,i)=>v===actual[offset+i]),'Mismatch at block '+offset);
  });
});

test('600 intervals without cumulative rounding drift, rejecting longer or infinite traces',async()=>{
  const repeated=n=>prepareSequence([track(2,...Array(n).fill(0x90),255)],settings);
  const {totalSamples}=await prepareGameboySongSource(sequenceVgm(repeated(75)));
  assert.equal(totalSamples,Math.round(600*70224*44100/4194304));
  assert.throws(()=>repeated(76),/600 PLAY/);
  assert.throws(()=>prepareSequence([track(2,0xe1,0,80)],settings),/finite sequence/);
});

import {compileSavedSequence} from './code_sequence.js';
import {toSource} from './sequence_text.js';
const banks={volume:'01 F2 01 92 00 00 51',vibrato:'03 FF 01 01 00 00 52',
  wave:'00 11 22 33 44 55 66 77 88 99 AA BB CC DD EE FF'};
const draft={name:'Test',profile:'unknown',base:'5060',tracks:[
  {enabled:true,hex:'E6 01 90 FF',text:'ignored'},
  {enabled:true,hex:null,text:toSource(Uint8Array.of(0x90,0x9e,0x9f,255),2,0x5060)},
  {enabled:true,hex:'E8 00 55 E0 40 90 FF',text:''}
]};
test('Code and Sequence generate identical PLAY writes for a mixed Hex and text trio',()=>{
  assert.deepEqual(compileSavedSequence(draft,banks),trio());
  assert.deepEqual(compileSavedSequence({...draft,tracks:draft.tracks.map((t,i)=>i===1?t:
    {...t,enabled:false,hex:'bad'})},banks),prepareSequence([track(2,144,158,159,255)],settings));
});
test('Code rejects incomplete saved drafts without using stale text',()=>{
  assert.throws(()=>compileSavedSequence({...draft,base:''},banks),/start address/);
  assert.throws(()=>compileSavedSequence({...draft,tracks:draft.tracks.map((t,i)=>i===1?
    {...t,hex:'F'}:t)},banks),/CH2.*hex/);
});
