// SPDX-License-Identifier: BSD-3-Clause
import {noteToHz} from '../../js/soundchip_pitch.js';
import {createPlaygroundCodeRuntime} from '../../js/playground_code_runtime.js';
import {sequenceBuilder} from './sequence_js.js';
import {streamPlayer} from '../stream_player.js';
import {streamApu,createDriverInstrument} from '../driver/apu.js';
import {holdNote} from '../keyboard_view.js';
import {channelVoice,codeEffect} from './code_settings.js';
import {codeChannels} from './code_channels.js';
import {directGameboy} from './direct_gameboy.js';
import {linkTables,newProject} from './files.js';
import {instrumentPath,readInstrument} from './instruments.js';

// Build an attack without reading or executing a Project sequence.
function makeVoice(fs,profile,source){
  if(typeof source==='string'){
    if(!instrumentPath.test(source)||!fs.get(source))throw Error('Unknown Project instrument: '+source);
    return createDriverInstrument(null,profile,()=>linkTables(fs),readInstrument(fs.get(source),profile));
  }
  const builtin=source===undefined;
  const tables=builtin?newProject(profile):fs;
  const attack={ch:1,call:1,address:0,pan:17};
  if(profile==='ffl1'||profile==='ffl3'){
    if(!builtin)throw Error('For I and III use instrument() or a saved instrument path');
    // Original legendTemplate data. I uses macro indices, III uses pointers.
    if(profile==='ffl1')Object.assign(attack,{tempo:60,level:12,macros:[0,0,0,0]});
    else Object.assign(attack,{tempo:128,level:0,duty:128,env:0x5000,mod:0x5100});
  }else{
    if(!builtin&&(!source||typeof source!=='object'||Array.isArray(source)))throw TypeError('Expected instrument settings');
    const {channel=0,duty=2,volume='lead',vibrato='steady',wave='triangle'}=source??{};
    if(![0,1,2].includes(channel)||![0,1,2,3].includes(duty))throw RangeError('Expected CH1–CH3 and duty 0–3');
    const {resolveTable}=linkTables(tables);
    Object.assign(attack,{ch:channel+1,pan:3,vibrato:resolveTable('vibrato',vibrato.toUpperCase())});
    if(channel===2){
      const level=source.level??0x20;
      if(![0,32,64,96].includes(level)||'volume' in source||'duty' in source)
        throw RangeError('CH3 uses level 0, 32, 64 or 96 and a wave table');
      attack.wave=resolveTable('wave',wave.toUpperCase());
      attack.volume=level;
    }else{
      if(source&&('wave' in source||'level' in source))throw Error('Wave and level require CH3');
      attack.duty=duty<<6;
      attack.volume=resolveTable('volume',volume.toUpperCase());
    }
  }
  return createDriverInstrument(null,profile,()=>linkTables(tables),attack);
}

export function projectRuntime(fs,ready,onError,onLog=()=>{},getDirectAudio,editorChannel){
  const profile=JSON.parse(fs.get('/project.json').data).profile;
  // Match Keyboard's single physical audition slot, including across handles.
  let player,active,direct,generation=0;
  const handles=new WeakSet();
  function stop(){
    player?.stop();player=null;
    const old=active;
    active=null;
    old?.off();
  }
  const physical={noteOff:stop};
  const channels=codeChannels(ready,profile,onError);
  const settings=new Map();
  const midiKey=key=>{
    const midi=typeof key==='string'?Math.round(69+12*Math.log2(noteToHz(key)/440)):key;
    if(!Number.isInteger(midi)||midi<0||midi>127)throw RangeError('Expected a note name or MIDI 0–127');
    return midi;
  };
  function fadeLength(ms){
    const length=Math.round(ms*44100/1000);
    if(!Number.isFinite(ms)||ms<0||!Number.isSafeInteger(length))
      throw RangeError('releaseMs must be a non-negative finite number');
    return length;
  }
  function configure(ch,source,changes,releaseFrames=fadeLength(8)){
    const voice=channelVoice(fs,profile,ch,source,changes);
    settings.set(ch,{source,changes,voice,releaseFrames});
  }
  function change(ch,key,value){
    const current=settings.get(ch);
    configure(ch,current?.source,{...current?.changes,[key]:value},current?.releaseFrames);
  }
  const client={
    createSequence(driver=profile,track=1){
      if(driver!==profile)throw Error('Sequence requires Project driver '+driver);
      return sequenceBuilder(fs,profile,track,({programs})=>{
        const next=streamApu(null,track,profile,programs);
        channels.stop();stop();ready.reset();
        player=streamPlayer(ready.context,ready.apu,next,()=>{},state=>{
          if(state==='End')player=null;
        },error=>{player=null;onError(error);},{ahead:.08});
        player.resume();
      });
    },
    setInstrument(ch,source,{releaseMs=source?.releaseMs}={}){
      if(source&&typeof source==='object'&&'releaseMs' in source){
        source={...source};
        delete source.releaseMs;
      }
      configure(ch,source,{},releaseMs===undefined?undefined:fadeLength(releaseMs));
    },
    setDuty(ch,value){change(ch,'duty',value);},
    setVolume(ch,value){change(ch,ch===2?'level':'volume',value);},
    setVibrato(ch,value){change(ch,'vibrato',value);},
    setWave(ch,value){change(ch,'wave',value);},
    noteOn(ch,key,{loop=false}={}){
      if(typeof loop!=='boolean')throw TypeError('Expected boolean loop');
      const midi=midiKey(key);
      if(!settings.has(ch))configure(ch,undefined,{});
      stop();
      const {voice,releaseFrames}=settings.get(ch);
      channels.on(ch,voice,midi,loop,releaseFrames);
    },
    noteOff(ch,{releaseMs}={}){
      if(!Number.isInteger(ch)||ch<0||ch>(profile==='ffl3'?3:2))throw RangeError('Invalid Square channel');
      channels.release(ch,releaseMs===undefined?undefined:fadeLength(releaseMs));
    },
    playSfx(source){
      const input=codeEffect(fs,profile,source);
      stop();
      return channels.effect(input);
    },
    instrument(source){
      const voice=makeVoice(fs,profile,source);
      const handle={
        noteOn(key){
          const midi=midiKey(key);
          channels.stop();
          stop();
          ready.reset();
          let starting=true,failure;
          const off=holdNote(ready,voice,midi,error=>{
            if(starting)failure=error;
            else onError(error);
          });
          starting=false;
          if(failure)throw failure;
          // A delayed release must identify the attack, even for the same key.
          const note={noteOff(){if(active?.note===note)stop();}};
          active={handle,note,off};
          return note;
        },
        noteOff(){if(active?.handle===handle)stop();}
      };
      handles.add(handle);
      return handle;
    }
  };
  const runtime=createPlaygroundCodeRuntime({
    supportedSoundChips:['square-gb','gameboy'],
    async useSoundChip(name){
      if(name==='square-gb')return client;
      const ticket=generation;
      const output=await getDirectAudio();
      if(!output||ticket!==generation)throw new DOMException('Code stopped','AbortError');
      direct=directGameboy(output,onError,editorChannel);
      return direct.client;
    },
    resolveNoteTarget(target,key,args){
      if(target===client)return {target:client,channel:args[0]};
      const gate=direct?.target(target,args);
      if(gate)return gate;
      const owns=key==='noteOn'?handles.has(target):target===active?.handle||target===active?.note;
      return owns?{target:physical,channel:0}:null;
    },
    ensureReady(){},now:()=>ready.context.currentTime,stopSoundChips(){generation++;settings.clear();channels.stop();stop();direct?.stop();direct=null;},
    readFile:fs.createFileReader(),onLog
  });
  return {...runtime,get draining(){return !!player||channels.draining;},get sounding(){return !!player||channels.sounding||!!active||!!direct?.sounding;}};
}
