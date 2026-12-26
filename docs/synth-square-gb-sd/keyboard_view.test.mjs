// SPDX-License-Identifier: BSD-3-Clause
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {playable} from './keyboard_view.js';
import {referenceEntries} from './sequencer/reference_view.js';

test('Keyboard respects the selected driver pitch table and fixed noise clock',()=>{
  for(const [profile,ch,low,high] of [['ffa',3,36,120],['ffl2',1,36,120],
    ['ffl1',1,36,95],['ffl1',3,24,83],['ffl3',3,24,108]]){
    for(const midi of [low,high])assert(playable(profile,ch,midi));
    for(const midi of [low-1,high+1])assert(!playable(profile,ch,midi));
  }
  assert(playable('ffl3',4,20));
  assert(playable(null,3,24));
  assert(!playable(null,1,24));
});

test('Sequence reference distinguishes driver and channel opcodes',()=>{
  const names=(id,ch)=>referenceEntries(id,ch).map(e=>e.name);
  for(const id of ['ffa','ffl2']){
    assert(!names(id,1).includes('TEMPO'));
    assert(names(id,2).includes('TEMPO'));
    assert(names(id,3).includes('WAVE'));
    assert(!names(id,3).includes('DUTY'));
  }
  assert(names('ffl1',1).includes('NOTE'));
  assert.deepEqual(names('ffl1',4),[]);
  assert(names('ffl3',4).includes('NOISE'));
  assert.deepEqual(names(undefined,1),[]);
});
