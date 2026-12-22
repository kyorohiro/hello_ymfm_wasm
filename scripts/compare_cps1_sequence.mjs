// SPDX-License-Identifier: BSD-3-Clause
import {okiPassTiming5} from '../docs/synth-cps1/sequencer/timer5.js';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {assembleSong} from '../docs/synth-cps1/sequencer/assembler.js';
import {Cps1Score} from '../docs/synth-cps1/sequencer/score.js';
import {PlaybackClock} from '../docs/synth-cps1/sequencer/audition-clock.js';
import {dispatchTick,duetTable} from '../docs/synth-cps1/sequencer/dispatch.js';
import {demoFmBank,demoLfoBank} from '../docs/synth-cps1/sequencer/fm-audition.js';
import {createOkiAuditionRom,okiStartBytes,OkiReplay5,replaySlots} from '../docs/synth-cps1/sequencer/oki-audition.js';
import {playableSamples} from '../docs/synth-cps1/sample-view.js';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');

function exampleBank(version, fingerprint) {
  if (version!=='4.25' && fingerprint===null) return undefined;
  if (fingerprint) {
    for (const mode of ['vibrato','tremolo']) {
      const bank=demoLfoBank(version,mode);
      if (hash(bank)===fingerprint) return bank;
    }
  }
  return demoFmBank(version);
}

export function scoreWrites(input,{version='4.25',base=0x4000,headerAddress=base,fmSha256,
  fmInstrumentTable=exampleBank(version,fmSha256),
  okiInstrumentTable=duetTable,sampleBank=createOkiAuditionRom(),voice=1,attenuation=1,okiMode,ticks,onTick}={}) {
  if (!Number.isSafeInteger(ticks) || ticks<1 || ticks>100000) throw Error('Expected ticks 1–100000');
  okiStartBytes(1,voice,attenuation);
  const options={version,base,headerAddress};
  options.fmInstrumentTable=fmInstrumentTable;
  if(version==='4.25'){
    options.okiInstrumentTable=okiInstrumentTable??undefined;
  }
  const bytes=typeof input==='string'?assembleSong(input,options):input;
  const score=Cps1Score.fromBinary(bytes,options), clock=new PlaybackClock(okiMode==='driver' && version==='2.00');
  const audible=new Set(), phrases=playableSamples(sampleBank), writes=[];
  const poll5=okiMode==='driver' && version.startsWith('5.') ? new OkiReplay5(sampleBank) : null;
  const slots=replaySlots(okiMode,version,sampleBank);
  let ms=0, boundary=0;
  for(let count=0;(count<ticks || clock.hasUpdates) && !score.ended;){
    const frame=clock.advance(score,{live:true});
    const tick=frame.tick;
    if(!frame.subtick) count++;
    if(frame.fault) throw Error(frame.fault.slot+' '+frame.fault.message);
    poll5?.advance(Math.round(ms*44.1),writes);
    slots?.seek(Math.round(ms*44.1));
    for(const [item,{writes:fm,commands,request5}] of dispatchTick(frame,audible,version,phrases,voice,attenuation,slots,okiMode)){
      const origin={sample:Math.round(ms*44.1),tick,pc:item.pc,slot:item.slot,mnemonic:item.mnemonic};
      for(const w of fm) writes.push({...origin,chip:'YM2151',...w});
      if(request5!==undefined)poll5.request(request5,commands,origin,origin.sample,44100,okiPassTiming5(frame,version));
      else for(const value of commands) writes.push({...origin,chip:'MSM6295',register:0,value});
      if(writes.length>1000000) throw Error('Reduce the tick window');
    }
    const delay=frame.delay;
    // RAM snapshots compare all writes since the preceding tick boundary.
    if(onTick && !frame.subtick) {
      onTick(score.getState(),clock.tempo,ms,writes.slice(boundary),clock.updateMs);
      boundary=writes.length;
    }
    if(poll5 && Number.isFinite(frame.delay))poll5.advance(Math.round((ms+frame.delay)*44.1),writes);
    ms+=delay;
    if(!Number.isFinite(ms) && tick+1<ticks && !score.ended) throw Error('Tempo stopped before requested tick');
  }
  return {writes,imageSha256:hash(bytes),fmSha256:options.fmInstrumentTable?hash(fmInstrumentTable):null,
    okiSha256:options.okiInstrumentTable?hash(okiInstrumentTable):null,sampleSha256:hash(sampleBank)};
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

// A boundary is an independently identified post-tick store, not an IRQ.
// A field can span two bytes. Addresses are listed least significant first.
export function compareRam(bus,input,{ramMap,...options}){
  const {boundary,tempo}=ramMap;
  const valid=a=>Number.isInteger(a)&&a>=0xd000&&a<=0xd7ff;
  const multi=ramMap.tracks!==undefined;
  const maps=multi?ramMap.tracks:[ramMap];
  if(!Array.isArray(maps)||!maps.length) throw Error('Missing RAM track maps');
  const fields={tempo}, markers=new Map(), slots=new Set();
  const prefix=slot=>multi?slot+'.':'';
  const optional=['pc','noteFlags','bendRaw','portamentoRate','volume','pan','masterVolume'];
  for(const map of maps){
    const {slot,marker,wait,gate,loops={}}=map;
    if(slots.has(slot)) throw Error('Duplicate RAM track '+slot);
    slots.add(slot);
    if(multi){
      if(!valid(marker)||marker===boundary||markers.has(marker)) throw Error('Invalid track marker');
      markers.set(marker,slot);
    }
    const key=prefix(slot);
    fields[key+'wait']=wait;
    fields[key+'gate']=gate;
    for(const name of optional) if(map[name]!==undefined) fields[key+name]=map[name];
    for(const [n,bytes] of Object.entries(loops)){
      if(!/^[0-3]$/.test(n)) throw Error('Invalid loop slot '+n);
      fields[key+'loop'+n]=bytes;
    }
  }
  if(!Array.isArray(bus)||!valid(boundary)||Object.values(fields).some(
      list=>!Array.isArray(list)||list.length<1||list.length>2||!list.every(valid)))
    throw Error('Expected a work RAM boundary and byte addresses for wait, gate and tempo');
  const addresses=Object.values(fields).flat();
  if(new Set(addresses).size!==addresses.length) throw Error('Overlapping RAM fields');
  const selectedChannel=value=>slots.has('FM'+((value&7)+1));
  const compareFm=ramMap.compareKeys||ramMap.comparePitch||ramMap.compareLevels;
  if(compareFm && !Array.from(slots).some(slot=>/^FM[1-8]$/.test(slot)))
    throw Error('FM register comparison requires an FM slot');
  // Compare one ordered stream so an attack before KC/KF cannot pass.
  const stream=ramMap.compareLevels?'levelWrites':ramMap.comparePitch?'pitchWrites':'keys';
  function collect(out,{register,value}){
    if(register===8 && ramMap.compareKeys && selectedChannel(value)){
      out.push(stream==='keys'?value:'8='+value);
    }else if(selectedChannel(register)){
      const pitch=register>=0x28 && register<=0x37;
      const level=(register>=0x20 && register<=0x27)||(register>=0x60 && register<=0x7f);
      if((ramMap.comparePitch && pitch)||(ramMap.compareLevels && level))
        out.push(register+'='+value);
    }
  }
  const memory=new Map(), ended=new Set();
  let vector=-1, initialVector, i=0, matchedTicks=0, firstMismatch=null;
  const {imageSha256}=scoreWrites(input,{...options,onTick:({tick,tracks},tempo,ms,writes,updateMs)=>{
    if(firstMismatch) return;
    const expected={tempo}, order=[], actualWrites=[];
    if(compareFm){
      const selected=[];
      for(const w of writes) if(w.chip==='YM2151') collect(selected,w);
      expected[stream]=selected.join(',');
    }
    // getState preserves the sequencer's slot order, independent of config order.
    const active=Object.keys(tracks).filter(slot=>slots.has(slot)&&!ended.has(slot));
    for(const map of maps){
      const {slot,loops={}}=map;
      if(!Object.hasOwn(tracks,slot)) throw Error('Missing track '+slot);
      const track=tracks[slot], key=prefix(slot);
      expected[key+'wait']=track.wait;
      expected[key+'gate']=track.gate;
      for(const name of optional) if(map[name]!==undefined){
        if(track[name]===null) throw Error('Set '+name+' before comparing '+slot);
        expected[key+name]=track[name];
      }
      for(const n of Object.keys(loops))
        expected[key+'loop'+n]=track.loops[n]?.counter??track.loops[n]?.remaining??0;
      if(track.ended) ended.add(slot);
    }
    while(i<bus.length){
      const event=bus[i++];
      if(event.port==='vectorRead') vector++;
      if(compareFm && event.port==='ymData' && event.access==='W'){
        if(!Number.isInteger(event.register)) throw Error('Re-import trace to resolve YM registers');
        collect(actualWrites,event);
      }
      if(event.port!=='workRam'||event.access!=='W') continue;
      if(!valid(event.address)||!Number.isInteger(event.value)||event.value<0||event.value>255)
        throw Error('Invalid work RAM write');
      memory.set(event.address,event.value);
      if(markers.has(event.address)) order.push(markers.get(event.address));
      if(event.address!==boundary) continue;
      const observed={};
      if(compareFm) observed[stream]=actualWrites.join(',');
      for(const [name,list] of Object.entries(fields)){
        observed[name]=list.every(a=>memory.has(a))
          ? list.reduce((n,a,k)=>n+(memory.get(a)<<(8*k)),0) : null;
      }
      if(multi){
        expected.order=active.join(',');
        observed.order=order.join(',');
      }
      if(ramMap.compareVectors){
        initialVector??=vector;
        expected.vectorOffset=Math.round(ms/updateMs);
        observed.vectorOffset=initialVector<0?null:vector-initialVector;
      }
      if(Object.keys(expected).some(k=>expected[k]!==observed[k]))
        firstMismatch={tick,busEvent:event.id,vectorEvent:event.vectorEvent,expected,observed};
      else matchedTicks++;
      return;
    }
    firstMismatch={tick,expected,observed:null};
  }});
  return {imageSha256,ramMap,matchedTicks,firstMismatch};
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
    if(config[name]!=null) tables[name]=read(config[name]);
  const input=source??read(score);
  if(config.ramMap){
    const report=compareRam(reference.bus,input,{...config,...tables});
    console.log(JSON.stringify({referenceSha256:hash(readFileSync(tracePath)),...report},null,2));
    if(report.firstMismatch) process.exitCode=1;
  }else{
    const {writes,...hashes}=scoreWrites(input,{...config,...tables});
    for(const [name,value] of Object.entries(hashes))
      if(config[name]!==undefined && config[name]!==value)
        throw Error(name+' mismatch. Check the score and local table or bank paths in the config.');
    const report=compareWrites(reference.writes,writes.slice(skipWrites),tolerance);
    console.log(JSON.stringify({referenceSha256:hash(readFileSync(tracePath)),...hashes,skipWrites,...report},null,2));
    if(report.firstWriteMismatch||report.firstTimingMismatch) process.exitCode=1;
  }
}
