// SPDX-License-Identifier: BSD-3-Clause
import {pcmVoiceVolumes} from './pcm-gain.mjs';
import {noiseRegister} from './pcm-noise.mjs';
import {waveAdsr} from './pcm-wave.mjs';
import {squareFrequency,SquareEnvelope} from './pcm-square.mjs';
import {defaultAdsr} from './pcm-envelope.mjs';
import {PcmChannel} from './pcm-channel.mjs';
import {choosePcmSlot} from './pcm-allocation.mjs';
import {createFixedVoice,createSampleVoice, keyFrequency} from './pcm-voice.mjs';
import {PcmReverb} from './pcm-reverb.mjs';

export const frameLength = 224;
export const clockHz = 16777216;
export const fifoDivider = 1254;
const psgTypes=['square1','square2','wave','noise'];
function trackPitchOffset(controls,lfo) {
  return controls.keyShift+controls.tune/64+lfo.offset;
}
export function effectiveTrackShift(controls,lfoOffset) {
  return controls.keyShift+controls.tune/64+controls.bend*controls.bendRange/64+lfoOffset;
}
function updatePsgPitch(voice,index,controls,offset) {
  if (voice.bend===controls.bend && voice.bendRange===controls.bendRange &&
      voice.pitchOffset===offset && voice.pitchRevision===controls.pitchRevision) return;
  voice.pitchRevision=controls.pitchRevision;
  voice.pitchWrite=(voice.pitchWrite ?? 0)+1;
  voice.bend=controls.bend;
  voice.bendRange=controls.bendRange;
  voice.pitchOffset=offset;
  const pitch=voice.playKey+offset+voice.bend*voice.bendRange/64;
  if (index===3) voice.nr43=noiseRegister(Math.floor(pitch),voice.sample.width);
  else voice.hz=squareFrequency(pitch)/(index===2 ? 2 : 1);
}
function updatePsgGain(voice,controls) {
  const {right,left}=pcmVoiceVolumes(controls.volume,controls.pan,voice.velocity);
  voice.peak=(right+left)>>4;
  voice.nextRoute=right>=2*left ? 1 : left>=2*right ? 16 : 17;
  if (voice.env) voice.env.peak=voice.peak;
}
function writePsgLevel(voice) {
  const env=voice.env;
  voice.route=voice.nextRoute;
  voice.register=(env.level<<4)|(env.register&15);
  voice.trigger=(voice.trigger ?? 0)+1;
}
export const outputModes = new Map([
  [96,{divider:2926,coefficient:1463,shortDelay:1440,longDelay:1536}],
  [132,{divider:2128,coefficient:1064,shortDelay:1452,longDelay:1584}],
  [176,{divider:1596,coefficient:798,shortDelay:1408,longDelay:1584}],
  [224,{divider:1254,coefficient:627,shortDelay:1344,longDelay:1568}],
  [264,{divider:1064,coefficient:532,shortDelay:1320,longDelay:1584}],
  [304,{divider:924,coefficient:462,shortDelay:1216,longDelay:1520}],
  [352,{divider:798,coefficient:399,shortDelay:1056,longDelay:1408}],
  [448,{divider:627,coefficient:313,shortDelay:896,longDelay:1344}],
  [528,{divider:532,coefficient:266,shortDelay:1056,longDelay:1584}],
  [608,{divider:462,coefficient:231,shortDelay:608,longDelay:1216}],
  [672,{divider:418,coefficient:209,shortDelay:672,longDelay:1344}],
  [704,{divider:399,coefficient:200,shortDelay:704,longDelay:1408}],
]);
export const maxPcmVoices=12;
export function validVoiceLimit(count) {
  return Number.isInteger(count) && count>=1 && count<=maxPcmVoices;
}
// Original one-cycle reed, with the first byte repeated as physical lookahead.
const reed = Int8Array.from({length:65}, (_,i) => {
  const angle = i % 64 * Math.PI / 32;
  return Math.round(57*Math.sin(angle) + 24*Math.sin(2*angle) + 12*Math.sin(3*angle));
});
const sampleRate1024 = Math.round(261.625565 * 64 * 1024);

export const reedSource={samples:reed,rate:sampleRate1024/1024};

export class Mp2kInstrument {
  constructor({trackPresetsOnly=false}={}) {
    this.trackPresetsOnly=trackPresetsOnly;
    this.sample = null;
    this.trackSamples = Array(16).fill(null);
    this.trackControls=[];
    this.slots = Array(8).fill(null);
    this.events = [];
    this.attackOrder = 0;
    this.psgVoices=[null,null,null,null];
    this.squareFrame=0;
    this.pitchLfo=[];
    this.resetPlayerTracks(0);
    this.resetPlayerTracks(16);
    this.remaining = 0;
    this.pcmMaster = 15;
    this.reverbDepth = 64;
    this.setFrameLength(frameLength);
  }

  cutEffectVoices() {
    for (const voices of [this.slots,this.psgVoices]) {
      for (let i=0;i<voices.length;i++) if (voices[i]?.track>=16) voices[i]=null;
    }
    this.events=this.events.filter(event=>!(event.on && event.track>=16));
  }

  resetPlayerTracks(first) {
    for (let i=first;i<first+16;i++) {
      this.trackControls[i]={volume:127,pan:64,bend:0,bendRange:2,keyShift:0,tune:0};
      this.pitchLfo[i]={speed:0,depth:0,phase:0,offset:0,running:false};
    }
  }

  setFrameLength(length) {
    if (length===this.frameLength) return;
    const mode=outputModes.get(length);
    if (!mode) throw new RangeError('Unknown MP2K output rate');
    this.remaining=this.frameLength ? Math.round(this.remaining*length/this.frameLength) : 0;
    this.frameLength=length;
    this.mode=mode;
    this.reverb=new PcmReverb(this.reverbDepth,mode.shortDelay,mode.longDelay);
    this.voiceA=new Int8Array(length);
    this.voiceB=new Int8Array(length);
    for (const voice of this.slots) {
      if (voice && !voice.fixed) voice.channel.readSample.setFrequency(keyFrequency(voice.rate,voice.playKey+(voice.pitchOffset ?? 0),voice.root,voice.bend,voice.bendRange),mode.coefficient);
    }
  }

  setPitchLfo(track,speed,depth,target="pitch",delay=0) {
    if (!Number.isInteger(track) || track<0 || track>=this.pitchLfo.length ||
        !["pitch","pan","volume"].includes(target) || ![speed,depth,delay].every(n=>Number.isInteger(n) && n>=0 && n<=127))
      throw RangeError('Expected a track and 7-bit LFO speed and depth');
    const lfo=this.pitchLfo[track];
    if ((lfo.target ?? "pitch")!==target || !depth) Object.assign(lfo,{phase:0,offset:0,gainOffset:0,remaining:0});
    Object.assign(lfo,{speed,depth,target,delay});
    if (!depth) this.markPitchWrite(track);
  }

  setTrackControl(track,control,value) {
    const controls=this.trackControls[track];
    controls[control]=value;
    if (control==='bend' || control==='bendRange' || control==='keyShift' || control==='tune') this.markPitchWrite(track);
    if (control==='pan' || control==='volume') controls.gainRevision=(controls.gainRevision ?? 0)+1;
  }

  markPitchWrite(track) {
    const controls=this.trackControls[track];
    controls.pitchRevision=(controls.pitchRevision ?? 0)+1;
  }

  setVoiceLimit(limit) {
    if (!validVoiceLimit(limit)) throw new RangeError('Expected 1–12 PCM voices');
    if (limit<this.slots.length) this.slots.length=limit;
    while (this.slots.length<limit) this.slots.push(null);
  }

  noteOn(id,track,key,priority=8,velocity=100,audition=false,owner=0,sequence=0,previewPreset) {
    const assigned=this.trackPresetsOnly ? this.trackSamples[track] : (audition ? null : this.trackSamples[track]) ?? this.sample;
    const preset=previewPreset ?? assigned;
    const child=preset?.keys?.[key];
    if (preset?.keys && !child) return;
    this.events.push({on:true,id,track,key,audition,owner,sequence,priority,velocity,pseudoEcho:this.trackControls[track].pseudoEcho,sample:child?.sample ?? preset,playKey:child?.playKey ?? key});
  }
  editSample(settings,track) {
    if (!this.sample?.samples && !this.trackPresetsOnly) return;
    const previous=this.sample;
    if (previous && track===undefined) this.sample={...previous,...settings};
    const matches=sample=>this.trackPresetsOnly ? sample?.wav===settings.wav : sample===previous;
    for (const e of this.events) if (e.on && e.audition && (track===undefined || e.track===track) && matches(e.sample)) e.sample=this.trackPresetsOnly ? {...e.sample,...settings} : this.sample;
    for (const v of this.slots) {
      if (!v?.audition || (track!==undefined && v.track!==track) || !matches(v.sample)) continue;
      const env=v.channel.envelope;
      const updated={...v.sample,...settings};
      const adsr=updated.adsr ?? defaultAdsr;
      if (env.stage==='sustain' && adsr.sustain!==env.sustain) {
        env.level=adsr.sustain;
        if (!env.level) env.enterTail();
      }
      Object.assign(env,adsr);
      v.channel.readSample.setLoop(updated.loop ? updated.loopStart : null,updated.loopEnd);
      v.sample=this.trackPresetsOnly ? updated : this.sample;
    }
  }
  noteOff(id) {
    this.events.push({on:false,id});
  }
  releaseNotes(owner,track,key,sequence) {
    const event = {match:true,owner,track,key,sequence};
    this.events.push(event);
    return event;
  }
  get squares() {return this.psgVoices.slice(0,2);}
  get square() {return this.psgVoices[0];}
  advance() {
    this.reverb.depth = this.reverbDepth;
    let changedSquares=0;
    for (const e of this.events) {
      if (e.on) {
        const indexPsg=psgTypes.indexOf(e.sample?.type);
        if (indexPsg>=0) {
          const held=this.psgVoices[indexPsg];
          if (held && held.env.stage!=='release' && e.track>=held.track) {
            if (e.priority<held.priority || (e.priority===held.priority && e.track>held.track)) continue;
          }
          const voice={...e,sustainTicks:0,points:e.sample.points,sweep:indexPsg===0 ? e.sample.sweep ?? 0 : 0,duty:e.sample.duty};
          updatePsgGain(voice,this.trackControls[e.track]);
          voice.env=new SquareEnvelope(e.sample.adsr ?? (indexPsg===2 ? waveAdsr : undefined),voice.peak);
          writePsgLevel(voice);
          this.psgVoices[indexPsg]=voice;
          changedSquares|=1<<indexPsg;
          this.lastTrack=e.track;
          this.attackOrder++;
          continue;
        }
        const index = choosePcmSlot(this.slots,e.track,e.priority);
        if (index<0 || this.slots[index]) this.onPcmConflict?.(index,e,this.slots);
        if (index < 0) continue;
        const source = e.sample;
        const rate = source ? source.rate*1024 : sampleRate1024;
        const root = source?.rootKey ?? 60;
        const {bend,bendRange} = this.trackControls[e.track];
        const bytes=source?.samples ?? reed;
        const loopStart=source && !source.loop ? null : source?.loopStart ?? 0;
        const fixed=source?.playbackRate==='fixed';
        const reader=fixed ? createFixedVoice(bytes,loopStart,source?.loopEnd)
          : createSampleVoice(bytes,loopStart,keyFrequency(rate,e.playKey,root,bend,bendRange),this.mode.coefficient,source?.loopEnd);
        const channel = new PcmChannel(reader,source?.adsr ?? defaultAdsr,
          {...this.trackControls[e.track],pseudoEcho:e.pseudoEcho,velocity:e.velocity,drumPan:source?.drumPan});
        this.lastTrack=e.track;
        const lfo=this.pitchLfo[e.track];
        if (lfo.target==="pan" || lfo.target==="volume") {
          lfo.running=true;
          lfo.remaining=lfo.delay;
          if (lfo.delay) {
            lfo.phase=0;
            if (lfo.target==="volume") lfo.gainOffset=0;
          }
        }
        this.slots[index] = {...e,order:++this.attackOrder,releasing:false,channel,rate,root,bend,bendRange,fixed};
      } else {
        for (const [index,square] of this.psgVoices.entries()) {
          if (square && (e.match ? square.owner===e.owner &&
              (e.track===undefined || square.track===e.track) &&
              (e.key===undefined || square.key===e.key) &&
              (e.sequence===undefined || square.sequence===e.sequence) : square.id===e.id)) {
            if (square.env.stage!=='release') {
              updatePsgGain(square,this.trackControls[square.track]);
              square.env.release();
              writePsgLevel(square);
              changedSquares|=1<<index;
              if (square.env.stage==='idle') this.psgVoices[index]=null;
            }
          }
        }
        if (e.match) {
          let newest;
          for (const v of this.slots) {
            if (!v || v.releasing || v.owner!==e.owner || (e.track!==undefined && v.track!==e.track) ||
                (e.sequence!==undefined && v.sequence!==e.sequence)) continue;
            if (e.key===undefined) {
              v.releasing=true;
              v.channel.envelope.keyOff();
            } else if (v.key===e.key && (!newest || v.order>newest.order)) newest=v;
          }
          if (!newest) continue;
          e.id=newest.id;
        }
        const voice = this.slots.find(slot => slot?.id === e.id);
        if (voice) {
          voice.releasing = true;
          voice.channel.envelope.keyOff();
        }
      }
    }
    for (const voice of this.slots) if (voice && (!voice.fixed || ["pan","volume"].includes(this.pitchLfo[voice.track].target))) this.pitchLfo[voice.track].running=true;
    for (const voice of this.psgVoices) if (voice && !["pan","volume"].includes(this.pitchLfo[voice.track].target)) this.pitchLfo[voice.track].running=true;
    for (const lfo of this.pitchLfo) {
      if (!lfo.depth) {
        lfo.running=false;
        lfo.phase=0;lfo.offset=0;
        continue;
      }
      if (lfo.remaining) { lfo.remaining--; continue; }
      if (!lfo.running || !lfo.speed) continue;
      lfo.phase=(lfo.phase+lfo.speed)&255;
      const phase=lfo.phase;
      const triangle=phase<64 ? phase : phase<192 ? 128-phase : phase-256;
      const amount=Math.floor(triangle*lfo.depth/64);
      if (lfo.target==="pan" || lfo.target==="volume") lfo.gainOffset=amount;
      else lfo.offset=amount/16;
    }
    for (const [index,square] of this.psgVoices.entries()) {
      if (!square) continue;
      const env=square.env;
      const controls=this.trackControls[square.track];
      updatePsgPitch(square,index,controls,trackPitchOffset(controls,this.pitchLfo[square.track]));
      const edited=square.volume!==undefined && (square.volume!==controls.volume ||
        square.pan!==controls.pan || square.gainRevision!==controls.gainRevision);
      square.volume=controls.volume;
      square.pan=controls.pan;
      square.gainRevision=controls.gainRevision;
      let write=edited;
      const ticks=Number(!(changedSquares & (1<<index)))+Number(this.squareFrame===14);
      for (let tick=0;tick<ticks;tick++) {
        const stage=env.stage;
        if (stage==='sustain') {
          if (++square.sustainTicks<7) continue;
          square.sustainTicks=0;
          updatePsgGain(square,controls);
          env.sustain();
          if (index===2) write=true;
        } else {
          if (env.remaining===1) {
            updatePsgGain(square,controls);
            if (index===2) write=true;
          }
          env.tick();
          if (env.stage!==stage) write=true;
        }
      }
      if (write) writePsgLevel(square);
      if (env.stage==='idle') this.psgVoices[index]=null;
    }
    this.squareFrame=(this.squareFrame+1)%15;
    this.events.length = 0;
    for (const [i,voice] of this.slots.entries()) {
      if (!voice) continue;
      const controls = this.trackControls[voice.track];
      const pitchOffset=trackPitchOffset(controls,this.pitchLfo[voice.track]);
      if (!voice.fixed && ((voice.pitchOffset ?? 0)!==pitchOffset || voice.bend !== controls.bend || voice.bendRange !== controls.bendRange)) {
        voice.channel.readSample.setFrequency(keyFrequency(voice.rate,voice.playKey+pitchOffset,voice.root,controls.bend,controls.bendRange));
        voice.pitchOffset=pitchOffset;
        voice.bend = controls.bend;
        voice.bendRange = controls.bendRange;
      }
      voice.channel.master=this.pcmMaster;
      const {target,gainOffset}=this.pitchLfo[voice.track];
      voice.channel.advanceFrame(controls,target==="pan"?gainOffset:0,target==="volume"?gainOffset:0);
      if (voice.channel.envelope.stage === 'idle') this.slots[i] = null;
    }
  }
  // A is right, B is left for this configuration.
  render(a,b,squareStates,square2States,waveStates,noiseStates) {
    if (a.length !== b.length) throw new RangeError('Expected equal FIFO lengths');
    a.fill(0);
    b.fill(0);
    for (let start=0; start<a.length;) {
      if (!this.remaining) {
        this.beforeUpdate?.();
        this.advance();
        this.afterUpdate?.();
        this.remaining = this.frameLength;
      }
      const count = Math.min(this.remaining,a.length-start);
      for (let index=0;index<4;index++) {
        const states=index===0 ? squareStates : index===1 ? square2States : index===2 ? waveStates : noiseStates;
        if (!states) continue;
        const v=this.psgVoices[index];
        if (v && (v.output?.pitchWrite!==v.pitchWrite || v.output?.trigger!==v.trigger || v.output?.route!==v.route || v.output?.duty!==v.duty || (index===2 && v.output.waveLevel!==v.env.level)))
          v.output={id:v.id,pitchWrite:v.pitchWrite,route:v.route,nr43:v.nr43,waveLevel:index===2 ? v.env.level : undefined,points:v.points,sweep:v.sweep,hz:v.hz,duty:v.duty,track:v.track,velocity:v.velocity,register:v.register,trigger:v.trigger};
        states.fill(v?.output,start,start+count);
      }
      const right = this.voiceA.subarray(0,count);
      const left = this.voiceB.subarray(0,count);
      for (let slot=0;slot<this.slots.length;slot++) {
        const voice=this.slots[slot];
        if (!voice) continue;
        voice.channel.renderInto(right,left);
        if (voice.channel.readSample.finished) this.slots[slot]=null;
        for (let i=0;i<count;i++) {
          a[start+i] += right[i];
          b[start+i] += left[i];
        }
      }
      this.reverb.process(a.subarray(start,start+count),b.subarray(start,start+count));
      start += count;
      this.remaining -= count;
    }
  }
}
