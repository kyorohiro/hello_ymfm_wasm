// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {opmPitchFromHz,opmPitchFromSteps} from '../docs/js/soundchip_pitch.js';
import {assertMixerCalibrationSourceFreshness as check} from './mixer_calibration_sources.mjs';

test('OPM helper preserves all KC/KF pairs for the calibrated conversion',()=>{
  for(let pitch=0;pitch<96*64;pitch++){
    const note=Math.floor(pitch/64);
    const pair={keyCode:Math.floor(note/12)*16+[0,1,2,4,5,6,8,9,10,12,13,14][note%12],keyFraction:pitch%64};
    assert.deepEqual(opmPitchFromSteps(pitch),pair);
    assert.deepEqual(opmPitchFromHz(440*2**((pitch/64+13-69)/12)),pair);
  }
});

test('only reviewed OPM and MultiPCM source pairs retain direct-register calibration',()=>{
  const read=path=>readFileSync(new URL('../docs/'+path,import.meta.url));
  const {sources}=JSON.parse(read('issues/ps1_mixer480_levels_02.json'));
  for(const [path,expected] of [['js/soundchip_pitch.js','opm-pitch-steps'],['js/ym2612vgm.js','multipcm-vgm-routing']]){
    const bytes=read(path),record=sources[path];
    assert.equal(check({path,bytes,record}),expected);
    assert.throws(()=>check({path,bytes:bytes.subarray(1),record}),/remeasure/);
    assert.throws(()=>check({path,bytes,record:{...record,bytes:record.bytes+1}}),/remeasure/);
  }
});
