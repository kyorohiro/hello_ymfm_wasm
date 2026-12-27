// SPDX-License-Identifier: BSD-3-Clause
import {songEntry,disassemble,controlOpcode} from '../sequence.js';
import {runLegendSequence} from './legend_sequence.js';
import {lengthUnits} from '../timing.js';

// The two verified GBS wrappers have a one-based subtune map at payload +14.
// These addresses do not describe cartridge images or other GBS rips.
const tables={ffa:0x4a12,ffl2:0x49f5};
export function readTrackStarts(bytes,track,profile){
  if(!Object.hasOwn(tables,profile))throw Error('Unsupported driver profile');
  const count=bytes[4],load=bytes[6]|bytes[7]<<8;
  if(!Number.isInteger(track)||track<1||track>count)throw Error('Invalid track');
  const slot=bytes[112+14+track-1];
  if(!slot||slot>count)throw Error('Invalid song table slot');
  const offset=112+tables[profile]-load+6*(slot-1);
  if(offset<112)throw Error('Song table outside payload');
  return {slot,load,...songEntry(bytes,offset)};
}

// Data-only execution. No CPU, register trace or observed track positions.
export function runSequence(bytes,track,profile,plays,listener,programs){
  if(!Number.isInteger(plays)||plays<1||plays>10000)throw RangeError('Invalid PLAY count');
  const clock=createSequenceClock(bytes,track,profile,listener,programs);
  for(let i=0;i<plays;i++)if(clock.step()&&!listener)break;
  return {slot:clock.slot,events:clock.events};
}

export function createSequenceClock(bytes,track,profile,listener,programs){
  const starts=programs?.bank
    ?{slot:track,ch1:programs[1].base,ch2:programs[2].base,ch3:programs[3].base}
    :readTrackStarts(bytes,track,profile);
  const tracks=[2,1,3].map(channel=>({channel,pc:starts['ch'+channel],
    units:0,counter:0,second:profile==='ffl2'?10:0,done:false}));
  const events=[];
  // Observed FFA CH2 latch. No audible use established.
  let controlC1C8;
  let phase=59,tempo;
  let call=0,finished=false,postludePending=false;
  function step(){
    call++;
    if(finished){
      if(postludePending)listener.postlude(call);
      postludePending=false;
      return true;
    }
    for(const t of tracks){
      if(t.done||Math.floor(t.units/2)*256>phase)continue;
      for(let steps=0;;steps++){
        const {channel,pc:address}=t;
        const program=programs?.[channel],code=program?.bytes??bytes;
        const offset=program?address-program.base:112+address-starts.load;
        const fail=msg=>{throw Error('PLAY '+call+' CH'+channel+' $'+address.toString(16)+' · '+msg);};
        if(steps>=256||events.length>=50000)fail('Instruction limit');
        if(program&&!program.lines.has(address))fail('Outside edited channel');
        if(offset<(program?0:112)||offset>=code.length||address>=0x8000)fail('PC outside payload');
        let row;
        try{row=disassemble(code.subarray(offset,offset+4),channel,profile,1)[0];}
        catch(error){fail(error.message);}
        const op=controlOpcode(code[offset],channel,profile),[value,dest]=row.args;
        events.push(program?{call,channel,address,instruction:row}:{call,channel,address});
        listener?.command(call,channel,address,op,value,Math.ceil(t.units/2)*256);
        t.pc+=row.data.length;
        if(op<0xd0){
          t.units+=lengthUnits(op>>4);
          break;
        }
        if(op===0xff){t.done=true;break;}
        if(row.name==='CONTROL_EC'||row.name==='CONTROL_FC')controlC1C8=value;
        if(op===0xe1)t.pc=value;
        if(op===0xe3)t.counter=value;
        if(op===0xea)t.second=value;
        if(op===0xe2||op===0xe9){
          const key=op===0xe2?'counter':'second';
          t[key]=(t[key]-1)&255;
          if(t[key])t.pc=value;
          else if(program&&t.pc===program.base+code.length)
            fail('Line '+program.lines.get(address)+' · Repeat exited the copy. Add END or JUMP after it.');
        }
        if(op===0xeb&&t.counter===value)t.pc=dest;
        if(op===0xe7&&channel===2)tempo=value;
        if(row.name==='UNKNOWN'||(op===0xe7&&channel!==2&&profile==='ffa'))
          fail('Unsupported opcode $'+op.toString(16));
      }
    }
    listener?.update(call,phase);
    finished=tracks.every(t=>t.done);
    if(finished&&!listener)return true;
    postludePending=finished&&profile==='ffl2'&&!!listener?.postlude;
    if(tempo===undefined)throw Error('Missing initial CH2 tempo');
    phase+=tempo;
    return finished&&!postludePending;
  }
  return {slot:starts.slot,events,step,get controlC1C8(){return controlC1C8;}};
}

// Compare only after the independent pass. INIT is call zero.
export function compareFetches(bytes,track,reference,plays){
  const execute=['ffl1','ffl3'].includes(reference.profile)?runLegendSequence:runSequence;
  const actual=execute(bytes,track,reference.profile,plays);
  if(actual.slot!==reference.slot)return {matched:0,error:'Song table slot mismatch'};
  const observed=reference.events.filter(e=>e.call<=plays);
  for(let i=0;i<Math.max(actual.events.length,observed.length);i++){
    const a=actual.events[i],b=observed[i];
    if(!a||!b||a.call!==b.call||a.channel!==b.channel||a.address!==b.address){
      const describe=e=>e?'PLAY '+e.call+' CH'+e.channel+' $'+e.address.toString(16).toUpperCase():'end';
      return {matched:i,error:'GBS '+describe(b)+' / model '+describe(a)};
    }
  }
  return {matched:observed.length,error:null};
}
