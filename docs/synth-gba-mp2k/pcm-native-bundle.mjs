// SPDX-License-Identifier: BSD-3-Clause
import {compileSong,initialTrackChanges} from './pcm-song.mjs';
import {encodeNativeScore} from './pcm-native-score.mjs';
import {frameLength,maxPcmVoices,validVoiceLimit} from './instrument.mjs';
import {defaultAdsr} from './pcm-envelope.mjs';
import {squareAdsr,validSquareAdsr} from './pcm-square.mjs';

import {validWave,waveAdsr} from './pcm-wave.mjs';

function psgProgram(voice,invalid) {
  const {type}=voice;
  const adsr=voice.adsr??(type==='wave'?waveAdsr:squareAdsr);
  if (!validSquareAdsr(adsr)) invalid('invalid '+type+' ADSR');
  const entry={type,adsr:{...adsr}};
  if (type==='wave') {
    if (!validWave(voice.points)) invalid('expected 32 Wave points in 0–15');
    return {...entry,points:[...voice.points]};
  }
  if (type==='noise') {
    if (![7,15].includes(voice.width)) invalid('expected 7- or 15-bit Noise');
    return {...entry,width:voice.width};
  }
  if (!Number.isInteger(voice.duty) || voice.duty<0 || voice.duty>3) invalid('invalid square duty');
  entry.duty=voice.duty;
  if (type==='square1') {
    entry.sweep=voice.sweep??0;
    if (!Number.isInteger(entry.sweep) || entry.sweep<0 || entry.sweep>255) invalid('invalid square sweep');
  }
  return entry;
}

// resolveProgram returns the same resolved sample that the Synth sends to noteOn.
function compilePlayer(song,resolveProgram,length,sharedSettings,trackStates) {
  const compiled=compileSong(song,length);
  if (trackStates) {
    const prefix=initialTrackChanges(compiled.events,trackStates).map(change=>({frame:0,...change}));
    compiled.events=prefix.concat(compiled.events);
    if (compiled.loop) compiled.loop.index+=prefix.length;
  }
  const assignments=new Map(),reserved=new Set();
  for (const event of compiled.events) {
    if (event.off || event.control!==undefined) continue;
    const {bank,program}=event,key=bank*128+program;
    if (assignments.has(key)) continue;
    if (assignments.size===128) throw RangeError('Voice Group '+bank+' program '+program+': voice group exceeds 128 programs');
    assignments.set(key,{bank,program,nativeProgram:reserved.has(program)?null:program});
    reserved.add(program);
  }
  const roots=new Map(),sources=new Map(),banks=new Set();
  let free=0;
  for (const source of assignments.values()) {
    if (source.nativeProgram===null) {
      while (reserved.has(free)) free++;
      source.nativeProgram=free;
      reserved.add(free);
    }
    sources.set(source.nativeProgram,source);
    banks.add(source.bank);
    roots.set(source.nativeProgram,resolveProgram(source.bank,source.program));
  }
  // This private compilation belongs to the ZIP. The Synth retains its bank numbers.
  for (const event of compiled.events) {
    if (event.off || event.control!==undefined) continue;
    event.program=assignments.get(event.bank*128+event.program).nativeProgram;
    event.bank=0;
  }
  const {bytes,initialTempo,endFrame,loop}=encodeNativeScore(compiled,0,true);
  const sourceBank=banks.size>1?null:(banks.values().next().value??0);
  const files={'score.bin':bytes},programs=[],leaves=new Map(),pcmFiles=[];
  function describe(voice,invalid,filename) {
    if (['square1','square2','wave','noise'].includes(voice?.type)) {
      return psgProgram(voice,invalid);
    }
    if (!(voice?.samples instanceof Int8Array) || voice.keys) invalid('unsupported instrument');
    const samples=voice.samples;
    const end=voice.loop?(voice.loopEnd??samples.length-1):samples.length-1;
    const loopStart=voice.loop?(voice.loopStart??0):null;
    if (!Number.isInteger(end) || end<1 || end>=samples.length ||
        (loopStart!==null && (!Number.isInteger(loopStart) || loopStart<0 || loopStart>=end)))
      invalid('invalid PCM loop');
    const adsr=voice.adsr??defaultAdsr,rootKey=voice.rootKey??60,rate1024=voice.rate*1024;
    if (!Number.isInteger(rootKey) || rootKey<0 || rootKey>127 || !Number.isInteger(rate1024) ||
        rate1024<=0 || rate1024>0xffffffff || !Object.keys(defaultAdsr).every(key=>
          Number.isInteger(adsr[key]) && adsr[key]>=0 && adsr[key]<=255)) invalid('invalid PCM settings');
    // Include the interpolation neighbour even when a loop ends before the WAV does.
    const raw=new Uint8Array(samples.buffer,samples.byteOffset,end+1);
    let pcm=pcmFiles.find(p=>p.data.length===raw.length &&
      ((p.source===samples) || raw.every((byte,i)=>p.data[i]===byte)));
    if (!pcm) {
      pcm={file:filename,source:samples,data:raw.slice()};
      pcmFiles.push(pcm);
      files[filename]=pcm.data;
    }
    return {type:'pcm',file:pcm.file,length:end,loopStart,rate1024,rootKey,
      playbackRate:voice.playbackRate??'pitched',adsr:{...adsr}};
  }
  const fail=(id,reason)=>{
    const {bank,program}=sources.get(id);
    throw new Error('Voice Group '+bank+' program '+program+': '+reason);
  };
  const panned=new Map();
  for (const [id,voice] of roots) {
    if (voice?.keys) continue;
    const desc=describe(voice,reason=>fail(id,reason),'program-'+id+'.pcm');
    const pan=voice.drumPan??64;
    if (pan!==64) {
      if (desc.type!=='pcm' || !Number.isInteger(pan) || pan<0 || pan>127) fail(id,'invalid standalone PCM pan');
      panned.set(id,{desc,pan});
      continue;
    }
    programs.push({program:id,...desc});
    leaves.set(JSON.stringify(desc),id);
  }
  let next=0;
  function leafProgram(desc,invalid) {
    const signature=JSON.stringify(desc);
    if (!leaves.has(signature)) {
      while (reserved.has(next)) next++;
      if (next>=128) invalid('voice group exceeds 128 programs');
      reserved.add(next);
      programs.push({program:next,...desc});
      leaves.set(signature,next);
    }
    return leaves.get(signature);
  }
  // MP2K applies per-key PCM pan through a kit. Preserve the incoming
  // pitch for every key when representing a panned standalone Synth preset.
  for (const [id,{desc,pan}] of panned) {
    const child=leafProgram(desc,reason=>fail(id,reason));
    programs.push({program:id,type:'drum-kit',map:Array(128).fill(child),
      pitches:Array.from({length:128},(_,key)=>key),pan:Array(128).fill(128|pan)});
  }
  for (const [id,voice] of roots) {
    if (!voice?.keys) continue;
    const kit=voice.type==='drum-kit';
    if (!kit && voice.type!=='key-split') fail(id,'unknown keyboard mapping');
    const map=Array(128).fill(255),pitches=Array(128).fill(0),pan=Array(128).fill(0);
    for (const [key,entry] of Object.entries(voice.keys)) {
      const invalid=reason=>fail(id,'key '+key+': '+reason);
      if (!/^(0|[1-9][0-9]*)$/.test(key) || Number(key)>127) invalid('invalid MIDI key');
      if (!Number.isInteger(entry?.playKey) || entry.playKey<0 || entry.playKey>127 ||
          (!kit && entry.playKey!==Number(key))) invalid('invalid playback key');
      const desc=describe(entry.sample,invalid,'program-'+id+'-key-'+key+'.pcm');
      map[key]=leafProgram(desc,invalid);
      if (kit) {
        pitches[key]=entry.playKey;
        const value=entry.sample.drumPan??64;
        if (!Number.isInteger(value) || value<0 || value>127) invalid('invalid drum pan');
        if (desc.type==='pcm') pan[key]=128|value;
      }
    }
    programs.push({program:id,type:voice.type,map,...(kit?{pitches,pan}:{})});
  }
  const manifest={version:1,score:'score.bin',updateFrames:length,initialTempo,endFrame,programs,...(banks.size>1 && {sourcePrograms:[...assignments.values()]}),...(loop && {loop}),...sharedSettings};
  files['voice-group.json']=new TextEncoder().encode(JSON.stringify(manifest,null,2)+'\n');
  return {files,sourceBank};
}

export function compileNativeBundle(song,resolveProgram,length=frameLength,effect,reverbDepth=0,pcmMaster=15,pcmVoices=maxPcmVoices,trackStates) {
  if (!Number.isInteger(reverbDepth) || reverbDepth<0 || reverbDepth>127) throw RangeError('Expected reverb depth from 0 to 127');
  if (!Number.isInteger(pcmMaster) || pcmMaster<0 || pcmMaster>15) throw RangeError('Expected PCM master from 0 to 15');
  if (!validVoiceLimit(pcmVoices)) throw RangeError('Expected 1–12 PCM voices');
  const sharedSettings={reverbDepth,pcmMaster,pcmVoices};
  if (effect==null) return compilePlayer(song,resolveProgram,length,sharedSettings,trackStates).files;
  const files={},players=[];
  for (const [slot,score] of [song,effect].entries()) {
    const role=slot===0?'bgm':'effect';
    const {files:playerFiles,sourceBank}=compilePlayer(score,resolveProgram,length,undefined,slot===0?trackStates:undefined);
    for (const [name,data] of Object.entries(playerFiles)) files[role+'/'+name]=data;
    players.push({role,slot,group:slot,sourceBank,manifest:role+'/voice-group.json'});
  }
  files['players.json']=new TextEncoder().encode(JSON.stringify({version:1,players,...sharedSettings},null,2)+'\n');
  return files;
}
