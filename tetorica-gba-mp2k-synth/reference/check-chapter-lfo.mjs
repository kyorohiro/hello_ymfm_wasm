// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {compileSong} from '../pcm-song.mjs';
import {Mp2kInstrument} from '../instrument.mjs';
import {resolve} from 'node:path';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {captureTrace} from './trace.mjs';
import {pcmEnvelopeGains} from '../pcm-gain.mjs';

const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
const sonic=process.argv[2]==='--asoj';
const [archive,emerald]=process.argv.slice(sonic?3:2);
const frames=sonic?176:224, master=sonic?15:13;
if (!archive) throw Error('Pass an AE7J GSF ZIP, or --asoj and an ASOJ GSF ZIP');
const track=sonic?'01 Opening.minigsf':'000a Chapter Introduction.minigsf';
const fixture=process.env.MP2K_NATIVE_RENDER, wasmDir=process.env.MP2K_WASM_DIR;
let wasm;
if (wasmDir) {
  const path=resolve(wasmDir,'mp2k_pcm_wasm');
  const {default:load}=await import(pathToFileURL(path+'.js'));
  wasm=await load({wasmBinary:readFileSync(path+'.wasm')});
}
function renderWeb(target,speed,depth,delay,pan,volume) {
  const chip=new Mp2kInstrument();
  chip.setFrameLength(frames);
  chip.pcmMaster=master;
  chip.reverbDepth=0;
  chip.sample={samples:Int8Array.of(127,127,127),rate:13379,playbackRate:'fixed',loop:true,loopStart:0,loopEnd:2,
    adsr:{attack:255,decay:255,sustain:255,release:0}};
  const source=['VOL '+volume,'PAN '+pan,'LFODL '+delay,'LFOS '+speed,'MOD '+depth,'MODT '+target,
    'TIE Cn3, v127','W24','PAN 32','W08','EOT Cn3','W16','TIE Cn3, v127','W48','FINE'];
  const {events}=compileSong({version:1,bpm:150,commandTracks:[source.join('\n')]},frames);
  const blocks=[];
  for (let frame=0;frame<72;frame++) {
    for (const e of events.filter(e=>e.frame===frame)) {
      if (e.control==='pitchLfo') {
        const {speed,depth,target,delay}=e.value;
        chip.setPitchLfo(e.track,speed,depth,target,delay);
      } else if (e.control) chip.setTrackControl(e.track,e.control,e.value);
      else if (e.off) chip.noteOff(e.noteId);
      else chip.noteOn(e.noteId,e.track,e.note,e.priority,e.velocity);
    }
    const a=new Int8Array(frames),b=new Int8Array(frames);
    chip.render(a,b);
    blocks.push(Buffer.from(a),Buffer.from(b));
  }
  return Buffer.concat(blocks);
}
function renderWasm(target,speed,depth,delay,pan,volume) {
  const p=wasm._mp2k_tracks_create(0,frames,48000,2), mem=wasm._malloc(451);
  try {
    wasm.HEAPU8.fill(127,mem,mem+3);
    assert.equal(wasm._mp2k_tracks_pcm_program(p,0,mem,2,0,255,255,255,0),1);
    wasm._mp2k_tracks_set_pcm_master(p,master);
    wasm._mp2k_tracks_player_pcm_gain(p,0,0,volume,pan);
    if (target===2 || target===1) {
      const event=wasm._malloc(12);
      try {
        wasm.HEAPU8.set([0,0,0,0,target===1?21:20,0,speed,depth,delay,0,0,0],event);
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
      if (frame===24) wasm._mp2k_tracks_player_pcm_gain(p,0,0,volume,32);
      if (frame===32) wasm._mp2k_tracks_player_note_off(p,0,0,60);
      wasm._mp2k_tracks_pcm_render(p,frames,mem+3,mem+3+frames);
      blocks.push(Buffer.from(wasm.HEAPU8.subarray(mem+3,mem+3+2*frames)));
    }
    return Buffer.concat(blocks);
  } finally {wasm._mp2k_tracks_destroy(p); wasm._free(mem);}
}
let checked=0;
const cases=sonic?['plain-0','pitch-0','pan-0','volume-0','volume-1','volume-4',
  ...['odd','left','right','maximum','quiet'].map(v=>'volume-4-repeat-'+v)]:[
  'plain-0','pitch-0','volume-0','pan-0','pan-1','pan-4',
  'pan-0-repeat-left','pan-0-repeat-right','pan-0-repeat-odd','pan-4-repeat-odd'
];
for (const mode of cases) {
  const delay=Number(mode.split('-')[1]);
  const stimulus=(sonic?'sonic-':'chapter-')+(mode.includes('-repeat')?mode:mode+'-repeat');
  const trace=captureTrace(archive,track,1,stimulus,36);
  const raw=execFileSync(process.execPath,[capture,archive,track,'75','1',stimulus,'--scan-song'],{encoding:'utf8',stdio:['ignore','pipe','pipe']});
  const snapshots=new Map(raw.trim().split('\n').map(line=>{
    const row=line.split(',').map(Number);
    return [row[0],row];
  }));
  const odd=mode.endsWith('odd');
  const initialPan=mode.endsWith('left')?0:mode.endsWith('right')?127:64;
  const volumeTarget=sonic && mode.startsWith('volume');
  const volume=mode.endsWith('maximum')?127:mode.endsWith('quiet')?1:95;
  const depth=mode.endsWith('maximum')?127:odd?31:32;
  const target=mode.startsWith('pan')?2:volumeTarget?1:0;
  const args=[target,odd?17:16,mode.startsWith('plain') || (!sonic && mode.startsWith('volume'))?0:depth,delay,initialPan,volume];
  const outputs=[['Web',renderWeb(...args)]];
  if (fixture) outputs.push(['Native',execFileSync(fixture,[...args.slice(0,5),frames,master,volume].map(String))]);
  if (wasm) outputs.push(['WASM',renderWasm(...args)]);
  let offset=0;
  for (let frame=0;frame<72;frame++) {
    // Hold the previous pan during the note's delay. The phase restarts
    // when modulation resumes after the gap.
    const age=frame<48?frame:frame-48;
    if (volumeTarget && age===0 && delay) offset=0;
    if ((target===2 || volumeTarget) && age>=delay) {
      const phase=(((delay===0?frame:age)-delay+1)*(odd?17:16))%256;
      const triangle=phase<64?phase:phase<192?128-phase:phase-256;
      offset=(triangle*depth)>>6;
    }
    const pan=(frame<24?initialPan:32)*2+(target===2?offset:0);
    // Track gains are stored as bytes before velocity and instrument pan.
    const gainQ1=(volume*(128+(volumeTarget?offset:0)))>>6;
    const right=((gainQ1*pan)>>8)&255, left=((gainQ1*(255-pan))>>8)&255;
    const voiceRight=(right*127*128)>>14, voiceLeft=(left*127*127)>>14;
    if (frame<32 || frame>=48) {
      const row=snapshots.get(frame+3);
      assert.ok(row,mode+' missing active slot at update '+frame);
      assert.deepEqual(row.slice(7,9),[voiceRight,voiceLeft],mode+' slot gains at '+frame);
      const expectedTarget=mode.startsWith('pan')?2:mode.startsWith('volume')?1:0;
      assert.equal(row[13],expectedTarget);
      if (volumeTarget) {
        assert.equal(row[5],13379);
        assert.equal(row[11],volume);
        assert.equal(row[14],offset);
      }
      assert.equal(row[16],delay);
      if (!sonic && mode.startsWith('volume') && frame===3) assert.equal(row[14],32);
    }
    const gain=pcmEnvelopeGains({right:voiceRight,left:voiceLeft},255,master);
    for (const [side,level] of [['A',gain.right],['B',gain.left]]) {
      const expected=frame>=32 && frame<48?0:(127*level)>>8;
      const start=(sonic?384:480)+frame*frames;
      const samples=trace[side].slice(start,start+frames);
      assert.equal(samples.length,frames);
      assert.ok(samples.every(sample=>sample.value===expected),
        mode+' '+side+' frame '+frame+' expected '+expected+' got '+samples[0].value);
      const index=(frame*2+Number(side==='B'))*frames;
      for (const [engine,data] of outputs)
        assert.deepEqual(data.subarray(index,index+frames),Buffer.from(samples.map(s=>s.value)),engine+' '+mode+' '+side+' frame '+frame);
      checked+=samples.length;
    }
  }
}
console.log((sonic?'ASOJ':'AE7J')+': '+cases.length+' conditions, '+checked+' FIFO bytes matched.');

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
