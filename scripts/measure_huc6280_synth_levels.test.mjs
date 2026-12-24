// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {measureLevels} from './measure_huc6280_synth_levels.mjs';

test('HuC6280 factory mix balances four voices against each media source',async()=>{
  const {master,current,rows}=await measureLevels();
  assert.equal(master,.7);
  assert.deepEqual(current,{huc6280:.4,msm5205:.3,cdda:.3});
  const {single,chord,msm5205,cdda,mixed,unison,stress}=rows;
  // Bounds from the X/CPS1 and FM2612 keyboard measurements.
  assert.ok(single.after.rms>.0303 && single.after.rms<.0492);
  assert.ok(chord.after.rms>.0689 && chord.after.rms<.0984);
  for(const media of [msm5205,cdda]){
    assert.ok(Math.abs(chord.after.rms/media.after.rms-1)<.02);
    assert.deepEqual(media.before,media.after);
  }
  for(const probe of [single,chord,unison,msm5205,cdda,mixed]){
    assert.equal(probe.after.over,0);
    assert.ok(probe.after.peak>0 && probe.after.peak<1);
  }
  assert.ok(stress.after.over>0 && stress.after.over<stress.before.over);
});
