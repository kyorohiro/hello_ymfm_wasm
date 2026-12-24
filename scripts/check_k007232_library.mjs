// SPDX-License-Identifier: BSD-3-Clause
// Local audit only. No music, ROM data or rendered audio is saved.
import {readFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {openMusicArchive} from '../docs/vgm_analyzer/archive_import.js';
import {createK007232Playback} from '../docs/vgm_analyzer/k007232_playback.js';
import {scanK007232Instruments} from '../docs/vgm_analyzer/k007232_monitor.js';
import {Ym2612VGM} from '../docs/js/ym2612vgm.js';
import {selectPlaybackConfiguration} from '../docs/vgm_analyzer/playback_core.js';
import {renderSource} from '../tetorica_src/cli/render.js';

import {pathToFileURL} from 'node:url';
const [, ,root,reference,wasmFile]=process.argv;
const m=wasmFile?await (await import(pathToFileURL(wasmFile))).default():null;
const chip=m?._malloc(m._k007232_size()),l=m?._malloc(16384),r=m?._malloc(16384);
if(!root)throw Error('Usage: node scripts/check_k007232_library.mjs DIRECTORY [reference-executable] [k007232_wasm.js]');
function inspect(data,index){
  const parser=new Ym2612VGM(data,{logger:null});
  const engine=createK007232Playback(parser.header.k007232Clock&0x3fffffff);
  let rom=0;
  if(m)assert.equal(m._k007232_init(chip,parser.header.k007232Clock&0x3fffffff),1);
  let ticks=0,frames=0,peak=0,writes=0,triggers=0;
  const input=[],actual=[];
  function send(...args){
    if(!reference)return;
    const msg=Buffer.alloc(args.length*4);
    args.forEach((n,i)=>msg.writeUInt32LE(n,i*4));
    input.push(msg);
  }
  function advance(){
    const end=Math.floor(ticks*engine.sampleRate()/44100);
    while(frames<end){
      const count=Math.min(4096,end-frames);
      send(254,count,0);
      const {left,right}=engine.processFrames(count);
      m?._k007232_render(chip,l,r,count,0);
      const pcm=reference?Buffer.alloc(count*4):null;
      for(let i=0;i<count;i++){
        if(m&&(left[i]!==m.HEAPF32[l/4+i]||right[i]!==m.HEAPF32[r/4+i]))
          throw Error('WASM output differs at frame '+(frames+i));
        peak=Math.max(peak,Math.abs(left[i]),Math.abs(right[i]));
        if(pcm){
          pcm.writeInt16LE(left[i]*32768,i*4);
          pcm.writeInt16LE(right[i]*32768,i*4+2);
        }
      }
      if(pcm)actual.push(pcm);
      frames+=count;
    }
  }
  while(!parser.ended){
    const e=parser.step();
    if(e.type==='wait')ticks+=e.samples;
    if(e.chipIndex!==index||!e.type.startsWith('k007232-'))continue;
    advance();
    if(e.type==='k007232-rom-data'){
      engine.k007232Target.loadSampleMemory(e.data,e.offset,e.memorySize);
      if(m){
        m._free(rom);
        rom=m._malloc(e.memorySize);
        m.HEAPU8.set(engine.inspection.rom,rom);
        assert.equal(m._k007232_rom(chip,rom,e.memorySize),1);
      }
      send(255,e.memorySize,e.offset,e.data.length);
      if(reference)input.push(e.data);
    }else{
      engine.k007232Target.writeRegister(e.register,e.value);
      send(e.register,e.value,0);
      m?._k007232_write(chip,e.register,e.value);
      writes++;
      if([5,11].includes(e.register===31?e.value:e.register))triggers++;
    }
  }
  advance();
  m?._free(rom);
  if(reference){
    const result=spawnSync(reference,[],{input:Buffer.concat(input),maxBuffer:frames*4+65536});
    assert.equal(result.status,0,result.error?.message);
    assert.ok(Buffer.concat(actual).equals(result.stdout),'stereo output differs');
  }
  const scan=scanK007232Instruments(data,index);
  while(!scan.step()){}
  return {frames,writes,triggers,peak,samples:scan.items.length,missing:scan.items.filter(v=>!v.pcm).length};
}
let total=0;
for(const name of (await readdir(root)).filter(n=>/\.zip$/i.test(n)).sort()){
  const files=await openMusicArchive(new File([await readFile(join(root,name))],name),0,/\.vg[zm]$/i);
  for(const file of files){
    try{
      const raw=Buffer.from(await file.arrayBuffer());
      const data=raw[0]===31?gunzipSync(raw):raw;
      const config=selectPlaybackConfiguration(new Ym2612VGM(data));
      const chips=(config.parts??[]).filter(p=>p.kind==='k007232').map((_,i)=>inspect(data,i));
      const {warnings}=await renderSource(data,{maxSeconds:1});
      console.log(JSON.stringify({name,file:file.name,chips,warnings:warnings.length}));
      total++;
    }catch(e){console.error(name,file.name,e.message);process.exitCode=1;}
  }
}
assert.ok(total,'No tracks checked');
