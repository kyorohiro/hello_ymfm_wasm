// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {cases,predict} from './cps1_host_burst5.mjs';

// Checkpoints from probe_cps1_host_burst5.py, no ROM needed.
for(const early of [true,false]){
  const version=early?'5.00':'5.02';
  const [mixed,held,...bursts]=cases();
  test(version+' host input without idle and across all eight IRQ phases',()=>{
    const reads=predict(early,held,40).filter(r=>r[0]==='R');
    assert.deepEqual(reads.map(r=>r.slice(2)),early?[[250,13],[249,127],[248,1]]:[[250,13],[248,1]]);
    const passes=predict(early,mixed,320).filter(r=>r[0]==='M'&&r[1]%40===8);
    assert.deepEqual(passes.map(r=>r[2]),early?[969,969,144,144,144,144,100,100]:[969,144,144,144,144,100,100,100]);
  });
  test(version+' fade reversals and busy OKI slot priorities',()=>{
    const passes=new Map(predict(early,mixed,384).filter(r=>r[0]==='M').map(r=>[r[1],r.slice(3)]));
    assert.deepEqual([16,24,32].map(k=>passes.get(k).slice(0,2)),[[65408,255],[0,255],[2,1]]);
    assert.deepEqual(passes.get(328).slice(2,4),[128,129]);
    assert.deepEqual(passes.get(384).slice(2),[255,132,255,136,255,140,255,144]);
  });
  test(version+' host ring at twice the drain rate',()=>{
    for(const c of bursts){
      const ids=c.stream.filter(([cmd])=>cmd===250).map(pair=>pair[1]);
      const reads=predict(early,c,528).filter(r=>r[0]==='R');
      if(ids.length>=127)ids.splice(63,64);
      assert.deepEqual(reads.map(r=>r[3]),ids);
    }
  });
}
