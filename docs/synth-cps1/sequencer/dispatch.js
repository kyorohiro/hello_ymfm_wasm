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

// SF2CE effect records send two pairs, optionally preceded by Stop.
export function effectRetries(groups) {
  let offset=0;
  const retries=[];
  for (const {commands,activeTracks=0} of groups) {
    offset+=commands.length;
    if (commands.length===4 || commands.length===5) retries.push({offset:offset-2,clocks:719+38*activeTracks});
  }
  return retries;
}

// Measured paths without timer service. Unclassified FM paths retain
// the short baseline rather than extrapolating a cost per register.
function fmWorkClocks(registers,ch) {
  const note=[96+ch,104+ch,112+ch,120+ch,40+ch,48+ch,8];
  const keyOff=registers.length===8 && registers[0]===8;
  const offset=keyOff ? 1 : 0;
  if(registers.length===7+offset && note.every((r,i)=>registers[i+offset]===r))
    return keyOff ? 7447 : 7201;
  return 0;
}

// The worklet consumes relative clock delays at command byte offsets.
export function appendOkiBatch(commands,delays,group) {
  const offset=commands.length;
  if(group.delayClocks) delays.push({offset,clocks:group.delayClocks});
  if(group.restartClocks) delays.push({offset:offset+1,clocks:group.restartClocks});
  commands.push(...group.commands);
}

// SF2CE polls once, then visits OKI1, FM1, retry 1, FM2, OKI2, ...
// A retry is a second select/trigger pair, never another stop or score fetch.
export function* dispatchTick(frame,audible,version,phrases,voice,attenuation,slots) {
  // A manual Step may have sent the first pair in a previous batch.
  let intervening, previousRetry;
  function takeRetry() {
    const {item,commands,voice:target} = slots.retry;
    const delayClocks=intervening && 582+fmWorkClocks(intervening,2*target-2);
    previousRetry={target,fm:new Map(),oki:[],setup:[]};
    intervening=undefined;
    slots.retry = null;
    return [{...item,mnemonic:'OKI retry',bytes:null,operands:[]},{writes:[],commands,delayClocks}];
  }
  if (slots && !frame.subtick) slots.beginUpdate(frame.tick);
  for (const item of eventsForTick(frame)) {
    if (slots?.retry && frame.executionOrder.indexOf(item.slot) >=
        frame.executionOrder.indexOf('FM'+(2*slots.retry.voice))) yield takeRetry();
    const result = dispatch(item,audible,version,phrases,voice,attenuation,slots);
    if (result.writes.length && item.slot.startsWith('FM')) {
      const ch=Number(item.slot.slice(2))-1;
      if(previousRetry && !previousRetry.fm.has(ch))previousRetry.fm.set(ch,[]);
      const registers=intervening ?? previousRetry?.fm.get(ch);
      if(registers) for(const w of result.writes)registers.push(w.register);
    }
    // A silent slot still consumes driver time. Record the terminal
    // instruction separately from a wait counter already in progress.
    if(previousRetry && item.slot.startsWith('OKI') && !result.commands.length) {
      const v=Number(item.slot.slice(3));
      if(item.mnemonic==='INSTR' || item.mnemonic==='VOL')
        previousRetry.setup[v]=(previousRetry.setup[v] ?? 0)+(item.mnemonic==='INSTR'?727:640);
      else if(item.mnemonic==='REST') previousRetry.oki[v]=1921+(previousRetry.setup[v] ?? 0);
      else if(item.okiPreview?.tied) previousRetry.oki[v]=(slots.mask & (1<<(v-1)))?2112:2001;
      else if(result.blocked) previousRetry.oki[v]=2176;
    }
    if (slots && result.commands.length) {
      const target=Number(item.slot.slice(3));
      // The next write is either Stop ($06BD) or an idle start ($06E1).
      // A busy start follows its Stop even for the first slot in a batch.
      const stop=result.commands.length===3;
      if(stop) result.restartClocks=160;
      if(previousRetry && previousRetry.target<target) {
        let clocks=stop?1747:1863;
        // After retry V1 the driver visits FM2, OKI2, FM3, FM4, OKI3...
        for(let v=previousRetry.target+1;v<target;v++)
          clocks+=previousRetry.oki[v] ?? ((frame.waitingOki & (1<<(v-1))) ? 1515 : 1333);
        for(const [ch,registers] of previousRetry.fm)
          clocks+=fmWorkClocks(registers,ch);
        result.delayClocks=clocks;
      }
      previousRetry=undefined;
      intervening=[];
      slots.retry = {item:{...item,tick:frame.tick,timeMs:frame.timeMs},
        voice:target,commands:result.commands.slice(-2)};
    }
    yield [item,result];
  }
  if (slots?.retry && frame.tickComplete) yield takeRetry();
}
