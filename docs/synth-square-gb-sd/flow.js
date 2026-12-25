// SPDX-License-Identifier: BSD-3-Clause
import {lengthUnits,pulseFragment,pulsePeriod} from './timing.js';

// One synthetic track at fixed E7=$80. Only execute addresses within the fragment.
export function traceFlow(bytes,base){
  if(!(bytes instanceof Uint8Array)||!Number.isInteger(base)||base<0||base+bytes.length>65536)
    throw RangeError('Expected a fragment within the 16-bit address space');
  let pc=base,counter=0,units=0,octave=3;
  const rows=[],seen=new Set();
  function read(){
    if(pc<base||pc>=base+bytes.length)throw Error('Read outside fragment at $'+pc.toString(16));
    return bytes[pc++-base];
  }
  const address=()=>read()|(read()<<8);
  for(let i=0;i<4096;i++){
    const state=pc*512+counter*2+(units%2);
    if(seen.has(state))return {rows,reason:'Repeated state'};
    seen.add(state);
    const at=pc,before=counter,op=read(),call=1+2*Math.floor(units/2);
    let target=null,period=null,duty=null;
    if(op===0xe5)duty=read();
    else if(op===0xe3)counter=read();
    else if(op===0xe1)target=address();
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
    rows.push({call,pc:at,op,before,counter,octave,period,duty,size:pc-at,next:op===0xff?null:target??pc});
    if(op===0xff)return {rows,reason:'END'};
    if(target!==null)pc=target;
  }
  return {rows,reason:'Step limit'};
}

// Index by host PLAY call. The host sets duty and mixer before call 1.
function pulseTrack({rows,reason},settings,channel){
  if(reason!=='END')throw Error(reason+' · playback requires a finite sequence');
  const end=rows.at(-1).call;
  if(end>601)throw Error('Playback limit is 600 PLAY intervals');
  const events=rows.filter(r=>r.op<0xd0);
  const notes=events.map(r=>r.op);
  if(!notes.length||(notes[0]&15)>=14)throw Error('Start playback with a pulse note (low digit 0–D)');
  return {end,rows,events:pulseFragment(128,notes,settings,events.map(r=>r.octave),channel)};
}

// At a shared boundary the driver dispatches CH2 then CH1, then the
// scheduled table update. Both FF commands address CH2 (experiment E).
export function compilePulseFlow(flow,settings,secondFlow=null){
  const tracks=[pulseTrack(flow,settings,2)];
  if(secondFlow)tracks.push(pulseTrack(secondFlow,settings,1));
  const calls=Array.from({length:Math.max(...tracks.map(t=>t.end))+1},()=>[]);
  const map=(writes,index)=>index===0?writes:writes.map(([r,v])=>[r-5,v]);
  for(const [i,{end,rows,events}] of tracks.entries()){
    let note=0;
    for(const row of rows){
      if(row.op===0xe5)calls[row.call].push([i===0?6:1,row.duty]);
      if(row.op<0xd0)calls[row.call].push(...map(events[note++].writes,i));
    }
    calls[end].push([8,255],[9,7]);
  }
  for(const [i,{events}] of tracks.entries()){
    for(const event of events)for(const update of event.updates)
      calls[update.call].push(...map(update.writes,i));
  }
  return calls;
}
