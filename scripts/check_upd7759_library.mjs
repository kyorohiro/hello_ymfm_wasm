// SPDX-License-Identifier: BSD-3-Clause
// Local user archive audit. Only counters and a diagnostic checksum are printed.
import {readFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {openMusicArchive} from '../docs/vgm_analyzer/archive_import.js';
import {createUpd7759Playback} from '../docs/vgm_analyzer/upd7759_playback.js';
import {Ym2612VGM} from '../docs/js/ym2612vgm.js';
import {selectPlaybackConfiguration} from '../docs/vgm_analyzer/playback_core.js';
import {renderSource} from '../tetorica_src/cli/render.js';

const [, ,root,reference]=process.argv;
if(!root)throw Error('Usage: node scripts/check_upd7759_library.mjs DIRECTORY [reference-executable]');
function inspect(data,index){
  const parser=new Ym2612VGM(data,{logger:null});
  const clock=(parser.header.upd7759Clock&~0x40000000)>>>0;
  const engine=createUpd7759Playback(clock);
  let ticks=0,frames=0,peak=0,writes=0,hash=0;
  const input=[];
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
      for(let i=0;i<count;i++){
        if(left[i]!==right[i])throw Error('Expected mono output');
        peak=Math.max(peak,Math.abs(left[i]));
        hash=(Math.imul(hash,31)+left[i]*256)>>>0;
      }
      frames+=count;
    }
  }
  while(!parser.ended){
    const e=parser.step();
    if(e.type==='wait')ticks+=e.samples;
    if(e.chipIndex!==index||!e.type.startsWith('upd7759-'))continue;
    advance();
    if(e.type==='upd7759-rom-data'){
      engine.upd7759Target.loadSampleMemory(e.data,e.offset,e.memorySize);
      send(255,e.memorySize,e.offset,e.data.length);
      if(reference)input.push(e.data);
    }else{
      engine.upd7759Target.writeRegister(e.register,e.value);
      send(e.register,e.value,0);
      writes++;
    }
  }
  advance();
  let match;
  if(reference){
    const result=spawnSync(reference,[String(clock>>>31)],{input:Buffer.concat(input),timeout:20000});
    assert.equal(result.status,0,result.error?.message??result.stderr.toString());
    match=hash===Number(result.stdout.toString());
    if(!match)process.exitCode=1;
  }
  return {clock,frames,writes,peak,starts:engine.inspection.settings().starts,hash,match};
}
let total=0;
for(const name of (await readdir(root)).filter(n=>/\.zip$/i.test(n)).sort()){
  const files=await openMusicArchive(new File([await readFile(join(root,name))],name),0,/\.vg[zm]$/i);
  for(const file of files){
    try{
      const raw=Buffer.from(await file.arrayBuffer());
      const data=raw[0]===31?gunzipSync(raw):raw;
      const config=selectPlaybackConfiguration(new Ym2612VGM(data));
      const chips=(config.parts??[]).filter(p=>p.kind==='upd7759').map((_,i)=>inspect(data,i));
      const {warnings}=await renderSource(data,{maxSeconds:1});
      console.log(JSON.stringify({name,file:file.name,chips,warnings:warnings.length}));
      total++;
    }catch(e){console.error(name,file.name,e.message);process.exitCode=1;}
  }
}
assert.ok(total,'No tracks checked');
