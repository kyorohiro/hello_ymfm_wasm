// SPDX-License-Identifier: BSD-3-Clause
// Read local archives only. Keep all music, register streams and PCM in memory.
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {gunzipSync} from 'node:zlib';
import {openMusicArchive} from '../docs/vgm_analyzer/archive_import.js';
import {createMikeyCursor} from '../docs/vgm_analyzer/mikey_monitor.js';
import {createMikeyPlayback} from '../docs/vgm_analyzer/mikey_playback.js';
import {renderSource} from '../tetorica_src/cli/render.js';
import {Ym2612VGM} from '../docs/js/ym2612vgm.js';
import {selectPlaybackConfiguration} from '../docs/vgm_analyzer/playback_core.js';

const root=process.argv[2];
if(!root)throw Error('Usage: node scripts/check_mikey_library.mjs DIRECTORY [mikey_wasm.js]');
const wasm=process.argv[3]?await (await import(pathToFileURL(resolve(process.argv[3])))).default():null;
const handle=wasm?wasm._malloc(wasm._mikey_size()):0;
const capacity=4096;
const left=wasm?wasm._malloc(capacity*4):0;
const right=wasm?wasm._malloc(capacity*4):0;
function compare(chip,frames){
  while(frames>0){
    const n=Math.min(frames,capacity);
    const pcm=chip.processFrames(n);
    wasm._mikey_render(handle,left,right,n,0);
    for(let i=0;i<n;i++){
      if(pcm.left[i]!==wasm.HEAPF32[left/4+i]||pcm.right[i]!==wasm.HEAPF32[right/4+i])
        throw Error('Mikey JS / WASM output mismatch');
    }
    frames-=n;
  }
}
async function inspect(file){
  const raw=Buffer.from(await file.arrayBuffer());
  const source=raw[0]===31?gunzipSync(raw):raw;
  const parser=new Ym2612VGM(source);
  assert.deepEqual(selectPlaybackConfiguration(parser).parts.map(part=>part.kind),['mikey']);
  const chip=createMikeyPlayback(parser.header.mikeyClock);
  if(wasm)assert.equal(wasm._mikey_init(handle,parser.header.mikeyClock),1);
  let ticks=0,frame=0,writes=0;
  while(!parser.ended){
    const event=parser.step();
    if(event.type==='wait'){
      ticks+=event.samples;
      const end=Math.floor(ticks*chip.sampleRate()/44100);
      const compared=wasm?Math.max(0,Math.min(end,chip.sampleRate())-frame):0;
      if(compared)compare(chip,compared);
      chip.inspection.advance(end-frame-compared);
      frame=end;
    }else if(event.type==='mikey-write'){
      chip.mikeyTarget.writeRegister(event.register,event.value);
      if(wasm&&frame<chip.sampleRate())wasm._mikey_write(handle,event.register,event.value);
      writes++;
    }
  }
  assert.ok(writes>0);
  assert.equal(ticks,parser.header.totalSamples);
  const cursor=createMikeyCursor(source);
  function state(time){
    while(!cursor.seek(time)){}
    return [0,1,2,3].map(cursor.settings);
  }
  const early=state(Math.min(44100,Math.floor(ticks/2)));
  assert.deepEqual(state(ticks),[0,1,2,3].map(chip.inspection.settings));
  assert.deepEqual(state(Math.min(44100,Math.floor(ticks/2))),early);
  const {bytes,warnings}=await renderSource(source,{maxSeconds:8});
  const pcm=new Int16Array(bytes.buffer,bytes.byteOffset+44,(bytes.length-44)/2);
  let peak=0,clips=0;
  for(const sample of pcm){
    peak=Math.max(peak,Math.abs(sample));
    if(sample===32767||sample===-32768)clips++;
  }
  assert.ok(peak>0,'silent first eight seconds');
  return {ticks,writes,peak,clips,warnings:warnings.length};
}
let count=0;
for(const name of (await readdir(root)).filter(n=>/\.zip$/i.test(n)).sort()){
  const files=await openMusicArchive(new File([await readFile(join(root,name))],name),0,/\.vg[zm]$/i);
  for(const file of files){
    try{
      console.log(JSON.stringify({name,file:file.name,...await inspect(file)}));
      count++;
    }catch(error){
      console.error(name,file.name,error);
      process.exitCode=1;
    }
  }
}
assert.ok(count,'No Mikey tracks checked');
if(wasm)for(const p of [handle,left,right])wasm._free(p);
