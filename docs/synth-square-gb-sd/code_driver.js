// SPDX-License-Identifier: BSD-3-Clause
import {tablePulse,tableWave} from './instrument.js';
import {tableSet} from './table_files.js';

function bytes(text){
  return Uint8Array.from(text.split(/\s+/),word=>parseInt(word,16));
}

// TETORICA performance API. A table set is a snapshot, not a mutable voice.
export function codeDriver(write,load,wake=()=>{},beforeNote=()=>{}){
  const active=new Map();
  const owners=new WeakMap();
  function noteOff(index){
    active.get(index)?.noteOff();
    active.delete(index);
  }
  const physical={noteOff};
  const client={
    instrument(index,{set,duty=2,wave=0,level=64}={}){
      if(![0,1,2].includes(index))throw Error('Choose CH1, CH2 or CH3');
      const tables=tableSet(set??'Editor',load(set));
      const vibrato={address:0x5200,bytes:bytes(tables.vibrato)};
      const bank=bytes(tables.wave);
      if(index===2&&(!Number.isInteger(wave)||wave<0||wave>=bank.length/16))
        throw Error('Wave index outside bank');
      const voice=index===2
        ?tableWave(write,{wave:bank.slice(wave*16,wave*16+16),level,vibrato})
        :tablePulse(write,{channel:index+1,duty,volume:{address:0x5100,bytes:bytes(tables.volume)},vibrato});
      const handle={
        noteOn(key){
          beforeNote();
          voice.noteOn(key);
          active.set(index,voice);
          wake();
        },
        noteOff(){if(active.get(index)===voice)noteOff(index);}
      };
      owners.set(handle,{index,voice});
      return handle;
    }
  };
  return {
    client,
    resolveNoteTarget(handle,method){
      const owner=owners.get(handle);
      if(!owner||(method==='noteOff'&&active.get(owner.index)!==owner.voice))return null;
      return {target:physical,channel:owner.index};
    },
    get playing(){return active.size>0;},
    step(){for(const i of [0,2,1])active.get(i)?.step();},
    stop(){for(const i of active.keys())noteOff(i);}
  };
}
