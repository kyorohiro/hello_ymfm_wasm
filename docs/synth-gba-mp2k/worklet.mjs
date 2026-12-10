// SPDX-License-Identifier: BSD-3-Clause
import {NoiseOutput} from './pcm-noise.mjs';
import {WaveOutput} from './pcm-wave.mjs';
import {SquareOutput} from './pcm-square.mjs';
import {Mp2kInstrument,clockHz,effectiveTrackShift,reedSource} from './instrument.mjs';
class Mp2kProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.chip = new Mp2kInstrument({trackPresetsOnly:true});
    this.psg=[new SquareOutput(),new SquareOutput(),new WaveOutput(),new NoiseOutput()].map(output=>({output,states:[]}));
    this.keyboardPresets=Array.from({length:16},()=>({psg:{type:'square1',duty:2}}));
    this.modWheels=new Uint8Array(16);
    this.loopNoteId=0;
    this.phase = 0;
    this.a = new Int8Array(0);
    this.b = new Int8Array(0);
    this.right = this.left = 0;
    this.nextStatus = 0;
    this.nextPosition = 0;
    this.positionVisible = false;
    this.lastStatus = '';
    const describe=({track,key,playKey,priority})=>({track,key,playKey,priority});
    this.recordConflict=(slot,incoming,slots)=>{
      const previous=slots[slot];
      const result=slot<0 ? 'rejected' : previous.releasing ? 'reused' : 'stolen';
      const occupants=slot<0 ? slots.map(describe) : [describe(previous)];
      if (this.pendingConflicts.length===12) this.pendingConflicts.shift();
      this.pendingConflicts.push({result,slot,incoming:describe(incoming),occupants});
    };
    this.port.onmessage = ({data:e}) => {
      if (e.type === 'schedule') {
        if (e.effect) {
          if (this.effect && this.effect.owner!==e.owner) this.port.postMessage({sequence:e.sequence,error:'An effect is already playing'});
          else this.startEffect(e);
        } else if (this.sequence) this.port.postMessage({sequence:e.sequence,error:'Another sequence is playing'});
        else this.startSequence(e);
      }
      else if (e.type==='songTransport') {
        if (this.sequence?.transport && e.sequence===this.sequence.sequence) this.transport(e);
      }
      else if (e.type === 'cancelSchedule') {
        if (this.effect?.sequence===e.sequence) {
          this.chip.releaseNotes(this.effect.owner,undefined,undefined,e.sequence);
          this.endEffect();
        } else if (this.sequence?.sequence===e.sequence) {
          this.chip.releaseNotes(this.sequence.owner,undefined,undefined,e.sequence);
          this.endSequence();
        }
      }
      else if (e.type==='inspectSlot') {
        this.inspectSlot=Number.isInteger(e.slot) && e.slot>=0 && e.slot<this.chip.slots.length ? e.slot : null;
        this.slotWasActive=null;
        this.reportSlot();
      }
      else if (e.type==='monitorAllocation') {
        this.monitorAllocation=e.enabled;
        this.pendingConflicts=[];
        this.chip.onPcmConflict=e.enabled ? this.recordConflict : null;
      }
      else if (e.type==='monitorFifos') {
        this.fifoBuffer=e.enabled ? new Int8Array(2048) : null;
        this.fifoCursor=0;
        this.nextFifoReport=0;
      }
      else if (e.type==='monitorPlayhead') {
        this.monitorPlayhead=e.enabled;
        this.positionVisible=false;
        this.reportPlayhead();
      }
      else if (e.type==='monitorLfo') {
        this.monitorLfo=e.enabled;
        this.lastLfoPhase=undefined;
        this.reportLfo();
      }
      else if (e.type === 'inspectTrack') {
        this.inspectTrack=e.track;
        this.lastLfoPhase=undefined;
        this.reportLfo();
      }
      else if (e.type === 'inspectWav') {
        this.inspectWav=e.wav;
        this.inspectLow=e.low ?? 0;
        this.inspectHigh=e.high ?? 127;
        if (this.paused) this.reportPlayhead();
      }
      else if (e.type === 'sample') this.chip.sample = e.sample;
      else if (e.type === 'voices') this.chip.setVoiceLimit(e.count);
      else if (e.type === 'rate') {
        const oldDivider=this.chip.mode.divider;
        this.chip.setFrameLength(e.length);
        if (oldDivider!==this.chip.mode.divider) this.fifoBuffer?.fill(0);
        this.phase=Math.floor(this.phase*this.chip.mode.divider/oldDivider);
      }
      else if (e.type === 'pcmMaster') this.chip.pcmMaster = e.value;
      else if (e.type === 'reverb') this.chip.reverbDepth = e.depth;
      else if (e.type === 'pitchLfo') {
        this.modWheels[e.track]=e.wheel ?? 0;
        this.applyControl(e.track,'pitchLfo',e);
      }
      else if (e.type === 'trackControl') this.chip.setTrackControl(e.track,e.control,e.value);
      else if (e.type==='psgRegister') {
        const voice=this.chip.psgVoices[e.index];
        if (!voice || voice.id!==e.id || !Number.isInteger(e.value)) return;
        if (e.index<3 && e.field==='frequency' && e.value>=0 && e.value<=2047) {
          voice.hz=(e.index===2 ? 65536 : 131072)/(2048-e.value);
        } else if (e.index===3 && e.field==='shift' && e.value>=0 && e.value<=15) {
          voice.nr43=(voice.nr43&15)|(e.value<<4);
        } else if (e.index===3 && e.field==='divider' && e.value>=0 && e.value<=7) {
          voice.nr43=(voice.nr43&0xf8)|e.value;
        } else if (e.index===3 && e.field==='width' && (e.value===0 || e.value===1)) {
          voice.nr43=(voice.nr43&0xf7)|(e.value<<3);
        } else return;
        voice.pitchWrite++;
      }
      else if (e.type==='squareAdsr' || e.type==='squareDuty') {
        const voice=this.chip.psgVoices[e.square-1];
        if (voice?.track===e.track) {
          if (e.type==='squareAdsr') {
            voice.env.edit(e.adsr);
            voice.register=voice.env.register;
            voice.trigger++;
          }
          else voice.duty=e.duty;
        }
      }
      else if (e.type === 'trackSample') {
        this.chip.trackSamples[e.track]=e.sample;
        if (e.sample && !e.sample.keys) this.keyboardPresets[e.track][e.sample.type ? 'psg' : 'pcm']=e.sample;
      }
      else if (e.type==='keyboardPcm') this.keyboardPresets[e.track].pcm=e.sample;
      else if (e.type === 'trackSampleSettings') {
        if (e.channelEdit) {
          this.chip.editSample(e.settings,e.track);
          const bank=this.keyboardPresets[e.track];
          if (bank.pcm?.wav===e.settings.wav) bank.pcm={...bank.pcm,...e.settings};
        }
        const preset=this.chip.trackSamples[e.track];
        if (preset?.samples && preset.wav===e.settings.wav)
          this.chip.trackSamples[e.track]={...preset,...e.settings};
      }
      else if (e.type === 'settings') {
        this.chip.editSample(e.settings);
        for (const bank of this.keyboardPresets) {
          if (bank.pcm && bank.pcm.wav===e.settings.wav) bank.pcm={...bank.pcm,...e.settings};
        }
      }
      else if (e.type === 'releaseNotes') this.chip.releaseNotes(e.owner,e.track,e.key);
      else if (e.on) {
        const preview=e.audition && e.family ? e.preview ?? this.keyboardPreset(e.track,e.key,e.family) : undefined;
        this.chip.noteOn(e.id,e.track,e.key,e.priority,e.velocity,e.audition,e.owner,0,preview);
      }
      else this.chip.noteOff(e.id);
    };
  }
  keyboardPreset(track,key,family) {
    if (family==='square1') return {type:'square1',duty:2};
    const preset=this.chip.trackSamples[track];
    const child=preset?.keys?.[key];
    if (preset?.keys && !child) return; // Preserve unassigned drum keys.
    const matches=sample=>sample && (sample.type ? 'psg' : 'pcm')===family;
    if (matches(child?.sample ?? preset)) return;
    if (preset?.keys) {
      const selected=preset.keys[this.inspectLow];
      if (track===this.inspectTrack && matches(selected?.sample)) return selected.sample;
      const other=Object.values(preset.keys).find(entry=>matches(entry.sample));
      if (other) return other.sample;
    }
    return this.keyboardPresets[track][family] ?? {...reedSource,wav:'',rootKey:60,loop:true,loopStart:0};
  }
  applyControl(track,control,value,chip=this.chip) {
    if (control==='pitchLfo') {
      const wheel=this.modWheels[track] ?? 0;
      chip.setPitchLfo(track,value.speed || (wheel ? 16 : 0),Math.min(127,value.depth+wheel),value.target ?? "pitch",value.delay ?? 0);
    } else chip.setTrackControl(track,control,value);
  }
  startEffect(sequence) {
    this.effect=sequence;
    // Both players address CH1..16; the second block follows the first in track priority order.
    this.chip.cutEffectVoices();
    this.chip.resetPlayerTracks(16);
    this.effectRun=this.attachSequence(sequence);
    this.bindPlayers();
  }
  endEffect() {
    this.effect=null;
    this.effectRun=null;
    this.bindPlayers();
  }
  bindPlayers() {
    const chip=this.chip;
    if (!this.run && !this.effectRun) {chip.beforeUpdate=chip.afterUpdate=null;return;}
    chip.beforeUpdate=()=>{
      this.run?.before(chip);
      this.effectRun?.before(chip);
    };
    chip.afterUpdate=()=>{
      this.run?.after(chip);
      this.effectRun?.after(chip);
    };
  }
  startSequence(sequence) {
    this.sequence = sequence;
    if (sequence.transport) {
      for (const e of sequence.initialChanges) {
        this.applyControl(e.track,e.control,e.value);
        this.port.postMessage({type:'songControl',...e});
      }
      this.initialControls=this.chip.trackControls.map(state=>({...state}));
      this.initialLfo=this.chip.pitchLfo.map(state=>({...state}));
      this.initialSquareFrame=this.chip.squareFrame;
      this.songTracks=new Set(sequence.events.map(e=>e.track));
    }
    this.run=this.attachSequence(sequence);
    this.bindPlayers();
    if (sequence.transport) this.reportTransport();
  }
  reportSlot() {
    const slot=this.inspectSlot;
    if (slot==null) return;
    const v=this.chip.slots[slot];
    if (!v && this.slotWasActive===false) return;
    this.slotWasActive=!!v;
    const reader=v?.channel.readSample,env=v?.channel.envelope;
    this.port.postMessage({type:'slotState',slot,state:v ? {
      track:v.track,key:v.key,playKey:v.playKey,wav:v.sample?.wav || 'Reed',fixed:v.fixed,
      hz:v.fixed ? clockHz/this.chip.mode.divider : reader.frequency,
      position:reader.position,phase:reader.phase,stage:env.stage,level:env.level,
      adsr:[env.attack,env.decay,env.sustain,env.release],tailLevel:env.tailLevel,tailFrames:env.tailFrames,
      left:v.channel.gains.left,right:v.channel.gains.right
    } : null});
  }
  reportTransport() {
    const tracks=Array.from(this.run.programs,([track,voice])=>{
      const {volume,pan}=this.chip.trackControls[track];
      return {track,voice,volume,pan,notes:[]};
    });
    for (const v of [...this.chip.slots,...this.chip.psgVoices]) {
      if (v && v.sequence===this.sequence.sequence) tracks.find(row=>row.track===v.track)?.notes.push([v.key,v.releasing || v.env?.stage==='release']);
    }
    this.port.postMessage({bpm:this.run.bpm,tracks,type:'transportState',id:this.sequence.sequence,position:this.run.position,
      paused:!!this.paused,seeking:this.seek?.target,end:this.sequence.loop ? null : this.sequence.endFrame});
  }
  transport({action,position}) {
    if (action==='pause' || action==='resume') {this.paused=action==='pause';this.reportSlot();}
    else if (action==='seek' || action==='replay') {
      if (action==='replay') {position=0;this.paused=false;}
      if (!Number.isSafeInteger(position) || position<0) return;
      const chip=new Mp2kInstrument({trackPresetsOnly:true});
      chip.setFrameLength(this.chip.frameLength);
      chip.setVoiceLimit(this.chip.slots.length);
      chip.reverbDepth=this.chip.reverbDepth;
      chip.pcmMaster=this.chip.pcmMaster;
      chip.trackSamples=[...this.chip.trackSamples];
      chip.trackControls=this.initialControls.map(state=>({...state}));
      chip.pitchLfo=this.initialLfo.map(state=>({...state}));
      chip.squareFrame=this.initialSquareFrame;
      const target=this.sequence.loop ? position : Math.min(position,this.sequence.endFrame);
      const run=this.attachSequence(this.sequence);
      chip.beforeUpdate=()=>run.before(chip);
      chip.afterUpdate=()=>run.after(chip);
      this.seek={chip,target,run,
        a:new Int8Array(chip.frameLength),b:new Int8Array(chip.frameLength)};
    }
    this.reportTransport();
  }
  advanceSeek() {
    const {chip,target,run,a,b}=this.seek;
    // Yield between batches so a long seek can be replaced or stopped.
    for (let i=0;i<8 && run.position<target;i++) chip.render(a,b);
    if (run.position<target) return;
    const old=this.chip,seq=this.sequence.sequence;
    for (const v of old.slots) if (v && v.sequence!==seq) {
      let slot=chip.slots.indexOf(null);
      if (slot<0) slot=chip.slots.findIndex(other=>other.sequence===seq);
      if (slot>=0) chip.slots[slot]=v;
    }
    for (const [i,v] of old.psgVoices.entries()) if (v && v.sequence!==seq) chip.psgVoices[i]=v;
    chip.events.push(...old.events.filter(e=>e.sequence!==seq));
    chip.trackSamples=old.trackSamples;
    for (let i=0;i<old.trackControls.length;i++) if (!this.songTracks.has(i)) {
      chip.trackControls[i]=old.trackControls[i];
      chip.pitchLfo[i]=old.pitchLfo[i];
    }
    chip.attackOrder=Math.max(chip.attackOrder,old.attackOrder)+1;
    chip.onPcmConflict=this.monitorAllocation ? this.recordConflict : null;
    this.chip=chip;
    this.fifoBuffer?.fill(0);
    this.reportLfo();
    this.run=run;
    this.bindPlayers();
    this.seek=null;
    this.phase=0;
    this.left=this.right=0;
    for (const [i,channel] of this.psg.entries()) if (!chip.psgVoices[i] || chip.psgVoices[i].sequence===seq) {
      channel.output=new channel.output.constructor();
      channel.state=null;
    }
    for (const base of this.sequence.initialChanges) {
      const {track,control,value}=run.changed.get(base.track+':'+base.control) ?? base;
      this.port.postMessage({type:'songControl',track,control,value});
    }
    this.reportSlot();
    this.reportTransport();
  }
  attachSequence(sequence) {
    const {events,loop}=sequence;
    let frame=0,next=0,offset=0n,due=events[0]?.frame;
    const loopIds=new Map(),results=[],inspections=[];
    const run={position:0,changed:new Map(),programs:new Map()};
    run.before = chip => {
      while (due===frame) {
        const e=events[next++];
        const track=e.track+(sequence.effect ? 16 : 0);
        let id=e.id;
        if (offset && id!==undefined) {
          if (!e.off) loopIds.set(id,--this.loopNoteId);
          id=loopIds.get(e.id);
          if (e.off) loopIds.delete(e.id);
        }
        if (e.bpm!==undefined) run.bpm=e.bpm;
        else if (e.voice) run.programs.set(e.track,e.voice);
        else if (e.control!==undefined) {
          this.applyControl(track,e.control,e.value,chip);
          if (chip!==this.chip) run.changed.set(e.track+':'+e.control,e);
          else if (!sequence.effect) this.port.postMessage({type:'songControl',track:e.track,control:e.control,value:e.value});
        } else if (e.off && id!==undefined) chip.noteOff(id);
        else if (e.off) {
          const release=chip.releaseNotes(sequence.owner,track,e.key,sequence.sequence);
          if (e.inspect) inspections.push(release);
        } else chip.noteOn(id,track,e.key,e.priority,e.velocity,false,sequence.owner,sequence.sequence,sequence.sounds?.get(e.sound));
        if (e.inspect && id!==undefined) inspections.push({id});
        if (next===events.length && loop && loop.index<events.length) {
          next=loop.index;
          offset+=loop.duration;
        }
        due=offset ? Number((loop.times[next-loop.index]+offset+loop.denominator-1n)/loop.denominator) : events[next]?.frame;
      }
    };
    run.after = chip => {
      for (const {id} of inspections)
        results.push({frame,voice:chip.slots.findIndex(v=>v && v.id===id)+1});
      inspections.length=0;
      run.position=++frame;
      if (!loop && next === sequence.events.length && frame>(sequence.endFrame ?? -1)) {
        this.port.postMessage({sequence:sequence.sequence,results});
        if (sequence.effect) this.endEffect(); else this.endSequence();
      }
    };
    return run;
  }
  endSequence() {
    this.sequence=null;
    this.seek=null;
    this.paused=false;
    this.run=null;
    this.bindPlayers();
  }
  reportPlayhead() {
    if (!this.monitorPlayhead) return;
    const wav=this.inspectWav;
    let newest;
    if (typeof wav==='string') for (const voice of this.chip.slots) {
      if (!voice || voice.track!==this.inspectTrack || voice.sample?.wav!==wav) continue;
      if (voice.key<this.inspectLow || voice.key>this.inspectHigh) continue;
      if (!newest || voice.order>newest.order) newest=voice;
    }
    if (newest || this.positionVisible) {
      const envelope=newest?.channel.envelope;
      this.port.postMessage({type:'playhead',wav,track:this.inspectTrack,
        slot:newest ? this.chip.slots.indexOf(newest) : null,key:newest?.key,playKey:newest?.playKey,
        hz:newest?.fixed ? clockHz/this.chip.mode.divider : newest?.channel.readSample.frequency,
        position:newest?.channel.readSample.position ?? null,
        playbackRate:newest?.fixed ? 'Fixed' : 'Pitched',stage:envelope?.stage ?? 'idle',level:envelope?.level ?? 0});
    }
    this.positionVisible=!!newest;
  }
  reportLfo() {
    if (!this.monitorLfo) return;
    const track=this.inspectTrack ?? 0;
    const {phase,offset,gainOffset=0}=this.chip.pitchLfo[track];
    const effective=effectiveTrackShift(this.chip.trackControls[track],offset);
    if (phase===this.lastLfoPhase && offset===this.lastLfoOffset && effective===this.lastLfoEffective && gainOffset===this.lastGainOffset) return;
    this.port.postMessage({type:'lfoState',track,phase,offset,effective,gainOffset});
    this.lastGainOffset=gainOffset;
    this.lastLfoPhase=phase;
    this.lastLfoOffset=offset;
    this.lastLfoEffective=effective;
  }
  process(_,outputs) {
    const [left,right] = outputs[0];
    // Offline reference probes request one stereo output containing the complete mix.
    const [apuLeft,apuRight] = outputs[1] ?? outputs[0];
    if (this.seek) this.advanceSeek();
    if (this.paused || this.seek) {left.fill(0);right.fill(0);return true;}
    const period = sampleRate * this.chip.mode.divider;
    const count = Math.floor((this.phase + left.length*clockHz)/period);
    if (this.a.length < count) {
      this.a = new Int8Array(count);
      this.b = new Int8Array(count);
    }
    for (const channel of this.psg) channel.states.length=count;
    this.chip.render(this.a.subarray(0,count),this.b.subarray(0,count),this.psg[0].states,this.psg[1].states,this.psg[2].states,this.psg[3].states);
    if (this.fifoBuffer) {
      // 1024 native sample pairs before host resampling and the PSG mix.
      for (let i=0;i<count;i++) {
        this.fifoBuffer[this.fifoCursor++]=this.a[i];
        this.fifoBuffer[this.fifoCursor++]=this.b[i];
        if (this.fifoCursor===this.fifoBuffer.length) this.fifoCursor=0;
      }
      if (currentFrame>=this.nextFifoReport) {
        this.nextFifoReport=currentFrame+sampleRate/15;
        this.port.postMessage({type:'fifoWave',pairs:this.fifoBuffer,start:this.fifoCursor,length:this.chip.frameLength,remaining:this.chip.remaining});
      }
    }
    let cursor = 0;
    for (let i=0;i<left.length;i++) {
      this.phase += clockHz;
      while (this.phase >= period) {
        this.phase -= period;
        for (const channel of this.psg) channel.state=channel.states[cursor];
        this.right = this.a[cursor]/128;
        this.left = this.b[cursor++]/128;
      }
      let l=0,r=0;
      for (let n=0;n<this.psg.length;n++) {
        const channel=this.psg[n],square=channel.state;
        const pulse=channel.output.next(square,sampleRate);
        if (!square) continue;
        const level=pulse*0.25; // PSG gain relative to Direct Sound in the Klonoa reference.
        if (square.route&16) l+=level;
        if (square.route&1) r+=level;
      }
      left[i]=this.left;right[i]=this.right;
      if (outputs[1]) {apuLeft[i]=l;apuRight[i]=r;}
      else {left[i]+=l;right[i]+=r;}
    }
    if (currentFrame >= this.nextPosition) {
      this.reportSlot();
      if (this.sequence?.transport) this.reportTransport();
      this.nextPosition = currentFrame + sampleRate/20;
      this.reportLfo();
      this.reportPlayhead();
    }
    if (currentFrame >= this.nextStatus) {
      this.nextStatus = currentFrame + sampleRate/40;
      if (this.followOrder!==this.chip.attackOrder) {
        this.followOrder=this.chip.attackOrder;
        if (this.chip.lastTrack<16) this.port.postMessage({type:'followTrack',track:this.chip.lastTrack});
      }
      for (const [i,channel] of this.psg.entries()) {
        const voice=this.chip.psgVoices[i],stage=voice?.env.stage,level=channel.output.level;
        const sweepMuted=Boolean(voice && channel.output.sweepMuted);
        const period=voice && i<3 ? (i===2 ? Math.round(65536/voice.hz) : 2048-channel.output.frequency) : null;
        const route=voice?.route;
        if (channel.period===period && channel.route===route && channel.voice===voice && channel.stage===stage && channel.level===level &&
            channel.nr43===voice?.nr43 && channel.duty===voice?.duty && channel.sweepMuted===sweepMuted) continue;
        Object.assign(channel,{voice,stage,level,period,route,nr43:voice?.nr43,duty:voice?.duty,sweepMuted});
        this.port.postMessage({type:'squareState',square:i+1,state:voice && {
          id:voice.id,track:voice.track,key:voice.key,period,route,sweep:voice.sweep,nr43:voice.nr43,duty:voice.duty,points:voice.points,stage,level,sweepMuted}});
      }
      if (this.pendingConflicts?.length) {
        this.port.postMessage({type:'pcmConflicts',events:this.pendingConflicts});
        this.pendingConflicts=[];
      }
      const state = this.chip.slots.map(v => v ? [v.key,v.channel.envelope.stage,v.track,v.sample?.wav || 'Reed',v.playKey,v.velocity,v.priority] : null);
      const signature = JSON.stringify(state);
      if (signature !== this.lastStatus) this.port.postMessage(state);
      this.lastStatus = signature;
    }
    return true;
  }
}
registerProcessor('tetorica-mp2k',Mp2kProcessor);
