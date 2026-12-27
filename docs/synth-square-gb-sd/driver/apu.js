// SPDX-License-Identifier: BSD-3-Clause
import {runLegendApu} from './legend_apu.js';
import {createLegendClock} from './legend_sequence.js';
import {frame} from '../flow_player.js';
import {createSequenceClock,runSequence} from './sequence.js';
import {readTable,pulsePeriod} from '../timing.js';
import {loadWave,wavePitch} from '../wave.js';

// Observed mixer and silence setup common to every subtune in these two GBS files.
const silence=[[0,0],[3,255],[8,255],[11,255],[13,255],[4,7],[9,7],[14,7],[17,0],[19,128]];
function createDriver(bytes,profile,programs,streaming=false,bus){
  const access=programs?.access;
  const load=programs?.bank?0:bytes[6]|bytes[7]<<8;
  const rom=programs?.bank??bytes.subarray(112,112+0x8000-load);
  // Only the table readers see patches. Neither sequence fetches nor the
  // reference CPU may execute bytes from an edited table.
  const bank=programs?.patches?.size?rom.slice():rom;
  for(const [pc,v] of programs?.patches??[])bank[pc-load]=v;
  const calls=[],reads=[],origins=[],notes=[];
  let origin=null;
  function write(call,r,v){
    if(bus&&!bus.write(r,v))return;
    if(streaming&&call>0)call=1;
    (calls[call]??=[]).push(r<<8|v);
    if(!streaming)(origins[call]??=[]).push(origin);
  }
  const batch=(call,list)=>list.forEach(([r,v])=>write(call,r,v));
  batch(0,[[22,128],[20,119],[21,255],[22,255],[2,16],[7,16],[12,16],[17,16],...silence,[20,119],[21,255]]);
  if(profile==='ffl2')batch(1,silence);
  let pan=255;
  const tracks=[null,...[1,2,3].map(channel=>({
    channel,base:channel*5-3,vibrato:profile==='ffa'?0x4192:0x418c,level:readTable(bank,load,'volume',access,programs?.holdAt),pitch:readTable(bank,load,'vibrato',access)
  }))];
  function command(call,ch,address,op,value,ready){
    const t=tracks[ch],r=t.base;
    origin=t.origin={ch,address};
    const fail=msg=>{throw Error('PLAY '+call+' CH'+ch+' $'+address.toString(16)+' · '+msg);};
    if(op===0xe6){
      if(value>3)fail('Unknown pan');
      t.pan=value;
      const bit=1<<(ch-1);
      pan=(pan&~(17*bit))|([0,1,16,17][value]*bit);
      const route=bus?bus.pan(ch,pan):pan;
      if(route!==null)write(call,21,route);
    }else if(op===0xe5&&ch!==3){t.duty=value;write(call,r-1,value);}
    else if(op===0xe8&&ch===3){
      if(value<load||value+16>load+rom.length)fail('Invalid wave pointer');
      access?.('wave',value,16);
      t.wave=value;
      reads.push({call,ch,kind:'wave',address:value});
      batch(call,loadWave(bank.subarray(value-load,value-load+16)));
    }else if(op===0xe0){
      t.volume=value;
      if(ch===3)write(call,r,value);
      if(ch===2){t.levelBase=value;t.level.seek(value);}
    }else if(op===0xe4){
      t.vibrato=value;
      t.pitch.seek(value);
    }else if(op===0xff){
      t.active=false;
      const low=ch===3?13:8;
      write(call,low,255);write(call,low+1,7);
    }else if(op<0xd0){
      const key=op&15;
      t.ready=ready;
      if(bus?.occupied(ch)){
        t.active=key!==15;
        return;
      }
      if(key===15){
        if(ch===1)bus?.rest();
        t.active=false;
        if(ch===3)write(call,r,0);
        else {write(call,r+1,255);write(call,r+2,7);}
      }else if(key<14){
        if(t.volume===undefined||t.octave===undefined)fail('Missing volume or octave');
        t.note={call,ch,address,volume:t.volume,vibrato:t.vibrato,wave:t.wave,
          duty:t.duty??0,pan:t.pan??3};
        notes.push(t.note);
        t.active=true;
        t.initialLevelSent=false;
        t.period=pulsePeriod(t.octave,key);
        if(t.vibrato!==undefined)t.pitch.seek(t.vibrato,true);
        if(ch===3){
          write(call,r,t.volume);
          batch(call,wavePitch(t.period));
        }else{
          access?.('volume',t.volume,2);
          t.levelBase=t.volume;
          t.level.seek(t.volume,true);
          reads.push({call,ch,kind:'attack',address:t.volume});
          write(call,r,bank[t.volume-load+1]);
          write(call,r+1,t.period&255);
          write(call,r+2,128|(t.period>>8));
        }
      }
    }else if(op<0xd8)t.octave=op&7;
    else if(op<0xe0)t.octave+=(op<0xdc?1:-1)*((op&3)+1);
    else if(op===0xe8||op===0xe5)fail('Unknown channel command');
  }
  function update(call,phase){
    const ch=[2,1,3][call%3],t=tracks[ch],r=t.base;
    if(bus?.occupied(ch)||!t.active||phase<t.ready)return;
    if(t.period===undefined){
      // First score attack was suppressed before CH1 acquired a pitch.
      if(!t.initialLevelSent){
        write(call,r,0xf0);
        write(call,r+2,0);
        t.initialLevelSent=true;
      }
      return;
    }
    t.note.delay??=call-t.note.call;
    origin=t.origin;
    if(t.vibrato!==undefined){
      const delta=t.pitch();
      if(delta!==null){
        reads.push({call,ch,kind:'vibrato',base:t.vibrato,address:t.pitch.entry});
        const p=(t.period+delta)&2047;
        write(call,r+1,p&255);write(call,r+2,p>>8);
      }
    }
    if(ch!==3&&!programs?.fixedEnvelope){
      const v=t.level();
      if(v!==null){
        reads.push({call,ch,kind:'volume',base:t.levelBase,address:t.level.entry});
        write(call,r,v);write(call,r+2,128|(t.period>>8));
      }
    }
  }
  // FFL II issues one more register batch the PLAY after the last END.
  function postlude(call){
    const wave=tracks[3].wave;
    const samples=wave===undefined?new Uint8Array(16).fill(255):bank.subarray(wave-load,wave-load+16);
    batch(call,silence);
    batch(call,[[6,0],[7,16],[9,135],...loadWave(samples)]);
    batch(call,[[0,0],[1,0],[2,16],[3,255],[4,135]]);
    const route=bus?bus.pan(1,pan&0xee):pan&0xee;
    if(route!==null)write(call,21,route);
  }
  return {command,update,postlude,calls,reads,origins,notes};
}

export function runApu(bytes,track,profile,plays,programs){
  if(profile==='ffl1'||profile==='ffl3')return runLegendApu(bytes,track,profile,plays,programs);
  const {command,update,postlude,calls,reads,origins,notes}=createDriver(bytes,profile,programs);
  const {events}=runSequence(bytes,track,profile,plays,{command,update,postlude},programs);
  return {calls,reads,origins,events,notes};
}

// The two calibrated wrappers call PLAY once per VBlank, after the first wait.
export function modelWindow(bytes,track,profile,seconds,programs){
  if(!Number.isInteger(seconds)||seconds<1||seconds>120)throw RangeError('Invalid window');
  const frames=[0],offsets=[],words=[],end=seconds*44100;
  for(let i=1;;i++){
    const frame=Math.round(i*70224*44100/4194304);
    if(frame>=end)break;
    frames.push(frame);
  }
  const {calls,reads,origins,events,notes}=runApu(bytes,track,profile,frames.length-1,programs);
  for(let i=0;i<frames.length;i++){
    offsets.push(words.length);
    if(calls[i])words.push(...calls[i]);
  }
  frames.push(end);
  offsets.push(words.length);
  return {reads,origins,events,notes,track,trace:{frames:Uint32Array.from(frames),offsets:Uint32Array.from(offsets),words:Uint16Array.from(words)}};
}

export function compareWrites(expected,actual,model){
  const hex=n=>n===undefined?'—':'$'+n.toString(16).padStart(4,'0');
  for(let i=0;i<Math.max(expected.frames.length,actual.frames.length);i++){
    const where=(model?'Track '+model.track+' · ':'')+(i?'PLAY '+i:'INIT');
    if(expected.frames[i]!==actual.frames[i])return where+' · sample position differs';
    const a=expected.offsets[i],b=actual.offsets[i];
    const na=expected.offsets[i+1]-a,nb=actual.offsets[i+1]-b;
    for(let j=0;j<Math.max(na,nb);j++){
      const x=j<na?expected.words[a+j]:undefined,y=j<nb?actual.words[b+j]:undefined;
      if(x!==y){
        const site=model?.origins[i]?.[j];
        const context=site?' · CH'+site.ch+' PC '+hex(site.address):'';
        return where+' write '+(j+1)+context+' · GBS '+hex(x)+' / model '+hex(y);
      }
    }
  }
  return null;
}

// Tetorica audition. Freeze the attack settings, not the later score.
// Start a fresh APU and align table updates to the chosen occurrence.
export function auditionNote(bytes,profile,patches,note,midi){
  return auditionDriverNote(bytes,profile,{patches},note,midi);
}

// Isolated, monophonic performance. One tick is one PLAY interval.
// An attack takes a fresh snapshot of the linked tables and starts at the
// selected occurrence's phase. It never executes subsequent score commands.
export function createDriverInstrument(bytes,profile,link,note){
  if(!['ffa','ffl1','ffl2','ffl3'].includes(profile))throw Error('Unknown driver');
  if(!Number.isInteger(note.ch)||note.ch<1||note.ch>(profile==='ffl3'?4:3))throw Error('Invalid channel');
  let voice;
  function tick(){
    if(!voice)return [];
    try{return voice.tick();}
    catch(error){voice=null;throw error;}
  }
  return {
    noteOn(midi,loop=false){
      voice=null;
      const programs=link(loop);
      voice=profile==='ffl1'||profile==='ffl3'
        ?runLegendApu(bytes,1,profile,0,{...programs,preview:{note,midi}},true)
        :startPulseWave(bytes,profile,programs,note,midi);
      return tick();
    },
    tick,
    noteOff(){
      const old=voice;
      voice=null;
      return old?old.rest():[];
    }
  };
}

export function auditionDriverNote(bytes,profile,programs,note,midi){
  const instrument=createDriverInstrument(bytes,profile,()=>programs,note);
  let attack=instrument.noteOn(midi);
  return ()=>{
    if(!attack)return instrument.tick();
    const writes=attack;
    attack=null;
    return writes;
  };
}

function startPulseWave(bytes,profile,programs,note,midi){
  if(!Number.isInteger(midi)||midi<36||midi>120)throw Error('Choose MIDI 36–120');
  const {ch,call,address,volume,vibrato,wave,duty,pan}=note;
  const {command,update,calls,reads}=createDriver(bytes,profile,programs,true);
  const send=(op,value)=>command(1,ch,address,op,value,0);
  send(0xe6,pan);
  if(ch===3){
    if(wave===undefined)throw Error('No WAVE loaded before this note');
    send(0xe8,wave);
  }else send(0xe5,duty);
  send(0xe0,volume);
  send(0xe4,vibrato);
  send(0xd0+Math.floor((midi-36)/12));
  send((midi-36)%12);
  let elapsed=0;
  function drain(){
    const writes=calls.flat();
    if(programs?.onTableStep)for(const read of reads){
      if(read.kind==='attack')programs.onTableStep('volume',0);
      else if(read.kind==='volume'||read.kind==='vibrato')
        programs.onTableStep(read.kind,read.address-read.base);
    }
    calls.length=reads.length=0;
    return writes;
  }
  return {
    tick(){
      if(elapsed>=(note.delay??0))update(call+elapsed,0);
      elapsed++;
      return drain();
    },
    rest(){send(0x0f);return drain();}
  };
}

// INIT and PLAY 1 can both have setup writes before the clock starts.
// Drain each batch immediately so looping songs retain no past trace.
export function streamApu(bytes,track,profile,programs,bus){
  const legend=profile==='ffl1'||profile==='ffl3';
  const driver=legend?runLegendApu(bytes,track,profile,0,programs,true,bus):createDriver(bytes,profile,programs,true,bus);
  const clock=legend?createLegendClock(bytes,track,profile,driver,programs?.bank?programs:null)
    :createSequenceClock(bytes,track,profile,driver,programs);
  let call=-1;
  return ()=>{
    const done=++call>0&&clock.step();
    const slot=call?1:0,words=driver.calls[slot]??[];
    driver.calls[slot]=[];
    driver.reads.length=driver.notes.length=0;
    return {call,sample:frame(call),words,events:clock.events.splice(0),done};
  };
}
