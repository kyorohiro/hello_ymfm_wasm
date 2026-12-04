// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {captureTrace} from './trace.mjs';
import {loopStart,loopWave} from './stimulus.mjs';
import {keyFrequency} from '../pcm-voice.mjs';
import {Mp2kInstrument} from '../instrument.mjs';

const [archive]=process.argv.slice(2);
if (!archive) throw Error('Pass the Klonoa GSF ZIP path');
const frames=64, frameLength=224, firstSample=480;
let compared=0;
for (const speed of [0,8,16]) for (const depth of [0,4,8]) for (const delay of [0,1,4]) {
  const mode='lfo-'+[speed,depth,delay].join('-');
  const t=captureTrace(archive,'01b Title.minigsf',1,mode,36);
  const changes=new Map(t.pitchClocks.map((clock,i)=>[Math.round((clock-t.pitchClocks[0])/280896),t.pitch[i]]));
  const chip=new Mp2kInstrument();
  chip.reverbDepth=0;
  chip.trackSamples[0]={samples:Int8Array.from([...loopWave,99]),rate:13379,rootKey:60,loop:true,loopStart,
    adsr:{attack:255,decay:255,sustain:255,release:128}};
  chip.setPitchLfo(0,speed,depth);
  chip.noteOn(1,0,60,8,127);
  const right=new Int8Array(frames*frameLength),left=new Int8Array(right.length);
  let observed;
  for (let frame=0;frame<frames;frame++) {
    observed=changes.get(frame) ?? observed;
    const phase=((frame+1)*speed)%256;
    const triangle=phase<64 ? phase : phase<192 ? 128-phase : phase-256;
    const offset=Math.floor(triangle*depth/64)/16;
    const hz=keyFrequency(13379*1024,60+offset,60);
    assert.equal(hz,observed,mode+' update '+frame);
    const start=frame*frameLength;
    chip.render(right.subarray(start,start+frameLength),left.subarray(start,start+frameLength));
  }
  for (const [side,actual] of [['A',right],['B',left]]) {
    const expected=t[side].slice(firstSample,firstSample+actual.length);
    assert.deepEqual(actual,Int8Array.from(expected,e=>e.value),mode+' FIFO '+side);
    compared+=actual.length;
  }
}
console.log('27 held-note LFO conditions: 64 pitch updates each and '+compared+' FIFO bytes match.');
