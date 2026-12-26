// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {collect,identify,prefix,stats,modulation} from './survey.js';

const write=(r,v,t=0)=>({r,v,t});
const series=n=>Array.from({length:n},(_,i)=>write(8,i,10+i));
test('match by changes across reordered tracks, never break ties by track number',()=>{
  const a=series(12),b=[write(8,99),...series(13)];
  b.splice(2,0,write(8,0,10));
  const match=identify(a,[series(11),b]);
  assert.equal(match.index,1);
  assert.equal(match.offset,1);
  assert.deepEqual(match.delta,Array(12).fill(0));
  assert.throws(()=>identify(a,[a,b]),/unique/);
  assert.throws(()=>identify(a,[series(11)]),/unique/);
  assert.throws(()=>identify(series(3),[a]),/unique/);
  assert.equal(prefix(a,[write(8,99,1),...a],8).length,0);
});
test('bound the observation and separate repeated volume writes from duty changes',()=>{
  const events=collect(()=>[{register:1,value:128},{register:1,value:129},{register:2,value:128},
    {register:2,value:128},{type:'wait',samples:44100},{register:9,value:128}],1);
  const result=stats(events);
  assert.equal(result.channels[0].duty,1);
  assert.equal(result.channels[0].repeatLevel,1);
  assert.equal(result.channels[1].triggers,0);
  assert.equal(stats([...series(16).map((e,i)=>write(32+i,i)),write(32,2)]).bursts,1);
});
test('require two timed period cycles within a single CH2 trigger interval',()=>{
  const a=[write(9,128),...Array.from({length:5},(_,i)=>write(8,10+(i%2)*3,Math.round(738.35*3*(i+1))))];
  assert.deepEqual(modulation(a),[{delay:3,span:6,depth:3}]);
  assert.deepEqual(modulation(a.slice(0,-1)),[]);
  assert.deepEqual(modulation([...a.slice(0,3),write(9,128,5000),...a.slice(3)]),[]);
  a.at(-1).t+=739;
  assert.deepEqual(modulation(a),[]);
});
