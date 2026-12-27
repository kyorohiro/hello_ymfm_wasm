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

const bgm={nr11:64,nr12:18,nr13:11,nr14:3,pulseRoute:16,noiseRoute:8};
const handoffs={
  ffa:[[0,0],[1,64],[2,18],[3,11],[4,3],[21,254],[17,0],[18,0],[19,128]],
  ffl1:[[21,255],[0,0],[21,238],[1,64],[2,18],[3,11],[4,3],[21,238],[21,102]],
  ffl2:[[0,0],[1,64],[2,18],[3,255],[4,135],[21,254],[17,0],[18,0],[19,128]],
  ffl3:[[0,0],[1,64],[2,0],[3,255],[4,135],[21,254],[17,8],[18,0],[19,128],[21,126]]
};
for(const [profile,expected] of Object.entries(handoffs)){
  test(profile+' simultaneous handoff uses music state at the end of the effect',()=>{
    const writes=[];
    const fx=createSfx(profile,(r,v)=>writes.push([r,v]));
    fx.start({pulse:stream(1,...pulse,0),noise:stream(1,120,47,0)});
    fx.tick(255);
    writes.length=0;
    assert.deepEqual(fx.tick(255,bgm),[1,4]);
    assert.deepEqual(writes,expected);
    writes.length=0;
    assert.deepEqual(fx.tick(255,bgm),[]);
    assert.deepEqual(writes,[]);
  });
}

test('CH1 restoration precedes a coincident second CH4 record',()=>{
  const writes=[];
  const fx=createSfx('ffl3',(r,v)=>writes.push([r,v]));
  fx.start({pulse:stream(1,...pulse,0),noise:stream(1,120,47,2,135,48,0)});
  fx.tick(0);
  writes.length=0;
  assert.deepEqual(fx.tick(255,bgm),[1]);
  assert.deepEqual(writes,[...handoffs.ffl3.slice(0,6),[17,135],[18,48],[19,128],[21,254]]);
  writes.length=0;
  assert.deepEqual(fx.tick(254),[]);
  assert.deepEqual(fx.tick(254,bgm),[4]);
  assert.deepEqual(writes,handoffs.ffl3.slice(6));
});

test('Invalid music snapshots leave pending handoffs intact',()=>{
  const writes=[];
  const fx=createSfx('ffl3',(r,v)=>writes.push([r,v]));
  fx.start({pulse:stream(0),noise:stream(0)});
  assert.throws(()=>fx.tick(255,{}),/nr11/);
  assert.throws(()=>fx.tick(255,{...bgm,pulseRoute:255}),/pulseRoute/);
  assert.deepEqual(writes,[]);
  assert.deepEqual(fx.tick(255,bgm),[1,4]);
});

for(const profile of ['ffa','ffl1','ffl2','ffl3']){
  for(const keep of ['pulse','noise']){
    test(profile+' replacement distinguishes omitted '+keep+' from an explicit end',()=>{
      const ch=keep==='pulse'?1:4,other=5-ch;
      for(const explicit of [false,true]){
        const driver=createSfx(profile,()=>{});
        driver.start({pulse:stream(3,...pulse,0),noise:stream(3,120,47,0)});
        driver.tick(0);
        const replacement=ch===1?{noise:stream(1,120,55,0)}:{pulse:stream(1,...pulse,0)};
        if(explicit)replacement[keep]=stream(0);
        driver.start(replacement);
        const continues=profile==='ffl3'&&!explicit;
        assert.deepEqual(driver.tick(0),continues?[]:[ch]);
        assert.deepEqual(driver.tick(0),[other]);
        assert.deepEqual(driver.tick(0),continues?[ch]:[]);
        assert.deepEqual(driver.tick(0),[]);
      }
    });
  }
}
