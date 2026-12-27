// SPDX-License-Identifier: BSD-3-Clause
import {legendInstruction,legendReaders} from '../analyzer/legend.js';

// BGM sequence clock only. No CPU, trace, APU emulation or SFX arbitration.
export const lengths={
  ffl1:[96,72,48,36,32,24,18,16,12,9,8,6,4,3,2],
  ffl3:[144,96,72,48,36,32,24,18,16,12,9,8,6,4,3,2]
};

export function runLegendSequence(bytes,track,profile,plays,listener={},programs){
  if(!Number.isInteger(plays)||plays<1||plays>10000)throw RangeError('Invalid PLAY count');
  const clock=createLegendClock(bytes,track,profile,listener,programs);
  for(let i=0;i<plays;i++)if(clock.step()&&!listener)break;
  return {slot:clock.slot,events:clock.events};
}

export function createLegendClock(bytes,track,profile,listener,programs){
  if(!Object.hasOwn(legendReaders,profile))throw Error('Unsupported legend driver');
  if(!programs&&(!Number.isInteger(track)||track<1||track>bytes[4]))throw Error('Invalid track');
  const first=profile==='ffl1';
  const load=programs?0:bytes[6]|bytes[7]<<8;
  const slot=programs?track:bytes[112+(first?12:9)+track-1];
  if(!programs&&(!slot||slot>bytes[4]))throw Error('Invalid song table slot');
  const {table,channels}=legendReaders[profile];
  const parts=channels.map((channel,j)=>{
    const index=112+table-load+2*((slot-1)*channels.length+j);
    if(!programs&&(index<112||index+1>=bytes.length))throw Error('Table outside payload');
    return {channel,pc:programs?programs[channel].base:bytes[index]|bytes[index+1]<<8,wait:1,counter:0,second:0,done:false};
  });
  const events=[];
  let tempo=first?255:60,phase=first?0:255;
  function tick(call){
    listener.beforeTick?.(call,phase,tempo);
    for(const t of parts){
      if(t.done)continue;
      t.wait--;
      listener.wait?.(t.channel,t.wait);
      if(t.wait)continue;
      for(let step=0;;step++){
        const {pc:address,channel}=t,index=112+address-load;
        if(step>=256||events.length>=50000)throw Error('Instruction limit');
        let op,row,size;
        if(programs){
          row=programs[channel].rows.get(address);
          if(!row)throw Error('CH'+channel+' · Missing instruction at $'+address.toString(16));
          ({op,size}=row);
        }else{
          if(index<112||index>=bytes.length||address>=0x8000)throw Error('PC outside payload');
          op=bytes[index];
          row=legendInstruction(bytes.subarray(index),profile,channel);
          if(row.name==='UNKNOWN')throw Error('Unsupported command at $'+address.toString(16));
          size=row.data.length;
        }
        const [value,target]=row.args;
        events.push({call,channel,address});
        listener.command?.(call,channel,address,op,row.args,tempo);
        t.pc+=size;
        if(op<0xe0){
          if(first&&op===0x0f)t.wait=256;
          else if(first&&(op&15)===15){
            // Index 15 at $4403 overlaps the first frequency word.
            programs?.access?.('driver',0x4412,1);
            const ticks=programs?programs.bank[0x4412]:bytes[112+0x4412-load];
            if(ticks===undefined)throw Error('Missing duration byte at $4412');
            t.wait=ticks||256;
          }else t.wait=lengths[profile][op&15];
          if(!t.wait)throw Error('Unknown duration');
          break;
        }
        if(op===0xff){t.done=true;break;}
        if(first){
          if(op===0xe0)tempo=value;
          if(op>=0xf9&&op<=0xfb)t.counter=op-0xf8;
          if(op===0xfc&&t.counter){t.counter--;t.pc=value;}
          if((op===0xfd&&!t.counter)||op===0xfe)t.pc=value;
        }else if(op>=0xf0||channel===4){
          const code=op&15;
          if(channel===2&&(code===7||code===14))tempo=value;
          if(code===1)t.pc=value;
          if(code===3)t.counter=value;
          if(code===10)t.second=value;
          if(code===2||code===9){
            const key=code===2?'counter':'second';
            t[key]=(t[key]-1)&255;
            if(t[key])t.pc=value;
          }
          if(code===11&&t.counter===value)t.pc=target;
        }
      }
    }
  }
  // I adds tempo modulo 256 before draining ticks. III advances twice per carry.
  let call=0;
  function step(){
    call++;
    if(first){
      phase=(phase+tempo)&255;
      while(phase>=60){phase-=60;tick(call);}
    }else{
      phase+=tempo;
      if(phase>=256){phase-=256;tick(call);tick(call);}
    }
    listener.update?.(call);
    return parts.every(t=>t.done);
  }
  return {slot,events,step};
}
