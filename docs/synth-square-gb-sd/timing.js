// SPDX-License-Identifier: BSD-3-Clause
// Narrow model of the synthetic CH2 experiments in PROBES.md.
// Units are host PLAY calls, not BPM or APU clocks.
const lengths = [96,72,48,32,36,24,16,18,12,8,6,4,3];
export function lengthUnits(code){
  if(!Number.isInteger(code)||code<0||code>=lengths.length)throw RangeError('Unknown length code');
  return lengths[code];
}

const tickCall=(tempo,tick)=>1+Math.ceil((tick*256-59)/tempo);
export function markerCalls(tempo,codes){
  if(!Number.isInteger(tempo)||tempo<1||tempo>255)throw RangeError('Expected E7 value 1–255');
  let units=0;
  return [1,...codes.map(code=>{
    units+=lengthUnits(code);
    return tickCall(tempo,Math.floor(units/2));
  })];
}

// Each table uses its own countdown. A zero length denotes a LE16 jump.
// Refuse untested formats (chained jumps, out of range pointers).
export function readTable(bytes,address,kind){
  if(!['volume','vibrato'].includes(kind)||!(bytes instanceof Uint8Array)||
     !Number.isInteger(address)||address<0||address+bytes.length>65536)throw Error('Invalid table');
  let cursor=0,remaining=0;
  function step(){
    if(remaining){remaining--;return null;}
    if(bytes[cursor]===0){
      if(cursor+2>=bytes.length)throw Error('Truncated table jump');
      cursor=(bytes[cursor+1]|bytes[cursor+2]<<8)-address;
    }
    if(!bytes[cursor]||cursor+1>=bytes.length)throw Error('Invalid or unsupported table entry');
    step.entry=address+cursor;
    remaining=bytes[cursor]-1;
    const raw=bytes[cursor+1];
    cursor+=2;
    return kind==='vibrato'&&raw>=128?raw-256:raw;
  }
  // E4 redirects the next lookup without changing the current countdown.
  step.seek=(target,restart=false)=>{
    const offset=target-address;
    if(!Number.isInteger(offset)||offset<0||offset+1>=bytes.length)
      throw Error(kind==='volume'?'E0 address outside the volume bank':'E4 address outside the vibrato bank');
    cursor=offset;
    if(restart)remaining=0;
  };
  return step;
}

export function vibratoReader({bytes,address}){
  let target=address;
  const read=readTable(bytes,address,'vibrato');
  return {
    select(next){read.seek(next);target=next;},
    restart(){read.seek(target,true);},
    get entry(){return read.entry;},
    step(){return read();}
  };
}

function tableStep({period,volume,vibrato},pitch=vibratoReader(vibrato),level=readTable(volume.bytes,volume.address,'volume')){
  if(!Number.isInteger(period)||period<0||period>2047)throw RangeError('Invalid Pulse period');
  pitch.restart();
  return function step(){
    const writes=[];
    const offset=pitch.step(),nr22=level();
    if(offset!==null){
      // Experiment J: wrap the signed displacement before the NR24 write.
      const p=(period+offset)&0x7ff;
      writes.push([8,p&255],[9,p>>8]);
    }
    // Observed CH2 retrigger uses the base high byte, even across a pitch carry.
    if(nr22!==null)writes.push([7,nr22],[9,128|(period>>8)]);
    return writes;
  };
}

export function createPulseUpdates(settings){
  const step=tableStep(settings);
  let call=0;
  return ()=>++call%3===0?step():[];
}

// Experiment I: observed CH2 register values, not an assertion about CPU arithmetic.
export function pulsePeriod(octave,key){
  const index=12*octave+key;
  if(!Number.isInteger(octave)||octave<0||!Number.isInteger(key)||key<0||key>13||index>84)
    throw RangeError('Outside verified pulse pitch range (12 × octave + key = 0–84)');
  return 2048-Math.round(131072/440*2**((33-index)/12));
}

// Attack at PLAY 1 excludes host startup writes.
export function pulseFragment(tempo,bytes,settings,octaves,channel=2,targets=[]){
  if(channel!==1&&channel!==2)throw RangeError('Expected pulse channel 1 or 2');
  const phase=channel===1?1:0;
  const notes=Array.from(bytes);
  if(!notes.length||(notes[0]&15)>=14||notes.some(op=>!Number.isInteger(op)||
    op<0||op>=0xd0))throw Error('Unsupported pulse fragment');
  const starts=markerCalls(tempo,notes.map(op=>op>>4));
  const {volume}=settings;
  const pitch=vibratoReader(settings.vibrato);
  const level=readTable(volume.bytes,volume.address,'volume');
  let levelTarget=volume.address,step,units=0;
  return notes.map((op,i)=>{
    const change=targets[i];
    if(change?.vibrato!=null)pitch.select(change.vibrato);
    if(change?.volume!=null){
      levelTarget=change.volume;
      // Experiment O: CH1 only switches on attack. CH2 keeps its countdown.
      if(channel===2)level.seek(levelTarget);
    }
    const key=op&15,start=starts[i],end=starts[i+1];
    // Odd cumulative lengths start the next command on the lower tick,
    // but table reads wait for the upper tick (experiment C).
    const ready=tickCall(tempo,Math.ceil(units/2));
    const writes=[];
    if(key<14){
      const period=pulsePeriod(octaves?.[i]??3,key);
      level.seek(levelTarget,true);
      step=tableStep({...settings,period},pitch,level);
      const offset=levelTarget-volume.address;
      if(!volume.bytes[offset])throw Error('Expected an initial volume pair');
      writes.push([7,volume.bytes[offset+1]],[8,period&255],[9,128|(period>>8)]);
    }else if(key===15)writes.push([8,255],[9,7]);
    const updates=[];
    if(key!==15){
      for(let call=phase+3*Math.ceil((Math.max(start,ready)-phase)/3);call<end;call+=3){
        const changes=step();
        if(changes[0]?.[0]===8)settings.onPitch?.(call,pitch.entry,i);
        if(changes.length)updates.push({call,writes:changes});
      }
    }
    units+=lengthUnits(op>>4);
    return {start,end,writes,updates};
  });
}

// Per-note E7. Keep the accumulated fractional phase across tempo changes.
// Return only reached boundaries. Zero has no progress in the observation window.
export function tempoMarkers(tempos,codes){
  if(tempos.length!==codes.length)throw Error('Expected one tempo per note');
  let units=0,phase=59,call=1;
  const markers=[call];
  for(const [i,code] of codes.entries()){
    const tempo=tempos[i];
    if(!Number.isInteger(tempo)||tempo<0||tempo>255)throw RangeError('Expected E7 value 0–255');
    if(!tempo)break;
    units+=lengthUnits(code);
    const wait=Math.ceil((Math.floor(units/2)*256-phase)/tempo);
    phase+=wait*tempo;
    call+=wait;
    markers.push(call);
  }
  return markers;
}

// E4 activity over the opening note and contiguous holds. A repeated table
// address establishes a loop even when several entries have the same value.
export function pulsePreview(tempo,notes,settings){
  const entries=new Map();
  let onset=null,loop=null,min=null,max=null;
  let limit=1;
  while(limit<notes.length&&(notes[limit]&15)===14)limit++;
  const events=pulseFragment(tempo,notes,{...settings,onPitch(call,entry,index){
    if(index>=limit)return;
    if(entries.has(entry))loop??=call-entries.get(entry);
    else entries.set(entry,call);
    const raw=settings.vibrato.bytes[entry-settings.vibrato.address+1];
    const delta=raw>=128?raw-256:raw;
    if(delta!==0)onset??=call;
    min=Math.min(min??delta,delta);
    max=Math.max(max??delta,delta);
  }});
  return {events,summary:{end:events[limit-1].end,onset,loop,min,max}};
}
