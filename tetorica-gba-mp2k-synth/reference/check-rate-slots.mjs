// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {Mp2kInstrument,outputModes} from '../instrument.mjs';
import {captureTrace} from './trace.mjs';
import {allocationEvents} from './allocation.mjs';

// Measured clocks after gsf_open: [FIFO A write, FIFO A/B read].
// Each row gives the 1-slot case, then the 2–12-slot case if it differs.
const bootClocks=new Map([
  [96,[1614982,1650094]],
  [132,[1610999,1662071]],
  [176,[1627495,1646647]],
  [224,[1619162,1634210]],
  [264,[1598228,1619508]],
  [304,[1612373,1623461,1612374,1623462]],
  [352,[1609140,1618716,1609142,1618717]],
  [448,[1605380,1612905,1605381,1612904]],
  [528,[1603544,1609928]],
  [608,[1602664,1608204]],
  [672,[1602454,1607470,1602454,1607467]],
  [704,[1602359,1607146,1602359,1607159]],
]);

const archive=process.argv[2];
if (!archive) throw Error('Pass the local Klonoa ZIP');
let bytes=0,failures=0;
for (const [length,{divider}] of outputModes) {
  const [singleWrite,singleRead,multiWrite=singleWrite,multiRead=singleRead]=bootClocks.get(length);
  for (let limit=1;limit<=12;limit++) {
    const prefix=length===224?'':'f'+length+'-';
    const trace=captureTrace(archive,'01b Title.minigsf',1,prefix+'alloc'+limit+'-high',12,{startup:true});
    const interval=[...trace.readIntervals].sort((a,b)=>b[1]-a[1])[0][0];
    assert.equal(interval,divider);
    const chip=new Mp2kInstrument();
    chip.setFrameLength(length);
    chip.setVoiceLimit(limit);
    chip.reverbDepth=0;
    chip.sample={samples:new Int8Array(5).fill(127),rate:13379,rootKey:60,playbackRate:'fixed',
      loop:true,loopStart:0,adsr:{attack:255,decay:255,sustain:255,release:128}};
    const a=new Int8Array(trace.A.length),b=new Int8Array(a.length);
    // Anchor to the first nonzero output. This test checks allocation and subsequent timing.
    const start=trace.A.findIndex(e=>e.value!==0);
    assert.ok(start>0);
    const clocks=['A','B'].map(side=>{
      const firstWrite=trace[side].find(sample=>sample.value!==0).clock-trace.bootClock;
      const firstRead=trace.firstRead[side]-trace.bootClock;
      assert.ok(firstRead>=firstWrite && firstWrite>0);
      return [firstWrite,firstRead];
    });
    const write=limit===1?singleWrite:multiWrite;
    const read=limit===1?singleRead:multiRead;
    assert.deepEqual(clocks,[[write,read],[write+8,read]],'startup clocks '+length+'/'+limit);
    const assignments=[];
    const events=allocationEvents('high',limit);
    assert.ok(a.length>start+events.at(-1).frame*length+1,'trace must include the stolen slot');
    let pos=start;
    for (const e of events) {
      const end=start+e.frame*length;
      chip.render(a.subarray(pos,end),b.subarray(pos,end));
      chip.noteOn(e.frame,e.track,e.key,e.priority,e.velocity);
      chip.render(a.subarray(end,end+1),b.subarray(end,end+1));
      const slot=chip.slots.findIndex(v=>v?.id===e.frame);
      assignments.push([limit,slot,18,e.key,e.priority,255]);
      pos=end+1;
    }
    chip.render(a.subarray(pos),b.subarray(pos));
    const referenceSlots=trace.slotEvents.filter(row=>row[2]===18);
    assert.deepEqual(assignments,referenceSlots,'slots '+length+'/'+limit);
    const deltaA=a.findIndex((value,i)=>value!==trace.A[i].value);
    const deltaB=b.findIndex((value,i)=>value!==trace.B[i].value);
    if (deltaA!==-1 || deltaB!==-1) {
      console.log('FIFO difference',length,limit,deltaA,deltaB);
      failures++;
    }
    bytes+=2*a.length;
  }
  console.log(length+' samples/update: startup clocks, allocations and FIFO checked for all 12 limits');
}
console.log('144 cases, '+bytes+' FIFO bytes, '+failures+' divergent cases');
assert.equal(failures,0);
