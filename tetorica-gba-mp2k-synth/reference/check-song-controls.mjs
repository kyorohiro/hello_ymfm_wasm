// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {compileSong} from '../pcm-song.mjs';
import {wave,loopWave,loopStart} from './stimulus.mjs';
import {captureTrace} from './trace.mjs';

let Processor;
globalThis.AudioWorkletProcessor=class {port={postMessage(){}}};
globalThis.registerProcessor=(_,value)=>{Processor=value;};
await import('../worklet.mjs');
const [klonoa,guilty]=process.argv.slice(2);
if (!guilty) throw Error('Pass Klonoa and Guilty Gear GSF ZIP paths');
const edits={
  'live-gain':[[2,'volume',75],[8,'pan',0],[9,'pan',127],[11,'volume',0],[13,'volume',98],[13,'pan',46]],
  bend:[[0,'bendRange',2],[2,'bend',32],[4,'bend',-17],[6,'bend',63],[8,'bend',-64],[10,'bend',0]],
  'pcm-program-switch':[[4,'program',1]]
};
for (const [archive,track,length,start] of [[klonoa,'01b Title.minigsf',224,480],[guilty,'01 Soul Dealer.minigsf',96,224]]) {
  for (const [mode,steps] of Object.entries(edits)) {
    const trace=captureTrace(archive,track,1,mode,16);
    const switched=mode==='pcm-program-switch',pitched=mode==='bend';
    const notes=switched ? [{tick:0,duration:12,note:60},{tick:8,duration:8,note:64}] : [{tick:0,duration:96,note:60}];
    const changes=steps.map(([tick,control,value])=>({tick,control,value}));
    const {events,endFrame}=compileSong({version:1,ppq:60,bpm:60,tracks:[
      {channel:0,changes,notes:notes.map(note=>({...note,velocity:127}))}
    ]},length);
    const sample={samples:Int8Array.from(pitched ? [...loopWave,99] : [...wave,0]),rate:13379,rootKey:60,
      loop:true,loopStart:pitched?loopStart:0,playbackRate:pitched?'pitched':'fixed',
      adsr:{attack:mode==='live-gain'?37:255,decay:255,sustain:255,release:128}};
    const sounds=new Map([[0,sample]]);
    if (switched) for (const [i,value] of [64,-96].entries()) sounds.set(i,{...sample,samples:new Int8Array(257).fill(value)});
    const processor=new Processor();
    processor.chip.setFrameLength(length);
    processor.chip.reverbDepth=0;
    processor.startSequence({owner:1,sequence:1,endFrame,sounds,
      events:events.map(e=>({...e,id:e.noteId+1,key:e.note,sound:e.program}))});
    const a=new Int8Array(trace.A.length),b=new Int8Array(trace.B.length);
    processor.chip.render(a.subarray(start),b.subarray(start));
    for (const [side,out] of [['A',a],['B',b]]) {
      assert.equal(out.length,trace[side].length);
      assert.ok(out.some(Boolean));
      assert.equal(out.findIndex((v,i)=>v!==trace[side][i].value),-1,track+' '+mode+' FIFO '+side+' mismatch');
    }
    console.log(track,mode,a.length+' matching bytes per FIFO');
  }
}
