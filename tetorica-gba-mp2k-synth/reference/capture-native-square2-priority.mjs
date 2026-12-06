// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {run,update} from './native-sequence-trace.mjs';

const cases=[];
for (const bg of [0,1]) for (const mode of ['control','before','after','tie']) {
  const rows=run('square2-prio-'+bg+'-'+mode);
  const first=rows.find(r=>r[1]==='H' && +r[2]);
  const origin=Number(first[0])-2*280896;
  const frames=Array.from({length:40},()=>({writes:[]}));
  assert.equal(rows.filter(r=>r[1]==='D').length,Number(mode!=='control'));
  for (const [clock,event,a,b,c,d] of rows) {
    const frame=frames[update(+clock,origin)];
    if (!frame) continue;
    if (event==='Q') frame.writes.push(+a,+b);
    if (event==='G' && +a===129) frame.route=Number(b)&0x22;
    if (event==='H') {
      const owner=[0x03000008,0x03000288].indexOf(+d);
      if (+a) assert.ok(owner>=0);
      frame.state=+a?[(a&64)?2:1,owner,0,+b,+c]:[0,0,0,0,0];
    }
  }
  let state=[0,0,0,0,0],route=0;
  for (const frame of frames) {
    state=frame.state??state; route=frame.route??route;
    Object.assign(frame,{state,route});
  }
  assert.equal(frames[2].state[4],mode==='before'?12:mode==='tie'?8:4);
  const stolen=bg===1 || (mode!=='before' && mode!=='tie');
  assert.equal(frames[6].state[1],stolen?1-bg:bg);
  if (stolen) {
    assert.deepEqual(frames[10].state,[1,1-bg,0,67,8]);
    assert.deepEqual(frames[10].writes,[]);
    assert.equal(frames[14].state[0],2);
  }
  assert.equal(frames[26].state[4],mode==='control'?4:mode==='tie'?8:12);
  cases.push({bg,mode,frames});
}
console.log('[\n'+cases.map(c=>JSON.stringify(c)).join(',\n')+'\n]');
