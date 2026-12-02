// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {processWithHesFade} from './hes/fade.js';

test('stereo fade follows drained position after seek and across a loop boundary',()=>{
  const player = {sampleRate:()=>4,renderedPositionFrames:()=>6,process(left,right) {
    left.fill(1); right.fill(-.5); return 8;
  }};
  const left=new Float32Array(8), right=new Float32Array(8);
  processWithHesFade(player,left,right,8,undefined,{format:'HES',playSeconds:2,fadeSeconds:1,captureSeconds:3});
  assert.deepEqual(left,Float32Array.from([1,1,1,2/3,1/3,0,1,1]));
  assert.deepEqual(right,Float32Array.from(left,v=>v*-.5));
});
