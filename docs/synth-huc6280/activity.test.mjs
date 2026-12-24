// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {gateMask,activityMask} from './activity.js';
test('Only enabled PSG outputs with level light, including audible LFO CH2',()=>{
  const registers=[159,31,128,0,193,129,159,159].map(control=>({4:control}));
  assert.equal(gateMask(),0);
  assert.equal(gateMask({registers,globals:{9:3}}),49);
  registers[1][4]=159;
  assert.equal(gateMask({registers,globals:{9:3}}),51);
});
test('Source and individual output mutes suppress only their own lights',()=>{
  const mix={huc6280:{volume:1},msm5205:{volume:1},cdda:{volume:1}};
  const state={mix,channels:63,muted:2,msm:true,cdda:true};
  assert.equal(activityMask(state),253);
  mix.msm5205.volume=0;mix.huc6280.muted=true;
  assert.equal(activityMask(state),128);
  mix.cdda.muted=true;
  assert.equal(activityMask(state),0);
});
