// SPDX-License-Identifier: BSD-3-Clause
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import factory from '../docs/generated/ym2151_wasm.js';
import {Ym2151} from '../docs/js/ym2151.js';
import {Ym2612VGM} from '../docs/js/ym2612vgm.js';
import {inspectSong} from '../docs/synth-cps1/vgm.js';

const [file,mode,from,until,...extra]=process.argv.slice(2);
const start=Number(from), end=Number(until), reg=Number(mode);
if(!file || extra.length || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
   start<0 || end<=start || (!['pm','am'].includes(mode) &&
   !(Number.isInteger(reg) && ((reg>=0x30 && reg<=0x37)||(reg>=0x60 && reg<=0x7f)))))
  throw Error('Usage: node scripts/compare_cps1_modulation.mjs song.vgz pm|am|register startSample endExclusive');

const input=readFileSync(file);
const bytes=input[0]===31 && input[1]===139?gunzipSync(input):input;
inspectSong(bytes);
const parser=new Ym2612VGM(bytes);
if(!parser.header.ym2151Clock) throw Error('Missing YM2151 clock');
const module=await factory({wasmBinary:readFileSync(new URL('../docs/generated/ym2151_wasm.wasm',import.meta.url))});
const create=()=>Ym2151.create({moduleFactory:async()=>module});
const original=await create(), control=await create();
try{
  const rate=original.sampleRate(parser.header.ym2151Clock);
  const frameAt=t=>Math.round(t*rate/44100);
  let time=0, rendered=0, changedWrites=0, differentFrames=0, firstDifference=null;
  function advance(sample){
    const target=frameAt(sample);
    while(rendered<target){
      const frames=Math.min(target-rendered,8192);
      const a=original.generateStereo(frames), b=control.generateStereo(frames);
      for(let i=0;i<frames;i++){
        if(a.left[i]!==b.left[i] || a.right[i]!==b.right[i]){
          if(rendered+i<frameAt(start)) throw Error('Render differs before comparison window');
          firstDifference??=rendered+i;
          differentFrames++;
        }
      }
      rendered+=frames;
    }
  }
  while(!parser.ended && time<end){
    const event=parser.step();
    if(event.type==='wait') time+=event.samples;
    if(event.type!=='ym2151-write') continue;
    advance(time);
    const {register,value}=event;
    original.write(0,register);original.write(1,value);
    if(time>=start && register===reg){changedWrites++;continue;}
    let adjusted=value;
    if(time>=start && register>=0x38 && register<=0x3f){
      if(mode==='pm') adjusted&=~0x70;
      if(mode==='am') adjusted&=~3;
    }
    if(adjusted!==value) changedWrites++;
    control.write(0,register);control.write(1,adjusted);
  }
  if(time<end) throw Error('Window extends beyond song');
  advance(end);
  console.log(JSON.stringify({sha256:createHash('sha256').update(bytes).digest('hex'),
    mode,start,end,rate,changedWrites,frames:rendered-frameAt(start),differentFrames,firstDifference}));
}finally{
  original.dispose();control.dispose();
}
