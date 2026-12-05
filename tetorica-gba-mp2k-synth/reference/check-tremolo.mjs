// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {captureTrace} from './trace.mjs';
import {pcmVoiceVolumes,pcmEnvelopeGains} from '../pcm-gain.mjs';
import {keyFrequency} from '../pcm-voice.mjs';

const [archive]=process.argv.slice(2);
if (!archive) throw Error('Pass the Klonoa GSF ZIP path');
const frames=32, frameLength=224, firstSample=480;
let cases=0, bytes=0;
for (const volume of [95,127]) for (const pan of [17,64,127]) {
  const gains=pcmVoiceVolumes(volume,pan,127);
  const envelope=pcmEnvelopeGains(gains,255,15);
  for (const target of [0,1,2]) for (const [speed,depth] of [[0,64],[16,0],[16,64]]) {
    const mode=['tremolo',target,speed,depth,volume,pan].join('-');
    const trace=captureTrace(archive,'01b Title.minigsf',1,mode,36);
    assert.ok(trace.modulation.length,mode+' missing track trace');
    if (speed && depth) assert.ok(trace.modulation.length>=frames,mode+' incomplete LFO cycle');
    for (const [phase,modeByte,amount,hz,right,left] of trace.modulation.slice(0,frames)) {
      assert.equal(modeByte,0,mode+' track byte 24');
      const triangle=phase<64 ? phase : phase<192 ? 128-phase : phase-256;
      assert.equal(amount,Math.floor(triangle*depth/64),mode+' modulation amount');
      assert.equal(hz,keyFrequency(13379*1024,60+amount/16,60),mode+' frequency');
      assert.deepEqual([right,left],[gains.right,gains.left],mode+' voice gains');
    }
    for (const [side,gain] of [['A',envelope.right],['B',envelope.left]]) {
      const samples=trace[side].slice(firstSample,firstSample+frames*frameLength);
      assert.equal(samples.length,frames*frameLength);
      assert.ok(samples.every(sample=>sample.value===(127*gain>>8)),mode+' FIFO '+side);
      bytes+=samples.length;
    }
    cases++;
  }
}
console.log(cases+' Klonoa target/control conditions: pitch routing and constant gain, '+bytes+' FIFO bytes checked.');

// Set only the track destination in working RAM, following the first LFO update.
// The two-tick wait before note-on makes this intervention visible at onset.
for (const target of [0,1,2]) {
  const mode='tremolo-ram-'+target+'-16-64-95-17';
  const trace=captureTrace(archive,'01b Title.minigsf',1,mode,36);
  assert.ok(trace.modulation.length>=frames);
  for (const [phase,modeByte,amount,hz,right,left] of trace.modulation.slice(0,frames)) {
    assert.equal(modeByte,target);
    const triangle=phase<64 ? phase : phase<192 ? 128-phase : phase-256;
    assert.equal(amount,triangle);
    assert.equal(hz,target===0 ? keyFrequency(13379*1024,60+amount/16,60) : 14174);
    assert.deepEqual([right,left],[24,161]);
  }
  for (const [side,level] of [['A',11],['B',79]]) {
    const start=firstSample+2*frameLength;
    const samples=trace[side].slice(start,start+frames*frameLength);
    assert.equal(samples.length,frames*frameLength);
    assert.ok(samples.every(s=>s.value===level),mode+' FIFO '+side);
  }
}
console.log('Three RAM destination controls: phase advances, fixed gains on both FIFOs.');
