// SPDX-License-Identifier: BSD-3-Clause
import {assembleSong} from './assembler.js';
import {PlaybackClock} from './audition-clock.js';
import {dispatch, duetTable, eventsForTick} from './dispatch.js';
import {demoFm200, demoFm425} from './fm-audition.js';
import {createOkiAuditionRom, okiStartBytes, okiStop425} from './oki-audition.js';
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
  let active;
  function create(source, options={}) {
    const {version='4.25',base=0x4000,voice=1,attenuation=1,sampleBank} = options;
    okiStartBytes(1,voice,attenuation);
    const rom = sampleBank ?? createOkiAuditionRom();
    if (!(rom instanceof Uint8Array) || rom.length < 8 || rom.length > 0x40000)
      throw RangeError('Expected an OKI sample ROM of 8–262144 bytes');
    const bank = new Uint8Array(rom);
    const phrases = playableSamples(bank);
    const bytes = source instanceof Uint8Array ? new Uint8Array(source) : build(source,options);
    const defaults = version === '4.25' ? {fmInstrumentTable:demoFm425,okiInstrumentTable:duetTable} : version === '2.00' ? {fmInstrumentTable:demoFm200} : {};
    const score = Cps1Score.fromBinary(bytes,{...defaults,...options,version,base});
    const audible = new Set(), trace = [];
    let clock = new PlaybackClock(), timer, deadline, delay = 0, state = 'ready';
    function stop() {
      generation++;
      clearTimeout(timer);
      if (active === song) {
        active = null;
        host.stop();
      }
      state = 'stopped';
    }
    function reset() {
      stop();
      score.reset();
      audible.clear();
      trace.length = 0;
      clock = new PlaybackClock();
      state = 'ready';
    }
    let generation = 0;
    async function acquire() {
      if (state === 'starting') throw Error('Sequence is starting');
      if (active === song) return generation;
      active?.stop();
      if (state !== 'ready') reset();
      active = song;
      const current = ++generation;
      state = 'starting';
      try { await host.prepare(bank); }
      catch (error) { if (generation === current) stop(); throw error; }
      return current;
    }
    function advance(single=false) {
      const frame = clock.advance(score,{single,live:state === 'playing'});
      if (frame.fault) {
        stop();
        throw Error(frame.fault.slot+' · '+frame.fault.message);
      }
      const writes = [], commands = [];
      for (const item of eventsForTick(frame)) {
        const group = dispatch(item,audible,version,phrases,voice,attenuation);
        if (!group.writes.length && !group.commands.length) continue;
        writes.push(...group.writes);
        commands.push(...group.commands);
        trace.push({tick:item.tick ?? frame.tick,timeMs:item.timeMs ?? frame.timeMs,slot:item.slot,pc:item.pc,mnemonic:item.mnemonic,
          writes:group.writes,commands:group.commands});
      }
      if (trace.length > 1024) trace.splice(0,trace.length-1024);
      if (writes.length || commands.length) host.write(writes,commands);
      delay = frame.delay;
      if (score.ended) {
        stop();
        state = 'ended';
      }
      return frame;
    }
    function schedule(origin=performance.now()) {
      if (!Number.isFinite(delay)) return;
      deadline = origin + delay;
      timer = setTimeout(() => {
        try {
          advance();
          if (state === 'playing') schedule(deadline);
        } catch (error) { stop(); host.error(error); }
      },Math.max(0,deadline-performance.now()));
    }
    const song = {
      stop, reset,
      getState:()=>({...score.getState(),status:state}),
      getTrace:()=>structuredClone(trace),
      async play() {
        if (state === 'playing') return;
        if (state === 'paused') return song.resume();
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
    sequence:{
      build,create,okiStop425,
      async load(path,options={}) {
        const input = typeof path === 'string' ? await host.read(path,'sequence') : path;
        if (typeof options.sampleBank === 'string')
          options = {...options,sampleBank:await host.read(options.sampleBank,'bank')};
        return create(input,options);
      }
    }
  };
}
