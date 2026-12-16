// SPDX-License-Identifier: BSD-3-Clause
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {Ym2612VGM} from '../docs/js/ym2612vgm.js';
import {inspectSong} from '../docs/synth-cps1/vgm.js';
import {createOkiCommandReader} from './cps1_oki_commands.mjs';

const files=process.argv.slice(2);
if(!files.length) throw Error('Usage: node scripts/survey_cps1_writes.mjs song.vgz ...');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const hashes=[],delays=[];
let keys=0, starts=0, sameTime=0, stopped=0, repeated=0, repeatedAfterStop=0;
for(const file of files){
  const input=readFileSync(file);
  const bytes=input[0]===31 && input[1]===139 ? gunzipSync(input) : input;
  hashes.push(sha(bytes));
  inspectSong(bytes);
  const parser=new Ym2612VGM(bytes), read=createOkiCommandReader();
  let sample=0,last,previous,prevOki;
  while(!parser.ended){
    const offset=parser.position, event=parser.step();
    if(event.type==='wait') sample+=event.samples;
    if(event.type==='ym2151-write'){
      const {register,value}=event;
      if(register===8 && (value & 120)){
        keys++;
        const ch=value & 7;
        if(previous?.register===0x28+ch && last?.register===0x30+ch) delays.push(sample-previous.sample);
      }
      previous=last;
      last={register,sample};
    }
    const cmd=read(event,sample,offset);
    if(!cmd) continue;
    if(cmd.kind==='start-request'){
      starts++;
      if(cmd.selectSample===sample) sameTime++;
      const mask=event.value>>4;
      cmd.startByte=event.value;
      cmd.afterStop=prevOki?.kind==='stop-request' && mask!==0 &&
        prevOki.voices.join()===cmd.voices.join() && cmd.selectSample-prevOki.sample<=16;
      if(cmd.afterStop) stopped++;
      if(prevOki?.kind==='start-request' && prevOki.startByte===cmd.startByte &&
         prevOki.phrase===cmd.phrase && sample-prevOki.sample<=16){
        repeated++;
        if(prevOki.afterStop) repeatedAfterStop++;
      }
    }
    prevOki=cmd;
  }
}
delays.sort((a,b)=>a-b);
const quantile=p=>delays[Math.floor(p*(delays.length-1))]??null;
console.log(JSON.stringify({files:files.length,corpusSha256:sha(hashes.sort().join('\n')),keys,
  adjacentKcKfKey:delays.length,zeroDelay:delays.filter(n=>n===0).length,
  samples:[0,.05,.5,.95,1].map(quantile),starts,sameTime,stopped,repeated,repeatedAfterStop},null,2));
