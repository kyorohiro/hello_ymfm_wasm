// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {Mp2kInstrument} from '../instrument.mjs';
import {captureTrace} from './trace.mjs';

const [klonoa,guilty]=process.argv.slice(2);
if (!guilty) throw Error('Pass Klonoa and Guilty Gear GSF ZIP paths');
for (const [archive,track,length,start] of [
  [klonoa,'01b Title.minigsf',224,480],[guilty,'01 Soul Dealer.minigsf',96,224]
]) {
  const trace=captureTrace(archive,track,1,'pcm-program-switch',16);
  const chip=new Mp2kInstrument({trackPresetsOnly:true});
  chip.setFrameLength(length);
  chip.reverbDepth=0;
  const voices=[64,-96].map(value=>({samples:new Int8Array(257).fill(value),rate:13379,
    playbackRate:'fixed',loop:true,loopStart:0,adsr:{attack:255,decay:255,sustain:255,release:128}}));
  const a=new Int8Array(trace.A.length),b=new Int8Array(trace.B.length);
  assert.equal(a.length,b.length);
  assert.ok(a.length>=start+26*length,'capture must include both releases');
  for (let frame=0,pos=start;pos<a.length;frame++,pos+=length) {
    if (!frame) {chip.trackSamples[0]=voices[0];chip.noteOn(1,0,60,0,127);}
    if (frame===4) chip.trackSamples[0]=voices[1];
    if (frame===8) chip.noteOn(2,0,64,0,127);
    if (frame===12 || frame===16) chip.releaseNotes(0,0,frame===12?60:64);
    chip.render(a.subarray(pos,pos+length),b.subarray(pos,pos+length));
  }
  for (const [side,actual] of [['A',a],['B',b]]) {
    const expected=Int8Array.from(trace[side],entry=>entry.value);
    const offset=actual.findIndex((v,i)=>v!==expected[i]);
    assert.equal(offset,-1,track+' FIFO '+side+' mismatch at '+offset);
    assert.ok(actual[start+6*length]>0 && actual[start+10*length]<0);
  }
  console.log(track,length+' samples/update',a.length+' bytes/FIFO match across the program change and releases.');
}
