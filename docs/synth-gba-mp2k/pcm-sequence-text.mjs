// SPDX-License-Identifier: BSD-3-Clause
import {parseCommands} from './pcm-commands.mjs';
import {compileSong,midi} from './pcm-song.mjs';

const controls={BANK:'bank',VOICE:'program',VOL:'volume',PAN:'pan',BEND:'bend',BENDR:'bendRange',
  KEYSH:'keyShift',TUNE:'tune',VELOCITY:'velocity',PRIO:'priority',LFO:'pitchLfo',ECHO:'pseudoEcho'};
const keywords=Object.fromEntries(Object.entries(controls).map(([k,v])=>[v,k]));
const pitches=['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
const quote=name=>JSON.stringify(name);
function phraseLines(phrase) {
  const lines=[];
  if (phrase.endTick!==undefined) lines.push('ENDTICK '+phrase.endTick);
  for (const tempo of phrase.tempos ?? []) lines.push('AT '+tempo.tick+' BPM '+tempo.bpm);
  for (const track of phrase.tracks) {
    lines.push('TRACK '+(track.channel+1));
    if (track.bank!==undefined) lines.push('  BANK '+track.bank);
    if (track.program!==undefined) lines.push('  VOICE '+track.program);
    const events=[];
    for (const {tick,control,value} of track.changes ?? []) {
      const args=control==='pitchLfo'?[value.speed,value.depth,value.target ?? (value.delay!==undefined ? 'pitch' : undefined),value.delay]:
        control==='pseudoEcho'?[value.level,value.frames]:[value];
      events.push([tick,keywords[control]+' '+args.filter(x=>x!==undefined).join(', ')]);
    }
    for (const event of track.notes) {
      const key=midi(event.note);
      const note=pitches[key%12]+(Math.floor(key/12)-1);
      const args=[note,event.duration];
      if (event.velocity!==undefined) args.push('v'+event.velocity);
      if (event.priority!==undefined) args.push('p'+event.priority);
      events.push([event.tick,(event.tie?'TIE ':'NOTE ')+args.join(', ')]);
    }
    for (const [tick,cmd] of events) lines.push('  AT '+tick+' '+cmd);
  }
  return lines;
}

export function formatSequence(song) {
  const lines=[];
  if (song.bpm!==undefined) lines.push('BPM '+song.bpm);
  if (song.commandTracks) {
    if (song.bank!==undefined) lines.push('BANK '+song.bank);
    if (song.previewTicks!==undefined) lines.push('PREVIEW '+song.previewTicks);
    song.commandTracks.forEach((source,i)=>lines.push('TRACK '+(i+1),source));
  } else {
    lines.push('PPQ '+(song.ppq ?? 24));
    if (!song.order) lines.push(...phraseLines(song));
    else {
      for (const [name,phrase] of Object.entries(song.patterns))
        lines.push('PATTERN '+quote(name),...phraseLines(phrase));
      lines.push('ORDER');
      for (const step of song.order) {
        if (step.call!==undefined) lines.push('  CALL '+quote(step.call)+(step.repeat===undefined?'':', '+step.repeat));
        else if (step.label!==undefined) lines.push('  LABEL '+quote(step.label));
        else if (step.jump!==undefined) lines.push('  GOTO '+quote(step.jump));
        else lines.push('  END');
      }
    }
  }
  return lines.join('\n');
}

function number(word) {
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(word)) throw Error('Expected a number');
  return Number(word);
}
function operands(args,min,max=min) {
  const parts=args.split(',').map(x=>x.trim());
  if (parts.length<min || parts.length>max || parts.some(x=>!x)) throw Error('Check the instruction operands');
  return parts;
}

export function parseSequence(source) {
  const song={version:1};
  let phrase=song,track,body,order=false,timeline=false,line=0;
  function finishTrack() {
    if (!body) return;
    const text=body.join('\n');
    try {parseCommands(text);} catch(error) {line=track+error.line;throw error;}
    song.commandTracks.push(text);
    body=null;
  }
  try {
    for (const raw of source.split(/\r?\n/)) {
      line++;
      // Quoted pattern names can contain punctuation, including comment markers.
      const clean=raw.match(/^(?:"(?:\\.|[^"\\])*"|[a-g]#(?=-?\d)|[^";#])*/i)[0].trim();
      const [,op='',args='']=/^(\w+)(?:\s+(.*))?$/.exec(clean.toUpperCase()) ?? [];
      const arg=clean.slice(op.length).trim();
      if (body && op!=='TRACK') {body.push(raw);continue;}
      if (!clean) continue;
      if (op==='TRACK') {
        finishTrack();
        const channel=number(arg)-1;
        if (order || !Number.isInteger(channel) || channel<0 || channel>15) throw Error('Expected TRACK 1–16');
        if (timeline) {track={channel,notes:[]};phrase.tracks.push(track);}
        else {
          song.commandTracks??=[];
          if (channel!==song.commandTracks.length) throw Error('Write instruction tracks in order, starting at TRACK 1');
          track=line;body=[];
        }
      } else if (op==='PPQ' && phrase===song && !track && !order) {
        song.ppq=number(arg);timeline=true;song.tracks=[];
      } else if (op==='PATTERN' && timeline && !order) {
        if (song.tracks?.length || song.tempos || song.endTick!==undefined) throw Error('Place tracks and timing inside a pattern');
        delete song.tracks;
        const name=JSON.parse(arg);
        song.patterns??=Object.create(null);
        if (typeof name!=='string' || !name || Object.hasOwn(song.patterns,name)) throw Error('Expected a unique quoted pattern name');
        phrase={tracks:[]};song.patterns[name]=phrase;track=null;
      } else if (op==='ORDER' && !args && timeline && !order) {
        if (song.tracks?.length || song.tempos || song.endTick!==undefined) throw Error('Place tracks and timing inside a pattern');
        delete song.tracks;
        song.patterns??=Object.create(null);
        song.order=[];order=true;
      } else if (order) {
        if (op==='END' && !args) {song.order.push({end:true});continue;}
        const m=/^("(?:\\.|[^"\\])*")(?:\s*,\s*(\d+))?$/.exec(arg);
        if (!m || !['CALL','LABEL','GOTO'].includes(op) || (m[2] && op!=='CALL')) throw Error('Expected CALL, LABEL, GOTO or END');
        const step={[{CALL:'call',LABEL:'label',GOTO:'jump'}[op]]:JSON.parse(m[1])};
        if (m[2]) step.repeat=number(m[2]);song.order.push(step);
      } else if (op==='BPM' && !track) song.bpm=number(arg);
      else if (op==='PREVIEW' && !timeline) song.previewTicks=number(arg);
      else if (op==='BANK' && !timeline) song.bank=number(arg);
      else if (timeline && op==='ENDTICK') phrase.endTick=number(arg);
      else if (timeline && track && ['BANK','VOICE'].includes(op)) track[controls[op]]=number(arg);
      else if (timeline && op==='AT') {
        const match=/^(\d+)\s+(\w+)\s+(.+)$/i.exec(arg);
        if (!match) throw Error('Expected AT tick instruction operands');
        const tick=number(match[1]),cmd=match[2].toUpperCase(),values=match[3];
        if (cmd==='BPM') {(phrase.tempos??=[]).push({tick,bpm:number(values)});continue;}
        if (!track) throw Error('Expected TRACK before events');
        if (cmd==='NOTE' || cmd==='TIE') {
          const [pitch,length,...attributes]=operands(values,2,4);
          const event={tick,note:midi(pitch),duration:number(length)};
          if (cmd==='TIE') event.tie=true;
          for (const attr of attributes) {
            if (!/^[vp]\d+$/i.test(attr)) throw Error('Expected vVelocity or pPriority');
            event[attr[0].toLowerCase()==='v'?'velocity':'priority']=number(attr.slice(1));
          }
          track.notes.push(event);
        } else {
          if (!Object.hasOwn(controls,cmd)) throw Error('Unknown event '+cmd);
          let value;
          if (cmd==='LFO') {
            const [speed,depth,target,delay]=operands(values,2,4);
            value={speed:number(speed),depth:number(depth)};
            if (target) {if (!['pitch','pan','volume'].includes(target)) throw Error('Invalid LFO target');value.target=target;}
            if (delay!==undefined) value.delay=number(delay);
          } else if (cmd==='ECHO') {
            const [level,frames]=operands(values,2);value={level:number(level),frames:number(frames)};
          } else value=number(values);
          (track.changes??=[]).push({tick,control:controls[cmd],value});
        }
      } else throw Error('Unexpected instruction '+clean);
    }
    finishTrack();
    compileSong(song);
    return song;
  } catch(error) {
    throw Object.assign(Error('Line '+line+' · '+error.message),{line:Math.max(1,line)});
  }
}
