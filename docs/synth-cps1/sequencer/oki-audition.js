// SPDX-License-Identifier: BSD-3-Clause
import {irqSeconds5,okiPairSeconds5} from './timer5.js';
import {nextEffect5,TempoPeers5} from './effect-clock5.js';
import {Oki6295AudioEngine} from '../../js/okim6295audioengine.js';
import {createKit} from '../kit.js';

export function createOkiAuditionRom() {
  const rom = createKit();
  // The duet selects phrase 11. Give it the original kick's ROM range.
  rom.copyWithin(11 * 8, 0, 8);
  return rom;
}

export function okiStartBytes(phrase, voice, attenuation) {
  if (!Number.isInteger(phrase) || phrase < 0 || phrase > 127 ||
      !Number.isInteger(voice) || voice < 1 || voice > 4 ||
      !Number.isInteger(attenuation) || attenuation < 0 || attenuation > 15)
    throw RangeError('Expected phrase 0–127, voice 1–4 and attenuation 0–15');
  return [0x80 | phrase, (0x10 << (voice - 1)) | attenuation];
}

// The retry follows the corresponding OKI track and odd FM neighbour.
export function effectRetryClocks(activeTracks=0) {
  return 719+38*activeTracks;
}

export function okiStopByte(voice) {
  if (!Number.isInteger(voice) || voice < 1 || voice > 4) throw RangeError('Expected voice 1–4');
  return 8 << (voice - 1);
}

// SF2CE 4.25, one BGM and individual effects. Use the driver's ownership
// snapshot at command dispatch, not the chip's instantaneous busy bits.
export function okiStop425(control, effectMask) {
  if (control !== 0xf2 && control !== 0xf7) throw RangeError('Expected $F2 or $F7');
  if (!Number.isInteger(effectMask) || effectMask < 0 || effectMask > 15)
    throw RangeError('Expected a four-bit effect ownership mask');
  const targets = control === 0xf2 ? effectMask : 15 ^ effectMask;
  return targets ? targets << 3 : null;
}

// One owner per physical slot. The saved effect is a restart record, not
// a stack. Only the current sample and its pending replacement are retained.
let serial = 0;
export class OkiSlots425 {
  constructor(rom) { this.rom=rom; this.reset(); }
  phraseLength(id) {
    if(!this.rom || id*8+6>this.rom.length)return 0;
    const address=i=>((this.rom[i]<<16)|(this.rom[i+1]<<8)|this.rom[i+2])&0x3ffff;
    const start=address(id*8), stop=address(id*8+3);
    return stop>start && stop<this.rom.length ? stop-start+1 : 0;
  }
  reset() {
    this.busy = 0;
    this.savedBusy = null;
    this.releasedMask = 0;
    this.pendingRelease = 0;
    this.update = null;
    this.retry = null;
    this.startup = null;
    this.firstPoll = null;
    this.alternatingPoll = null;
    this.fmGates = new Map();
    this.loopFm = new Map();
    this.loopOki = new Map();
    this.loopTick = null;
    this.ticket = null;
    this.reportedTicket = null;
    this.slots = Array.from({length:4},()=>({active:null,saved:null,priority:0}));
  }
  // The early driver does not predict music starts in busy. Require
  // a fresh worklet report before using a gap after a submitted batch.
  get idleForRecovery() {
    return !this.busy && this.reportedTicket===this.ticket;
  }
  get mask() {
    return this.slots.reduce((m,s,i)=>s.active ? m | (1<<i) : m,0);
  }
  state() {
    return structuredClone({savedBusyMask:this.savedBusy,effectMask:this.mask,busyMask:this.busy,slots:this.slots});
  }
  // Ignore delayed worklet reports from before a replacement, reset or Stop.
  sent() { return this.ticket = ++serial; }
  // $05D9 -> $D022. Instruction stepping can span several worklet reports.
  beginUpdate(tick) {
    if (this.update === tick) return;
    this.update = tick;
    this.savedBusy = this.busy;
    this.releasedMask = this.pendingRelease;
    this.pendingRelease = 0;
  }
  start({voice,phrase,attenuation},busy=this.busy) {
    const bit = 1<<(voice-1);
    const commands = busy & bit ? [okiStopByte(voice)] : [];
    this.busy |= bit;
    return commands.concat(okiStartBytes(phrase,voice,attenuation));
  }
  music(voice,phrase,attenuation) {
    return this.slots[voice-1].active ? [] : this.start({voice,phrase,attenuation},this.savedBusy ?? this.busy);
  }
  // A command for another voice changes the batch ticket but must leave
  // a completed handoff on this voice observable until the host catches up.
  revisions = [0,0,0,0];
  get hasLoops() { return this.slots.some(s=>s.active && s.saved); }
  refreshLoops(frame,fadeChanged) {
    const changed=this.loopTick===frame.tick && (this.loopFm.size>0 || this.loopOki.size>0);
    return this.mask && (fadeChanged || (this.hasLoops && changed)
      || frame.instructions.some(row=>row.mnemonic==='END'));
  }
  trackWork(tracks,limit) {
    let ordinary=0,update=0,waiting=0;
    for(let ch=0;ch<limit;ch++) {
      if(tracks.fm & (1<<ch)) {
        ordinary+=38;
        update+=this.loopFm.get(ch) ?? 376;
        waiting+=376;
      }
      if(!(ch&1) && (tracks.oki & (1<<(ch/2)))) {
        ordinary+=38;
        update+=this.loopOki.get(ch/2+1) ?? 182;
        waiting+=182;
      }
    }
    return {ordinary,update,waiting};
  }
  loopWork(voice,tracks,scan) {
    if(!scan)return {};
    const neighbour=2*(voice-1);
    const odd=!!(tracks.fm & (1<<neighbour));
    // The retry already includes 38 clocks per active track on normal
    // scans. On music updates replace that visit with the measured work.
    const same=!!(tracks.oki & (1<<(voice-1)));
    const retryWait=(odd ? 376-38 : 0)+(same ? 182-38 : 0);
    const retry=retryWait+(odd ? (this.loopFm.get(neighbour) ?? 376)-376 : 0)
      +(same ? (this.loopOki.get(voice) ?? 182)-182 : 0);
    return {music:{tick:this.loopTick,...this.trackWork(tracks,neighbour),retry,retryWait,scan}};
  }
  loopPairs(score,fade,live=false,fadeCarry=false) {
    const tracks=score?.loopTracks425?.();
    // Work after a retry still contributes to the next status poll.
    const scan=this.hasLoops && (tracks?.fm || tracks?.oki) ? this.trackWork(tracks,8) : null;
    return this.slots.flatMap(({active,saved},i)=>active && saved ?
      [{voice:i+1,revision:this.revisions[i],handoff:active!==saved,
        ...this.loopWork(i+1,tracks,scan),
        ...(live && scan && this.loopTick!=null && {liveTick:true}),
        ...((fade?.active || fadeCarry) && {fadeCommand:fade.command}),
        ...(fadeCarry && {fadeCarry:true}),
        retryClocks:effectRetryClocks(score?.effectTrackCount(i+1)),
        commands:this.loopCommands(saved)}] : []);
  }
  loopCommands({voice,phrase,attenuation}) {
    const pair=okiStartBytes(phrase,voice,attenuation);
    return pair.concat(pair);
  }
  startEffect(effect) {
    const commands = this.start(effect);
    return commands.concat(commands.slice(-2));
  }
  // Keep the raw request even if speculative host priority rejects it.
  // Only the audio clock knows whether an earlier request was read.
  oneShotRequest(voice,phrase,{priority=1,loop=false,attenuation=0}={}) {
    if(loop || !this.slots.every(slot=>slot.saved && slot.active))return;
    return {voice,phrase,priority,attenuation,savedPriority:this.slots[voice-1]?.saved?.priority};
  }
  effect(voice,phrase,{priority=1,loop=false,attenuation=0}={}) {
    okiStartBytes(phrase,voice,attenuation);
    if (!Number.isInteger(priority) || priority<0 || priority>255 || typeof loop!=='boolean')
      throw RangeError('Expected priority 0–255 and a boolean loop flag');
    this.firstPoll=null;
    const slot = this.slots[voice-1];
    const effect = {voice,phrase,attenuation,priority,loop};
    this.deferred=false;
    if (priority<slot.priority) {
      if (slot.active && loop && priority && priority>=(slot.saved?.priority ?? 0)) {
        slot.saved=effect;
        this.deferred=true;
        this.revisions[voice-1]++;
      }
      return [];
    }
    this.revisions[voice-1]++;
    if (loop) slot.saved = priority ? effect : null;
    else if (slot.saved?.priority===priority) slot.saved=null;
    if (this.retry?.voice === voice) this.retry = null;
    slot.active=effect;
    slot.priority=priority;
    return this.startEffect(effect);
  }
  poll(ticket,busy,localMask=0,resumed=0,overwrite) {
    if (!ticket || ticket!==this.ticket) return [];
    for(const voice of overwrite?.voices ?? []){
      const slot=this.slots[voice-1];
      const effect=overwrite.effects.find(item=>item.voice===voice);
      if(slot.saved){
        slot.active=effect ?? slot.saved;
        slot.priority=slot.active.priority;
        if(effect && slot.priority===slot.saved.priority)slot.saved=null;
      }
    }
    this.reportedTicket=ticket;
    this.busy=busy&15;
    const restarts=[];
    this.slots.forEach((slot,i)=>{
      if (slot.saved && (localMask & resumed & (1<<i))) {
        slot.active=slot.saved;
        slot.priority=slot.saved.priority;
      }
      if (!slot.active || ((this.busy|localMask) & (1<<i))) return;
      slot.active=slot.saved;
      if (!slot.active) this.pendingRelease |= 1<<i;
      slot.priority=slot.active?.priority ?? 0;
      if (slot.active) restarts.push({voice:i+1,commands:this.startEffect(slot.active,true)});
    });
    return restarts;
  }
  stop(voice) {
    this.firstPoll=null;
    if (voice !== undefined && this.retry?.voice === voice) this.retry = null;
    const command=voice===undefined ? okiStop425(0xf2,this.mask) : okiStopByte(voice);
    this.slots.forEach((slot,i)=>{
      if (voice!==undefined && voice!==i+1) return;
      slot.active=slot.saved=null;
      // Individual $F5/$F6 leave the priority behind on SF2CE.
      if (voice===undefined || voice<=2) slot.priority=0;
    });
    if (command===null) return [];
    this.busy &= ~(command>>3);
    return [command];
  }
}


// 1941 shares priority and loop retention with SF2CE. Only effects use
// these slots here. The playback clock handles deferred BGM starts.
export class OkiSlots200 extends OkiSlots425 {
  loopCommands({voice,phrase,attenuation}) {
    return okiStartBytes(phrase,voice,attenuation);
  }
  effect(voice,phrase,settings={}) {
    const commands=super.effect(voice,phrase,settings);
    // Priority zero triggers the chip but leaves $D084–87 clear for BGM.
    if (commands.length && settings.priority===0) this.slots[voice-1].active=null;
    return commands;
  }
  startEffect({voice,phrase,attenuation},restart=false) {
    this.busy |= 1<<(voice-1);
    const pair = okiStartBytes(phrase,voice,attenuation);
    return restart ? pair : [okiStopByte(voice),...pair];
  }
  stop(voice) {
    // $F2 stops owned voices individually. A targeted stop is a Synth control.
    if (voice !== undefined) okiStopByte(voice);
    const commands=[];
    this.slots.forEach((slot,i)=>{
      if (voice === undefined ? !slot.active : voice !== i+1) return;
      commands.push(okiStopByte(i+1));
      slot.active=slot.saved=null;
      slot.priority=0;
      this.busy &= ~(1<<i);
    });
    return commands;
  }
}

// Offline BGM-only replay. Count chip clocks instead of rendering silence
// between events. The audition worklet uses 1 MHz with pin 7 high.
export function replaySlots(mode,version,rom) {
  if (mode === undefined || mode === 'manual') return;
  if (mode === 'driver' && (version === '2.00' || version === '3.50' || version.startsWith('5.'))) return;
  if (mode !== 'driver' || version !== '4.25') throw Error('OKI driver mode requires version 4.25');
  const ends = [0,0,0,0];
  class ReplaySlots extends OkiSlots425 {
    seek(sample) {
      this.now = Math.floor(sample*1000000/(44100*132));
      this.busy = ends.reduce((mask,end,i)=>end>this.now ? mask|(1<<i) : mask,0);
    }
    // Only an accepted start replaces the physical sample. A BGM note
    // blocked by an effect must not extend the effect's lifetime.
    start(event,busy) {
      const {voice,phrase}=event;
      ends[voice-1] = this.now + 2*this.phraseLength(phrase);
      return super.start(event,busy);
    }
  }
  return new ReplaySlots(rom);
}

// Magic Sword's direct OKI requests ($80/$81) are separate from the
// priority song header. The saved loop is a single replacement record.
export class OkiSlots350 extends OkiSlots425 {
  reset() {
    super.reset();
    clearTimeout(this.restartTimer);
    this.restartTimer=null;
  }
  // Keep SF2CE worklet timing and speculative one-shot handling out of 3.50.
  loopPairs() { return []; }
  oneShotRequest() { return undefined; }
  refreshLoops() { return false; }

  startEffect(effect) {
    const slot=this.slots[effect.voice-1];
    slot.pending=false;
    this.busy |= 1<<(effect.voice-1);
    return [okiStopByte(effect.voice),...this.loopCommands(effect)];
  }

  scan(busy,started=0) {
    this.busy=busy & 15;
    const groups=[];
    this.slots.forEach((slot,i)=>{
      const bit=1<<i;
      if (!slot.active || (started & bit)) return;
      if (slot.pending) {
        groups.push({voice:i+1,commands:this.startEffect(slot.active)});
      } else if (!(this.busy & bit)) {
        slot.active=slot.saved;
        slot.priority=slot.active?.priority ?? 0;
        slot.pending=!!slot.active;
      }
    });
    // A single scan queues one combined stop before all repeated pairs.
    if (groups.length>1) {
      let mask=0;
      for (const group of groups) mask |= group.commands.shift();
      groups[0].commands.unshift(mask);
    }
    return groups;
  }

  poll(ticket,busy) {
    if (!ticket || ticket!==this.ticket) return [];
    this.reportedTicket=ticket;
    return this.scan(busy);
  }

  // An idle chip need not report again. Schedule the second scan using
  // the preview interval. Replacement, stop or reset invalidates pending starts.
  resumePending(send) {
    if (this.restartTimer!==null || !this.slots.some(s=>s.pending)) return;
    this.restartTimer=setTimeout(()=>{
      this.restartTimer=null;
      const groups=this.scan(this.busy);
      if (groups.length) send(groups);
    },16);
  }

  stop(voice) {
    if (voice!==undefined) okiStopByte(voice);
    const mask=voice===undefined ? this.mask : 1<<(voice-1);
    this.slots.forEach((slot,i)=>{
      if (mask & (1<<i)) Object.assign(slot,{active:null,saved:null,priority:0,pending:false});
    });
    this.busy &= ~mask;
    return mask ? [mask<<3] : [];
  }
}

export function effectRecord5(voice,phrase,{priority=1,loop=false,attenuation=1}={}) {
  const [,command]=okiStartBytes(phrase,voice,attenuation);
  if(!Number.isInteger(priority)||priority<0||priority>255||typeof loop!=='boolean')
    throw RangeError('Expected priority 0–255 and a boolean loop flag');
  return [loop ? 129 : 128,phrase,command,priority];
}

// 5.x scans in slot order. Only one slot may send a command per scan.
// A start must be acknowledged busy on a later scan before it can finish.
export class OkiPoll5 {
  slots=Array(4).fill(null);
  next=null;

  // Direct effect ownership outlives the busy bit until the track pass.
  priorities=Array(4).fill(null);
  effects=Array(4).fill(null);
  scans=0;
  songs=Array(4).fill(null);
  tempo=32;

  peers=new TempoPeers5();

  loadSong({tracks,priority,fm},frame=0,rate=44100) {
    this.peers.load(fm,priority);
    if(fm?.length && this.next===null)this.next=frame+rate*irqSeconds5;
    for(const {index:i,events} of tracks){
      if(priority<(this.priorities[i]??0))continue;
      this.priorities[i]=priority;
      this.songs[i]={events,cursor:0,wait:0};
      this.effects[i]={voice:i+1,priority,sequence:true,loop:false};
      this.slots[i]={phase:255};
      if(this.next===null)this.next=frame+rate*irqSeconds5;
    }
  }

  // The driver fetches at most one timed instruction per track pass.
  // Overshoot carries into the next wait, including fractional ticks.
  advanceSongs() {
    this.peers.advance(this);
    let changed=false;
    for(let i=0;i<4;i++){
      const track=this.songs[i];
      if(!track)continue;
      const event=nextEffect5(this,track);
      if(!event)continue;
      changed=true;
      if(event.end){
        this.songs[i]=this.effects[i]=this.priorities[i]=null;
        this.slots[i]={phase:255};
        continue;
      }
      const owner=this.effects[i];
      owner.pc=event.pc;
      if(event.phrase!==undefined){
        owner.phrase=event.phrase;
        owner.attenuation=8-event.volume;
        this.slots[i]={phase:1,pair:okiStartBytes(event.phrase,i+1,owner.attenuation)};
      }
    }
    return changed;
  }

  stopEffects(target) {
    if(target===undefined)this.peers.slots=[];
    let mask=0;
    for(let i=0;i<4;i++){
      if(this.priorities[i]===null || (target!==undefined && target!==i+1))continue;
      this.songs[i]=this.slots[i]=this.effects[i]=this.priorities[i]=null;
      mask|=8<<i;
    }
    return mask;
  }

  requestEffect(record,origin,frame=0,rate=44100,directId) {
    if(record?.length!==4 || !Array.from(record).every(v=>Number.isInteger(v)&&v>=0&&v<=255))
      throw RangeError('Expected four direct effect bytes');
    const [flags,phrase,command,priority]=record;
    const index=[16,32,64,128].indexOf(command&240);
    if(!(flags&128)||index<0)throw RangeError('Expected a direct effect targeting one OKI voice');
    if(this.priorities[index]!==null && priority<this.priorities[index])return false;
    this.songs[index]=null;
    this.priorities[index]=priority;
    this.effects[index]={voice:index+1,phrase:phrase&127,priority,loop:!!(flags&127),attenuation:command&15};
    if(directId!==undefined)this.effects[index].directId=directId;
    this.queue(index,[phrase|128,command],origin,frame,rate,!!(flags&127));
    return true;
  }

  updateTracks(retire) {
    for(let i=0;i<4;i++)if(!this.slots[i]&&!this.songs[i]){
      const id=this.effects[i]?.directId;
      if(id!==undefined)retire?.(id);
      this.effects[i]=this.priorities[i]=null;
    }
  }

  canDelayPass({retrigger,count}){
    if(!retrigger)return this.next===null;
    // Only postpone an acknowledged BGM group. Never move a pending
    // bus byte, another slot's request or the effect clock.
    return !this.trigger && this.resumeAt===null && !this.effects.some(Boolean) &&
      !this.peers.slots.some(Boolean) &&
      this.slots.every((slot,i)=>i<count ? slot?.phase===3 : !slot);
  }

  followAt=null;
  resumeAt=null;
  nextPoll(rate){
    if(this.followAt!==null){
      const at=this.followAt;
      this.followAt=null;
      return at;
    }
    const at=this.resumeAt ?? this.next+rate*irqSeconds5;
    this.resumeAt=null;
    return at;
  }

  request(index,pair,origin,frame=0,rate=44100,timing=null) {
    if(this.priorities[index]!==null)return false;
    if(index===0 && timing?.clocks>7168 && this.canDelayPass(timing)){
      const loadClocks=timing.clocks;
      this.next=frame+rate*loadClocks/3579545;
      // A pending track pass can occupy the next IRQ(s). Keep the
      // original phase when returning to the grid after the delayed scan.
      if(timing.followClocks)this.followAt=frame+rate*timing.followClocks/3579545;
      const last=timing.followClocks ?? loadClocks;
      this.resumeAt=frame+rate*irqSeconds5*(1+Math.floor((last+26)/7168));
    }
    this.queue(index,pair,origin,frame,rate,false);
    return true;
  }

  queue(index,pair,origin,frame,rate,repeat) {
    // Eight Timer B scans per 5.x update. Keep fractional frames.
    if(this.next===null)this.next=frame+rate*irqSeconds5;
    this.slots[index]={pair,origin,phase:1,repeat};
  }

  // Round the two bus deadlines separately. The interval can straddle a
  // sample or an audio block even at 44.1 kHz.
  trigger=null;
  get nextBus(){return this.trigger?.at ?? this.next;}

  service(rate,busy,write){
    if(this.trigger){
      const {value,origin}=this.trigger;
      this.trigger=null;
      write(value,origin);
      return false;
    }
    const group=this.scan(busy);
    if(group){
      const [select,start]=group.commands;
      write(select,group.origin);
      if(start!==undefined)
        this.trigger={at:this.next+rate*okiPairSeconds5,value:start,origin:group.origin};
    }
    return true;
  }

  scan(busy) {
    for(let i=0;i<4;i++){
      const slot=this.slots[i];
      if(!slot)continue;
      const playing=busy&(1<<i);
      if(slot.phase===255){
        if(playing)return {commands:[8<<i]};
        this.slots[i]=null;
      }else if(slot.phase===3){
        if(!playing){
          if(slot.repeat)slot.phase=1;
          else this.slots[i]=null;
        }
      }else if(slot.phase===2 && playing){
        slot.phase=3;
      }else{
        const start=slot.phase===1 && !playing;
        slot.phase=start?2:1;
        return {commands:start?slot.pair:[8<<i],origin:slot.origin};
      }
    }
  }
}

// Offline replay uses the same chip and polling state as the audio worklet.
export class OkiReplay5 extends OkiPoll5 {
  frame=0;
  chip=new Oki6295AudioEngine({clock:0x80000000+1000000,outputSampleRate:44100});

  constructor(rom) {
    super();
    this.chip.loadOki6295Rom(rom);
  }

  advance(end,writes) {
    while(this.nextBus!==null && Math.round(this.nextBus)<=end){
      const sample=Math.round(this.nextBus);
      this.chip.processFrames(sample-this.frame);
      this.frame=sample;
      const scanned=this.service(44100,this.chip.readStatus(),(value,origin)=>{
        this.chip.command(value);
        writes.push({...origin,sample,chip:'MSM6295',register:0,value});
      });
      if(scanned)this.next=this.slots.some(Boolean) ? this.nextPoll(44100) : null;
    }
    if(this.next===null && end>this.frame){
      // Keep the sample clock running over silent gaps without allocating PCM.
      this.chip.phase=(this.chip.phase+(end-this.frame)*this.chip.clock/(132*44100))%1;
      this.frame=end;
    }
  }
}
