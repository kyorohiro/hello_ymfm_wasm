// SPDX-License-Identifier: BSD-3-Clause
import {createCpu} from './cpu.js';

const clock = 4194304;
export function readGbsHeader(bytes) {
  if (bytes.length < 112 || String.fromCharCode(...bytes.subarray(0,3)) !== 'GBS' || bytes[3] !== 1)
    throw Error('Expected GBS v1');
  const word = offset => bytes[offset] | bytes[offset+1]<<8;
  const count=bytes[4], first=bytes[5], load=word(6), init=word(8), play=word(10), stack=word(12);
  if (!count || !first || first>count || load>=0x8000 || !init || !play || stack<0x8002)
    throw Error('Unsupported GBS addresses or song count');
  if (bytes[15]&0x78) throw Error('GBS interrupt mode is unsupported');
  return {count,first,load,init,play,stack};
}

// Test observers receive ROM addresses and mapped RAM accesses (address, value, isWrite).
export function createGbsDriver(bytes, track, {onRomRead,onApuWrite,onRamAccess}={}) {
  const {count,load,init,play,stack}=readGbsHeader(bytes);
  if (!Number.isInteger(track)||track<1||track>count) throw Error('Invalid GBS subtune');
  const rom=bytes.subarray(112), ram=new Uint8Array(65536);
  if (!rom.length || rom.length+load>0x400000) throw Error('Unsupported GBS program size');
  let bank=1, elapsed=0, frame=0, events=[];
  function read(a) {
    if(a<0x8000){
      onRomRead?.(a);
      return rom[(a<0x4000?a:bank*0x4000+(a&0x3fff))-load] ?? 0xff;
    }
    const addr=a>=0xe000&&a<0xfe00?a-0x2000:a;
    onRamAccess?.(addr,ram[addr],false);
    return ram[addr];
  }
  function write(a,v) {
    if(a>=0x2000&&a<0x4000){bank=v||1;return;}
    if(a<0x8000)return;
    const addr=a>=0xe000&&a<0xfe00?a-0x2000:a;
    ram[addr]=v;
    onRamAccess?.(addr,ram[addr],true);
    if(a>=0xff10&&a<=0xff3f){
      onApuWrite?.(a-0xff10,v);
      events.push({type:'gameboy-dmg-write',register:a-0xff10,value:v,chipIndex:0});
    }
  }
  ram[0xff06]=bytes[14];ram[0xff07]=bytes[15]&7;
  write(0xff26,0x80);write(0xff24,0x77);write(0xff25,0xff);
  const call=createCpu(read,write,stack,load,track-1);
  call(init);
  let initial=events;
  function next(){
    if(initial){const result=initial;initial=null;return result;}
    const tac=ram[0xff07];
    const ticks=tac&4 ? (256-ram[0xff06])*[1024,16,64,256][tac&3]/(bytes[15]&128?2:1) : 70224;
    elapsed+=ticks;
    const target=Math.round(elapsed*44100/clock);
    events=[{type:'wait',samples:target-frame}];frame=target;
    call(play);
    return events;
  }
  next.save=()=>({cpu:call.save(),ram:ram.slice(),bank,elapsed,frame,initial});
  next.restore=state=>{
    ram.set(state.ram);call.restore(state.cpu);
    ({bank,elapsed,frame,initial}=state);
  };
  return next;
}

export function captureGbs(bytes,track,seconds,fadeSeconds=0) {
  const total=Math.round((seconds+fadeSeconds)*44100);
  if(!Number.isSafeInteger(total)||total<1||total>0xffffffff)throw Error('Invalid GBS duration');
  const next=createGbsDriver(bytes,track);
  let out=new Uint8Array(65536),pos=256,frame=0;
  function emit(...args){
    if(pos+args.length>out.length){
      if(out.length>=16*1024*1024)throw Error('GBS trace exceeds 16 MiB');
      const larger=new Uint8Array(out.length*2);larger.set(out);out=larger;
    }
    out.set(args,pos);pos+=args.length;
  }
  while(frame<total){
    for(const e of next()){
      if(e.type==='wait'){
        let n=Math.min(total-frame,e.samples);frame+=n;
        while(n){const part=Math.min(n,65535);emit(0x61,part&255,part>>8);n-=part;}
        if(frame===total)break;
      }else emit(0xb3,e.register,e.value);
    }
  }
  emit(0x66);out.set([86,103,109,32]);
  const header=new DataView(out.buffer);
  for(const [offset,value] of [[4,pos-4],[8,0x161],[0x18,total],[0x34,0xcc],[0x80,clock]])header.setUint32(offset,value,true);
  return {buffer:out.buffer.slice(0,pos),sourceHeader:{format:'GBS',track,playSeconds:seconds,fadeSeconds,captureSeconds:total/44100}};
}
