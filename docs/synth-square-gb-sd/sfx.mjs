// SPDX-License-Identifier: BSD-3-Clause
// One stream per hardware channel. Addresses inside a loop are CPU addresses.
function decode({base,bytes},first,channel){
  if(!Number.isInteger(base)||base<0||!(bytes instanceof Uint8Array)||base+bytes.length>65536)
    throw RangeError('Invalid SFX stream');
  const records=[];
  let loop=null,pc=0;
  const take=()=>{
    if(pc>=bytes.length)throw RangeError('Truncated SFX stream');
    return bytes[pc++];
  };
  for(;;){
    const address=base+pc,op=take();
    if(op===0){
      if(loop)throw Error('Unclosed SFX loop');
      return records;
    }
    if((op&0xf0)===(first?0xe0:0xf0)){
      if(loop)throw Error('Nested SFX loop');
      loop={index:records.length,count:(op&15)||256};
    }else if(op===(first?0xf0:0xef)){
      const target=take()|(take()<<8);
      if(!loop||records[loop.index]?.address!==target)throw Error('Unsupported SFX loop target');
      records.at(-1).repeat=loop;
      loop=null;
    }else{
      if(first&&op>=0xf0)throw Error('Unknown SFX command');
      const data=Array.from({length:channel===1?5:2},take);
      records.push({address,duration:op,data});
    }
  }
}

function voice(records,channel,first){
  let index=0,remaining=0,passes=0;
  return function tick(write,route){
    if(remaining>0&&--remaining>0)return true;
    const record=records[index];
    if(!record)return false;
    const {duration,data,repeat}=record;
    if(first)route();
    if(channel===1)data.forEach((value,r)=>write(r,value));
    else{
      if(first)write(16,0);
      write(17,data[0]);write(18,data[1]);write(19,128);
    }
    if(!first)route();
    remaining=duration;
    if(repeat&&++passes<repeat.count)index=repeat.index;
    else{
      if(repeat)passes=0;
      index++;
    }
    return true;
  };
}

// The caller owns BGM state. An end reports a handoff, not a generic key-off.
export function createSfx(profile,write){
  if(!['ffa','ffl1','ffl2','ffl3'].includes(profile))throw Error('Unknown SFX driver');
  const first=profile==='ffl1';
  const channels=[1,4];
  let voices=[];
  return {
    start({pulse,noise}){
      voices=[pulse,noise].map((stream,i)=>stream==null?null:
        voice(decode(stream,first,channels[i]),channels[i],first));
    },
    tick(nr51){
      if(!Number.isInteger(nr51)||nr51<0||nr51>255)throw RangeError('Expected NR51 byte');
      const ended=[];
      for(const [i,ch] of channels.entries()){
        if(!voices[i])continue;
        const active=voices[i](write,()=>write(21,nr51|=ch===1?0x11:0x88));
        if(!active){
          voices[i]=null;
          ended.push(ch);
        }
      }
      return ended;
    }
  };
}
