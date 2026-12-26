// SPDX-License-Identifier: BSD-3-Clause
import {lengthUnits,pulseFragment,pulsePeriod,vibratoReader} from './timing.js';

function secondInitial(profile){
  return profile==='ffl2'?10:profile==='ffa'?0:null;
}

// Experiment Q. FF itself still shows the pre-reset values on every track.
export function counterBoundary(tracks,profile){
  const second=secondInitial(profile);
  if(second===null||!tracks.length||tracks.some(t=>t.reason!=='END'))return null;
  const end=Math.max(...tracks.map(t=>t.rows.at(-1).call));
  return {end,resetPlay:profile==='ffl2'?end+1:null,initial:[0,second]};
}

// One synthetic track at fixed E7=$80. Only execute addresses within the fragment.
export function traceFlow(bytes,base,channel=2,profile="unknown"){
  if(!(bytes instanceof Uint8Array)||!Number.isInteger(base)||base<0||base+bytes.length>65536)
    throw RangeError('Expected a fragment within the 16-bit address space');
  let pc=base,counter=0,second=secondInitial(profile),units=0,octave=3;
  const rows=[],seen=new Set();
  function read(){
    if(pc<base||pc>=base+bytes.length)throw Error('Read outside fragment at $'+pc.toString(16));
    return bytes[pc++-base];
  }
  const address=()=>read()|(read()<<8);
  for(let i=0;i<4096;i++){
    const state=(pc*257+(second??256))*512+counter*2+(units%2);
    if(seen.has(state))return {rows,reason:'Repeated state'};
    seen.add(state);
    const at=pc,before=counter,priorSecond=second,op=read(),call=1+2*Math.floor(units/2);
    const ready=1+2*Math.ceil(units/2);
    let target=null,period=null,duty=null,volume=null,wave=null,stereo=null,vibrato=null;
    if(channel===3&&op===0xe8)wave=address();
    else if(op===0xe0)volume=channel===3?read():address();
    else if(channel!==3&&op===0xe5)duty=read();
    else if(op===0xe4)vibrato=address();
    else if(op===0xe6){
      stereo=read();
      if(stereo>3)throw Error('Unverified E6 value at $'+at.toString(16)+' · use 00–03');
    }
    else if(op===0xe3)counter=read();
    else if(op===0xe1)target=address();
    else if(op===0xea)second=read();
    else if(op===0xe9){
      const dest=address();
      if(second===null)throw Error("Select a GBS profile or set Counter 2 with EA before E9");
      second=(second-1)&255;
      if(second!==0)target=dest;
    }
    else if(op===0xe2){
      const dest=address();
      counter=(counter-1)&255;
      if(counter!==0)target=dest;
    }else if(op===0xeb){
      const value=read(),dest=address();
      if(counter===value)target=dest;
    }else if(op<0xd0){
      units+=lengthUnits(op>>4);
      if((op&15)<14)period=pulsePeriod(octave,op&15);
    }else if(op<0xd8)octave=op&7;
    else if(op<0xe0){
      octave+=(op<0xdc?1:-1)*((op&3)+1);
      if(octave<0||octave>7)throw Error('Unverified octave shift');
    }
    else if(op!==0xff)throw Error('Unsupported opcode at $'+at.toString(16));
    rows.push({call,pc:at,op,before,counter,priorSecond,second,octave,period,duty,volume,wave,stereo,vibrato,ready,end:1+2*Math.floor(units/2),size:pc-at,next:op===0xff?null:target??pc});
    if(op===0xff)return {rows,reason:'END'};
    if(target!==null)pc=target;
  }
  return {rows,reason:'Step limit'};
}

// Index by host PLAY call. The host sets duty and mixer before call 1.
function finiteEnd({rows,reason}){
  if(reason!=='END')throw Error(reason+' · playback requires a finite sequence');
  const end=rows.at(-1).call;
  if(end>601)throw Error('Playback limit is 600 PLAY intervals');
  return end;
}

function pulseTrack({rows,reason},settings,channel){
  const end=finiteEnd({rows,reason});
  const events=[],targets=[];
  for(const row of rows){
    if(row.op===0xe4||row.op===0xe0){
      const change=targets[events.length]??={};
      if(row.op===0xe4)change.vibrato=row.vibrato;
      else change.volume=row.volume;
    }
    if(row.op<0xd0)events.push(row);
  }
  const notes=events.map(r=>r.op);
  if(!notes.length||(notes[0]&15)>=14)throw Error('Start playback with a pulse note (low digit 0–D)');
  return {end,rows,events:pulseFragment(128,notes,settings,events.map(r=>r.octave),channel,targets)};
}

// NR51 is shared. Stable ordering preserves CH2, CH1, CH3 dispatch and
// repeated writes in the same PLAY. Key by executed row, not by PC.
export function stereoWrites(two,one,three){
  const changes=[];
  for(const [track,bit] of [[two,2],[one,1],[three,4]]){
    if(track)for(const row of track.rows)if(row.op===0xe6)changes.push({row,bit});
  }
  let nr51=0xff;
  const writes=new Map();
  for(const {row,bit} of changes.sort((a,b)=>a.row.call-b.row.call)){
    nr51=(nr51&~(bit*0x11))|([0,1,16,17][row.stereo]*bit);
    writes.set(row,nr51);
  }
  return writes;
}

// At a shared boundary the driver dispatches CH2 then CH1, then the
// scheduled table update. Both FF commands address CH2 (experiment E).
export function compilePulseFlow(flow,settings,secondFlow=null,waveFlow=null){
  const stereo=stereoWrites(flow,secondFlow,waveFlow);
  const tracks=[pulseTrack(flow,settings,2)];
  if(secondFlow)tracks.push(pulseTrack(secondFlow,settings,1));
  const calls=Array.from({length:Math.max(...tracks.map(t=>t.end),waveFlow?finiteEnd(waveFlow):0)+1},()=>[]);
  const map=(writes,index)=>index===0?writes:writes.map(([r,v])=>[r-5,v]);
  for(const [i,{end,rows,events}] of tracks.entries()){
    let note=0;
    for(const row of rows){
      if(row.op===0xe6)calls[row.call].push([21,stereo.get(row)]);
      if(row.op===0xe5)calls[row.call].push([i===0?6:1,row.duty]);
      if(row.op<0xd0)calls[row.call].push(...map(events[note++].writes,i));
    }
    calls[end].push([8,255],[9,7]);
  }
  if(waveFlow)writeWave(calls,waveFlow.rows,settings,stereo);
  for(const [i,{events}] of tracks.entries()){
    for(const event of events)for(const update of event.updates)
      calls[update.call].push(...map(update.writes,i));
  }
  return calls;
}

// Experiment L. E8 triggers the wave channel. Notes only set level and period.
function writeWave(calls,rows,{wave,vibrato},stereo){
  let loaded=false,volume=null,period;
  const pitch=vibratoReader(vibrato);
  for(const row of rows){
    const {op,call,ready}=row;
    const out=calls[call];
    if(op===0xe4)pitch.select(row.vibrato);
    else if(op===0xe6)out.push([21,stereo.get(row)]);
    else if(op===0xe8){
      const offset=row.wave-wave.address;
      if(offset<0||offset+16>wave.bytes.length)throw Error('CH3 · E8 needs 16 bytes inside the wave bank');
      out.push([10,0]);
      for(let i=0;i<16;i++)out.push([32+i,wave.bytes[offset+i]]);
      out.push([10,128],[12,0],[14,135]);
      loaded=true;
    }else if(op===0xe0){
      volume=row.volume;
      out.push([12,volume]);
    }else if(op===0xff)out.push([13,255],[14,7]);
    else if(op<0xd0){
      if((op&15)===15){out.push([12,0]);continue;}
      if(row.period!==null){
        if(!loaded||volume===null)throw Error('CH3 · set E8 and E0 before the first note');
        period=row.period;
        pitch.restart();
        out.push([12,volume],[13,period&255],[14,period>>8]);
      }
      if(period===undefined)throw Error('CH3 · play a note before continuing');
      const end=row.end;
      for(let i=2+3*Math.ceil((ready-2)/3);i<end;i+=3){
        const delta=pitch.step();
        if(delta===null)continue;
        const p=(period+delta)&2047;
        calls[i].push([13,p&255],[14,p>>8]);
      }
    }
  }
}
