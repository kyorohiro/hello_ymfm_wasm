// SPDX-License-Identifier: BSD-3-Clause
// One stream per hardware channel. Addresses inside a loop are CPU addresses.
export function decodeEffectStream({base,bytes,sources},profile,channel){
  const first=profile==='ffl1';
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
      // FFA 23/27 branch back to the count opcode itself and reload it.
      if(profile==='ffa'&&loop?.count===4&&records[loop.index]?.address===target+1)
        loop.count=Infinity;
      else if(!loop||records[loop.index]?.address!==target)throw Error('Unsupported SFX loop target');
      records.at(-1).repeat=loop;
      loop=null;
    }else{
      if(first&&op>=0xf0)throw Error('Unknown SFX command');
      const data=Array.from({length:channel===1?5:2},take);
      records.push({address,duration:op,data,source:sources?.get(address)});
    }
  }
}

function voice(records,channel,first){
  let index=0,remaining=0,passes=0;
  return function tick(write,route,onRecord){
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
    onRecord?.(channel,record);
    remaining=duration;
    if(repeat&&++passes<repeat.count)index=repeat.index;
    else{
      if(repeat)passes=0;
      index++;
    }
    return true;
  };
}

// The host supplies current music-driver state, never the live SFX registers.
function restore(profile,ch,bgm,nr51,write){
  const first=profile==='ffl1';
  if(first)write(21,nr51|=ch===1?0x11:0x88);
  if(ch===1){
    write(0,0);
    if(first)write(21,nr51&=0xee);
    write(1,bgm.nr11);
    write(2,profile==='ffl3'?0:bgm.nr12);
    const fixed=profile==='ffl2'||profile==='ffl3';
    write(3,fixed?0xff:bgm.nr13);
    write(4,fixed?0x87:bgm.nr14);
    if(!first)write(21,nr51=(nr51&0xee)|bgm.pulseRoute);
  }else if(first){
    write(21,nr51&=0x77);
  }else{
    write(17,profile==='ffl3'?8:0);
    write(18,0);
    write(19,128);
    if(profile==='ffl3')write(21,nr51=(nr51&0x77)|bgm.noiseRoute);
  }
  return nr51;
}

const musicFields={
  ffa:['nr11','nr12','nr13','nr14','pulseRoute'],
  ffl1:['nr11','nr12','nr13','nr14'],
  ffl2:['nr11','nr12','pulseRoute'],
  ffl3:['nr11','pulseRoute','noiseRoute']
};

function checkMusic(profile,bgm){
  for(const key of musicFields[profile]){
    const value=bgm[key],mask=key==='pulseRoute'?0x11:key==='noiseRoute'?0x88:255;
    if(!Number.isInteger(value)||(value&mask)!==value)throw RangeError('Invalid BGM '+key);
  }
}

// Without a BGM snapshot, retain the standalone handoff-only behaviour.
export function createSfx(profile,write){
  if(!['ffa','ffl1','ffl2','ffl3'].includes(profile))throw Error('Unknown SFX driver');
  const first=profile==='ffl1';
  const channels=[1,4];
  let voices=[];
  return {
    start({pulse,noise}){
      voices=[pulse,noise].map((stream,i)=>{
        // III skips a null pointer. For other profiles an omitted active
        // channel is shorthand for a stream containing only the terminator.
        if(stream==null){
          if(profile==='ffl3'||!voices[i])return voices[i];
          return voice([],channels[i],first);
        }
        return voice(decodeEffectStream(stream,profile,channels[i]),channels[i],first);
      });
    },
    tick(nr51,bgm,onRecord){
      if(!Number.isInteger(nr51)||nr51<0||nr51>255)throw RangeError('Expected NR51 byte');
      if(bgm!=null)checkMusic(profile,bgm);
      const ended=[];
      for(const [i,ch] of channels.entries()){
        if(!voices[i])continue;
        const active=voices[i](write,()=>write(21,nr51|=ch===1?0x11:0x88),onRecord);
        if(!active){
          if(bgm)nr51=restore(profile,ch,bgm,nr51,write);
          voices[i]=null;
          ended.push(ch);
        }
      }
      return ended;
    }
  };
}
