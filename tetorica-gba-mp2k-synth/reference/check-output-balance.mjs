// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {waveShapes} from '../pcm-wave.mjs';

const [klonoa,guilty]=process.argv.slice(2);
if (!klonoa) throw Error('Pass Klonoa ZIP and optionally Guilty Gear ZIP');
const references=[[klonoa,'01b Title.minigsf',224]];
if (guilty) references.push([guilty,'01 Soul Dealer.minigsf',96]);
const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
let Processor;
globalThis.AudioWorkletProcessor=class {port={postMessage(){}}};
globalThis.registerProcessor=(_,processor)=>{Processor=processor;};
globalThis.sampleRate=48000;
await import('../worklet.mjs');

for (const [i,type] of ['square1','square2','wave','noise'].entries()) {
  for (const volume of [64,127]) {
    const mode='balance-'+(i+1)+'-'+volume;
    let previous;
    for (const [archive,track,length] of references) {
      const peaks=measureSynth(type,volume,length);
      const reference=measureReference(archive,track,mode,i);
      const label=track+' '+mode;
      assert.ok(reference.every(v=>v>0),label+' missing reference signal');
      const ratio=peaks[1]/peaks[0], expected=reference[1]/reference[0];
      assert.ok(Math.abs(ratio-expected)<1e-6,label+' relative peak level');
      if (previous) assert.deepEqual(reference,previous,label+' cross-title peaks');
      previous=reference;
      console.log(label,'PCM / PSG peaks',reference);
    }
  }
}

function measureSynth(type,volume,length) {
  const processor=new Processor();
  const {chip}=processor;
  chip.setFrameLength(length);
  chip.reverbDepth=0;
  chip.trackSamples[0]={samples:Int8Array.from({length:256},(_,i)=>i-128),rate:13379,
    loop:true,loopStart:0,playbackRate:'fixed',adsr:{attack:255,decay:255,sustain:255,release:128}};
  chip.trackSamples[1]={type,duty:2,width:15,points:waveShapes.stairs,adsr:{attack:0,decay:0,sustain:8,release:0}};
  for (const track of [0,1]) {
    chip.setTrackControl(track,'volume',volume);
    chip.setTrackControl(track,'pan',track?127:0);
    chip.noteOn(track+1,track,67,0,127);
  }
  const peaks=[0,0];
  const stereo=[new Float32Array(128),new Float32Array(128)];
  for (let start=0;start<20480;start+=128) {
    globalThis.currentFrame=start;
    processor.process([],[stereo]);
    if (start>=12288) for (const [side,buffer] of stereo.entries())
      for (const sample of buffer) peaks[side]=Math.max(peaks[side],Math.abs(sample));
  }
  return peaks;
}

function measureReference(archive,track,mode,index) {
  const csv=execFileSync(process.execPath,[capture,archive,track,'10','2',mode],
    {encoding:'utf8',stdio:['ignore','pipe','pipe']});
  const peaks=[0,0];
  let last=12288;
  for (const line of csv.trim().split('\n')) {
    const [sample,event,psg,pcm,low,high]=line.split(',');
    if (event!=='M' || +sample<=12288 || +sample>20480) continue;
    assert.equal(+sample,last+128,mode+' measurement window');
    last=+sample;
    assert.equal(+low,0x77 | (0x100<<index),mode+' SOUNDCNT_L');
    assert.equal(+high,0x210e,mode+' SOUNDCNT_H');
    peaks[0]=Math.max(peaks[0],+pcm);
    peaks[1]=Math.max(peaks[1],+psg);
  }
  assert.equal(last,20480,mode+' incomplete capture');
  return peaks;
}
