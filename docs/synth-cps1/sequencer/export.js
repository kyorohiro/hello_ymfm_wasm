// SPDX-License-Identifier: BSD-3-Clause
import {okiPassTiming5} from './timer5.js';
import {Cps1Score} from './score.js';
import {PlaybackClock} from './audition-clock.js';
import {dispatchTick} from './dispatch.js';
import {playableSamples} from '../sample-view.js';
import {okiStartBytes,OkiReplay5,replaySlots} from './oki-audition.js';

async function fingerprint(bytes) {
  if (!bytes) return null;
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), n=>n.toString(16).padStart(2,'0')).join('');
}

// Replay a separate score. UI step boundaries and audio scheduling jitter
// must not affect the comparison window or the editor's playback position.
export async function exportTrace(bytes, options, sampleBank, voice, attenuation, ticks) {
  if (!Number.isInteger(ticks) || ticks<1 || ticks>4096) throw Error('Choose 1–4096 ticks.');
  okiStartBytes(1,voice,attenuation);
  const {version,base,headerAddress,fmInstrumentTable,okiInstrumentTable} = options;
  const score = Cps1Score.fromBinary(bytes,options);
  const phrases = playableSamples(sampleBank), audible = new Set(), clock = new PlaybackClock(options.okiMode==='driver' && version==='2.00');
  const poll5=options.okiMode==='driver' && version.startsWith('5.') ? new OkiReplay5(sampleBank) : null;
  const slots = replaySlots(options.okiMode,version,sampleBank);
  const writes = [];
  let elapsed = 0, completed = 0, instructions = 0;
  while ((completed<ticks || clock.hasUpdates) && !score.ended) {
    if (!Number.isFinite(elapsed)) throw Error('Tempo stopped before requested tick.');
    const frame = clock.advance(score,{live:true});
    if (frame.fault) throw Error(frame.fault.slot+' '+frame.fault.message);
    instructions += frame.instructions.length;
    if (instructions>100000) throw Error('Too many instructions. Reduce the tick window.');
    const sample = Math.round(elapsed*44.1);
    poll5?.advance(Math.round(elapsed*44.1),writes);
    slots?.seek(sample);
    for (const [item,{writes:fm,commands,request5}] of dispatchTick(frame,audible,version,phrases,voice,attenuation,slots,options.okiMode)) {
      const {slot,pc,mnemonic} = item;
      const origin = {sample,tick:frame.tick,pc,slot,mnemonic};
      for (const {register,value} of fm) writes.push({...origin,chip:'YM2151',register,value});
      if(request5!==undefined)poll5.request(request5,commands,origin,origin.sample,44100,okiPassTiming5(frame,version));
      else for (const value of commands) writes.push({...origin,chip:'MSM6295',register:0,value});
      if (writes.length>50000) throw Error('Too many writes. Reduce the tick window.');
    }
    if(poll5 && Number.isFinite(frame.delay))poll5.advance(Math.round((elapsed+frame.delay)*44.1),writes);
    elapsed += frame.delay;
    if (!frame.subtick && !frame.continuesTick) completed++;
  }
  if (!writes.length) throw Error('No chip writes in this window. Check ticks and instrument banks.');
  const [imageSha256,fmSha256,okiSha256,sampleSha256] = await Promise.all(
    [bytes,fmInstrumentTable,okiInstrumentTable,sampleBank].map(fingerprint));
  const settings = {version,base,headerAddress,voice,attenuation,ticks:completed,...(options.okiMode==='driver' && {okiMode:'driver'}),
    imageSha256,fmSha256,okiSha256,sampleSha256};
  const config = {score:'sequence.bin',...settings};
  if (!okiInstrumentTable) config.okiInstrumentTable = null;
  const trace = {kind:'tetorica-cps1-preview-v1',timebaseHz:44100,timerHz:1000/clock.updateMs,initialTempo:32,
    ...settings,ended:score.ended,writes};
  return {trace,config};
}
