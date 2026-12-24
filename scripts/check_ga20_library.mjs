// SPDX-License-Identifier: BSD-3-Clause
// Local-only audit. Do not bundle the input archives or rendered audio.
import {readFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {openMusicArchive} from '../docs/vgm_analyzer/archive_import.js';
import {scanGa20Instruments} from '../docs/vgm_analyzer/ga20_monitor.js';
import {renderSource} from '../tetorica_src/cli/render.js';
import {Ym2612VGM} from '../docs/js/ym2612vgm.js';
import {selectPlaybackConfiguration} from '../docs/vgm_analyzer/playback_core.js';

const root=process.argv[2];
if(!root)throw Error('Usage: node scripts/check_ga20_library.mjs DIRECTORY');
for(const name of (await readdir(root)).filter(n=>/\.zip$/i.test(n)).sort()){
  try{
    const files=await openMusicArchive(new File([await readFile(join(root,name))],name),0,/\.vg[zm]$/i);
    for(const file of files){
      try{
        const raw=Buffer.from(await file.arrayBuffer());
        const source=raw[0]===31?gunzipSync(raw):raw;
        const parser=new Ym2612VGM(source);
        const parts=selectPlaybackConfiguration(parser).chips.map(p=>p.id);
        const samples=[];
        for(let i=0;i<parts.filter(id=>id.startsWith('ga20')).length;i++){
          const scan=scanGa20Instruments(source,i);
          while(!scan.step()){}
          samples.push({used:scan.items.length,first:scan.items[0]?.time,volume:scan.items[0]?.volume,missing:scan.items.filter(x=>!x.pcm).length});
        }
        if(process.argv.includes('--isolated')){
          if(!samples.length)continue;
          const first=Math.min(...samples.map(s=>s.first??Infinity));
          if(!Number.isFinite(first))throw Error('No GA20 samples to check');
          const seconds=samples.some(s=>s.volume===0)?12:1;
          const startSeconds=Math.min(600-seconds,first/44100);
          const {bytes}=await renderSource(source,{mute:parts.includes('ym2151')?['ym2151']:[],
            startSeconds,maxSeconds:seconds});
          const byte=bytes.subarray(44).findIndex(Boolean);
          console.log(JSON.stringify({name,file:file.name,first,signal:byte>=0,
            firstOutputSeconds:byte<0?null:startSeconds+Math.floor(byte/4)/44100}));
          if(byte<0)process.exitCode=1;
          continue;
        }
        const {bytes,warnings}=await renderSource(source,{maxSeconds:8});
        let peak=0,clips=0,square=0;
        const pcm=new Int16Array(bytes.buffer,bytes.byteOffset+44,(bytes.length-44)/2);
        for(const x of pcm){
          peak=Math.max(peak,Math.abs(x));square+=x*x;
          if(x>=32767||x<=-32768)clips++;
        }
        console.log(JSON.stringify({name,file:file.name,parts,samples,peak,clips,rms:Math.round(Math.sqrt(square/pcm.length)),warnings:warnings.length}));
      }catch(e){console.log(JSON.stringify({name,file:file.name,error:e.message}));process.exitCode=1;}
    }
  }catch(e){console.log(JSON.stringify({name,error:e.message}));process.exitCode=1;}
}
