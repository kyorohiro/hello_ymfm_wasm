// SPDX-License-Identifier: BSD-3-Clause
import {auditionPatch, driverPatch425} from './fm-audition.js';
import {okiStartBytes,okiStopByte} from './oki-audition.js';

export const duetTable = Uint8Array.of(0x80,1,0,0, 0x80,11,0,0);

export function eventsForTick(frame) {
  const releases = frame.gateReleases.map(({slot,notePc,noteTick,write,tick,timeMs}) => ({
    slot, tick, timeMs, pc:notePc, mnemonic:'Gate end', operands:['(note at tick '+noteTick+')'], fmPreview:{writes:[write]}
  }));
  if (frame.executionOrder) {
    const rank = event => frame.executionOrder.indexOf(event.slot);
    return [...releases,...(frame.updates ?? []),...frame.instructions].sort((a,b)=>
      (a.tick ?? frame.tick)-(b.tick ?? frame.tick) ||
      (a.timeMs ?? frame.timeMs)-(b.timeMs ?? frame.timeMs) || rank(a)-rank(b));
  }
  const timed = frame.updates ? [...releases,...frame.updates].sort((a,b)=>a.tick-b.tick || (a.timeMs ?? 0)-(b.timeMs ?? 0)) : releases;
  return [...timed, ...frame.instructions];
}

// Both editors audition only initialized FM slots and populated OKI phrases.
export function dispatch(item, audible, version, phrases, voice, attenuation, slots) {
  const {slot, mnemonic, bytes} = item;
  const writes = [], commands = [];
  if (item.okiPreview?.blocked) return {writes,commands,blocked:true};
  let patch;
  if (slot.startsWith('FM') && mnemonic === 'INSTR') {
    const channel = Number(slot.slice(2)) - 1;
    patch = version === '4.25' || item.fmPatch !== undefined ? item.fmPatch?.writes : auditionPatch(channel, bytes[1]);
    if (patch) {
      audible.add(slot);
      writes.push(...(version === '4.25' ? driverPatch425(channel,item.fmPatch) : patch));
    } else if (audible.delete(slot)) writes.push({register:8,value:channel});
  } else if (item.fmPreview?.writes && (audible.has(slot) || (version === '2.00' && ['VOL','PAN'].includes(mnemonic)))) {
    writes.push(...item.fmPreview.writes);
  } else if (item.okiPreview?.phrase && phrases.includes(item.okiPreview.phrase)) {
    if (item.okiStop) commands.push(okiStopByte(Number(slot.slice(3))));
    else if (item.okiStart) commands.push(item.okiPreview.selectByte,item.okiTrigger);
    else if (slots) {
      const target = Number(slot.slice(3));
      if (item.okiAttenuation === null) return {writes,commands,volumeSkipped:true};
      commands.push(...slots.music(target,item.okiPreview.phrase,item.okiAttenuation ?? 0));
      if (!commands.length) return {writes,commands,blocked:true};
    } else commands.push(...okiStartBytes(item.okiPreview.phrase,voice,attenuation));
  }
  return {patch,writes,commands};
}

// SF2CE polls once, then visits OKI1, FM1, retry 1, FM2, OKI2, ...
// A retry is a second select/trigger pair, never another stop or score fetch.
export function* dispatchTick(frame,audible,version,phrases,voice,attenuation,slots) {
  function takeRetry() {
    const {item,commands} = slots.retry;
    slots.retry = null;
    return [{...item,mnemonic:'OKI retry',bytes:null,operands:[]},{writes:[],commands}];
  }
  if (slots && !frame.subtick) slots.beginUpdate(frame.tick);
  for (const item of eventsForTick(frame)) {
    if (slots?.retry && frame.executionOrder.indexOf(item.slot) >=
        frame.executionOrder.indexOf('FM'+(2*slots.retry.voice))) yield takeRetry();
    const result = dispatch(item,audible,version,phrases,voice,attenuation,slots);
    if (slots && result.commands.length) {
      slots.retry = {item:{...item,tick:frame.tick,timeMs:frame.timeMs},
        voice:Number(item.slot.slice(3)),commands:result.commands.slice(-2)};
    }
    yield [item,result];
  }
  if (slots?.retry && frame.tickComplete) yield takeRetry();
}
