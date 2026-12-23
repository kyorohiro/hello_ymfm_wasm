import {SequenceQueue,createChipTimeline,sf2ceElapsed,sf2ceLoopTiming,sf2cePeriod,sf2ceStopDelay,sf2ceDispatch,sf2ceRetryShift,sf2ceReplacementTiming,sf2ceJointEffects,sf2ceEffectBurst,nextLatch,sf2cePoll} from './timed-audio.js';
import {scansPerUpdate5} from './sequencer/timer5.js';
import {OkiPoll5,okiStartBytes} from './sequencer/oki-audition.js';
import {writePerformanceCommand} from './pcm-performance.js';
import {Oki6295AudioEngine} from '../js/okim6295audioengine.js';

class OkiProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.chip = new Oki6295AudioEngine({clock:0x80000000 + 1000000, outputSampleRate:sampleRate});
    this.scan=[];
    this.returnStarted=false;
    this.queued=[];
    this.cooldown=0;
    this.resumed=0;
    this.loops=[];
    this.pendingTicks=[];
    this.restarts=[];
    this.sequence=new SequenceQueue();
    this.renderedFrames=0;
    this.naturalEnd=Array(4).fill(Infinity);
    this.applyBatch=data=>this.receiveBatch(this.checkMusicStop(data));
    this.gates=new Map();
    this.commands=[];
    this.timeline=createChipTimeline('msm6295',(_r,v,owner)=>{
      this.commands.push(this.command(v,true,owner));
    },(name,scope)=>{
      const matches=gate=>gate && (name===undefined||gate.patternName===name) && (!scope?.owner||gate.owner===scope.owner);
      if(matches(this.pendingOwner)){this.chip.pending=-1;this.pendingOwner=null;}
      for(const [voice,gate] of this.gates){
        if(matches(gate)){
          this.chip.voices[voice].playing=false;this.chip.voices[voice].output=0;
          this.gates.delete(voice);
        }
      }
    },this.port);
    this.port.onmessage = ({data}) => {
      if(!this.sequence.receive(data,this.auditionPaused,this.applyBatch))this.receiveBatch(data);
    };
  }
  checkMusicStop(data) {
    // Only a single scheduled 4.25 music restart has a 160-clock gap
    // followed by one retry. Never rewrite effects or multi-voice timing.
    const {commands:c,retries:r}=data;
    if(c?.length!==5 || r?.length!==2 || r[0].offset!==1 || r[0].clocks!==160 ||
       r[1].offset!==3 || data.oneShot || data.groupStop || data.loops?.length ||
       this.loops.length || this.queued.length || c[1]!==c[3] || c[2]!==c[4])return data;
    const voice=[8,16,32,64].indexOf(c[0]);
    if(voice<0 || (c[2]>>4)!==(1<<voice) || this.chip.voices[voice].playing)return data;
    // A saved busy bit can legitimately outlive the sample. Keep the
    // original decision within one driver update of the natural end.
    if(this.renderedFrames-this.naturalEnd[voice]<sampleRate*0.016)return data;
    return {...data,commands:c.slice(1),retries:[{offset:2,clocks:r[1].clocks}]};
  }
  receiveBatch(data) {
    if (data.sequencePoll!==undefined) {
      this.report(true);
      this.port.postMessage({sequencePolled:data.sequencePoll});
      return;
    }
    if ('epoch' in data) {
      if(this.poll5?.trigger)this.chip.pending=-1;
      this.effectTicket5=undefined;
      this.poll5=null;
      this.epoch = data.epoch;
      this.ticket = undefined;
      this.naturalEnd.fill(Infinity);
      this.queued.length=0;
      this.restarts.length=0;
      this.setLoops([]);
      if (!data.rom) this.chip.reset();
    }
    if ('auditionPaused' in data) {
      this.auditionPaused = data.auditionPaused;
      if (this.auditionPaused) this.report(true);
      return;
    }
    if(this.timeline.receive(data)){if(data.clearTimeline)this.chip.pending=-1;return;}
    // SF2CE finishes all starts from the same idle poll before reading $F2.
    // The latch read precedes the next poll even after the last retry.
    const deferStop=data.groupStop && this.returnStarted;
    const overrun=this.overrun;
    // setLoops clears queued timing when the stop retires the group.
    const upcoming=overrun && (this.pendingTicks[0] ?? this.loops);
    const next=upcoming?.[0]?.music?.tick!==this.lastLoopTick ? upcoming : undefined;
    const dispatch=remaining=>sf2ceDispatch(remaining,overrun.group,overrun.mask,overrun.poll,
      overrun.late,overrun.phase,next?.[0]);
    const pending=data.groupStop && this.scan.filter(event=>event.poll?.started);
    const first=overrun?.first;
    const elapsedNow=first && overrun.poll.interval+(overrun.extension ?? 0)-this.untilPoll*3579545/sampleRate;
    const target=data.oneShot?.voice;
    const read=target && first && nextLatch(elapsedNow,0);
    const overwrite=target && first && elapsedNow<first.read;
    const distinct=target && first && elapsedNow>first.read;
    const burst=(distinct || overwrite) && read<overrun.poll.interval &&
      data.oneShot.priority>data.oneShot.savedPriority;
    const joint=distinct && !burst && first.requests.length===1 &&
      first.requests[0].group.voice===4 && (target===1 || target===4);
    const replacement=target && this.returnStarted && overrun?.mask===15 &&
      this.loops.find(g=>g.voice===target && g.music && (!g.handoff ||
        ((joint || burst || overwrite) && first.requests.some(r=>r.group.voice===target))));
    if(replacement && (overwrite || burst)){
      // Only the last host write in each latch window reaches the driver.
      // Keep the priority of any earlier read on this slot, even when
      // the latest speculative host decision was based on a lost write.
      if(overwrite){
        const prior=first.requests.pop().group.voice;
        first.discarded.add(prior);
        this.queued=this.queued.filter(event=>!(event.mask & (1<<(prior-1))));
      }
      if(first.discarded.size){
        const {voice,phrase,priority,attenuation,savedPriority}=data.oneShot;
        const winners=new Map();
        for(const r of first.requests)if(r.commands.length)winners.set(r.group.voice,r.effect);
        const accepted=priority>=(winners.get(voice)?.priority ?? savedPriority);
        if(accepted)winners.set(voice,{voice,phrase,priority,attenuation,loop:false});
        const loops=data.loops.filter(g=>g.voice!==voice || !accepted || priority!==savedPriority)
          .map(g=>g.voice===voice || first.discarded.has(g.voice) ?
            {...g,handoff:winners.has(g.voice)} : g);
        data={...data,loops,commands:accepted ? okiStartBytes(phrase,voice,attenuation) : []};
        this.overwrite={voices:[...first.discarded],effects:[...winners.values()]};
      }
    }
    const inFlight=replacement && this.scan.slice();
    if (data.commands) {
      this.ticket=data.ticket;
      if(this.overwrite || !data.oneShot || data.commands.length)this.setLoops(data.loops ?? []);
    }
    if(data.effect5 || (data.endSequence && this.poll5)){
      const {record,song,target,ticket}=data.effect5 ?? {};
      if(record||song){
        this.poll5??=new OkiPoll5();
        this.effectTicket5=ticket;
        if(song){
          const firstPass=!this.poll5.songs.some(Boolean) && !this.poll5.peers.slots.some(Boolean);
          this.poll5.loadSong(song,this.renderedFrames,sampleRate);
          // Both clocks start on the trigger, even for a single-chip score.
          if(firstPass){
            this.poll5.scans=0;
            this.poll5.advanceSongs();
          }
        }
        else this.poll5.requestEffect(record,null,this.renderedFrames,sampleRate,data.effect5.directId);
      }else{
        const stop=this.poll5?.stopEffects(target);
        if(stop){
          // A host stop between the two bytes must not be read as volume.
          if(this.poll5.trigger){
            this.command(this.poll5.trigger.value,false);
            this.poll5.trigger=null;
          }
          this.command(stop,false);
        }
      }
      this.reportEffects5();
      return;
    }
    if(data.requests5?.length){
      this.poll5??=new OkiPoll5();
      if(this.poll5.effects.some((e,i)=>e&&!e.sequence&&!this.poll5.slots[i])){
        this.retireDirect5();
        this.reportEffects5();
      }
      data.requests5.forEach((index,i)=>this.poll5.request(index,data.commands.slice(i*2,i*2+2),null,this.renderedFrames,sampleRate,data.passTiming5));
      return;
    }
    if (data.rom) {
      this.poll5=null;
      if (!data.extended) this.chip.reset();
      this.chip.loadOki6295Rom(data.rom);
      if(data.notifyReady)this.port.postMessage({romReady:true});
    } else if (data.voiceMutes) {
      data.voiceMutes.forEach((muted,i) => this.chip.setVoiceMuted(i,muted));
    } else if('codeAttenuation' in data || 'codeSamples' in data){
      if('codeAttenuation' in data)this.codeAttenuation=data.codeAttenuation;
      if('codeSamples' in data)this.codeSamples=data.codeSamples;
    } else if(data.code){
      const commands=data.commands.map(byte=>this.command(byte,true));
      this.port.postMessage({commands});
    } else if(replacement) {
      // The Z80 finishes the interrupted scan, including the old revision.
      // A rejected request still costs time at the first latch read.
      const scale=sampleRate/3579545;
      const remaining=this.untilPoll/scale-(overrun.extension ?? 0);
      const elapsed=overrun.poll.interval-remaining;
      this.scan=inFlight;
      for(const event of this.scan){
        const shift=overwrite ? 0 : sf2ceRetryShift(elapsed,event.triggerClock,overrun.late);
        if(shift){
          event.triggerClock+=shift;
          event.delay=Math.round((event.triggerClock-elapsed)*scale);
        }
      }
      const equal=!(this.loopMask & (1<<(replacement.voice-1)));
      const {voice,phrase,priority,attenuation}=data.oneShot;
      const request={group:replacement,equal,commands:data.commands,
        effect:{voice,phrase,priority,attenuation,loop:false}};
      const {delay,phase}=dispatch(remaining);
      const boundary=elapsed+delay;
      let writes=[];
      overrun.first=null;
      if(burst){
        first.requests.push(request);
        const schedule=sf2ceEffectBurst(first.boundary,first.requests);
        writes=schedule.writes;
        // Recompute from the original poll so overwrites do not charge
        // the same host request twice. Keep the timer debt for recovery.
        const poll=sf2cePoll(overrun.group,0,15,4,true,0,0,{dispatch:schedule.dispatchWork});
        overrun.extension=poll.interval-overrun.poll.interval;
        this.untilPoll=(poll.interval-elapsed)*scale;
        this.pollLate=poll.late;
        this.startWork=schedule.startWork;
        if(first.requests.length<3)overrun.first={...first,read};
      } else if(joint){
        writes=sf2ceJointEffects(first.boundary,first.requests[0],request,overrun.poll,read);
      } else if(data.commands.length){
        writes=[{...request,times:sf2ceReplacementTiming(boundary,replacement,equal,
          overrun.late,phase,next?.find(g=>g.voice===replacement.voice))}];
        if((!first || overwrite) && overrun.starts===4 && !overrun.phase &&
            !overrun.late && phase===1 && !equal){
          overrun.first={requests:[request],boundary,read:nextLatch(elapsed,0),
            discarded:new Set()};
        }
      }
      const replaced=writes.reduce((mask,w)=>mask|(1<<(w.group.voice-1)),0);
      this.queued=this.queued.filter(event=>!(event.mask & replaced));
      for(const {group,commands,times} of writes){
        const mask=1<<(group.voice-1);
        const [stop,start,retry]=times.map(clock=>Math.round((clock-elapsed)*scale));
        const [select,trigger]=commands.slice(-2);
        this.queued.push({select:mask<<3,mask,delay:stop},
          {select,trigger,mask,delay:start,replacement:true},{select,trigger,mask,delay:retry,replacement:true});
      }
      this.queued.sort((a,b)=>a.delay-b.delay);
    } else if(deferStop || pending?.length) {
      const stop=data.commands[0], mask=stop>>3;
      this.queued=this.queued.filter(event=>!(event.mask & mask));
      const remaining=this.untilPoll*3579545/sampleRate;
      const elapsed=overrun && overrun.poll.interval-remaining;
      let last=0;
      for(const {group,delay,retry,triggerClock} of pending){
        const at=retry?2:0;
        const select=group.commands[at],trigger=group.commands[at+1];
        const shift=overrun ? sf2ceRetryShift(elapsed,triggerClock,overrun.late) : 0;
        const due=shift ? Math.round((triggerClock+shift-elapsed)*sampleRate/3579545) : delay;
        last=Math.max(last,due);
        this.queued.push({select,trigger,mask:1<<(group.voice-1),delay:due});
      }
      const delay=overrun ? dispatch(remaining).delay
        : sf2ceStopDelay(remaining);
      const due=Math.round(delay*sampleRate/3579545);
      this.queued.push({select:stop,mask,delay:Math.max(last,due)});
      this.queued.sort((a,b)=>a.delay-b.delay);
    } else this.writeBatch(data.commands,data.retries);
    this.report(true);
  }
  writeBatch(commands,retries=[]) {
    if(!this.queued.length && !retries.length) {
      for(const byte of commands)this.command(byte,false);
      return;
    }
    // Driver batches contain whole select/trigger pairs or single stops.
    // Keep later voices behind the preceding retry in dispatch order.
    let clocks=0, retry=0, targets=0;
    const events=[];
    for(let i=0;i<commands.length;) {
      if(retries[retry]?.offset===i)clocks+=retries[retry++].clocks;
      const select=commands[i++];
      const trigger=select&128 ? commands[i++] : undefined;
      const mask=trigger===undefined ? (select>>3)&15 : trigger>>4;
      targets|=mask;
      if(clocks) {
        const elapsed=sf2ceElapsed(clocks,commands,retries[0]?.phase);
        events.push({select,trigger,mask,delay:Math.round(sampleRate*elapsed/3579545)});
      }
      else {
        this.command(select,false);
        if(trigger!==undefined)this.command(trigger,false);
      }
    }
    // A later stop or replacement supersedes only the affected slot.
    this.queued=this.queued.filter(e=>!(targets&e.mask)).concat(events).sort((a,b)=>a.delay-b.delay);
  }
  command(byte,code,owner){
    const before=this.chip.readStatus();
    const result=code?writePerformanceCommand(this.chip,byte,this.codeSamples,this.codeAttenuation):byte;
    if(!code)this.chip.command(byte);
    this.pendingOwner=this.chip.pending>=0?owner:null;
    const after=this.chip.readStatus();
    for(let i=0;i<4;i++)if((before^after)&(1<<i)){
      const voice=this.chip.voices[i];
      this.naturalEnd[i]=voice.playing ? this.renderedFrames+
        Math.ceil((voice.count-this.chip.phase)*132*sampleRate/this.chip.clock) : Infinity;
      if(owner && (after&(1<<i)))this.gates.set(i,owner);
      else this.gates.delete(i);
    }
    return result;
  }
  setLoops(loops) {
    // SF2CE uses timer A ($C8:0), 1941 timer B ($F5).
    if(!loops.length){this.returnStarted=false;this.overrun=null;this.startWork=0;}
    this.retryLoops=loops[0]?.commands.length===4;
    this.pollFrames=sampleRate*(this.retryLoops ? sf2cePeriod : 11*1024)/3579545;
    if (!this.loops.length) {
      this.untilPoll=this.pollFrames;
      // Approximate the first command phase from the two probes:
      // music tick ($D000 mod 4 = 0) or standalone effect ($D000=$79).
      this.loopPhase=loops[0]?.music ? 0 : 1;
      this.pollLate=0;
      this.lastLoopTick=null;
      this.attackCycle=false;
    }
    this.scan=this.scan.filter(event=>loops.some(g=>
      g.voice===event.group.voice && g.revision===event.group.revision));
    for(const group of loops) {
      const old=this.loops.find(g=>g.voice===group.voice);
      if(old?.revision!==group.revision) {
        this.armed &= ~(1<<(group.voice-1));
        this.resumed &= ~(1<<(group.voice-1));
        if(this.retryLoops)this.cooldown |= 1<<(group.voice-1);
      }
    }
    // Live score updates can arrive in bursts after a page stall. Queue
    // timing only, never a request to replay an old effect or sample.
    const pending=this.pendingTicks;
    if(!loops[0]?.liveTick || loops.length!==this.loops.length ||
       loops.some((g,i)=>g.voice!==this.loops[i].voice || g.revision!==this.loops[i].revision))
      pending.length=0;
    if(loops[0]?.liveTick) {
      const tick=loops[0].music.tick;
      if(pending.length && pending[pending.length-1][0].music.tick===tick)pending.pop();
      if(tick!==this.lastLoopTick)pending.push(loops);
      // At most four music updates (~64 ms). Prefer recent work after
      // longer stalls rather than allowing latency to grow indefinitely.
      if(pending.length>4)pending.shift();
    }
    this.loops=loops;
    this.loopMask=loops.reduce((mask,g)=>mask|(1<<(g.voice-1)),0);
    this.cooldown &= this.loopMask;
    this.resumed &= this.loopMask;
    // Keep completed starts for the forced report on a new command batch.
    // An epoch change above discards reports belonging to the old song.
  }
  scheduleScan() {
    this.returnStarted=false;
    this.overrun=null;
    let idle=this.loopMask & ~this.chip.readStatus() & ~this.cooldown;
    // A poll between a replacement Stop and its start must not revive
    // the saved loop in the brief gap.
    for(const event of this.queued)if(event.replacement)idle &= ~event.mask;
    // A long FM update can leave an earlier trigger or retry in flight.
    for(const event of this.scan)idle &= ~(1<<(event.group.voice-1));
    this.cooldown=0;
    if(this.retryLoops)this.loopPhase=(this.loopPhase+1)&3;
    const timing=(!this.loopPhase && this.pendingTicks.shift()) || this.loops;
    const tick=timing[0]?.music?.tick;
    const fresh=tick!=null && tick!==this.lastLoopTick;
    if(!this.loopPhase)this.lastLoopTick=tick;
    const poll=this.retryLoops && idle ? {started:false} : null;
    let precedingStarts=0;
    for(const [i,group] of this.loops.entries()) {
      if(!(idle & (1<<(group.voice-1))))continue;
      const {clocks,retry}=this.retryLoops
        ? sf2ceLoopTiming(timing[i],precedingStarts,this.loopPhase,this.loopMask,fresh,this.pollLate)
        : {clocks:200};
      precedingStarts++;
      this.scan.push({group,poll,triggerClock:clocks,delay:Math.round(sampleRate*clocks/3579545),retry:false});
      if(this.retryLoops)this.scan.push({group,poll,triggerClock:clocks+retry,delay:Math.round(sampleRate*(clocks+retry)/3579545),retry:true});
    }
    if(this.retryLoops) {
      const poll=sf2cePoll(timing[0],this.loopPhase,this.loopMask,precedingStarts,fresh,this.pollLate,this.startWork);
      this.startWork=0;
      // A timing snapshot can outlive its update during a long rest.
      // Consume the carry only after every voice and the poll used it.
      if(!this.loopPhase && timing[0].fadeCarry)for(const item of timing) {
        item.fadeCommand=null;
        item.fadeCarry=false;
      }
      const attack=fresh && !this.loopPhase && poll.interval>sf2cePeriod;
      if(!this.loopPhase)this.attackCycle=attack;
      const recovery=this.loopPhase!==0 && (this.pollLate>0 || this.attackCycle);
      if(precedingStarts && (attack || recovery))
        this.overrun={group:timing[0],starts:precedingStarts,mask:this.loopMask,poll,late:this.pollLate,phase:this.loopPhase};
      this.pollLate=poll.late;
      this.pollFrames=sampleRate*poll.interval/3579545;
    }
    // Heavy music updates may outlast the next poll.
    if(precedingStarts)this.scan.sort((a,b)=>a.delay-b.delay);
  }
  sendLoopPair({group,retry,poll}) {
    if(poll)this.returnStarted=poll.started=true;
    const bit=1<<(group.voice-1);
    const at=retry ? 2 : 0;
    this.command(group.commands[at],false);
    this.command(group.commands[at+1],false);
    if(!retry) {
      if(this.retryLoops)this.cooldown |= bit;
      if(group.handoff && !(this.resumed & bit)) {
        this.resumed |= bit;
        this.notifyHandoff=true;
      }
    }
    if(retry || !this.retryLoops)this.restarts.push(group);
  }
  renderTimed(offset,n,left,right) {
    while(n>0) {
      const step=Math.min(n,this.loops.length ? Math.ceil(this.untilPoll) : n,
        this.scan[0]?.delay ?? n,this.queued[0]?.delay ?? n);
      const pcm=this.chip.processFrames(step);
      this.renderedFrames+=step;
      left.set(pcm.left,offset);
      right.set(pcm.right,offset);
      offset+=step;
      n-=step;
      if(this.loops.length)this.untilPoll-=step;
      for(const event of this.queued)event.delay-=step;
      while(this.queued[0]?.delay===0) {
        const {select,trigger}=this.queued.shift();
        this.command(select,false);
        if(trigger!==undefined)this.command(trigger,false);
      }
      for(const event of this.scan)event.delay-=step;
      while(this.scan[0]?.delay===0)this.sendLoopPair(this.scan.shift());
      if(this.loops.length && this.untilPoll<=0) {
        this.scheduleScan();
        this.untilPoll+=this.pollFrames;
      }
    }
  }
  retireDirect5(){
    this.poll5.updateTracks(retired=>this.port.postMessage({epoch:this.epoch,retired}));
  }
  reportEffects5() {
    if(this.epoch===undefined)return;
    const effects5=this.poll5?.effects ?? [];
    this.port.postMessage({epoch:this.epoch,ticket:this.effectTicket5,
      voices:this.chip.voices.map(({playing,sample,attenuation,cursor,count})=>
        ({playing,sample,attenuation,cursor,count})),local:{effects5}});
  }
  report(afterCommand=false) {
    const status = this.chip.readStatus();
    if (this.epoch !== undefined && (afterCommand || status !== this.status ||
        ((status & 15) && currentFrame >= this.nextReport))) {
      this.nextReport = currentFrame + sampleRate / 20;
      const voices = this.chip.voices.map(({playing,sample,attenuation,cursor,count}) =>
        ({playing,sample,attenuation,cursor,count}));
      const local=this.loopMask || this.restarts.length ? {mask:this.loopMask,resumed:this.resumed,restarts:this.restarts} : undefined;
      if(local && this.overwrite)local.overwrite=this.overwrite;
      this.overwrite=null;
      this.port.postMessage({epoch:this.epoch,voices,ticket:this.ticket,local});
      this.restarts.length=0;
    }
    if (status !== this.status || (afterCommand && this.chip.voices.some((v,i)=>v.sample!==this.samples?.[i]))) {
      this.status = status;
      this.samples=this.chip.voices.map(voice=>voice.sample);
      this.port.postMessage({status,samples:this.samples});
    }
  }
  process(inputs,outputs) {
    if(this.auditionPaused)return true;
    const [left,right] = outputs[0];
    const renderBlock=(offset,n)=>{
      if(this.loops.length || this.queued.length)return this.renderTimed(offset,n,left,right);
      const pcm=this.chip.processFrames(n);
      this.renderedFrames+=n;
      left.set(pcm.left,offset);right.set(pcm.right,offset);
    };
    const render=(offset,n)=>{
      while(this.poll5){
        const remaining=Math.round(this.poll5.nextBus)-this.renderedFrames;
        if(!n && remaining>0)break;
        const count=Math.min(n,remaining);
        if(count>0){
          renderBlock(offset,count);
          offset+=count;
          n-=count;
          continue;
        }
        if(!this.poll5.service(sampleRate,this.chip.readStatus(),value=>this.command(value,false)))continue;
        // Even on a rest, the track pass retires owners.
        if(++this.poll5.scans%scansPerUpdate5===0){
          const stale=this.poll5.effects.some((e,i)=>e&&!e.sequence&&!this.poll5.slots[i]);
          if(stale)this.retireDirect5();
          if(this.poll5.advanceSongs()||stale)this.reportEffects5();
        }
        if(this.poll5.slots.some(Boolean)||this.poll5.effects.some(Boolean)||this.poll5.peers.slots.some(Boolean))this.poll5.next=this.poll5.nextPoll(sampleRate);
        else this.poll5=null;
      }
      if(n)renderBlock(offset,n);
    };
    this.timeline.render(left.length,(offset,n)=>{
      if(!this.sequence.pending.length)return render(offset,n);
      this.sequence.render(offset,n,this.applyBatch,render);
    });
    if(this.commands.length){this.port.postMessage({commands:this.commands});this.commands.length=0;}
    this.report(this.notifyHandoff);
    this.notifyHandoff=false;
    return true;
  }
}
registerProcessor('cps1-oki',OkiProcessor);
