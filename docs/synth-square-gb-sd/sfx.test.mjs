// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {createSfx} from './sfx.mjs';

const stream=(...data)=>({base:0x45ff,bytes:Uint8Array.from(data)});
const pulse=[33,129,152,23,131];
for(const profile of ['ffa','ffl1','ffl2','ffl3']){
  const first=profile==='ffl1';
  test(profile+' independent SFX clocks, route and handoff',()=>{
    const writes=[];
    const driver=createSfx(profile,(r,v)=>writes.push([r,v]));
    driver.start({pulse:stream(2,...pulse,0),noise:stream(1,120,47,2,135,48,0)});
    const op=pulse.map((v,r)=>[r,v]);
    const noise=[[17,120],[18,47],[19,128]];
    assert.deepEqual(driver.tick(0x20),[]);
    assert.deepEqual(writes,first?[[21,49],...op,[21,185],[16,0],...noise]:
      [...op,[21,49],...noise,[21,185]]);
    writes.length=0;
    driver.tick(0);
    assert.deepEqual(writes,first?[[21,136],[16,0],[17,135],[18,48],[19,128]]:
      [[17,135],[18,48],[19,128],[21,136]]);
    writes.length=0;
    assert.deepEqual(driver.tick(0),[1]);
    assert.deepEqual(driver.tick(0),[4]);
    assert.deepEqual(driver.tick(0),[]);
    assert.deepEqual(writes,[]);
  });
  test(profile+' loop count, page crossing, retrigger and empty stream',()=>{
    for(let i=0;i<16;i++){
      let triggers=0;
      const driver=createSfx(profile,r=>{if(r===19)triggers++;});
      const input={noise:stream((first?224:240)+i,2,120,47,first?240:239,0,70,0)};
      driver.start(input);
      driver.tick(0);
      driver.start(input);
      for(let j=0;j<2*(i||256);j++)assert.deepEqual(driver.tick(0),[]);
      assert.deepEqual(driver.tick(0),[4]);
      assert.equal(triggers,1+(i||256));
      driver.start({pulse:stream(0)});
      assert.deepEqual(driver.tick(0),[1]);
    }
  });
}

test('Malformed SFX cannot partially replace a playing pair',()=>{
  const driver=createSfx('ffl1',()=>{});
  driver.start({noise:stream(1,1,2,0)});
  for(const pulse of [stream(1),stream(0xf1),stream(0xe1,0xe1),stream(0xe1,0),
    stream(0xf0,0,0),stream(0xe1,1,1,2,3,4,5,0xf0,0,0)]){
    assert.throws(()=>driver.start({pulse}),/SFX/);
  }
  assert.deepEqual(driver.tick(0),[]);
  assert.deepEqual(driver.tick(0),[4]);
});
