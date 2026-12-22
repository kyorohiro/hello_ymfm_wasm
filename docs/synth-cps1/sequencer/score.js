// SPDX-License-Identifier: BSD-3-Clause
import {fm5FadeMask, fm5Patch, fm5Levels, fm5Master, bgmLevel5, masterAttenuation350, fm200Patch, fm200Levels, fm200Route, readFm32Table, fm425KeyMask, fm425Patch, fm350VolumeWrites, fm425VolumeWrites, readFm425Table} from './fm-audition.js';
import {okiAttenuation350, okiAttenuation425, previewOkiPhrase, readOkiInstrumentTable} from './oki-phrase.js';
import {fmBasePitch, fmTargetPitch, previewFmNote, slideWrites} from './fm-note.js';
import {Cps1Track} from './track.js';

import {readSongHeader, slotOrder} from './song-header.js';

// SF2CE interleaves OKI with FM pairs. Binary pointers stay in header order.
// See VERIFICATION.md, simultaneous tempo writes.
const order425 = Object.freeze(['OKI1','FM1','FM2','OKI2','FM3','FM4',
  'OKI3','FM5','FM6','OKI4','FM7','FM8']);

export class Cps1Score {
  #tracks;
  #version;
  #okiTable;
  #fmTable;
  #fmOutputs;
  #fmVolumes;
  #targets;
  #slides;
  #tick;
  #fault;
  #limit;
  #partial;
  #count;
  #globalTranspose;
  #fmMaster;
  #priority;
  #openGates;
  #zeroWait = new Set();
  #resuming = new Set();

  static fromBinary(bytes, {version, base = 0, headerAddress = base, maxInstructionsPerTick, okiInstrumentTable, fmInstrumentTable} = {}) {
    const {tracks,flags} = readSongHeader(bytes, {version, base, headerAddress});
    return new Cps1Score(tracks.map(({slot, entry}) => ({slot, entry, base, bytes})),
      {version, maxInstructionsPerTick, okiInstrumentTable, fmInstrumentTable, priority:version==='3.50' ? flags : 0});
  }

  constructor(tracks, {version, priority=0, maxInstructionsPerTick = 4096, okiInstrumentTable, fmInstrumentTable} = {}) {
    if (!Array.isArray(tracks) || !tracks.length) throw TypeError('Expected one or more tracks');
    if (!Number.isSafeInteger(maxInstructionsPerTick) || maxInstructionsPerTick < 1)
      throw RangeError('Expected a positive per-tick instruction limit');
    const bySlot = new Map();
    for (const {slot, bytes, base = 0, entry = base} of tracks) {
      if (!slotOrder.includes(slot) || bySlot.has(slot)) throw Error('Invalid or duplicate slot: ' + slot);
      bySlot.set(slot, new Cps1Track(bytes, {version, base, entry, slot}));
    }
    if (!Number.isInteger(priority) || priority<0 || priority>127 || (priority && version!=='3.50'))
      throw RangeError('Expected 3.50 priority 0–127');
    this.#priority=priority;
    this.#version = version;
    this.#tracks = this.executionOrder.filter(slot => bySlot.has(slot)).map(slot => [slot, bySlot.get(slot)]);
    if (fmInstrumentTable !== undefined) {
      if (version === '2.00' || this.fractionalGates) this.#fmTable = readFm32Table(fmInstrumentTable);
      else this.#fmTable = readFm425Table(fmInstrumentTable);
    }
    if (okiInstrumentTable !== undefined) this.#okiTable = readOkiInstrumentTable(okiInstrumentTable);
    this.#limit = maxInstructionsPerTick;
    this.reset();
  }

  reset() {
    this.#fmOutputs = new Map();
    this.#fmVolumes = new Map();
    this.#targets = new Map();
    this.#slides = new Map();
    this.#globalTranspose = 0;
    this.#fmMaster = null;
    this.#openGates = new Map();
    this.#zeroWait.clear();
    this.#resuming.clear();
    this.#tick = null;
    this.#partial = false;
    this.#count = 0;
    this.#fault = null;
    for (const [, track] of this.#tracks) track.reset();
  }

  get executionOrder() { return this.#version === '4.25' ? order425 : slotOrder; }
  get version() { return this.#version; }
  get fractionalGates() { return this.#version==='5.00' || this.#version==='5.02'; }
  get driverGates() { return !this.fractionalGates; }

  loopTracks425() {
    let fm=0,oki=0;
    if(this.#version==='4.25')for(const [slot,track] of this.#tracks) {
      if(track.ended)continue;
      if(slot.startsWith('FM'))fm |= 1<<(Number(slot.slice(2))-1);
      else if(slot.startsWith('OKI'))oki |= 1<<(Number(slot.slice(3))-1);
    }
    return {fm,oki};
  }

  effectTrackCount(voice) {
    // The 4.25 retry follows this OKI slot and its odd FM neighbour.
    const oki='OKI'+voice, fm='FM'+(2*voice-1);
    return this.#tracks.reduce((n,[slot,track])=>
      n+Number(!track.ended && (slot===oki || slot===fm)),0);
  }

  get ticksToFetch() {
    let ticks=Infinity;
    for(const [,track] of this.#tracks)if(!track.ended)ticks=Math.min(ticks,track.wait);
    return ticks;
  }

  get globalTranspose() { return this.#globalTranspose; }

  get fmOnly() {
    return this.#tracks.every(([slot])=>slot.startsWith('FM'));
  }

  get tiePending() {
    return this.#tracks.some(([,track])=>!track.ended && track.tiePending);
  }

  get ended() {
    return this.#tracks.every(([, track]) => track.ended);
  }

  getState() {
    return {
      ...(this.#version==='3.50' && {priority:this.#priority,
        fmMasterAttenuation:masterAttenuation350(this.#fmMaster ?? 127,this.#priority)}),
      ...(this.fractionalGates && {fmMasterGain:fm5Master(this.#fmMaster ?? 127)}),
      tick: this.#tick, ended: this.ended, fault: structuredClone(this.#fault),
      tracks: Object.fromEntries(this.#tracks.map(([slot, track]) => [slot, track.getState()]))
    };
  }

  #beginTick(gateReleases, single, updates, local) {
    this.#count = 0;
    if (this.#tick === null) this.#tick = 0;
    else {
      this.#tick++;
      for (const [slot, track] of this.#tracks) {
        if (!local?.has(slot)) track.advanceTick();
        const note = this.#openGates.get(slot);
        if (note && track.gate === 0) {
          gateReleases.push({notePc:note.notePc,noteTick:note.noteTick,slot, ...(single ? {tick:this.#tick} : {}), write:{register:0x08, value:Number(slot.slice(2)) - 1}});
          // The measured drivers key off at zero and again on underflow.
          if (note.repeat) note.repeat = false;
          else this.#openGates.delete(slot);
        }
        const slide = this.#slides.get(slot);
        if (slide) {
          if (track.ended) this.#slides.delete(slot);
          else if (track.ready) continue;
          else {
            const {done,fmPreview} = slideWrites(Number(slot.slice(2))-1,slide,this.#version);
            if (done) this.#slides.delete(slot);
            updates.push({slot,pc:slide.pc,tick:this.#tick,mnemonic:'Glide',operands:[],fmPreview});
          }
        }
      }
    }
  }

  stepTick(options) { return this.#advance(false,options); }
  stepInstruction(options) { return this.#advance(true,options); }

  #advance(single,{driverUpdate=false,sameTick=false,local}={}) {
    if (this.ended || this.#fault) return null;
    const gateReleases = [], updates = [];
    if (!this.#partial) {
      // SF2CE and 5.x consume at most one timed event per slot per driver update.
      // At slow tempos the next update can still belong to this score tick.
      const previous=this.#resuming;
      this.#resuming=this.#zeroWait;
      this.#zeroWait=previous;
      this.#zeroWait.clear();
      if (local?.size) {
        for (const [slot,track] of this.#tracks) {
          const wait=local.get(slot);
          if (wait) for(let n=0;n<wait.ticks;n++) track.advanceTick();
        }
      }
      if (!sameTick) {
        do {
          this.#beginTick(gateReleases, single, updates,local);
        } while (single && !local?.size && !this.#tracks.some(([,track]) => track.ready));
      }
    }
    this.#partial = false;
    const instructions = [];
    let waitingOki=0;
    slots: for (const [slot, track] of this.#tracks) {
      if(this.#version==='4.25' && slot.startsWith('OKI') && !track.ready && !track.ended)
        waitingOki |= 1 << (Number(slot.slice(3))-1);
      try {
        while (track.ready && !local?.get(slot)?.blocked && !this.#zeroWait.has(slot)) {
          if (this.#count >= this.#limit) throw Error('Per-tick instruction limit reached');
          const row = {slot, ...track.stepInstruction()};
          if (this.#resuming.has(slot) && row.mnemonic==='NOTE') row.afterZeroWait=true;
          if (driverUpdate && (this.fractionalGates || ['3.50','4.25'].includes(this.#version)) && row.durationTicks===0)
            this.#zeroWait.add(slot);
          if (row.bytes[0] === 0x0a) this.#globalTranspose = row.bytes[1] << 24 >> 24;
          const early = this.#version === '2.00' && !!this.#fmTable;
          if (early && slot.startsWith('FM') && ['INSTR','PAN','VOL'].includes(row.mnemonic)) {
            const {instrument,pan,volume} = track.getState();
            const channel = Number(slot.slice(2))-1;
            const record = instrument == null ? new Uint8Array(32) : this.#fmTable[instrument];
            const previous = this.#fmOutputs.get(slot) ?? 192;
            if (row.mnemonic === 'INSTR') {
              row.fmPatch = record ? fm200Patch(channel,record,previous,volume ?? 127) : null;
              if (record) this.#fmOutputs.set(slot,(previous&192)|record[7]);
            } else if (record && row.mnemonic === 'PAN') {
              const route = fm200Route(channel,previous,pan);
              this.#fmOutputs.set(slot,route.value);
              row.fmPreview = {writes:[route]};
            } else if (record) {
              row.fmPreview = {writes:fm200Levels(channel,record,volume,previous)};
            }
          }
          if (this.#version === '4.25' && row.mnemonic === 'PAN' && slot.startsWith('FM')) {
            row.fmPreview = {reason:'SF2CE · PAN consumed without changing FM output'};
          }
          if (!early && this.#fmTable && row.mnemonic === 'VOL' && slot.startsWith('FM')) {
            const volume = row.bytes[1];
            if (volume > 127 && !this.fractionalGates) row.fmPreview = {reason:'Unverified FM volume'};
            else {
              this.#fmVolumes.set(slot, volume);
              row.fmPreview = {reason:'Volume stored for next NOTE'};
            }
          }
          if (!early && this.#fmTable && row.mnemonic === 'INSTR' && slot.startsWith('FM')) {
            const record = this.#fmTable[row.bytes[1]];
            if (!record && (this.#version==='3.50' || this.fractionalGates)) row.fmPatch=null;
            if (record) row.fmPatch = (this.fractionalGates ? fm5Patch : fm425Patch)(Number(slot.slice(2))-1, record);
          }
          if (row.mnemonic === 'NOTE' && slot.startsWith('FM')) {
            this.#slides.delete(slot);
            const state = track.getState();
            const record = this.#fmTable?.[state.instrument];
            const keyMask = record ? (early || this.fractionalGates ? (record[0]>>3)&15 : fm425KeyMask(record)) : 15;
            const transposeByte = early || this.fractionalGates ? 0 : record?.[0] ?? 0;
            const instrumentTranspose = transposeByte < 128 ? transposeByte : transposeByte - 256;
            const transpose = this.#globalTranspose + instrumentTranspose;
            const fixed = this.fractionalGates;
            const pitch = fmBasePitch(state,transpose,this.#version,instrumentTranspose);
            // 1941 re-bends the old note. SF2CE retains its bent target.
            const bend = (state.bendRaw << 24) >> 24;
            const target = fmTargetPitch(pitch,bend,this.#version);
            const previous = this.#targets.get(slot);
            const start = previous === undefined ? undefined : previous + (this.#version === '2.00' ? bend : 0);
            const channel = Number(slot.slice(2))-1;
            row.fmPreview = previewFmNote(channel,state,target,row.fmTiePending,
              row.afterZeroWait && !fixed ? 0 : keyMask,start,this.#version);
            if (row.fmPreview.writes) {
              if (record && fixed) {
                if (state.volume===null) row.fmPreview.needsVolume=true;
                const writes=row.fmPreview.writes;
                if (record[1] && !row.fmPreview.legato)
                  writes.splice(2,0,{register:1,value:record[2]&2},{register:1,value:0});
                row.fmPreview.fadeMask=fm5FadeMask(record);
                writes.unshift(...fm5Levels(channel,record,state.volume ?? 0,this.#fmMaster ?? 127));
              } else if (record && this.#version==='3.50') {
                row.fmPreview.writes.unshift(...fm350VolumeWrites(
                  channel,record,this.#fmVolumes.get(slot),row.fmPreview.writes[0].value,state.tlBias,this.#fmMaster ?? 127,this.#priority));
              } else if (record && !early) {
                // SF2CE scales TL once from the attack KC, including bend and
                // the start of a glide. OPM skips every fourth key code.
                const kc = row.fmPreview.writes[0].value;
                const levelKey = kc - (kc >> 2) + 1;
                row.fmPreview.writes.unshift(...fm425VolumeWrites(
                  channel,record,this.#fmVolumes.get(slot),levelKey,state.tlBias,this.#fmMaster ?? 127));
              }
              if (!fixed && !early && record && (record[1] & 2) && !row.fmPreview.legato)
                row.fmPreview.writes.push({register:1,value:2},{register:1,value:0});
              row.fmGate = {fixed,duration:state.wait,factor:state.gateFactor,
                enabled:!!keyMask && !this.#zeroWait.has(slot) && !(state.noteFlags & 0x40)};
              this.#targets.set(slot,this.#version === '2.00' ? pitch*4 : target);
              if (!driverUpdate && row.fmPreview.slide) this.#slides.set(slot,{...row.fmPreview.slide,pc:row.pc});
              this.#openGates.delete(slot);
              if (keyMask && !this.#zeroWait.has(slot) && !(state.noteFlags & 0x40) && (!fixed || state.gate > 0))
                this.#openGates.set(slot, {notePc:row.pc, noteTick:this.#tick, repeat:!fixed && state.gate > 0});
            }
          }
          if (this.#version !== '2.00' && row.mnemonic === 'MASTER_VOL') {
            this.#fmMaster = row.bytes[1];
            if (this.#version==='3.50') {
              row.priority=this.#priority;
              row.fmMasterAttenuation=masterAttenuation350(this.#fmMaster,this.#priority);
            }
          }
          if (this.#version === '2.00' && slot.startsWith('OKI') && row.mnemonic === 'PAN') {
            // 1941 indexes beyond the eight FM routing registers into KC.
            row.fmPreview = {writes:[{register:0x28 + Number(slot.slice(3))-1, value:track.getState().okiPan}]};
          }
          if (row.mnemonic === 'NOTE' && slot.startsWith('OKI') && !row.okiPreview) {
            const state = track.getState();
            row.okiPreview = previewOkiPhrase(this.#version, state, this.#okiTable);
            if (this.fractionalGates) {
              const level=bgmLevel5(state.volume,this.#fmMaster ?? 127);
              row.okiLevel=level;
              row.okiTrigger=(0x10 << (Number(slot.slice(3))-1)) | ((8-level)&255);
              row.okiAttenuation=row.okiTrigger&15;
            }
            if (this.#version === '2.00') {
              // 1941 ORs the entire 8-bit difference into the voice mask.
              row.okiTrigger = (0x10 << (Number(slot.slice(3))-1)) | ((8-(state.volume ?? 8))&255);
              row.okiAttenuation = row.okiTrigger & 15;
            }
            if (this.#version === '3.50') {
              row.priority=this.#priority;
              row.okiAttenuation=okiAttenuation350(state.volume,masterAttenuation350(this.#fmMaster ?? 127,this.#priority));
            }
            if (this.#version === '4.25') row.okiAttenuation = okiAttenuation425(state.volume,this.#fmMaster);
          }
          instructions.push(row);
          this.#count++;
          if (single) {
            this.#partial = this.#tracks.some(([name,next]) => next.ready && !local?.get(name)?.blocked && !this.#zeroWait.has(name));
            break slots;
          }
        }
      } catch (error) {
        this.#fault = {slot, pc: track.getState().pc, message: error.message};
        break;
      }
    }
    return {tick: this.#tick, tickComplete: !this.#partial, ...(this.#zeroWait.size ? {zeroWait:true} : {}), ...(waitingOki ? {waitingOki} : {}), instructions, gateReleases, ...(updates.length ? {updates} : {}), fault: structuredClone(this.#fault)};
  }
}
