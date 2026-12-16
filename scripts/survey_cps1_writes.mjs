// SPDX-License-Identifier: BSD-3-Clause
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {Ym2612VGM} from '../docs/js/ym2612vgm.js';
import {inspectSong} from '../docs/synth-cps1/vgm.js';
import {createOkiSurveyReader} from './cps1_oki_commands.mjs';
import {modulationTotals,observeModulation,modulationReport} from './cps1_fm_modulation.mjs';
import {createVoiceReplay,voiceTotals} from './cps1_oki_replay.mjs';

const files=process.argv.slice(2);
const totals=files[0]==='--oki-replay'?voiceTotals():null;
if(totals) files.shift();
if(!files.length) throw Error('Usage: node scripts/survey_cps1_writes.mjs [--oki-replay] song.vgz ...');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const hashes=[],delays=[],modulation=modulationTotals();
let keys=0, starts=0, sameTime=0, stopped=0, repeated=0, repeatedAfterStop=0;
for(const file of files){
  const input=readFileSync(file);
  const bytes=input[0]===31 && input[1]===139 ? gunzipSync(input) : input;
  const songHash=sha(bytes);
  hashes.push(songHash);
  const observe=observeModulation(modulation,songHash);
  inspectSong(bytes);
  const parser=new Ym2612VGM(bytes), read=createOkiSurveyReader();
  const replay=totals && parser.header.okim6295Clock ? createVoiceReplay(parser.header.okim6295Clock,totals,songHash) : null;
  let sample=0,last,previous;
  while(!parser.ended){
    const offset=parser.position, event=parser.step();
    if(event.type==='wait') sample+=event.samples;
    if(event.type==='ym2151-write'){
      const {register,value}=event;
      observe(register,value,sample);
      if(register===8 && (value & 120)){
        keys++;
        const ch=value & 7;
        if(previous?.register===0x28+ch && last?.register===0x30+ch) delays.push(sample-previous.sample);
      }
      previous=last;
      last={register,sample};
    }
    const cmd=read(event,sample,offset);
    if(!cmd){replay?.(event,sample,null);continue;}
    if(cmd.kind==='start-request'){
      starts++;
      if(cmd.selectSample===sample) sameTime++;
      if(cmd.afterStop) stopped++;
      if(cmd.repeat) repeated++;
      if(cmd.repeatAfterStop) repeatedAfterStop++;
    }
    replay?.(event,sample,cmd);
  }
  replay?.({type:"end"},sample,null);
}
delays.sort((a,b)=>a-b);
const quantile=p=>delays[Math.floor(p*(delays.length-1))]??null;
console.log(JSON.stringify({files:files.length,corpusSha256:sha(hashes.sort().join('\n')),keys,
  adjacentKcKfKey:delays.length,zeroDelay:delays.filter(n=>n===0).length,
  samples:[0,.05,.5,.95,1].map(quantile),starts,sameTime,stopped,repeated,repeatedAfterStop,
  modulation:modulationReport(modulation),...(totals?{replay:totals}:{})},null,2));
