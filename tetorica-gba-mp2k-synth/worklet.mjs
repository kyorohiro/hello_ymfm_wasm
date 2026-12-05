// SPDX-License-Identifier: BSD-3-Clause
import {NoiseOutput} from './pcm-noise.mjs';
import {WaveOutput} from './pcm-wave.mjs';
import {SquareOutput} from './pcm-square.mjs';
import {Mp2kInstrument,clockHz,reedSource} from './instrument.mjs';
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
    this.port.onmessage = ({data:e}) => {
      if (e.type === 'schedule') {
        if (this.sequence) this.port.postMessage({sequence:e.sequence,error:'Another sequence is playing'});
        else this.startSequence(e);
      }
      else if (e.type === 'cancelSchedule') {
        if (this.sequence?.sequence===e.sequence) this.endSequence();
      }
      else if (e.type==='monitorFifos') {
        this.fifoBuffer=e.enabled ? new Int8Array(2048) : null;
        this.fifoCursor=0;
        this.nextFifoReport=0;
      }
      else if (e.type==='monitorLfo') {
        this.monitorLfo=e.enabled;
        this.lastLfoPhase=undefined;
      }
      else if (e.type === 'inspectTrack') {
        this.inspectTrack=e.track;
        this.lastLfoPhase=undefined;
      }
      else if (e.type === 'inspectWav') {
        this.inspectWav=e.wav;
        this.inspectLow=e.low ?? 0;
        this.inspectHigh=e.high ?? 127;
      }
      else if (e.type === 'sample') this.chip.sample = e.sample;
      else if (e.type === 'voices') this.chip.setVoiceLimit(e.count);
      else if (e.type === 'rate') {
        const oldDivider=this.chip.mode.divider;
        this.chip.setFrameLength(e.length);
        this.phase=Math.floor(this.phase*this.chip.mode.divider/oldDivider);
      }
      else if (e.type === 'pcmMaster') this.chip.pcmMaster = e.value;
      else if (e.type === 'reverb') this.chip.reverbDepth = e.depth;
      else if (e.type === 'pitchLfo') {
        this.modWheels[e.track]=e.wheel ?? 0;
        this.applyControl(e.track,'pitchLfo',e);
      }
      else if (e.type === 'trackControl') this.chip.setTrackControl(e.track,e.control,e.value);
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
        const preview=e.audition && e.family ? this.keyboardPreset(e.track,e.key,e.family) : undefined;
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
  applyControl(track,control,value) {
    if (control==='pitchLfo') {
      const wheel=this.modWheels[track];
      this.chip.setPitchLfo(track,value.speed || (wheel ? 16 : 0),Math.min(127,value.depth+wheel));
    } else this.chip.setTrackControl(track,control,value);
  }
  startSequence(sequence) {
    this.sequence = sequence;
    const {events,loop}=sequence;
    let frame=0,next=0,offset=0n,due=events[0]?.frame;
    const loopIds=new Map(),results=[],inspections=[];
    this.chip.beforeUpdate = () => {
      while (due===frame) {
        const e=events[next++];
        let id=e.id;
        if (offset && id!==undefined) {
          if (!e.off) loopIds.set(id,--this.loopNoteId);
          id=loopIds.get(e.id);
          if (e.off) loopIds.delete(e.id);
        }
        if (e.control!==undefined) {
          this.applyControl(e.track,e.control,e.value);
          this.port.postMessage({type:'songControl',track:e.track,control:e.control,value:e.value});
        } else if (e.off && id!==undefined) this.chip.noteOff(id);
        else if (e.off) {
          const release=this.chip.releaseNotes(sequence.owner,e.track,e.key,sequence.sequence);
          if (e.inspect) inspections.push(release);
        } else this.chip.noteOn(id,e.track,e.key,e.priority,e.velocity,false,sequence.owner,sequence.sequence,sequence.sounds?.get(e.sound));
        if (e.inspect && id!==undefined) inspections.push({id});
        if (next===events.length && loop && loop.index<events.length) {
          next=loop.index;
          offset+=loop.duration;
        }
        due=offset ? Number((loop.times[next-loop.index]+offset+loop.denominator-1n)/loop.denominator) : events[next]?.frame;
      }
    };
    this.chip.afterUpdate = () => {
      for (const {id} of inspections)
        results.push({frame,voice:this.chip.slots.findIndex(v=>v && v.id===id)+1});
      inspections.length=0;
      frame++;
      if (!loop && next === sequence.events.length && frame>(sequence.endFrame ?? -1)) {
        this.port.postMessage({sequence:sequence.sequence,results});
        this.endSequence();
      }
    };
  }
  endSequence() {
    this.sequence = null;
    this.chip.beforeUpdate = this.chip.afterUpdate = null;
  }
  process(_,outputs) {
    const [left,right] = outputs[0];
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
        this.port.postMessage({type:'fifoWave',pairs:this.fifoBuffer,start:this.fifoCursor});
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
      let l=this.left,r=this.right;
      for (let n=0;n<this.psg.length;n++) {
        const channel=this.psg[n],square=channel.state;
        const pulse=channel.output.next(square,sampleRate);
        if (!square) continue;
        const level=pulse*0.25; // PSG gain relative to Direct Sound in the Klonoa reference.
        if (square.route&16) l+=level;
        if (square.route&1) r+=level;
      }
      left[i]=l;right[i]=r;
    }
    if (currentFrame >= this.nextPosition) {
      this.nextPosition = currentFrame + sampleRate/20;
      if (this.monitorLfo) {
        const track=this.inspectTrack ?? 0;
        const {phase,offset}=this.chip.pitchLfo[track];
        if (phase!==this.lastLfoPhase || offset!==this.lastLfoOffset) {
          this.port.postMessage({type:'lfoState',track,phase,offset});
          this.lastLfoPhase=phase;
          this.lastLfoOffset=offset;
        }
      }
      const wav=this.inspectWav;
      let newest;
      if (typeof wav==='string') for (const voice of this.chip.slots) {
        if (!voice || voice.track!==this.inspectTrack || voice.sample?.wav!==wav) continue;
        if (voice.key<this.inspectLow || voice.key>this.inspectHigh) continue;
        if (!newest || voice.order>newest.order) newest=voice;
      }
      if (newest || this.positionVisible) {
        const envelope=newest?.channel.envelope;
        this.port.postMessage({type:'playhead',wav,position:newest?.channel.readSample.position ?? null,
          playbackRate:newest?.fixed ? 'Fixed' : 'Pitched',stage:envelope?.stage ?? 'idle',level:envelope?.level ?? 0});
      }
      this.positionVisible=!!newest;
    }
    if (currentFrame >= this.nextStatus) {
      this.nextStatus = currentFrame + sampleRate/40;
      if (this.followOrder!==this.chip.attackOrder) {
        this.followOrder=this.chip.attackOrder;
        if (this.chip.lastTrack!==undefined) this.port.postMessage({type:'followTrack',track:this.chip.lastTrack});
      }
      for (const [i,channel] of this.psg.entries()) {
        const voice=this.chip.psgVoices[i],stage=voice?.env.stage,level=channel.output.level;
        const sweepMuted=Boolean(voice && channel.output.sweepMuted);
        if (channel.voice===voice && channel.stage===stage && channel.level===level &&
            channel.nr43===voice?.nr43 && channel.duty===voice?.duty && channel.sweepMuted===sweepMuted) continue;
        Object.assign(channel,{voice,stage,level,nr43:voice?.nr43,duty:voice?.duty,sweepMuted});
        this.port.postMessage({type:'squareState',square:i+1,state:voice && {
          track:voice.track,key:voice.key,nr43:voice.nr43,duty:voice.duty,points:voice.points,stage,level,sweepMuted}});
      }
      const state = this.chip.slots.map(v => v ? [v.key,v.channel.envelope.stage,v.track,v.sample?.wav || 'Reed'] : null);
      const signature = JSON.stringify(state);
      if (signature !== this.lastStatus) this.port.postMessage(state);
      this.lastStatus = signature;
    }
    return true;
  }
}
registerProcessor('tetorica-mp2k',Mp2kProcessor);
