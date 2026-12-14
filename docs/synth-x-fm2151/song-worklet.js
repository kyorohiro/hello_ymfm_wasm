// SPDX-License-Identifier: BSD-3-Clause
import {MdxRepeatParser} from './mdx-repeat-player.js';
import {VgmPlayer} from '../js/vgmplayer.js';
import {Ym2151AudioEngine} from '../js/ym2151audioengine.js';
import {Oki6258AudioEngine} from '../js/okim6258audioengine.js';
import {Ay8910AudioEngine} from '../js/ay8910audioengine.js';
import psgFactory from '../generated/ay8910_wasm.js';
import fmFactory from '../generated/ym2151_wasm.js';
import pcmFactory from '../generated/okim6258_wasm.js';

import {Ym2151VoiceInspector} from '../js/playground_ym2151_inspector.js';
import {Oki6258Stream} from '../js/okim6258synth.js';
import {createOki6258Registers,oki6258Divisor} from '../vgm_analyzer/oki6258_samples.js';

function createPcmMonitor(clock, flags) {
  const registers = createOki6258Registers(clock, flags);
  const capture = new Uint8Array(65536);
  let length = 0, truncated = false;
  return {
    state: registers.state,
    get bytes() { return capture.subarray(0, length); },
    get length() { return length; },
    get truncated() { return truncated; },
    write(reg, value) {
      const wasPlaying = registers.state.playing;
      registers.write(reg, value);
      if (!registers.state.playing) return;
      if (reg === 0 && !wasPlaying) { length = 0; truncated = false; }
      if (reg === 1) {
        if (length < capture.length) capture[length++] = value;
        else truncated = true;
      }
    },
    save() { return {registers: {...registers.state}, bytes: capture.slice(0, length), truncated}; },
    restore(saved) {
      Object.assign(registers.state, saved.registers);
      capture.set(saved.bytes);
      length = saved.bytes.length;
      truncated = saved.truncated;
    },
  };
}

class X68Song extends AudioWorkletProcessor {
  constructor({processorOptions}) {
    super();
    this.frames = 0;
    this.nextReport = 0;
    this.activity = 0;
    this.lastActivity = 0;
    this.activityFrames = 0;
    this.muteMask=processorOptions.muteMask ?? 0;
    this.port.onmessage = ({data}) => {
      if (data.stop) this.finish();
      else if (data.levels) {
        this.levels=data.levels;
        this.player?.clearCheckpoints();
      }
      else if (Number.isInteger(data.muteMask)) {
        this.player?.clearCheckpoints();
        this.muteMask=data.muteMask;
        this.applyFmMask(this.muteMask);
      }
      else if (Number.isFinite(data.seek)) {
        try {this.beginSeek(data);} catch(error) {this.finish(error.message);}
      }
      else if (data.preview) this.audition(data.preview);
      else if (typeof data.paused === 'boolean') {
        try {this.setPaused(data.paused);} catch(error) {this.finish(error.message);}
      }
    };
    this.levels = processorOptions.levels;
    this.init(processorOptions).catch(error => this.finish(error.message));
  }
  async init({bytes,repeat,header,fmBinary,pcmBinary,psgBinary,stereoPcm8}) {
    if (fmBinary) this.fm = await Ym2151AudioEngine.create({ym2151ModuleFactory:fmFactory,
      ym2151ModuleOptions:{wasmBinary:fmBinary},ym2151Clock:header.ym2151Clock,outputSampleRate:sampleRate});
    if (!this.done && psgBinary) this.psg=await Ay8910AudioEngine.create({moduleFactory:psgFactory,
      moduleOptions:{wasmBinary:psgBinary},clock:header.ay8910Clock,type:header.ay8910Type,
      flags:header.ay8910Flags,outputSampleRate:sampleRate});
    const createPcm=()=>Oki6258AudioEngine.create({
      moduleFactory:()=>pcmFactory({wasmBinary:pcmBinary}),clock:header.okim6258Clock,
      flags:header.okim6258Flags,outputSampleRate:sampleRate});
    if (!this.done && pcmBinary) this.pcm=await createPcm();
    if (!this.done && stereoPcm8) this.rightPcm=await createPcm();
    if (this.done) {this.dispose();return;}
    this.fmState = this.fm && new Ym2151VoiceInspector({clock:header.ym2151Clock});
    this.lastMasks = new Uint8Array(8).fill(15);
    this.pcmState = this.pcm && createPcmMonitor(header.okim6258Clock,header.okim6258Flags);
    this.flags = header.okim6258Flags;
    this.wave = new Float32Array(128);
    this.waveCursor = 0;
    const chips=[this.fm,this.pcm,this.rightPcm].filter(Boolean);
    const rightTarget=this.rightPcm && {writeRegister:(reg,value)=>{
      this.rightPcm.writeOki6258(reg,value);
      this.rightState.write(reg,value);
    }};
    const resetRight=()=>{if(this.rightPcm) this.rightState=createPcmMonitor(header.okim6258Clock,this.flags);};
    resetRight();
    const psgRegisters=this.psg && new Uint8Array(16);
    this.psgRegisters=psgRegisters;
    const psgTarget=this.psg && {writeRegister:(reg,value)=>{
      this.psg.writeAy8910(reg,value);
      if (reg<16) psgRegisters[reg]=value;
    }};
    const engine = {
      supportsState:()=>!this.psg && chips.every(chip=>chip.supportsState()),
      saveState:()=>{
        const states=chips.map(chip=>chip.saveState());
        return {states,byteLength:states.reduce((sum,state)=>sum+state.byteLength,0)};
      },
      validateState:({states})=>chips.forEach((chip,i)=>chip.validateState(states[i])),
      loadState:({states})=>chips.forEach((chip,i)=>chip.loadState(states[i])),

      reset:()=>{
        for(const chip of chips) chip.reset();
        this.psg?.reset();psgRegisters?.fill(0);
        resetRight();
        this.fmState?.reset();this.lastMasks.fill(15);
        if (this.pcm) this.pcmState=createPcmMonitor(header.okim6258Clock,this.flags);
        this.waveCursor=0;this.wave.fill(0);
        this.applyFmMask(this.muteMask);
      },
      sampleRate:()=>sampleRate,
      processFrames:n=>{
        const fm=this.fm?.processFrames(n), pcm=this.pcm?.processFrames(n);
        const psg=this.psg?.processFrames(n);
        if(this.rightPcm) {
          const extra=this.rightPcm.processFrames(n);
          for(let i=0;i<n;i++) pcm.right[i]+=extra.right[i];
        }
        if (pcm) {
          for (let i=0;i<n;i++) {
            const v=Math.abs(pcm.left[i])>Math.abs(pcm.right[i])?pcm.left[i]:pcm.right[i];
            this.wave[this.waveCursor++ % this.wave.length]=v;
          }
        }
        const pcmGain=this.pcmGain();
        if (!this.seek) {
          if (fm) this.measureActivity(1,fm.left,fm.right,this.levels[0]);
          // The YM DAC can hold a nonzero DC level even during a rest.
          if (psg && this.levels[2] && psg.left.some(v=>Math.abs(v-psg.left[0])*this.levels[2]>0.0001)) this.activity|=4;
          if (pcm) this.measureActivity(2,pcm.left,pcm.right,pcmGain);
        }
        const out=fm ?? pcm ?? psg;
        for (let i=0;i<n;i++) {
          out.left[i]=(fm?.left[i] ?? 0)*this.levels[0]+(pcm?.left[i] ?? 0)*pcmGain+(psg?.left[i] ?? 0)*(this.levels[2] ?? 1);
          out.right[i]=(fm?.right[i] ?? 0)*this.levels[0]+(pcm?.right[i] ?? 0)*pcmGain+(psg?.right[i] ?? 0)*(this.levels[2] ?? 1);
        }
        return out;
      },
      vgmTargets:{
        resolveChip:(name,index)=>name==='okim6258' && index===1 ? rightTarget : name==='ay8910' && index===0 ? psgTarget : undefined,
        ay8910:psgTarget,
        ym2151:this.fm && {writeRegister:(r,v)=>{
          this.fm.writeYm2151(r,v); this.fmState.observeWrite(r,v);
          if (r===8 && (v&120)) this.lastMasks[v&7]=v>>3;
        }},
        okim6258:this.pcm && {writeRegister:(r,v)=>{
          this.pcm.writeOki6258(r,v);
          this.pcmState.write(r,v);
        }},
      },
    };
    this.player = new VgmPlayer(engine);
    if (repeat) this.player.parser=new MdxRepeatParser(bytes,repeat);
    else this.player.load(bytes);
    const seconds=header.totalSamples/44100;
    this.player.checkpointIntervalSeconds=seconds>0 ? Math.min(5,seconds/6) : 5;
    this.player.captureSeekState=()=>{
      const fm=this.fmState;
      return {
        fm:fm && {registers:fm.registers.slice(),keyMasks:fm.keyMasks.slice(),amDepth:fm.amDepth,pmDepth:fm.pmDepth},
        masks:this.lastMasks.slice(),
        right:this.rightState?.save(),
        pcm:this.pcmState?.save(),
        wave:this.wave.slice(),waveCursor:this.waveCursor,
      };
    };
    this.player.restoreSeekState=state=>{
      if (state.fm) Object.assign(this.fmState,state.fm);
      this.lastMasks.set(state.masks);
      if (state.right) this.rightState.restore(state.right);
      if (state.pcm) this.pcmState.restore(state.pcm);
      this.wave.set(state.wave);
      this.waveCursor=state.waveCursor;
    };
    this.applyFmMask(this.muteMask);
    this.player.play();
    this.port.postMessage({ready:true});
  }
  beginSeek({seek,seekId,paused}) {
    if (!this.player || this.done) return;
    // Discard paused audition edits. For a forward seek continue from the saved song chips.
    if (this.paused) this.restoreSong();
    const target=Math.max(0,Math.round(seek*sampleRate));
    if (target<this.frames || target===0) {
      this.frames=this.player.restoreCheckpoint(target);
      if (!this.frames) {
        this.player.reset();
        this.player.play();
      }
    }
    this.activity=0;
    this.seek={target,id:seekId,paused};
    this.seekLeft ??=new Float32Array(128);
    this.seekRight ??=new Float32Array(128);
  }
  advanceSeek() {
    const {target,id,paused}=this.seek;
    // Yield between batches so Stop and the other worklets keep responding.
    for (let i=0;i<16 && this.frames<target;i++) {
      const count=Math.min(target-this.frames,this.seekLeft.length);
      const copied=this.player.process(this.seekLeft,this.seekRight,count,{interactive:true});
      this.frames+=copied;
      if (copied<count) break;
    }
    if (this.frames<target && (this.player.playing || this.player.queuedFrames)) return;
    this.seek=null;
    this.seekId=id;
    this.nextReport=this.frames+sampleRate/12;
    if (paused) this.setPaused(true); else this.snapshot();
  }
  restoreSong() {
    if (this.savedFm) {
      this.applyFmMask(this.savedMask);
      this.fm.loadState(this.savedFm);
      this.applyFmMask(this.muteMask);
    }
    if (this.savedPcm) this.pcm.loadState(this.savedPcm);
    this.previewDecoder?.dispose();this.previewDecoder=null;
    this.previewSource=null;
    this.previewPcm=this.savedFm=this.savedPcm=null;
    this.paused=false;
  }
  applyFmMask(mask) {
    if (this.psg) for (let ch=0;ch<3;ch++) this.psg.setAyChannelMuted(ch,Boolean(mask & (1<<(9+ch))));
    if (!this.fm) return;
    const changed=this.fm.ym2151.muteMask ^ mask;
    for (let ch=0;ch<8;ch++) if (changed & (1<<ch)) this.fm.setChannelMuted(ch,Boolean(mask & (1<<ch)));
  }
  pcmGain() { return this.muteMask & 256 ? 0 : this.levels[1]; }
  sampleBytes() {
    const monitor=this.monitorPcm();
    const chipType=monitor===this.rightState ? 0x97 : 0x17;
    // A DAC stream describes the entire hit, including bytes after the pause point.
    for (const s of this.player.parser.streams.values()) {
      if (s.chipType!==chipType || s.register!==1 || !s.active || !s.dataLength) continue;
      if (s.dataLength>0x1000000) break;
      this.captureRange='full DAC stream';
      if (!s.reverse && s.stepSize===1) return s.data.subarray(s.dataOffset,s.dataOffset+s.dataLength);
      return Uint8Array.from({length:s.dataLength},(_,i)=>
        s.data[s.dataOffset+(s.reverse?s.dataLength-1-i:i)*s.stepSize]);
    }
    this.captureRange=monitor.truncated?'first 65536 bytes (capture limit)':monitor.state.playing?'start to pause':'captured register writes';
    return monitor.bytes;
  }
  monitorPcm() {
    return this.rightState?.state.playing && !this.pcmState.state.playing ? this.rightState : this.pcmState;
  }
  snapshot(paused=false, ended=false) {
    const fm=this.fmState;
    const monitor=this.monitorPcm();
    const pcm=monitor?.state;
    const edited=paused && ended ? this.previewPcm : null;
    const bytes=paused ? this.previewPcm?.bytes : ended && pcm ? this.sampleBytes() : null;
    this.port.postMessage({monitor:true,ended,seekId:this.seekId,paused,seconds:this.frames/sampleRate,
      fm:fm && {clock:fm.clock(),registers:fm.registers,keyMasks:fm.keyMasks,amDepth:fm.amDepth,pmDepth:fm.pmDepth},
      psg:this.psgRegisters, masks:this.lastMasks,
      pcm:pcm && {...pcm,...(edited && {clock:edited.clock,pan:edited.pan}),flags:edited?this.previewFlags:this.flags,range:paused || ended ? this.captureRange : undefined,divisor:edited?.divider ?? oki6258Divisor(pcm.divider),bytes:bytes?.length ?? monitor.length,
        wave:this.wave.map((_,i)=>this.wave[(this.waveCursor+i)%this.wave.length]),sample:bytes}});
  }
  setPaused(paused) {
    if (!this.player || this.done || this.paused===paused) return;
    if (paused) {
      this.savedMask=this.muteMask;
      this.savedFm=this.fm?.saveState(); this.savedPcm=this.pcm?.saveState();
      if (this.fm) {
        this.fm.reset();
        const {registers,amDepth,pmDepth}=this.fmState;
        for(let r=15;r<256;r++) if(r!==0x19) this.fm.writeYm2151(r,registers[r]);
        this.fm.writeYm2151(0x19,amDepth); this.fm.writeYm2151(0x19,128|pmDepth);
      }
      if (this.pcm) {
        const {clock,divider,pan}=this.monitorPcm().state;
        this.previewPcm=new Oki6258Stream(this.pcm,{clock});
        this.previewPcm.writeRegister(12,divider);
        this.previewPcm.writeRegister(2,pan);
        const bytes=this.sampleBytes();
        this.previewSource=bytes;
        this.previewFlags=this.flags;
        this.previewStart=0;this.previewEnd=bytes.length;
        if (bytes.length) this.previewPcm.loadMemory(bytes);
      }
    } else {
      this.restoreSong();
    }
    this.paused=paused;
    this.snapshot(paused);
  }
  audition(command) {
    if (!this.paused) {
      if (command.pcmRegisters && this.pcm) {
        const monitor=this.monitorPcm();
        const chip=monitor===this.rightState?this.rightPcm:this.pcm;
        const write=(r,v)=>{chip.writeOki6258(r,v);monitor.write(r,v);};
        const {clock,divisor,pan}=command.pcmRegisters;
        if (clock!==undefined) for (let i=0;i<4;i++) write(8+i,(clock>>>(8*i))&255);
        if (divisor!==undefined) write(12,[1024,768,512].indexOf(divisor));
        if (pan!==undefined) write(2,pan);
      }
      if (command.write) {
        this.fm?.writeYm2151(...command.write);
        this.fmState?.observeWrite(...command.write);
      }
      return;
    }
    if (command.write) this.fm?.writeYm2151(...command.write);
    else if (command.pcmSettings && this.previewPcm && this.previewSource?.length) {
      const {clock,divisor,pan,flags,start,end}=command.pcmSettings;
      const rebuild=Boolean((flags^this.previewFlags)&8);
      if (rebuild) {
        this.previewPcm.stop();
        this.previewDecoder?.dispose();
        this.previewDecoder=new Oki6258AudioEngine(this.pcm.module,clock,flags,sampleRate,1);
        this.previewPcm=new Oki6258Stream(this.previewDecoder,{clock});
      }
      const stream=this.previewPcm;
      stream.setClock(clock);stream.writeRegister(12,[1024,768,512].indexOf(divisor));stream.writeRegister(2,pan);
      if (rebuild || start!==this.previewStart || end!==this.previewEnd) stream.loadMemory(this.previewSource.subarray(start,end));
      this.previewFlags=flags;this.previewStart=start;this.previewEnd=end;
    }
    else if (command.sample==='play' && this.previewPcm?.bytes.length) this.previewPcm.play();
    else if (command.sample==='stop') this.previewPcm?.stop();
  }
  measureActivity(bit,left,right,gain) {
    if ((this.activity & bit) || !gain) return;
    const threshold=0.0001/gain;
    for (let i=0;i<left.length;i++) {
      if (Math.abs(left[i])>threshold || Math.abs(right[i])>threshold) {
        this.activity|=bit;
        break;
      }
    }
  }
  reportActivity(frames) {
    this.activityFrames+=frames;
    if (this.activityFrames<sampleRate/20) return;
    if (this.activity!==this.lastActivity) this.port.postMessage({activity:this.activity});
    this.lastActivity=this.activity;
    this.activity=this.activityFrames=0;
  }
  renderPreview(left,right) {
    if (this.previewPcm?.streaming) {
      this.previewPcm.process(left,right);
      const gain=this.pcmGain();
      this.measureActivity(2,left,right,gain);
      for(let i=0;i<left.length;i++) {left[i]*=gain;right[i]*=gain;}
    }
    if (this.fm) {
      const fm=this.fm.processFrames(left.length);
      this.measureActivity(1,fm.left,fm.right,this.levels[0]);
      for(let i=0;i<left.length;i++) {left[i]+=fm.left[i]*this.levels[0];right[i]+=fm.right[i]*this.levels[0];}
    }
  }
  dispose() {
    this.previewDecoder?.dispose();this.previewDecoder=null;
    this.psg?.dispose();this.psg=null;
    this.fm?.dispose(); this.pcm?.dispose(); this.rightPcm?.dispose();
    this.fm=this.pcm=this.rightPcm=null;
  }
  finish(error) {
    if (!error && this.player && !this.done) this.snapshot(this.paused,true);
    this.done=true;
    this.dispose();
    this.port.postMessage({done:true,error});
  }
  process(inputs,outputs) {
    if (this.done) return false;
    if (!this.player) return true;
    try {
      const [left,right]=outputs[0];
      if (this.seek) {this.advanceSeek();this.reportActivity(left.length);return true;}
      if (this.paused) {this.renderPreview(left,right);this.reportActivity(left.length);return true;}
      this.frames+=this.player.process(left,right,left.length,{interactive:true});
      this.reportActivity(left.length);
      if (!this.player.playing && !this.player.queuedFrames) this.finish();
      else if (this.frames>=this.nextReport) {
        this.snapshot();
        this.nextReport=this.frames+sampleRate/12;
      }
    } catch(error) {this.finish(error.message);}
    return !this.done;
  }
}
registerProcessor('x68-song',X68Song);
