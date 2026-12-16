// SPDX-License-Identifier: BSD-3-Clause
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {assembleSong} from '../docs/synth-cps1/sequencer/assembler.js';
import {Cps1Score} from '../docs/synth-cps1/sequencer/score.js';
import {AuditionClock} from '../docs/synth-cps1/sequencer/audition-clock.js';
import {dispatch,duetTable,eventsForTick} from '../docs/synth-cps1/sequencer/dispatch.js';
import {demoFm425} from '../docs/synth-cps1/sequencer/fm-audition.js';
import {createOkiAuditionRom,okiStartBytes} from '../docs/synth-cps1/sequencer/oki-audition.js';
import {playableSamples} from '../docs/synth-cps1/sample-view.js';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');

export function scoreWrites(input,{base=0x4000,headerAddress=base,fmInstrumentTable=demoFm425,
  okiInstrumentTable=duetTable,sampleBank=createOkiAuditionRom(),voice=1,attenuation=1,ticks}={}) {
  if (!Number.isSafeInteger(ticks) || ticks<1 || ticks>100000) throw Error('Expected ticks 1–100000');
  okiStartBytes(1,voice,attenuation);
  const options={version:'4.25',base,headerAddress,fmInstrumentTable,okiInstrumentTable};
  const bytes=typeof input==='string'?assembleSong(input,options):input;
  const score=Cps1Score.fromBinary(bytes,options), clock=new AuditionClock();
  const audible=new Set(), phrases=playableSamples(sampleBank), writes=[];
  let ms=0;
  for(let tick=0;tick<ticks && !score.ended;tick++){
    const frame=score.stepTick();
    if(frame.fault) throw Error(frame.fault.slot+' '+frame.fault.message);
    for(const item of eventsForTick(frame)){
      const {writes:fm,commands}=dispatch(item,audible,'4.25',phrases,voice,attenuation);
      const origin={sample:Math.round(ms*44.1),tick,pc:item.pc,slot:item.slot,mnemonic:item.mnemonic};
      for(const w of fm) writes.push({...origin,chip:'YM2151',...w});
      for(const value of commands) writes.push({...origin,chip:'MSM6295',register:0,value});
      if(writes.length>1000000) throw Error('Reduce the tick window');
    }
    ms+=clock.frameDelay(frame);
    if(!Number.isFinite(ms) && tick+1<ticks && !score.ended) throw Error('Tempo stopped before requested tick');
  }
  return {writes,imageSha256:hash(bytes),fmSha256:hash(fmInstrumentTable),
    okiSha256:hash(okiInstrumentTable),sampleSha256:hash(sampleBank)};
}

// Compare in bus order. Never sort simultaneous events or search for a better alignment.
export function compareWrites(reference,actual,tolerance=0) {
  if(!Number.isSafeInteger(tolerance)||tolerance<0) throw Error('Invalid sample tolerance');
  for(const list of [reference,actual]){
    if(!Array.isArray(list)||!list.length) throw Error('Empty comparison window');
    let previous=0;
    for(const {sample,chip,register,value} of list){
      if(!Number.isSafeInteger(sample)||sample<previous||!['YM2151','MSM6295'].includes(chip)||
         ![register,value].every(v=>Number.isInteger(v)&&v>=0&&v<=255)) throw Error('Invalid ordered chip trace');
      previous=sample;
    }
  }
  let firstWriteMismatch=null,firstTimingMismatch=null,maxDelta=0;
  for(let i=0;i<Math.max(reference.length,actual.length);i++){
    const a=reference[i], b=actual[i];
    if(!a||!b||a.chip!==b.chip||a.register!==b.register||a.value!==b.value){
      firstWriteMismatch={index:i,expected:a??null,actual:b??null};
      break;
    }
    const delta=(b.sample-actual[0].sample)-(a.sample-reference[0].sample);
    maxDelta=Math.max(maxDelta,Math.abs(delta));
    if(Math.abs(delta)>tolerance && !firstTimingMismatch) firstTimingMismatch={index:i,delta,expected:a,actual:b};
  }
  return {referenceCount:reference.length,actualCount:actual.length,tolerance,
    matchedPrefix:firstWriteMismatch?.index??reference.length,maxPrefixDeltaSamples:maxDelta,
    firstWriteMismatch,firstTimingMismatch};
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const [tracePath,configPath]=process.argv.slice(2);
  if(!configPath) throw Error('Usage: node scripts/compare_cps1_sequence.mjs trace.json config.json');
  const reference=JSON.parse(readFileSync(tracePath));
  if(reference.timebaseHz!==44100) throw Error('Expected 44100 Hz reference');
  const config=JSON.parse(readFileSync(configPath));
  const read=path=>new Uint8Array(readFileSync(resolve(dirname(configPath),path)));
  const {score,source,skipWrites=0,tolerance=0}=config;
  if((score===undefined)===(source===undefined)) throw Error('Provide either score path or inline source');
  if(!Number.isSafeInteger(skipWrites)||skipWrites<0) throw Error('Invalid skipWrites');
  const tables={};
  for(const name of ['fmInstrumentTable','okiInstrumentTable','sampleBank'])
    if(config[name]!==undefined) tables[name]=read(config[name]);
  const {writes,...hashes}=scoreWrites(source??read(score),{...config,...tables});
  const report=compareWrites(reference.writes,writes.slice(skipWrites),tolerance);
  console.log(JSON.stringify({referenceSha256:hash(readFileSync(tracePath)),...hashes,skipWrites,...report},null,2));
  if(report.firstWriteMismatch||report.firstTimingMismatch) process.exitCode=1;
}
