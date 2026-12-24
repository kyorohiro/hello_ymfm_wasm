// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {encodeDdaSelection} from './dda_wav.js';
import {encodeDdaData,quantizeAudio} from './dda_pcm.js';
import {readSamplePCM} from '../js/adpcm_b_sample.js';

test('mono PCM16 WAV round trips all 32 DDA codes at root speed with exclusive bounds',async()=>{
  const codes=Uint8Array.from({length:32},(_,i)=>i);
  const dda={data:encodeDdaData([9,...codes,7]),sampleRate:22050,speed:2};
  const {bytes,frames,sampleRate,rounded}=encodeDdaSelection(dda,{start:1,end:33});
  assert.equal(frames,32);assert.equal(sampleRate,44100);assert.equal(rounded,false);
  const pcm=await readSamplePCM(bytes);
  assert.equal(pcm.channels.length,1);assert.equal(pcm.sampleRate,44100);
  assert.deepEqual(await quantizeAudio(pcm.channels,pcm.sampleRate,44100),codes);
});

test('WAV rounds only the header rate and allows a single sample',()=>{
  const dda={data:encodeDdaData([16,31]),sampleRate:11025,speed:.5};
  const {bytes,rounded}=encodeDdaSelection(dda,{start:0,end:1});
  assert(rounded);assert.equal(bytes.length,46);
  const view=new DataView(bytes.buffer);
  assert.equal(view.getUint32(24,true),5513);assert.equal(view.getInt16(44,true),0);
  for(const [start,end] of [[-1,1],[0,3],[1,1],[0,.5]])assert.throws(()=>encodeDdaSelection(dda,{start,end}),RangeError);
});
