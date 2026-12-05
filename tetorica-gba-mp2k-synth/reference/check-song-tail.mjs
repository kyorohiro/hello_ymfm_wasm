// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {compileSong} from '../pcm-song.mjs';
import {loopStart,loopWave} from './stimulus.mjs';
import {captureTrace} from './trace.mjs';

let Processor;
globalThis.AudioWorkletProcessor=class {port={postMessage(){}}};
globalThis.registerProcessor=(_,value)=>{Processor=value;};
await import('../worklet.mjs');
const [klonoa,guilty]=process.argv.slice(2);
if (!guilty) throw Error('Pass Klonoa and Guilty Gear GSF ZIP paths');

for (const [archive,track,length,start] of [
  [klonoa,'01b Title.minigsf',224,480],[guilty,'01 Soul Dealer.minigsf',96,224]
]) {
  const notes=[0,1,2].map(tick=>({tick,duration:1,note:60,...(tick ? {tie:true} : {velocity:127})}));
  const {events,endFrame}=compileSong({version:1,ppq:32,tracks:[{channel:0,notes}]},length);
  assert.equal(endFrame,3);
  let dryEnd;
  for (const depth of [0,64]) {
    const mode=depth ? 'fixed-loop-release-reverb' : 'fixed-loop-release';
    const trace=captureTrace(archive,track,1,mode,32);
    const processor=new Processor();
    const chip=processor.chip;
    chip.setFrameLength(length);
    chip.reverbDepth=depth;
    chip.trackSamples[0]={samples:Int8Array.from([...loopWave,99]),rate:13379,rootKey:60,
      playbackRate:'fixed',loop:true,loopStart,adsr:{attack:255,decay:255,sustain:255,release:128}};
    processor.startSequence({owner:1,sequence:1,endFrame,events:events.map(e=>({...e,id:e.noteId+1,key:e.note}))});
    const a=new Int8Array(trace.A.length),b=new Int8Array(trace.B.length);
    const end=start+(endFrame+1)*length;
    chip.render(a.subarray(start,end),b.subarray(start,end));
    assert.equal(processor.sequence,null);
    assert.equal(chip.attackOrder,1);
    assert.equal(chip.slots[0].releasing,true);
    chip.render(a.subarray(end),b.subarray(end));
    for (const [side,out] of [['A',a],['B',b]]) {
      const ref=Int8Array.from(trace[side],entry=>entry.value);
      assert.equal(out.length,ref.length);
      const mismatch=out.findIndex((v,i)=>v!==ref[i]);
      assert.equal(mismatch,-1,track+' '+mode+' FIFO '+side+' first difference '+mismatch);
      assert.ok(out.subarray(end).some(Boolean),'release continues after completion');
      assert.ok(out.subarray(-length).every(v=>v===0),'capture includes a silent final update');
    }
    const last=a.findLastIndex(v=>v!==0);
    if (depth) assert.ok(last>dryEnd,'wet signal outlasts dry release');
    else dryEnd=last;
    console.log(track,mode,a.length+' bytes/FIFO matched; last nonzero offset after key-off:',last-(start+endFrame*length));
  }
}
