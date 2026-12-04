// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {captureTrace} from './trace.mjs';
import {loopStart,loopWave} from './stimulus.mjs';
import {createSampleVoice,keyFrequency} from '../pcm-voice.mjs';
import {PcmChannel} from '../pcm-channel.mjs';

const [archive]=process.argv.slice(2);
if (!archive) throw Error('Pass the Klonoa GSF ZIP path');
const frames=64, frameLength=224, firstSample=480;
let compared=0;
for (const speed of [0,8,16]) for (const depth of [0,4,8]) for (const delay of [0,1,4]) {
  const mode='lfo-'+[speed,depth,delay].join('-');
  const t=captureTrace(archive,'01b Title.minigsf',1,mode,36);
  const changes=new Map(t.pitchClocks.map((clock,i)=>[Math.round((clock-t.pitchClocks[0])/280896),t.pitch[i]]));
  const voice=createSampleVoice(Int8Array.from([...loopWave,99]),loopStart,13379,627);
  const channel=new PcmChannel(voice,{attack:255,decay:255,sustain:255,release:128},{volume:127,pan:64});
  const right=new Int8Array(frames*frameLength),left=new Int8Array(right.length);
  let observed;
  for (let frame=0;frame<frames;frame++) {
    observed=changes.get(frame) ?? observed;
    const phase=((frame+1)*speed)%256;
    const triangle=phase<64 ? phase : phase<192 ? 128-phase : phase-256;
    const offset=Math.floor(triangle*depth/64)/16;
    const hz=keyFrequency(13379*1024,60+offset,60);
    assert.equal(hz,observed,mode+' update '+frame);
    voice.setFrequency(hz);
    channel.advanceFrame();
    const start=frame*frameLength;
    channel.renderInto(right.subarray(start,start+frameLength),left.subarray(start,start+frameLength));
  }
  for (const [side,actual] of [['A',right],['B',left]]) {
    const expected=t[side].slice(firstSample,firstSample+actual.length);
    assert.deepEqual(actual,Int8Array.from(expected,e=>e.value),mode+' FIFO '+side);
    compared+=actual.length;
  }
}
console.log('27 held-note LFO conditions: 64 pitch updates each and '+compared+' FIFO bytes match.');
