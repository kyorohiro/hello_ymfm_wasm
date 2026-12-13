// SPDX-License-Identifier: BSD-3-Clause
// Usage: node scripts/check_x_pdb3_repeat.mjs PDB3.MDX PDB3.PDX
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {readMdxLayout} from '../docs/synth-x-fm2151/mdx.js';
import {compileMdxTimeline,encodeMdxTimeline,mdxPlayback,prepareMdxPlayback} from '../docs/synth-x-fm2151/mdx-playback.js';

import {MdxRepeatParser} from '../docs/synth-x-fm2151/mdx-repeat-player.js';
import {VgmPlayer} from '../docs/js/vgmplayer.js';
import {Ym2151AudioEngine} from '../docs/js/ym2151audioengine.js';
import {Oki6258AudioEngine} from '../docs/js/okim6258audioengine.js';
import fmFactory from '../docs/generated/ym2151_wasm.js';
import pcmFactory from '../docs/generated/okim6258_wasm.js';

const [scorePath,bankPath]=process.argv.slice(2);
if (!scorePath || !bankPath) throw Error('Expected PDB3.MDX and PDB3.PDX paths.');
const original=readFileSync(scorePath),bank=readFileSync(bankPath);
function scoreWithRepeats(count) {
  const score=Buffer.from(original);
  const {sequences}=readMdxLayout(score);
  assert.equal(sequences.length,9);
  for (const track of sequences) {
    const start=track.indexOf(Buffer.from([0xf6,99,0]));
    assert.ok(start>=0 && start<32,'Expected the PDB3 outer repeat near the track start');
    track[start+1]=count;
  }
  return score;
}

// Measured common interval inside the repeats, after the first-pass gate changes.
const start=29196,period=28992,end=start+period;
const three=compileMdxTimeline(scoreWithRepeats(3),bank);
function* fourPassEvents() {
  for (const event of three.events) {
    if (event.tick>=end) break;
    yield event;
  }
  for (const event of three.events) {
    if (event.tick>=start) yield {...event,tick:event.tick+period};
  }
}
const repeated=encodeMdxTimeline({...three,events:fourPassEvents(),lastTick:three.lastTick+period});
const control=mdxPlayback(scoreWithRepeats(4),bank);
assert.deepEqual(repeated,control);
const samples=new DataView(repeated.buffer,repeated.byteOffset).getUint32(0x18,true);
console.log('Identical VGM:',repeated.length,'bytes,',samples,'frames, SHA-256',createHash('sha256').update(repeated).digest('hex'));

const song=await prepareMdxPlayback(original,bank);
const reader=new MdxRepeatParser(song.bytes,song.repeat);
let total=0,commands=0;
for (;;) {
  const event=reader.step();
  if (event.type==='end') break;
  if (event.type==='wait') total+=event.samples;
  commands++;
  if (commands===1000) {
    const saved=reader.savePlaybackState();
    const following=Array.from({length:500},()=>reader.step());
    reader.loadPlaybackState(saved);
    assert.deepEqual(Array.from({length:500},()=>reader.step()),following);
    reader.loadPlaybackState(saved);
  }
}
assert.equal(total,907362493);
assert.equal(reader.header.totalSamples,total);
reader.reset();
assert.equal(reader.position,reader.header.dataOffset);
console.log('Original 99 passes:',commands,'events before end,',total,'frames.');

async function render(vgm,parser) {
  const fm=await Ym2151AudioEngine.create({ym2151ModuleFactory:fmFactory,ym2151Clock:4000000});
  const pcm=await Oki6258AudioEngine.create({moduleFactory:pcmFactory,clock:8000000,flags:6,outputSampleRate:44100});
  const engine={
    sampleRate:()=>44100,
    reset(){fm.reset();pcm.reset();},
    writeYm2151:(reg,value)=>fm.writeYm2151(reg,value),
    writeOki6258:(reg,value)=>pcm.writeOki6258(reg,value),
    processFrames(frames){
      const out=fm.processFrames(frames),adpcm=pcm.processFrames(frames);
      for (let i=0;i<frames;i++) {
        out.left[i]=(out.left[i]+adpcm.left[i])*0.5;
        out.right[i]=(out.right[i]+adpcm.right[i])*0.5;
      }
      return out;
    }
  };
  try {
    const player=new VgmPlayer(engine),left=new Float32Array(1024),right=new Float32Array(1024);
    const hashes=[createHash('sha256'),createHash('sha256')];
    if (parser) player.parser=parser;
    else player.load(vgm);
    player.play();
    for (let at=0;at<samples;at+=left.length) {
      const count=Math.min(left.length,samples-at);
      assert.equal(player.process(left,right,count),count);
      hashes[0].update(left.subarray(0,count));
      hashes[1].update(right.subarray(0,count));
    }
    assert.equal(player.process(left,right,1),0);
    assert.equal(player.isPlaying(),false);
    assert.equal(player.queuedFrames,0);
    assert.equal(player.processedWaitSamples,samples);
    return hashes.map(hash=>hash.digest('hex'));
  } finally {
    fm.dispose();
    pcm.dispose();
  }
}
const fourPassHeader=song.bytes.slice();
new DataView(fourPassHeader.buffer).setUint32(0x18,samples,true);
const audio=await render(null,new MdxRepeatParser(fourPassHeader,{...song.repeat,extra:1,frames:samples}));
assert.deepEqual(audio,await render(control));
console.log('Identical stereo Float32 output through stop:',audio.join(' / '));
