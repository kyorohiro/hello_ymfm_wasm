// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {captureHes} from '../vgm_analyzer/hes/capture.js';
import {prepareHuc6280SongSource} from './song_source.js';

import {counter} from './hes_test_fixture.mjs';
import {Ym2612VGM} from '../js/ym2612vgm.js';

const clock=7159090;
function checkTrace(buffer,seconds,reload) {
  const bytes=new Uint8Array(buffer);
  const period=reload===null?Math.round(clock/59.826):(reload+1)*1024;
  // Current CPU model timestamps STA at instruction entry. Seven LDA/STA
  // pairs and LDA precede timer enable. IRQ entry + INC A cost 7 + 2.
  const offset=(reload===null?0:7*7+2)+9;
  let time=0,index=0;
  for(let p=256;p<bytes.length-1;p+=3) {
    if(bytes[p]===0x61){time+=bytes[p+1]+256*bytes[p+2];continue;}
    assert.equal(bytes[p],0xb9);
    if(bytes[p+1]!==6) continue;
    const expected=index?Math.floor((period*index+offset)*44100/clock):0;
    assert.equal(time,expected,'DDA write '+index);
    assert.equal(bytes[p+2],index&255);
    index++;
  }
  assert.equal(bytes.at(-1),0x66);
  assert.equal(index,Math.ceil((seconds*clock-offset)/period));
  assert.equal(time,seconds*44100);
}
for(const reload of [0,1,127,null])test('HES DAC timing and counter wrap, reload '+(reload??'VBlank'),async()=>{
  const {buffer}=captureHes(counter(reload),{seconds:5});
  checkTrace(buffer,5,reload);
  assert.equal((await prepareHuc6280SongSource(buffer,{yieldTask:async()=>{}})).totalSamples,5*44100);
});

test('300 seconds of timer DDA fit at reload 1, but reload 0 exceeds the Synth command budget',async()=>{
  const {captureSong}=await import('./hes_import.js');
  const capture=(bytes,track,seconds,fade,signal,maxCommands)=>captureHes(bytes,{track,seconds,maxCommands});
  const load=reload=>captureSong(new File([counter(reload)],'counter.hes'),0,300,new AbortController().signal,capture);
  const {buffer}=await load(1);
  checkTrace(buffer,300,1);
  const result=await prepareHuc6280SongSource(buffer,{yieldTask:async()=>{}});
  assert.equal(result.totalSamples,13230000);
  await assert.rejects(load(0),/4000000 command limit.*fewer seconds/);
});

test('HES command budget includes waits and End, Analyzer retains its separate byte limit',()=>{
  const input=counter(0);
  const {buffer}=captureHes(input,{seconds:1});
  const commands=(buffer.byteLength-257)/3+1;
  assert.equal(captureHes(input,{seconds:1,maxCommands:commands}).buffer.byteLength,buffer.byteLength);
  assert.throws(()=>captureHes(input,{seconds:1,maxCommands:commands-1}),/command limit/);
  assert.throws(()=>captureHes(input,{seconds:410}),/16 MiB/);
});

test('reference player delivers all DAC values in order despite alternating waits',()=>{
  const {buffer}=captureHes(counter(0),{seconds:1});
  const parser=new Ym2612VGM(new Uint8Array(buffer),{logger:null});
  let time=0,selected,control,count=0;
  const gaps=new Set();
  let previous=0;
  const targets={huc6280:{writeRegister(reg,value){
    if(reg===0) selected=value;
    if(reg===4) control=value;
    if(reg!==6) return;
    assert.equal(selected,2);
    assert.equal(control,223);
    assert.equal(value,count&255);
    if(count) gaps.add(time-previous);
    previous=time;
    count++;
  }}};
  for(;;){
    const event=parser.playStep(targets);
    if(event.type==='end') break;
    if(event.type==='wait') time+=event.samples;
  }
  assert.equal(time,44100);
  assert.equal(count,6992);
  assert.deepEqual(gaps,new Set([6,7]));
});

test('explicit VDC CR writes gate VBlank via mapped I/O and ST0/ST1',()=>{
  for(const enabled of [false,true]){
    const cr=enabled?8:0;
    for(const setup of [
      [0xa9,5,0x8d,0,0,0xa9,cr,0x8d,2,0],
      [0x03,5,0x13,cr,0x23,cr^8] // ST2 high byte must not affect enable
    ]){
      const image=counter(null);
      image.set([...setup,0xa9,0,0x60],32+40);
      // Write the status twice per IRQ. Only the first read returns VBlank.
      image.set([0xad,0,0,0x8d,6,8,0xad,0,0,0x8d,6,8,0x40],32+64);
      const {buffer}=captureHes(image,{seconds:0.05});
      const parser=new Ym2612VGM(new Uint8Array(buffer),{logger:null});
      const dac=[];
      const targets={huc6280:{writeRegister(reg,value){if(reg===6)dac.push(value);}}};
      while(parser.playStep(targets).type!=='end'){}
      assert.deepEqual(dac,enabled?[0,32,0,32,0]:[0]);
    }
  }
});

test('a driver without VDC setup still receives periodic IRQs without reading status',()=>{
  const image=counter(null);
  image.set([0xa9,0,0x60],32+40);
  image[32+68]=0x40; // RTI without a status read
  const {sourceHeader}=captureHes(image,{seconds:1});
  assert.equal(sourceHeader.psgWrites,5+59);
});

test('HES PCM holds the last five-bit DAC value for every recorded frame until capture end',async()=>{
  const {extractVgmInstruments}=await import('./vgm_import.js');
  const {decodeDdaData}=await import('./dda_pcm.js');
  const {buffer}=captureHes(counter(0),{seconds:1});
  const raw=new Uint8Array(buffer).slice();
  const {voices}=await extractVgmInstruments(buffer,{hesCapture:true});
  assert.equal(voices.length,1);
  const [voice]=voices;
  assert.equal(voice.origin,'hes');
  assert.equal(voice.channel,3);
  const {dda}=voice.preset;
  assert.deepEqual([dda.sampleRate,dda.rootNote,dda.loop],[44100,60,false]);
  const expected=new Uint8Array(44100);
  for(let n=1;n<=6991;n++){
    const frame=i=>Math.floor((1024*i+60)*44100/clock);
    expected.fill(n&31,frame(n),frame(n+1));
  }
  assert.deepEqual(decodeDdaData(dda.data),expected);
  assert.deepEqual(new Uint8Array(buffer),raw);
  assert.equal((await extractVgmInstruments(buffer,{allowEmpty:true})).voices.length,0);
});

test('HES level and pan boundaries preserve the complete counter timeline',async()=>{
  const {mixCounter}=await import('./hes_test_fixture.mjs');
  const {extractVgmInstruments}=await import('./vgm_import.js');
  const {decodeDdaData}=await import('./dda_pcm.js');
  const extract=image=>extractVgmInstruments(captureHes(image,{seconds:1}).buffer,{hesCapture:true});
  const {voices}=await extract(mixCounter());
  assert.deepEqual(voices.map(({firstTime,preset:p})=>[firstTime,p.volume,p.pan.left,p.pan.right]),[
    [0,31,15,15],[14533,24,15,15],[29067,24,15,8]
  ]);
  const joined=new Uint8Array(44100);
  let cursor=0;
  for(const voice of voices){
    assert.equal(voice.firstTime,cursor);
    const samples=decodeDdaData(voice.preset.dda.data);
    joined.set(samples,cursor);
    cursor+=samples.length;
  }
  assert.equal(cursor,44100);
  const original=await extract(counter(0));
  assert.deepEqual(joined,decodeDdaData(original.voices[0].preset.dda.data));
});
