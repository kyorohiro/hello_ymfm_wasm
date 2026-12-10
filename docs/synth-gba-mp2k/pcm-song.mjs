// SPDX-License-Identifier: BSD-3-Clause
import {commandPreview} from './pcm-commands.mjs';
import {clockHz,frameLength,outputModes} from './instrument.mjs';

const noteNames=['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
export function midi(note) {
  if (typeof note==='string') {
    const match=/^([A-G]#?)(-?\d+)$/i.exec(note);
    const pitch=match ? noteNames.indexOf(match[1].toUpperCase()) : -1;
    note=pitch<0 ? NaN : (+match[2]+1)*12+pitch;
  }
  return integer(note,0,127,'MIDI key or note name');
}

function integer(n,min,max,label) {
  if (!Number.isSafeInteger(n) || n<min || n>max) throw RangeError('Invalid '+label);
  return n;
}
const tick=(n,label)=>integer(n,0,Number.MAX_SAFE_INTEGER,label);
function quarter(bpm,label) {
  if (!Number.isFinite(bpm) || bpm<1 || bpm>1000) throw RangeError('Invalid '+label+' BPM (1–1000)');
  return BigInt(Math.round(60000000/bpm));
}

const noteDefaults=new Set(['bank','program','velocity','priority']);
export const trackControlLimits={volume:[0,127],pan:[0,127],bend:[-64,63],bendRange:[0,127],keyShift:[-128,127],tune:[-64,63]};

export const trackDefaults={volume:127,pan:64,bend:0,bendRange:2,keyShift:0,tune:0,echoLevel:0,echoFrames:0,speed:0,depth:0};

// BGM starts from the editor's controls. Keep default-valued song controls
// in the transport snapshot for replay/seek; a fresh native player has them already.
export function initialTrackChanges(events,states,transport=false) {
  const used=new Map();
  for (const {track,control,note} of events) {
    if (control===undefined && note===undefined) continue;
    if (!used.has(track)) used.set(track,new Set());
    if (control!==undefined) used.get(track).add(control);
  }
  const changes=[];
  for (const [track,touched] of used) {
    const state=states[track];
    for (const control of Object.keys(trackControlLimits)) {
      if (state[control]!==trackDefaults[control] || (transport && touched.has(control)))
        changes.push({track,control,value:state[control]});
    }
    if (state.speed || state.depth || (transport && touched.has('pitchLfo')))
      changes.push({track,control:'pitchLfo',value:{speed:state.speed,depth:state.depth,...(["pan","volume"].includes(state.target)?{target:state.target,delay:state.delay}:{})}});
    if (state.echoLevel || state.echoFrames || (transport && touched.has('pseudoEcho')))
      changes.push({track,control:'pseudoEcho',value:{level:state.echoLevel,frames:state.echoFrames}});
  }
  return changes;
}

export function controlValue(control,value,where) {
  if (typeof control==='string' && Object.hasOwn(trackControlLimits,control)) return integer(value,...trackControlLimits[control],where+' '+control);
  if (control==='pitchLfo') return {
    speed:integer(value?.speed,0,127,where+' LFO speed'),depth:integer(value?.depth,0,127,where+' LFO depth'),
    ...(['pan','volume'].includes(value?.target)?{target:value.target,delay:integer(value.delay ?? 0,0,127,where+' LFO delay')}:{})
  };
  if (control==='pseudoEcho') return {
    level:integer(value?.level,0,255,where+' echo level'),frames:integer(value?.frames,0,255,where+' echo frames')
  };
  throw Error(where+' unknown track control '+String(control));
}
function order(edge) {if (edge.bpm!==undefined || edge.voice) return -1;if (edge.immediateRelease) return 3;return edge.off ? 0 : edge.control!==undefined ? 1 : 2;}

export function compileSong(song,length=frameLength,monitor=false) {
  if (song?.commandTracks!==undefined) return compileTracks(commandPreview(song,monitor),length,undefined,monitor,undefined,true);
  if (song?.version===1 && song.order!==undefined) return compileArrangement(song,length,monitor);
  return compileTracks(song,length,undefined,monitor);
}

// Resolve editor rows through the same control ordering and tie matching as playback.
export function trackNoteVoices(track,song,tempos) {
  const noteIds=[];
  const {events}=compileTracks({version:1,tracks:[track],ppq:song.ppq,bpm:song.bpm,tempos},frameLength,undefined,false,noteIds);
  const attacks=new Map(events.filter(e=>e.bank!==undefined).map(e=>[e.noteId,e]));
  return noteIds.map(id=>attacks.get(id));
}

// MP2K dispatches tick zero immediately. Each subsequent sound update adds
// the current tempo to a shared phase; 150 units dispatch one song tick.
function commandClock(song) {
  const frames=new Uint32Array(song.endTick+1);
  let bpm=song.bpm ?? 120,phase=0,frame=0,change=0;
  for (let at=0;at<song.endTick;at++) {
    if (song.tempos[change]?.tick===at) bpm=song.tempos[change++].bpm;
    const updates=Math.max(0,Math.ceil((150-phase)/bpm));
    frame+=updates;
    phase+=updates*bpm-150;
    frames[at+1]=frame;
  }
  return frames;
}

function compileTracks(song,length,timing,monitor,noteIds,commands=false) {
  if (song?.version!==1 || !Array.isArray(song.tracks)) throw Error('Expected version 1 song with tracks');
  if (!outputModes.has(length)) throw RangeError('Unknown PCM output mode');
  const ppq=integer(song.ppq===undefined?24:song.ppq,1,65535,'ticks per quarter');
  let micros=quarter(song.bpm===undefined?120:song.bpm,'initial');
  const tempos=song.tempos===undefined ? [] : song.tempos;
  if (!Array.isArray(tempos)) throw Error('Expected tempos array');
  const changes=tempos.map((entry,i)=>({
    tick:tick(entry?.tick,'tempo '+i+' tick'),micros:quarter(entry?.bpm,'tempo '+i)
  })).sort((a,b)=>a.tick-b.tick);
  const edges=[];
  if (monitor) {
    edges.push({tick:0,bpm:song.bpm ?? 120});
    for (const {tick,bpm} of tempos) edges.push({tick,bpm});
  }
  const sourceFrames=commands && monitor ? [] : null;
  const defaults=new Map();
  let lastTick=0,nextId=0;
  for (const [i,track] of song.tracks.entries()) {
    const label='track '+i;
    const channel=integer(track?.channel,0,15,label+' channel');
    if (defaults.has(channel)) throw Error(label+' duplicates channel '+channel);
    const bank=integer(track.bank===undefined?0:track.bank,0,127,label+' bank');
    const program=integer(track.program===undefined?0:track.program,0,127,label+' program');
    if (sourceFrames) {
      sourceFrames[channel]=[];
      for (const location of track.locations) edges.push({tick:location.tick,track:channel,location});
    }
    defaults.set(channel,{bank,program,velocity:100,priority:8});
    if (monitor) edges.push({tick:0,track:channel,voice:[bank,program]});
    const controls=track.changes===undefined ? [] : track.changes;
    if (!Array.isArray(controls)) throw Error(label+' needs a changes array');
    for (const [j,change] of controls.entries()) {
      const where=label+' change '+j,at=tick(change?.tick,where+' tick');
      const {control,value}=change;
      const checked=noteDefaults.has(control) ? integer(value,0,control==='priority'?255:127,where+' '+control)
        : controlValue(control,value,where);
      edges.push({tick:at,track:channel,control,value:checked});
      lastTick=Math.max(lastTick,at);
    }
    if (!Array.isArray(track.notes)) throw Error(label+' needs a notes array');
    const ends=new Map(),continuations=[];
    // Multiple notes may end at the same key and tick. A tie needs exactly one.
    function rememberEnd(edge) {
      const key=edge.note+':'+edge.tick;
      ends.set(key,ends.has(key) ? null : edge);
    }
    for (const [j,event] of track.notes.entries()) {
      const where=label+' note '+j;
      const start=tick(event?.tick,where+' tick');
      const duration=integer(event.duration,commands?0:1,Number.MAX_SAFE_INTEGER,where+' duration');
      const stop=tick(start+duration,where+' end');
      let note;
      try {note=midi(event.note);} catch {throw RangeError('Invalid '+where+' pitch');}
      lastTick=Math.max(lastTick,stop);
      if (event.tie!==undefined && typeof event.tie!=='boolean') throw TypeError(where+' tie must be boolean');
      if (event.tie) {
        if (event.velocity!==undefined || event.priority!==undefined)
          throw Error(where+' tie inherits velocity and priority from the attack');
        continuations.push({start,stop,note,where,index:j});
        continue;
      }
      const velocity=event.velocity===undefined ? undefined : integer(event.velocity,0,127,where+' velocity');
      const priority=event.priority===undefined ? undefined : integer(event.priority,0,255,where+' priority');
      const noteId=nextId++;
      if (noteIds) noteIds[j]=noteId;
      const release={tick:stop,track:channel,note,off:true,noteId};
      if (!duration) release.immediateRelease=true;
      edges.push({tick:start,track:channel,note,velocity,priority,noteId,...(commands ? {program:event.program} : {})},release);
      rememberEnd(release);
    }
    for (const {start,stop,note,where,index} of continuations.sort((a,b)=>a.start-b.start)) {
      const key=note+':'+start;
      const release=ends.get(key);
      if (!release) throw Error(where+' tie requires exactly one matching note ending at tick '+start);
      if (noteIds) noteIds[index]=release.noteId;
      ends.delete(key);
      release.tick=stop;
      rememberEnd(release);
    }
  }
  lastTick=Math.max(lastTick,changes.at(-1)?.tick ?? 0);
  const endTick=song.endTick===undefined ? lastTick : integer(song.endTick,lastTick,Number.MAX_SAFE_INTEGER,'song endTick');
  // Stable sort preserves track and source order within each group.
  edges.sort((a,b)=>a.tick-b.tick || order(a)-order(b));
  const denominator=BigInt(ppq)*1000000n*BigInt(length*outputModes.get(length).divider);
  const commandFrames=commands?commandClock(song):null;
  let cursor=0,elapsed=0n,tempoIndex=0;
  function advance(to) {
    elapsed+=BigInt(to-cursor)*micros;
    cursor=to;
  }
  function frameAt(to) {
    if (commandFrames) return commandFrames[to];
    while (tempoIndex<changes.length && changes[tempoIndex].tick<=to) {
      const change=changes[tempoIndex++];
      advance(change.tick);
      micros=change.micros;
    }
    advance(to);
    // First sound update at or after the event. Never feed frame rounding back into the clock.
    const exact=elapsed*BigInt(clockHz);
    if (timing) { timing.times.push(exact); timing.ticks?.push(to); }
    const frame=Number((exact+denominator-1n)/denominator);
    return tick(frame,'compiled update number');
  }
  const events=[];
  for (const {tick:at,immediateRelease,...event} of edges) {
    if (event.location) {
      const {line,calls}=event.location;
      sourceFrames[event.track].push({frame:frameAt(at),line,calls});
      continue;
    }
    const state=defaults.get(event.track);
    if (event.bpm!==undefined || event.voice) {events.push({frame:frameAt(at),...event});continue;}
    if (noteDefaults.has(event.control)) {
      state[event.control]=event.value;
      if (monitor && ['bank','program'].includes(event.control)) events.push({frame:frameAt(at),track:event.track,voice:[state.bank,state.program]});
      continue;
    }
    if (!event.off && event.control===undefined) {
      event.bank=state.bank;
      event.program??=state.program;
      event.velocity??=state.velocity;
      event.priority??=state.priority;
    }
    events.push({frame:frameAt(at),...event});
  }
  return {events,endFrame:frameAt(endTick),...(sourceFrames ? {sourceFrames} : {})};
}

// Each pattern is a complete multi-track phrase. Returning from it resumes the order list.
function compileArrangement(song,length,monitor) {
  const {patterns,order}=song;
  if (!patterns || typeof patterns!=='object' || Array.isArray(patterns) || !Array.isArray(order))
    throw Error('Expected named patterns and an order array');
  if (song.tracks!==undefined || song.tempos!==undefined || song.endTick!==undefined)
    throw Error('Place tracks, tempos and endTick inside each pattern');
  if (!outputModes.has(length)) throw Error('Unknown PCM output mode');
  const ppq=integer(song.ppq ?? 24,1,65535,'ticks per quarter');
  const denominator=BigInt(ppq)*1000000n*BigInt(length*outputModes.get(length).divider);
  // A finite phrase may return while its last note is still held.
  const overhang=order.some(step=>{
    const tracks=patterns[step?.call]?.tracks;
    return Array.isArray(tracks) && tracks.some(t=>
          Array.isArray(t?.notes) && t.notes.some(n=>n && n.tick+n.duration>patterns[step.call].endTick));
  });
  const musicalTicks=[],tempoChanges=[];
  let songTick=0;
  const labels=new Map(),visited=new Map(),phrases=new Map();
  for (const [name,pattern] of Object.entries(patterns)) {
    if (!pattern || !Array.isArray(pattern.tracks)) throw Error('Invalid pattern '+name);
    const timing={times:[],ticks:overhang?[]:undefined};
    let phrase;
    try {
      phrase=compileTracks({version:1,ppq,bpm:song.bpm,tracks:pattern.tracks,
        tempos:pattern.tempos,endTick:overhang?undefined:pattern.endTick},length,timing,monitor);
    } catch(error) {
      const Type=error instanceof RangeError ? RangeError : error instanceof TypeError ? TypeError : Error;
      throw new Type('Pattern '+name+': '+error.message,{cause:error});
    }
    const duration=timing.times.pop();
    const ticks=timing.ticks?.pop();
    const span=pattern.endTick===undefined?ticks:tick(pattern.endTick,'pattern endTick');
    if (overhang && (phrase.events.some((e,i)=>!e.off && timing.ticks[i]>span) ||
        pattern.tempos?.some(t=>t.tick>span))) throw RangeError('Only a note release may extend past pattern endTick');
    phrases.set(name,{events:phrase.events,times:timing.times,duration,ticks:timing.ticks,span,tempos:pattern.tempos});
  }
  for (const [i,step] of order.entries()) {
    if (!step || typeof step!=='object' ||
        ['label','call','jump','end'].filter(key=>Object.hasOwn(step,key)).length!==1)
      throw Error('Invalid order step '+i);
    if (Object.hasOwn(step,'call')) {
      if (!phrases.has(step.call)) throw Error('Unknown pattern at step '+i);
      integer(step.repeat===undefined?1:step.repeat,1,Number.MAX_SAFE_INTEGER,'repeat at step '+i);
    } else if (step.repeat!==undefined) throw Error('Only a pattern call can repeat at step '+i);
    if ('label' in step) {
      if (typeof step.label!=='string' || !step.label || labels.has(step.label)) throw Error('Invalid or duplicate label at step '+i);
      labels.set(step.label,i);
    }
    if ('end' in step && step.end!==true) throw Error('Invalid end at step '+i);
  }
  for (const step of order) if ('jump' in step && !labels.has(step.jump)) throw Error('Unknown jump label '+step.jump);
  const events=[],times=[];
  let now=0n,nextId=0,pc=0;
  const frame=time=>tick(Number((time+denominator-1n)/denominator),'arrangement frame');
  while (pc<order.length) {
    const previous=visited.get(pc);
    if (previous) {
      if (overhang) throw Error('Cross-pattern note releases need a finite arrangement');
      const duration=now-previous.time;
      if (!duration) throw Error('Order cycle does not advance time at step '+pc);
      if (duration<denominator) throw Error('Loop must span at least one sound update');
      return {events,endFrame:frame(now),loop:{index:previous.index,duration,denominator,times:times.slice(previous.index)}};
    }
    visited.set(pc,{index:events.length,time:now});
    const step=order[pc++];
    if (step.end) break;
    if ('jump' in step) {pc=labels.get(step.jump);continue;}
    if (!('call' in step)) continue;
    const phrase=phrases.get(step.call),repeat=step.repeat ?? 1;
    if (phrase.events.length*repeat>1000000-events.length) throw Error('Arrangement exceeds one million scheduled events');
    if (overhang && !phrase.events.length && !phrase.tempos?.length) {
      tempoChanges.push({tick:songTick,bpm:song.bpm??120});
      songTick=tick(songTick+phrase.span*repeat,'arrangement end');
      continue;
    }
    if (!overhang && !phrase.events.length) {now+=phrase.duration*BigInt(repeat);continue;}
    for (let r=0;r<repeat;r++) {
      if (overhang) {
        tempoChanges.push({tick:songTick,bpm:song.bpm??120});
        for (const t of phrase.tempos??[]) tempoChanges.push({tick:songTick+t.tick,bpm:t.bpm});
        if (tempoChanges.length>1000000) throw Error('Arrangement exceeds one million tempo events');
      }
      const ids=new Map();
      for (const [i,event] of phrase.events.entries()) {
        const at=now+phrase.times[i],copy={...event,frame:frame(at)};
        if (event.noteId!==undefined) {
          if (!event.off) ids.set(event.noteId,nextId++);
          copy.noteId=ids.get(event.noteId);
        }
        events.push(copy);
        times.push(at);
        if (overhang) musicalTicks.push(tick(songTick+phrase.ticks[i],'arrangement event'));
      }
      now+=phrase.duration;
      if (overhang) songTick=tick(songTick+phrase.span,'arrangement end');
    }
  }
  if (overhang) {
    // Measure long notes on the continuing score clock, including the next phrase's tempo.
    const ordered=events.map((event,i)=>({event,tick:musicalTicks[i]}))
      .sort((a,b)=>a.tick-b.tick || order(a.event)-order(b.event));
    tempoChanges.sort((a,b)=>a.tick-b.tick);
    let cursor=0,time=0n,tempo=quarter(song.bpm??120,'initial'),index=0;
    function atTick(t) {
      while (index<tempoChanges.length && tempoChanges[index].tick<=t) {
        const change=tempoChanges[index++];
        time+=BigInt(change.tick-cursor)*tempo;
        cursor=change.tick;
        tempo=quarter(change.bpm,'pattern');
      }
      time+=BigInt(t-cursor)*tempo;
      cursor=t;
      return frame(time*BigInt(clockHz));
    }
    for (const item of ordered) item.event.frame=atTick(item.tick);
    return {events:ordered.map(item=>item.event),endFrame:atTick(Math.max(songTick,cursor))};
  }
  return {events,endFrame:frame(now)};
}
