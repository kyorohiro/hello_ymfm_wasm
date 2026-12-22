// SPDX-License-Identifier: BSD-3-Clause
import {tempoAdjust5,updateMs5} from './timer5.js';
import {slideWrites, SoftwareVibrato} from './fm-note.js';

// Associate live delivery with the original register objects without
// adding scheduling data to the trace or the manual step interface.
const glidePlans=new WeakMap();
const glideUpdates=new WeakMap();

function gateWindow(gate,tempo){
  const first=Math.max(1,Math.ceil(gate.left/tempo));
  return {first,last:gate.fixed ? first : Math.max(1,Math.ceil((gate.left+256)/tempo))};
}
// Preview clock derived from the pinned VGMTrans V2 tempo interpretation.
export class AuditionClock {
  updateMs = 16;
  #rawTempo = 32;
  #adjust = 0;
  #offset = 0;
  set tempo(value) { this.#rawTempo=value; }
  get tempo() { return (this.#rawTempo+this.#offset)&0xffff; }
  get musicTempo5() {
    return {raw:this.#rawTempo,adjust:this.#adjust,offset:this.#offset,effective:this.tempo};
  }
  setTempoAdjust5(value) {
    this.#offset=tempoAdjust5(value);
    this.#adjust=value;
    return this.musicTempo5;
  }
  carry = 0;

  // A partial tick can latch TEMPO, but must not consume a timer interval.
  frameDelay({tick, instructions, tickComplete}) {
    while (this.nextTick < tick) {
      this.nextDelay([]);
      this.nextTick++;
    }
    if (tickComplete) {
      this.nextTick++;
      return this.nextDelay(instructions);
    }
    this.updateTempo(instructions);
    return 0;
  }

  nextTick = 0;

  updateTempo(instructions) {
    for (const row of instructions) {
      if (row.mnemonic === 'TEMPO') this.tempo = row.bytes[1] * 256 + row.bytes[2];
    }
  }

  nextDelay(instructions) {
    this.updateTempo(instructions);
    if (this.carry >= 256) {
      this.carry -= 256;
      return 0;
    }
    if (!this.tempo) return Infinity;
    const iterations = Math.ceil((256 - this.carry) / this.tempo);
    this.carry += iterations * this.tempo - 256;
    return iterations * this.updateMs;
  }
}

// A score tick may span several driver updates. Keep the raw score
// tick interface for inspection, but drive all playback paths from this clock.
export class PlaybackClock extends AuditionClock {
  #earlyOki;
  #starts = [];
  constructor(earlyOki=false) {
    super();
    this.#earlyOki = earlyOki;
  }

  // An effect may arrive between a music stop and its queued start.
  cancelOkiStart(voice) {
    this.#starts = this.#starts.filter(row=>row.slot !== 'OKI'+voice);
  }

  // 1941 queues the start pair for the following driver update, after FM.
  // Keep it out of the opcode list so stepping still fetches one instruction.
  #okiEvents(frame, effectMask) {
    if (!this.#earlyOki) return;
    const fmStep = !frame.subtick && !frame.tickComplete && frame.instructions[0]?.slot.startsWith('FM');
    const pending = [];
    for (const start of this.#starts) {
      if (start.timeMs > frame.timeMs || (start.timeMs === frame.timeMs && fmStep)) pending.push(start);
      else (frame.updates ??= []).push(start.timeMs === frame.timeMs ? {...start,tick:frame.tick} : start);
    }
    this.#starts = pending;
    for (const row of frame.instructions) {
      if (!row.okiPreview?.phrase) continue;
      // 1941 checks ownership after consuming the note and updating Tie.
      // Reject before queueing: a delayed start must not escape after release.
      if (effectMask & (1 << (Number(row.slot.slice(3))-1))) {
        row.okiPreview = {blocked:true,reason:'Effect owns this OKI voice · note skipped'};
        continue;
      }
      row.okiStop = true;
      this.#starts.push({...row,okiStop:false,okiStart:true,bytes:null,mnemonic:'OKI start',
        operands:[],tick:frame.tick,timeMs:frame.timeMs+16});
    }
  }

  #gates = new Map();
  #pitchUpdates = new Map();
  #pending = [];
  #boundary = [];
  #deferredPitch = [];
  #nextMs = 0;
  #passes = 0;
  #hostTick = null;
  #sameTick = false;
  // Each 5.x slot consumes at most one timed event per pass, even if
  // the effective increment exceeds the duration of the next note.
  #local = new Map();
  #index = 0;

  get nextMs() {
    if(this.#hostTick!==null)return (this.#passes+1)*this.updateMs;
    return this.#pending[this.#index]?.timeMs ?? this.#nextMs;
  }
  // Ask for the render lead only at a possible fetch. Pending gate,
  // slide and delayed start updates must still reach the worklet on time.
  needsOkiFeedback(score,slots) {
    return slots && !slots.idleForRecovery && !slots.mask && !this.hasUpdates
      && !this.#starts.length && score.ticksToFetch<=1;
  }
  get hasUpdates() { return this.#index < this.#pending.length; }

  #interval(tick,zeroWait=false,hostPass=false) {
    const origin = this.#nextMs;
    // Stop after one update when a zero wait needs another fetch.
    // Only advance other tracks if the shared tempo actually crossed a tick.
    let limit=zeroWait || hostPass ? 1 : Infinity;
    if(limit!==1){
      for(const wait of this.#local.values())
        limit=Math.min(limit,Math.max(1,Math.ceil(wait.left/this.tempo)));
    }
    this.#sameTick = (hostPass || this.tempo>0) && this.carry+limit*this.tempo<256;
    const delay = this.#sameTick ? limit*this.updateMs : this.nextDelay([]);
    const steps = Math.round(delay / this.updateMs);
    const start = this.#passes;
    this.#passes += steps;
    this.#nextMs = this.#passes * this.updateMs;
    if (this.#sameTick) this.carry+=steps*this.tempo;
    else this.nextTick++;
    this.#index = 0;
    this.#pending = [];
    if (delay > 16 && this.#starts.some(s=>s.timeMs===origin+16)) {
      this.#pending.push({tick,timeMs:origin+16,gateReleases:[],tickComplete:false,subtick:true,instructions:[]});
    }
    if (!Number.isFinite(delay)) return;
    for(const wait of this.#local.values()){
      // Exact zero bypasses the subtraction. A negative remainder carries
      // into the next event, including the tempo of its fetch update.
      wait.blocked=!steps;
      if (!steps) { wait.ticks=0; continue; }
      if(wait.left!==0)wait.left-=steps*this.tempo;
      const remaining=Math.max(0,Math.ceil(wait.left/256));
      wait.ticks=wait.remaining-remaining;
      wait.remaining=remaining;
    }
    if (!steps) return;
    const groups = new Map();
    for (const [slot,gate] of this.#gates) {
      const {first,last}=gateWindow(gate,this.tempo);
      for (let n=first;n<=Math.min(last,steps);n++) {
        const release = {slot,notePc:gate.pc,noteTick:gate.tick,
          tick:n===steps && !this.#sameTick ? tick+1 : tick, timeMs:(start+n)*this.updateMs,
          write:{register:8,value:Number(slot.slice(2))-1}};
        if(gate.plan && release.timeMs<=gate.plan.until)glideUpdates.set(release.write,gate.plan);
        if (n===steps) this.#boundary.push(release);
        else {
          if (!groups.has(n)) groups.set(n,[]);
          groups.get(n).push(release);
        }
      }
      gate.left -= steps * this.tempo;
      if (last <= steps) this.#gates.delete(slot);
    }
    for (const n of [...groups.keys()].sort((a,b)=>a-b)) {
      const gateReleases = groups.get(n).sort((a,b)=>a.write.value-b.write.value);
      if (n===1 && this.#pending.length) this.#pending[0].gateReleases = gateReleases;
      else this.#pending.push({tick,timeMs:(start+n)*this.updateMs,gateReleases,tickComplete:false,subtick:true,instructions:[]});
    }

    // Portamento advances once per driver update, even between logical ticks.
    // Fetching NOTE or REST replaces the slide step on that update.
    if (!this.#pitchUpdates.size) return;
    const byTime=new Map(this.#pending.map(frame=>[frame.timeMs,frame]));
    for (const [slot,slide] of this.#pitchUpdates) {
      for (let n=1;n<=steps;n++) {
        const boundary=n===steps && !this.#sameTick;
        const local=this.#local.get(slot);
        if (local ? n===steps && local.left<=0 :
            boundary && tick+1+Math.floor(this.carry/256)>=slide.until) break;
        const channel=Number(slot.slice(2))-1;
        const vibrato=slide instanceof SoftwareVibrato;
        const moving=vibrato && !!slide.slide;
        const {done,fmPreview}=vibrato ? {fmPreview:slide.step(channel)} : slideWrites(channel,slide,slide.version);
        if (!fmPreview) continue;
        const timeMs=(start+n)*this.updateMs;
        const event={slot,pc:slide.pc,tick:boundary?tick+1:tick,timeMs,mnemonic:vibrato && !moving?'Vibrato':'Glide',operands:[],fmPreview};
        if(slide.plan && timeMs<=slide.plan.until){
          for(const w of fmPreview.writes??[])glideUpdates.set(w,slide.plan);
        }
        if (n===steps) this.#deferredPitch.push(event);
        else {
          let frame=byTime.get(timeMs);
          if (!frame) {
            frame={tick,timeMs,gateReleases:[],tickComplete:false,subtick:true,instructions:[]};
            byTime.set(timeMs,frame);
            this.#pending.push(frame);
          }
          (frame.updates??=[]).push(event);
        }
        if (done) {
          this.#pitchUpdates.delete(slot);
          break;
        }
      }
    }
    if (this.#pending.length>1) this.#pending.sort((a,b)=>a.timeMs-b.timeMs);
  }

  #collectUpdates(releases) {
    while (this.hasUpdates) {
      const pending=this.#pending[this.#index++];
      releases.push(...pending.gateReleases);
      if (pending.updates) this.#deferredPitch.push(...pending.updates);
    }
    releases.push(...this.#boundary);
    this.#boundary = [];
  }

  advance(score, {single=false,live=false,effectMask=0,okiIdle=false,hostUpdates5=false}={}) {
    this.updateMs=score.fractionalGates ? updateMs5 : 16;
    // Latch the host offset only when the next music pass actually starts.
    // A host write between passes must also reach held notes and gate counters.
    const hostPass=hostUpdates5 && live && score.fractionalGates;
    if(this.#hostTick!==null){
      this.#interval(this.#hostTick,false,true);
      this.#hostTick=null;
    }
    if(!live)for(const slide of this.#pitchUpdates.values())if(slide.plan)slide.plan.sent=false;
    if (live && this.hasUpdates) {
      const update = this.#pending[this.#index++];
      if (update.updates) update.executionOrder=score.executionOrder;
      this.#okiEvents(update,effectMask);
      update.delay = this.nextMs - update.timeMs;
      return update;
    }
    const options={driverUpdate:true,sameTick:this.#sameTick,local:this.#local};
    // Sample before fetching new notes. sequenceClock also checks the
    // dispatched FM key mask, so a short gate can free a mixed score
    // even when no track explicitly executes REST.
    const recover=live && !single && !score.fractionalGates && okiIdle && !effectMask
      && !this.#starts.length && !score.tiePending;
    let frame = single ? score.stepInstruction(options) : score.stepTick(options);
    const releases = [];
    // With independent slot phases only the clock knows the next fetch.
    while(single && frame && !frame.fault && !frame.instructions.length && this.#local.size){
      this.#collectUpdates(releases);
      this.#interval(frame.tick);
      if(!Number.isFinite(this.#nextMs))break;
      frame=score.stepInstruction({...options,sameTick:this.#sameTick});
    }
    if (!frame) return null;
    if (score.version==='3.50' && effectMask) frame.effectMask=effectMask;
    if(recover){
      frame.fmRecoveryAllowed=true;
      if(score.version==='4.25')frame.okiIdleGap=true;
      if(this.#earlyOki)frame.okiStopGap=true;
    }
    const times = frame.updates && new Map();
    // Instruction stepping can jump across several wait-only ticks.
    for (;;) {
      times?.set(this.nextTick,this.#nextMs);
      this.#collectUpdates(releases);
      if (this.nextTick >= frame.tick) break;
      this.#interval(this.nextTick);
    }
    for (const update of frame.updates ?? []) update.timeMs = times.get(update.tick);
    {
      frame.executionOrder = score.executionOrder;
      // A single instruction may stop before another slot's release or glide.
      const limit = frame.tickComplete ? Infinity : frame.executionOrder.indexOf(frame.instructions[0].slot);
      const due = event => event.tick < frame.tick || frame.executionOrder.indexOf(event.slot) <= limit;
      frame.gateReleases = releases.filter(due);
      this.#boundary = releases.filter(event=>!due(event));
      if (frame.updates || this.#deferredPitch.length) {
        const slides = [...this.#deferredPitch,...(frame.updates ?? [])];
        frame.updates = slides.filter(due);
        this.#deferredPitch = slides.filter(event=>!due(event));
      }
    }
    frame.timeMs = this.#nextMs;
    this.#okiEvents(frame,effectMask);
    if (!score.fractionalGates && frame.instructions.some(row=>row.mnemonic === 'TEMPO')) {
      // TEMPO clears the shared fractional accumulator even on a same-value
      // write. Undo that fraction in every outstanding gate, keeping whole ticks.
      const phase = this.carry % 256;
      for (const gate of this.#gates.values()) gate.left += phase;
      this.carry -= phase;
    }
    this.updateTempo(frame.instructions);
    for (const row of frame.instructions) {
      if(score.fractionalGates){
        if(row.mnemonic==='END')this.#local.delete(row.slot);
        if(row.durationTicks!==undefined){
          const left=(this.#local.get(row.slot)?.left ?? -this.carry)+256*row.durationTicks;
          this.#local.set(row.slot,{left,ticks:0,remaining:row.durationTicks});
        }
      }
      if (score.fractionalGates && row.slot.startsWith('FM')) {
        if (row.mnemonic==='END') this.#pitchUpdates.delete(row.slot);
        else {
          const vib=this.#pitchUpdates.get(row.slot) ?? new SoftwareVibrato(score.version);
          vib.latch(row,frame.tick);
          this.#pitchUpdates.set(row.slot,vib);
        }
      }
      else if (row.slot.startsWith('FM')) {
        if (row.mnemonic==='NOTE' || row.mnemonic==='END') this.#pitchUpdates.delete(row.slot);
        if (row.fmPreview?.slide) this.#pitchUpdates.set(row.slot,
          {...row.fmPreview.slide,version:score.version,pc:row.pc,until:frame.tick+row.durationTicks});
        if (row.mnemonic==='REST' && this.#pitchUpdates.has(row.slot))
          this.#pitchUpdates.get(row.slot).until=frame.tick+row.durationTicks;
      }
      if (!row.fmGate) continue;
      this.#gates.delete(row.slot);
      if (!row.fmGate.enabled) continue;
      if (row.fmGate.fixed) {
        const wait=Math.max(0,this.#local.get(row.slot)?.left ?? row.fmGate.duration*256-this.carry);
        const left=Math.floor(wait*row.fmGate.factor/256);
        if (left) this.#gates.set(row.slot,{fixed:true,pc:row.pc,tick:frame.tick,left});
        continue;
      }
      const wait = Math.max(0,row.fmGate.duration - Math.floor(this.carry / 256));
      const left = Math.floor(wait * row.fmGate.factor / 256)*256 - this.carry%256;
      this.#gates.set(row.slot,{pc:row.pc,tick:frame.tick,left});
    }
    // A different track can rewrite TEMPO at its next fetch. Only promise
    // a release strictly before that boundary, using the live gate counter.
    if(!score.fractionalGates && live && frame.tickComplete && !frame.zeroWait && this.tempo && this.carry<256 && (this.#gates.size || this.#pitchUpdates.size)){
      const fetch=Math.ceil((score.ticksToFetch*256-this.carry)/this.tempo);
      // Plan both held and retriggered slides. Plan at most
      // 64 updates and never cross a possible tempo or note change.
      for(const row of frame.instructions){
        if(!row.fmPreview?.slide)continue;
        const slide=this.#pitchUpdates.get(row.slot);
        if(!slide || slide.pc!==row.pc)continue;
        const ch=Number(row.slot.slice(2))-1;
        const kc=row.fmPreview.writes.find(w=>w.register===40+ch);
        const copy={...slide}, pairs=[];
        for(let n=1;n<fetch && n<=64;n++){
          const {fmPreview,done}=slideWrites(ch,copy,score.version);
          if(!fmPreview.writes)break;
          pairs.push(fmPreview.writes.map(w=>w.value));
          if(done)break;
        }
        if(kc && pairs.length){
          slide.plan={pairs,until:frame.timeMs+pairs.length*16,sent:false};
          // Key Off precedes KC/KF on the same driver update. Include
          // repeats too, so late host releases cannot move the next note.
          const gate=this.#gates.get(row.slot);
          if(gate && gate.pc===row.pc){
            const {first,last:finalRelease}=gateWindow(gate,this.tempo);
            const last=Math.min(pairs.length,finalRelease);
            for(let n=first;n<=last;n++)pairs[n-1].push(true);
            if(first<=last)gate.plan=slide.plan;
          }
          glidePlans.set(kc,slide.plan);
        }
      }
      for(const [slot,gate] of this.#gates){
        if(gate.tick!==frame.tick)continue;
        const {first:steps}=gateWindow(gate,this.tempo);
        if(steps<fetch)(frame.gateMs??={})[Number(slot.slice(2))-1]=steps*16;
      }
    }
    if (frame.tickComplete && hostPass && this.carry<256 && !score.ended) {
      this.#hostTick=frame.tick;
    } else if (frame.tickComplete) {
      this.#interval(frame.tick,frame.zeroWait);
      if (this.#sameTick) frame.continuesTick=true;
    }
    frame.delay = this.nextMs - frame.timeMs;
    return frame;
  }
}

// Move a 2.00 Stop and the following start together. Never recover on
// the deferred start or on a batch that also starts another sample.
export function recoverOkiGap(frame,commands){
  if(frame.okiStopGap)return commands.length>0 && commands.every(byte=>byte<128);
  return !!frame.okiIdleGap && commands[0]>=128;
}

// Keep scheduling hints out of the logical register trace and manual steps.
export function scheduleGates(writes,frame){
  return writes.filter(w=>!glideUpdates.get(w)?.sent).map(write=>{
    const plan=glidePlans.get(write);
    if(plan){
      plan.sent=true;
      return {...write,glide:plan.pairs};
    }
    if(write.register!==8 || !(write.value&120))return write;
    if(frame.fmRecoveryAllowed)write={...write,fmRecoveryAllowed:true};
    const gateMs=frame.gateMs?.[write.value&7];
    return gateMs ? {...write,gateMs} : write;
  });
}

// Driver commands from the main CPU, separate from the score command stream.
// See VERIFICATION.md, SF2CE sound latch fades and direction changes.
export class Fade425 {
  command = null;
  speed = 0;
  active = false;
  phase = 0;
  fm = 0;
  oki = 0;

  advance(updates) {
    if (!updates || !this.active) return;
    const sum=this.phase+this.speed*updates;
    this.active=sum<=0xffff;
    this.phase=Math.min(sum,0xffff);
    const high=this.phase>>8;
    this.fm=(this.command===0xf8 ? 255-high : high)>>1;
    this.oki=this.fm>>2;
  }

  // Return true only when the driver also silences the music slots.
  send(command,speed) {
    if (![0xf8,0xf9].includes(command) || !Number.isInteger(speed) || speed<0 || speed>255)
      throw RangeError('Expected $F8 or $F9 and speed 0–255');
    if (!speed) {
      Object.assign(this,new Fade425());
      return false;
    }
    if (this.command===command) return false;
    this.command=command;
    this.speed=speed;
    if (this.active) {
      // Preserve the low byte and the effective levels until the next update.
      this.phase^=0xff00;
      if (command===0xf8) this.phase=Math.max(0xb000|(this.phase&255),this.phase);
      return false;
    }
    this.active=true;
    this.phase=command===0xf8?0xb000:1;
    if (command===0xf8) this.fm=88;
    return command===0xf8;
  }
}

// A fresh command from idle, measured in driver updates rather than score ticks.
export function fadeState425(command,speed,updates) {
  if (!Number.isSafeInteger(updates) || updates<0) throw RangeError('Invalid SF2CE fade update count');
  const fade=new Fade425();
  fade.send(command,speed);
  fade.advance(updates);
  const {active,phase,fm,oki}=fade;
  return {active,phase,fm,oki};
}
