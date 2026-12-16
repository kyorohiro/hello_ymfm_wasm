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
const rekey=/^rekey[1-8]$/.test(mode)?Number(mode.at(-1))-1:null;
const freeze=/^freeze[1-8]$/.test(mode)?Number(mode.at(-1))-1:null;
const attack=/^attackKF[1-8]$/.test(mode)?Number(mode.at(-1))-1:null;
if(!file || extra.length || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
   start<0 || end<=start || (rekey===null && freeze===null && attack===null && !['pm','am','skipRepeats'].includes(mode) &&
   !(Number.isInteger(reg) && ((reg>=0x30 && reg<=0x37)||(reg>=0x60 && reg<=0x7f)))))
  throw Error('Usage: node scripts/compare_cps1_modulation.mjs song.vgz pm|am|skipRepeats|register|rekey1..rekey8|freeze1..freeze8|attackKF1..attackKF8 startSample endExclusive');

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
  // Counterfactual attack. Preserve the operator mask and all pitch writes.
  const patchValues=[];
  let released=false, kf, attackKF, replaced=false;
  let keyMask=0, restoreAt=null;
  function advance(sample){
    if(restoreAt!==null && sample>=restoreAt){
      const at=restoreAt;
      restoreAt=null;
      advance(at);
      control.write(0,8);control.write(1,keyMask|rekey);
      changedWrites++;
    }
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
    if(register===8 && (value&7)===rekey){
      if(restoreAt!==null) throw Error('Key command interrupts test release');
      keyMask=value&120;
    }
    original.write(0,register);original.write(1,value);
    if(mode==='skipRepeats' && ((register>=0x20 && register<0x28) || register>=0x40)){
      const previous=patchValues[register];
      patchValues[register]=value;
      if(time>=start && previous===value){
        changedWrites++;
        continue;
      }
    }
    if(freeze!==null && time>=start){
      if(register===8 && (value&7)===freeze){
        if(time!==start || (value&120) || released) throw Error('Expected a single release at start');
        released=true;
      }
      if(released && (register===0x28+freeze || register===0x30+freeze)){
        changedWrites++;
        continue;
      }
    }
    if(time>=start && register===reg){changedWrites++;continue;}
    let adjusted=value;
    if(attack!==null){
      if(register===8 && (value&7)===attack) attackKF=value&120?kf:undefined;
      if(register===0x30+attack){
        kf=value;
        if(time===start){
          if(replaced || attackKF===undefined) throw Error('Expected one KF with known attack pitch');
          adjusted=attackKF;
          replaced=true;
        }
      }
    }
    if(time>=start && register>=0x38 && register<=0x3f){
      if(mode==='pm') adjusted&=~0x70;
      if(mode==='am') adjusted&=~3;
    }
    if(adjusted!==value) changedWrites++;
    control.write(0,register);control.write(1,adjusted);
    if(rekey!==null && time===start && register===0x30+rekey && !changedWrites){
      if(!keyMask || end<=start+44) throw Error('Need a held channel and more than 44 samples');
      control.write(0,8);control.write(1,rekey);
      restoreAt=start+44;
      changedWrites++;
    }
  }
  if(time<end) throw Error('Window extends beyond song');
  advance(end);
  if(attack!==null && !replaced) throw Error('Missing KF at start');
  if(freeze!==null && !released) throw Error('Missing release at start');
  if(rekey!==null && changedWrites!==2) throw Error("Start must match a held KF write");
  console.log(JSON.stringify({sha256:createHash('sha256').update(bytes).digest('hex'),
    mode,start,end,rate,changedWrites,frames:rendered-frameAt(start),differentFrames,firstDifference}));
}finally{
  original.dispose();control.dispose();
}
