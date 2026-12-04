// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {createPlaybackEngine} from '../docs/vgm_analyzer/playback_core.js';
import {demoRom, noteWrites, adpcmTriggerWrites} from '../docs/synth-cps2/demo.js';

export async function measureAnalyzerQSound(targetAmplitude) {
  const rom = demoRom();
  for (let i = 0; i < 256; i++) rom[i] = Math.round(127 * Math.sin(i * 2 * Math.PI / 256));
  const engine = await createPlaybackEngine({
    header: {qsoundClock: 4000000}, analyzeCommandUsage: () => new Map([['0xc4', 1]]),
  });
  function capture(gain, pcm, adpcm) {
    engine.playbackMixer.set('qsound', {gain});
    engine.reset();
    const target = engine.qsoundTarget;
    target.loadSampleMemory(rom, 0, rom.length);
    if (pcm) {
      target.writeRegister(0xba, 0); // CH1 echo send
      for (const [reg, value] of noteWrites(0, 69, 0, 16, 0x4000)) target.writeRegister(reg, value);
    }
    if (adpcm) {
      for (const [reg, value] of adpcmTriggerWrites(0, 0, 16, 0x7fff)) target.writeRegister(reg, value);
    }
    const {left, right} = engine.processFrames(11025);
    assert.deepEqual(left, right, 'Centered QSound reference');
    return left;
  }
  const peak = data => Math.max(Math.max(...data), -Math.min(...data));
  try {
    const reference = capture(1, true, false);
    const amplitude = (Math.max(...reference) - Math.min(...reference)) / 2;
    assert.ok(amplitude > 0);
    const gain = Number((targetAmplitude / amplitude).toFixed(6));
    const pcm = capture(gain, true, false);
    const adpcm = capture(gain, false, true);
    const mix = capture(gain, true, true);
    assert.ok(Math.abs(peak(pcm) - targetAmplitude) < 1e-6);
    assert.ok(peak(adpcm) > 0 && peak(mix) < 1);
    assert.ok(mix.every((v, i) => Math.abs(v - pcm[i] - adpcm[i]) < 1e-6));
    return {gain, pcmPeak:peak(pcm), adpcmPeak:peak(adpcm), mixedPeak:peak(mix)};
  } finally {
    engine.dispose();
  }
}
