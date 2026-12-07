// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {Mp2kInstrument} from '../instrument.mjs';
import {resolve} from 'node:path';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {captureTrace} from './trace.mjs';
import {pcmEnvelopeGains} from '../pcm-gain.mjs';

const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
const [archive,emerald]=process.argv.slice(2);
if (!archive) throw Error('Pass the Fire Emblem AE7J GSF ZIP');
const track='000a Chapter Introduction.minigsf';
const fixture=process.env.MP2K_NATIVE_RENDER, wasmDir=process.env.MP2K_WASM_DIR;
let wasm;
if (wasmDir) {
  const path=resolve(wasmDir,'mp2k_pcm_wasm');
  const {default:load}=await import(pathToFileURL(path+'.js'));
  wasm=await load({wasmBinary:readFileSync(path+'.wasm')});
}
function renderWeb(target,speed,depth,delay,pan) {
  const chip=new Mp2kInstrument();
  chip.setFrameLength(224);
  chip.pcmMaster=13;
  chip.reverbDepth=0;
  chip.sample={samples:Int8Array.of(127,127,127),rate:13379,playbackRate:'fixed',loop:true,loopStart:0,loopEnd:2,
    adsr:{attack:255,decay:255,sustain:255,release:0}};
  chip.setTrackControl(0,'volume',95);
  chip.setTrackControl(0,'pan',pan);
  chip.setPitchLfo(0,speed,target===1?0:depth,target===2?'pan':'pitch',delay);
  const blocks=[];
  for (let frame=0;frame<72;frame++) {
    if (frame===0 || frame===48) chip.noteOn(frame,0,60,8,127);
    if (frame===24) chip.setTrackControl(0,'pan',32);
    if (frame===32) chip.noteOff(0);
    const a=new Int8Array(224),b=new Int8Array(224);
    chip.render(a,b);
    blocks.push(Buffer.from(a),Buffer.from(b));
  }
  return Buffer.concat(blocks);
}
function renderWasm(target,speed,depth,delay,pan) {
  const p=wasm._mp2k_tracks_create(0,224,48000,2), mem=wasm._malloc(451);
  try {
    wasm.HEAPU8.fill(127,mem,mem+3);
    assert.equal(wasm._mp2k_tracks_pcm_program(p,0,mem,2,0,255,255,255,0),1);
    wasm._mp2k_tracks_set_pcm_master(p,13);
    wasm._mp2k_tracks_player_pcm_gain(p,0,0,95,pan);
    if (target===2) {
      const event=wasm._malloc(12);
      try {
        wasm.HEAPU8.set([0,0,0,0,20,0,speed,depth,delay,0,0,0],event);
        const seq=wasm._mp2k_sequence_create(p,0,75,event,1);
        assert.ok(seq);
        assert.equal(wasm._mp2k_sequence_step(seq),1);
        wasm._mp2k_sequence_destroy(seq);
      } finally {wasm._free(event);}
    }
    if (target===0) wasm._mp2k_tracks_player_pcm_lfo(p,0,0,speed,depth);
    const blocks=[];
    for (let frame=0;frame<72;frame++) {
      if (frame===0 || frame===48) wasm._mp2k_tracks_player_pcm_note_on(p,0,0,60,127,8);
      if (frame===24) wasm._mp2k_tracks_player_pcm_gain(p,0,0,95,32);
      if (frame===32) wasm._mp2k_tracks_player_note_off(p,0,0,60);
      wasm._mp2k_tracks_pcm_render(p,224,mem+3,mem+227);
      blocks.push(Buffer.from(wasm.HEAPU8.subarray(mem+3,mem+451)));
    }
    return Buffer.concat(blocks);
  } finally {wasm._mp2k_tracks_destroy(p); wasm._free(mem);}
}
let checked=0;
const cases=[
  'plain-0','pitch-0','volume-0','pan-0','pan-1','pan-4',
  'pan-0-repeat-left','pan-0-repeat-right','pan-0-repeat-odd','pan-4-repeat-odd'
];
for (const mode of cases) {
  const delay=Number(mode.split('-')[1]);
  const stimulus='chapter-'+(mode.includes('-repeat')?mode:mode+'-repeat');
  const trace=captureTrace(archive,track,1,stimulus,36);
  const raw=execFileSync(process.execPath,[capture,archive,track,'75','1',stimulus,'--scan-song'],{encoding:'utf8',stdio:['ignore','pipe','pipe']});
  const snapshots=new Map(raw.trim().split('\n').map(line=>{
    const row=line.split(',').map(Number);
    return [row[0],row];
  }));
  const odd=mode.endsWith('odd');
  const initialPan=mode.endsWith('left')?0:mode.endsWith('right')?127:64;
  const args=[mode.startsWith('pan')?2:mode.startsWith('volume')?1:0,odd?17:16,mode.startsWith('plain')?0:odd?31:32,delay,initialPan];
  const outputs=[['Web',renderWeb(...args)]];
  if (fixture) outputs.push(['Native',execFileSync(fixture,args.map(String))]);
  if (wasm) outputs.push(['WASM',renderWasm(...args)]);
  let offset=0;
  for (let frame=0;frame<72;frame++) {
    // Hold the previous pan during the note's delay. The phase restarts
    // when modulation resumes after the gap.
    const age=frame<48?frame:frame-48;
    if (mode.startsWith('pan') && age>=delay) {
      const phase=(((delay===0?frame:age)-delay+1)*(odd?17:16))%256;
      const triangle=phase<64?phase:phase<192?128-phase:phase-256;
      offset=(triangle*(odd?31:32))>>6;
    }
    const pan=(frame<24?initialPan:32)*2+offset;
    // Track gains are stored as bytes before velocity and instrument pan.
    const right=((95*pan)>>7)&255, left=((95*(255-pan))>>7)&255;
    const voiceRight=(right*127*128)>>14, voiceLeft=(left*127*127)>>14;
    if (frame<32 || frame>=48) {
      const row=snapshots.get(frame+3);
      assert.ok(row,mode+' missing active slot at update '+frame);
      assert.deepEqual(row.slice(7,9),[voiceRight,voiceLeft],mode+' slot gains at '+frame);
      const expectedTarget=mode.startsWith('pan')?2:mode.startsWith('volume')?1:0;
      assert.equal(row[13],expectedTarget);
      assert.equal(row[16],delay);
      if (mode.startsWith('volume') && frame===3) assert.equal(row[14],32);
    }
    const gain=pcmEnvelopeGains({right:voiceRight,left:voiceLeft},255,13);
    for (const [side,level] of [['A',gain.right],['B',gain.left]]) {
      const expected=frame>=32 && frame<48?0:(127*level)>>8;
      const start=480+frame*224;
      const samples=trace[side].slice(start,start+224);
      assert.equal(samples.length,224);
      assert.ok(samples.every(sample=>sample.value===expected),
        mode+' '+side+' frame '+frame+' expected '+expected+' got '+samples[0].value);
      const index=(frame*2+Number(side==='B'))*224;
      for (const [engine,data] of outputs)
        assert.deepEqual(data.subarray(index,index+224),Buffer.from(samples.map(s=>s.value)),engine+' '+mode+' '+side+' frame '+frame);
      checked+=samples.length;
    }
  }
}
console.log('AE7J: ten stereo controls, pan marker, release and reattack; '+checked+' FIFO bytes matched.');

if (emerald) {
  for (const mode of ['plain-0','speed-depth-0','delay-4','target-0']) {
    const trace=captureTrace(emerald,'01 Match Call Registration.minigsf',1,'emerald-'+mode,24);
    const audible=mode==='plain-0' || mode==='speed-depth-0';
    for (const side of [trace.A,trace.B]) {
      assert.equal(side.length,13472);
      assert.equal(side.some(sample=>sample.value!==0),audible,mode);
    }
  }
  console.log('BPEE: four stereo controls checked.');
}
