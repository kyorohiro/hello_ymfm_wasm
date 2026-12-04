// SPDX-License-Identifier: BSD-3-Clause
import {SquareOutput} from './pcm-square.mjs';
import {Mp2kInstrument,clockHz} from './instrument.mjs';
class Mp2kProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.chip = new Mp2kInstrument({trackPresetsOnly:true});
    this.squareOutput=new SquareOutput();
    this.squareStates=[];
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
      else if (e.type === 'inspectTrack') this.inspectTrack=e.track;
      else if (e.type === 'inspectWav') this.inspectWav=e.wav;
      else if (e.type === 'sample') this.chip.sample = e.sample;
      else if (e.type === 'voices') this.chip.setVoiceLimit(e.count);
      else if (e.type === 'rate') {
        const oldDivider=this.chip.mode.divider;
        this.chip.setFrameLength(e.length);
        this.phase=Math.floor(this.phase*this.chip.mode.divider/oldDivider);
      }
      else if (e.type === 'reverb') this.chip.reverbDepth = e.depth;
      else if (e.type === 'pitchLfo') this.chip.setPitchLfo(e.track,e.speed,e.depth);
      else if (e.type === 'trackControl') this.chip.trackControls[e.track][e.control] = e.value;
      else if (e.type==='squareAdsr' && this.chip.square?.track===e.track) this.chip.square.env.edit(e.adsr);
      else if (e.type==='squareDuty' && this.chip.square?.track===e.track) this.chip.square.duty=e.duty;
      else if (e.type === 'trackSample') this.chip.trackSamples[e.track] = e.sample;
      else if (e.type === 'settings') this.chip.editSample(e.settings);
      else if (e.type === 'releaseNotes') this.chip.releaseNotes(e.owner,e.track,e.key);
      else if (e.on) this.chip.noteOn(e.id,e.track,e.key,e.priority,e.velocity,e.audition,e.owner);
      else this.chip.noteOff(e.id);
    };
  }
  startSequence(sequence) {
    this.sequence = sequence;
    let frame = 0, next = 0, first = 0;
    const results = [];
    this.chip.beforeUpdate = () => {
      first = next;
      while (next < sequence.events.length && sequence.events[next].frame === frame) {
        const e = sequence.events[next++];
        if (e.off) e.release=this.chip.releaseNotes(sequence.owner,e.track,e.key,sequence.sequence);
        else this.chip.noteOn(e.id,e.track,e.key,e.priority,e.velocity,false,sequence.owner,sequence.sequence);
      }
    };
    this.chip.afterUpdate = () => {
      for (let i=first; i<next; i++) {
        const e = sequence.events[i];
        if (e.inspect) {
          const id=e.off ? e.release.id : e.id;
          results.push({frame,voice:this.chip.slots.findIndex(v=>v && v.id===id)+1});
        }
      }
      frame++;
      if (next === sequence.events.length) {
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
    this.squareStates.length=count;
    this.chip.render(this.a.subarray(0,count),this.b.subarray(0,count),this.squareStates);
    let cursor = 0;
    for (let i=0;i<left.length;i++) {
      this.phase += clockHz;
      while (this.phase >= period) {
        this.phase -= period;
        this.squareState=this.squareStates[cursor];
        this.right = this.a[cursor]/128;
        this.left = this.b[cursor++]/128;
      }
      const square=this.squareState;
      const pulse=this.squareOutput.next(square,sampleRate);
      const controls=square && this.chip.trackControls[square.track];
      const level=square ? pulse*0.18*square.velocity*controls.volume/(127*127) : 0;
      left[i]=this.left+(controls ? level*Math.min(1,(127-controls.pan)/63) : 0);
      right[i]=this.right+(controls ? level*Math.min(1,controls.pan/64) : 0);
    }
    if (currentFrame >= this.nextPosition) {
      this.nextPosition = currentFrame + sampleRate/20;
      const wav=this.inspectWav;
      let newest;
      if (typeof wav==='string') for (const voice of this.chip.slots) {
        if (voice && voice.track===this.inspectTrack && voice.sample?.wav===wav && (!newest || voice.order>newest.order)) newest=voice;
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
      const sounding=this.chip.square;
      const stage=sounding?.env.stage,level=this.squareOutput.level;
      const sweepMuted=Boolean(sounding && this.squareOutput.sweepMuted);
      if (sweepMuted!==this.reportedSweepMute || sounding!==this.reportedSquare || sounding?.duty!==this.reportedDuty || stage!==this.reportedStage || level!==this.reportedLevel) {
        this.reportedSweepMute=sweepMuted;
        this.reportedStage=stage;this.reportedLevel=level;
        this.reportedSquare=sounding;this.reportedDuty=sounding?.duty;
        this.port.postMessage({type:'squareState',state:sounding && {track:sounding.track,key:sounding.key,duty:sounding.duty,stage,level,sweepMuted}});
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
