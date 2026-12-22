// SPDX-License-Identifier: BSD-3-Clause
import {okiPassTiming5} from './timer5.js';
import {musicWrites5} from './fm-effects5.js';
import {prepareEffect5} from './effect-song5.js';
import {MusicFade5} from './fade5.js';
import {MusicFade425} from './fade425.js';
import {assembleSong} from './assembler.js';
import {recoverOkiGap,scheduleGates,PlaybackClock, fadeState425} from './audition-clock.js';
import {appendOkiBatch, dispatchTick, duetTable, effectRetries} from './dispatch.js';
import {demoFmBank} from './fm-audition.js';
import {effectRecord5, okiStopByte, createOkiAuditionRom, okiStartBytes, okiStop425, OkiSlots200, OkiSlots350, OkiSlots425} from './oki-audition.js';
import {Cps1Score} from './score.js';
import {playableSamples} from '../sample-view.js';

function build(source, {version='4.25',base=0x4000}={}) {
  if (typeof source !== 'string') {
    const lines = [];
    for (const [slot, rows] of Object.entries(source)) {
      lines.push('TRACK '+slot);
      for (const [op,...args] of rows) lines.push(op+' '+args.join(', '));
    }
    source = lines.join('\n');
  }
  return assembleSong(source,{version,base});
}

export function createSequenceApi(host) {
  let active, report, tail, serial5=0;
  function create(source, options={}) {
    const {version='4.25',base=0x4000,voice=1,attenuation=1,sampleBank} = options;
    okiStartBytes(1,voice,attenuation);
    const mode=options.okiMode ?? 'manual';
    let ticket5, effects5=[], fmEffects5=[];
    const poll5=mode==='driver' && version.startsWith('5.');
    if (mode!=='manual' && mode!=='driver') throw Error('Expected manual or driver mode for OKI');
    const earlyOki=mode==='driver' && version==='2.00';
    const slots=poll5 || mode!=='driver' ? null : earlyOki ? new OkiSlots200() :
      version==='3.50' ? new OkiSlots350() : new OkiSlots425();
    let fade=poll5 ? new MusicFade5() : slots && version==='4.25' ? new MusicFade425() : null;
    const rom = sampleBank ?? createOkiAuditionRom();
    if (!(rom instanceof Uint8Array) || rom.length < 8 || rom.length > 0x40000)
      throw RangeError('Expected an OKI sample ROM of 8–262144 bytes');
    const bank = new Uint8Array(rom);
    const phrases = playableSamples(bank);
    if(slots instanceof OkiSlots425)slots.rom=bank;
    const bytes = source instanceof Uint8Array ? new Uint8Array(source) : build(source,options);
    const defaults = {fmInstrumentTable:demoFmBank(version)};
    if (version==='4.25') defaults.okiInstrumentTable=duetTable;
    const score = Cps1Score.fromBinary(bytes,{...defaults,...options,version,base});
    const audible = new Set(), trace = [];
    let clock = new PlaybackClock(earlyOki), timer, deadline, delay = 0, state = 'ready';
    function stop(endMs) {
      generation++;
      clearTimeout(timer);
      effects5=[];fmEffects5=[];
      slots?.reset();
      if (active === song || tail === song) {
        report=null;
        active = null;
        tail = Number.isFinite(endMs) ? song : null;
        host.stop(endMs);
      }
      state = 'stopped';
    }
    function reset() {
      stop();
      score.reset();
      audible.clear();
      trace.length = 0;
      clock = new PlaybackClock(earlyOki);
      if(fade) fade=poll5 ? new MusicFade5() : new MusicFade425();
      state = 'ready';
    }
    let generation = 0;
    async function acquire() {
      if (state === 'starting') throw Error('Sequence is starting');
      if (active === song) return generation;
      active?.stop();
      if (tail) { tail=null; host.stop(); }
      if (state !== 'ready') reset();
      active = song;
      if(poll5)ticket5='oki5-'+(++serial5);
      report = poll5 ? (ticket,busy,local)=>{
        if(ticket===ticket5 && local?.fmEffects5)fmEffects5=local.fmEffects5;
        if(ticket===ticket5 && local?.effects5)effects5=local.effects5.filter(Boolean);
      } : slots ? (ticket,busy,local)=>{
        if (ticket!==slots.ticket) return;
        if (local?.restarts.length) recordEffects(local.restarts,'Effect restart');
        const starts=slots.poll(ticket,busy,local?.mask,local?.resumed,local?.overwrite);
        sendEffects(starts,'Effect restart');
        slots.resumePending?.(groups=>sendEffects(groups,'Effect restart'));
      } : null;
      const current = ++generation;
      state = 'starting';
      try { await host.prepare(bank); }
      catch (error) { if (generation === current) stop(); throw error; }
      return current;
    }
    function requireDriver(stopping=false) {
      if (state==='ended' && !stopping) throw Error('Sequence has ended');
      if ((!slots && !poll5) || active!==song || state==='starting') throw Error('Start a driver sequence first');
    }
    function recordEffects(groups,mnemonic) {
      for (const group of groups) trace.push({tick:score.getState().tick ?? 0,
        timeMs:lastTime,slot:group.voice ? 'OKI'+group.voice : 'MSM6295',pc:null,
        mnemonic,writes:[],commands:group.commands});
      if (trace.length>1024) trace.splice(0,trace.length-1024);
    }
    function sendEffects(groups,mnemonic,groupStop=false,oneShot) {
      const commands=groups.flatMap(g=>g.commands);
      if (!commands.length && !oneShot) return;
      if(commands.length)recordEffects(groups,mnemonic);
      host.write([],commands,slots.sent(),slots.loopPairs(score,fade?.state),effectRetries(groups,score),state==='ended' ? lastTime : undefined,undefined,groupStop,oneShot);
    }
    let lastTime=0;
    function advance(single=false) {
      const frame = clock.advance(score,{single,hostUpdates5:poll5,live:state === 'playing',effectMask:slots?.mask,okiIdle:slots?.idleForRecovery ?? score.fmOnly});
      if (frame.fault) {
        stop();
        throw Error(frame.fault.slot+' · '+frame.fault.message);
      }
      lastTime=frame.timeMs ?? 0;
      const fading=fade?.state.active;
      fade?.apply(frame);
      const writes = [], commands = [], retries = [], requests5=[];
      for (const [item,group] of dispatchTick(frame,audible,version,phrases,voice,attenuation,earlyOki ? null : slots,mode)) {
        const skipped = item.okiPreview?.tied ? 'tie' : group.blocked ? 'effect' : group.fadeSkipped ? 'fade' : group.volumeSkipped ? 'volume' : null;
        if (!group.writes.length && !group.commands.length && !skipped) continue;
        writes.push(...(poll5 ? musicWrites5(item,group.writes) : group.writes));
        if(group.request5!==undefined)requests5.push(group.request5);
        appendOkiBatch(commands,retries,group);
        trace.push({tick:item.tick ?? frame.tick,timeMs:item.timeMs ?? frame.timeMs,slot:item.slot,pc:item.pc,
          ...(group.request5!==undefined && {request5:true}),
          mnemonic:skipped ? 'NOTE skipped · '+skipped : item.mnemonic,
          writes:group.writes,commands:group.commands});
      }
      if (trace.length > 1024) trace.splice(0,trace.length-1024);
      const at=state==='playing' ? frame.timeMs : undefined;
      const refreshLoops=slots?.refreshLoops(frame,fading!==fade?.state.active);
      const scheduled=scheduleGates(writes,frame);
      if ((commands.length || refreshLoops) && slots) host.write(scheduled,commands,slots.sent(),slots.loopPairs(score,fade?.state,state==='playing',fading && !fade.state.active),retries,at,slots.firstPoll?.tied,undefined,undefined,recoverOkiGap(frame,commands));
      else if (requests5.length) host.write(scheduled,commands,undefined,undefined,undefined,at,undefined,undefined,undefined,undefined,requests5,okiPassTiming5(frame,version));
      else if (scheduled.length || commands.length) host.write(scheduled,commands,undefined,undefined,undefined,at);
      delay = frame.delay;
      if (score.ended) {
        // Keep the worklet ticket live until the last owned loop is stopped.
        if (Number.isFinite(at) && slots?.hasLoops) host.finishFm?.(at);
        else stop(at);
        state = 'ended';
      }
      return frame;
    }
    function schedule(origin=performance.now()) {
      if (!Number.isFinite(delay)) return;
      deadline = origin + delay;
      timer=setTimeout(runTick,Math.max(0,deadline-performance.now()));
    }
    async function runTick() {
      // A busy UI may have queued both writes and OKI feedback. Preserve
      // the score deadline and ignore replies from before Pause or Stop.
      if(host.leadMs && clock.needsOkiFeedback(score,slots)){
        const current=generation, id=timer;
        const cancelled=()=>id!==timer || current!==generation || state!=='playing';
        let lead;
        try { lead=await host.leadMs(clock.nextMs); }
        catch(error){
          if(!cancelled()){stop();host.error(error);}
          return;
        }
        if(cancelled())return;
        if(lead>160 && clock.needsOkiFeedback(score,slots)){
          timer=setTimeout(runTick,16);
          return;
        }
      }
      try {
        advance();
        if (state === 'playing') schedule(deadline);
      } catch (error) { stop(); host.error(error); }
    }
    const song = {
      stop, reset,
      getState:()=>({...score.getState(),status:state,...(poll5 && {musicTempo5:clock.musicTempo5,effects5:structuredClone(effects5),fmEffects5:structuredClone(fmEffects5)}),...(slots && {oki:slots.state()}),...(fade && {fade:{...fade.state}})}),
      setTempoAdjust(value) {
        if (!poll5) throw Error('Tempo adjustment requires a 5.x driver sequence');
        if (state!=='ready') requireDriver();
        if (!Number.isFinite(clock.nextMs)) throw Error('Reset the stopped tempo before adjusting');
        return clock.setTempoAdjust5(value);
      },
      fade(command,speed) {
        requireDriver();
        if (!fade) throw Error('Fade requires a 4.25 or 5.x driver sequence');
        const {writes,commands}=fade.send(command,speed,slots);
        if(writes.length || commands.length) {
          trace.push({tick:score.getState().tick,timeMs:lastTime,slot:'Driver',pc:null,
            mnemonic:'Fade in',writes,commands});
          if(trace.length>1024) trace.shift();
        }
        const loops=slots?.loopPairs(score,fade.state) ?? [];
        if(writes.length || commands.length || loops.length) host.write(writes,commands,slots.sent(),loops);
        return {...fade.state};
      },
      triggerSequence(source,priority) {
        requireDriver();
        if(!poll5)throw Error('Effect sequence requires 5.x driver slots');
        const bytes=source instanceof Uint8Array ? source : build(source,{version,base});
        const effect=prepareEffect5(bytes,version,phrases,priority,base,options.fmInstrumentTable??defaults.fmInstrumentTable);
        host.effect5({ticket:ticket5,song:effect});
      },
      effect(target,phrase,settings={}) {
        requireDriver();
        if (!phrases.includes(phrase)) throw Error('Empty OKI phrase');
        if(poll5){
          const record=effectRecord5(target,phrase,{attenuation,...settings});
          host.effect5({ticket:ticket5,record});
          recordEffects([{voice:target,commands:[128|phrase,record[2]]}],'Effect requested');
          return true;
        }
        const oneShot=earlyOki ? undefined : slots.oneShotRequest(target,phrase,{attenuation,...settings});
        const commands=slots.effect(target,phrase,{attenuation,...settings});
        if (commands.length && earlyOki) clock.cancelOkiStart(target);
        if (slots.deferred) host.write([],[],slots.sent(),slots.loopPairs(score,fade?.state));
        else sendEffects([{voice:target,commands}],'Effect',false,oneShot);
        return commands.length>0;
      },
      stopEffects(target) {
        requireDriver(true);
        if(poll5){
          if(target!==undefined)okiStopByte(target);
          host.effect5({ticket:ticket5,target});
          return;
        }
        const commands=slots.stop(target);
        if (target && earlyOki) clock.cancelOkiStart(target);
        sendEffects([{voice:target,commands}],'Stop effect',target===undefined && state==='ended');
        if (state==='ended' && !slots.hasLoops) {
          stop(lastTime);
          state='ended';
        }
      },
      getTrace:()=>structuredClone(trace),
      async play() {
        if (state === 'playing') return;
        if (state === 'paused') return song.resume();
        if (state==='ended' && active===song) reset();
        const current = await acquire();
        if (current !== generation) throw Error('Sequence cancelled');
        state = 'playing';
        if (score.getState().tick === null) advance();
        if (state === 'playing') schedule();
      },
      pause() {
        if (state !== 'playing') return;
        clearTimeout(timer);
        if (Number.isFinite(delay)) delay = Math.max(0,deadline-performance.now());
        state = 'paused';
        host.pause(true);
      },
      resume() {
        if (state !== 'paused') return;
        host.pause(false);
        state = 'playing';
        schedule();
      },
      step() { return manualStep(false); },
      stepInstruction() { return manualStep(true); }
    };
    async function manualStep(single) {
      if (state === 'playing') throw Error('Pause before stepping');
      if (state === 'ended') return null;
      const current = await acquire();
      if (current !== generation) throw Error('Sequence cancelled');
      if (state !== 'paused') state = 'stepping';
      return structuredClone(advance(single));
    }
    return song;
  }
  return {
    get active() { return !!active; },
    reportOki(ticket,busy,local) { report?.(ticket,busy,local); },
    sequence:{
      build,create,okiStop425,fadeState425,
      async load(path,options={}) {
        const input = typeof path === 'string' ? await host.read(path,'sequence') : path;
        if (typeof options.sampleBank === 'string')
          options = {...options,sampleBank:await host.read(options.sampleBank,'bank')};
        return create(input,options);
      }
    }
  };
}
