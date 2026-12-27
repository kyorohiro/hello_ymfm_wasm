// SPDX-License-Identifier: BSD-3-Clause
import {createPlaygroundCodeRuntime} from '../../js/playground_code_runtime.js';
import {createDriverInstrument} from '../driver/apu.js';
import {holdNote} from '../keyboard_view.js';
import {savedEffect,playEffect} from './effect_player.js';
import {linkTables} from './files.js';
import {instrumentPath,readInstrument} from './instruments.js';

export function projectRuntime(fs,ready,onError,onLog=()=>{}){
  const profile=JSON.parse(fs.get('/project.json').data).profile;
  // Match Keyboard's single physical audition slot, including across handles.
  let active;
  const handles=new WeakSet();
  function stop(){
    const old=active;
    active=null;
    old?.off();
  }
  const physical={noteOff:stop};
  const client={
    async playSfx(path){
      const input=savedEffect(fs,profile,path);
      stop();
      ready.reset();
      const sound=playEffect(ready,profile,input);
      const slot=active={off:sound.stop};
      try{await sound.ended;}
      finally{if(active===slot)active=null;}
    },
    instrument(path){
      if(typeof path!=='string'||!instrumentPath.test(path)||!fs.get(path))
        throw Error('Unknown Project instrument: '+String(path));
      const note=readInstrument(fs.get(path),profile);
      const voice=createDriverInstrument(null,profile,()=>linkTables(fs),note);
      const handle={
        noteOn(midi){
          if(!Number.isInteger(midi)||midi<0||midi>127)throw RangeError('Expected MIDI 0–127');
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
    supportedSoundChips:['square-gb'],useSoundChip:()=>client,
    resolveNoteTarget(target,key){
      const owns=key==='noteOn'?handles.has(target):target===active?.handle||target===active?.note;
      return owns?{target:physical,channel:0}:null;
    },
    ensureReady(){},now:()=>ready.context.currentTime,stopSoundChips:stop,
    readFile:fs.createFileReader(),onLog
  });
  return {...runtime,get sounding(){return !!active;}};
}
