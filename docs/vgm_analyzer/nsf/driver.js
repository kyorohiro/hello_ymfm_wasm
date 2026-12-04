// SPDX-License-Identifier: BSD-3-Clause
const clock = 1789773;
export function readNsfHeader(bytes) {
  if (bytes.length < 128 || String.fromCharCode(...bytes.subarray(0,5)) !== 'NESM\x1a') throw Error('Invalid NSF header');
  if (bytes[5] !== 1 || bytes[123] || (bytes[122] & 3) === 1) throw Error('Supported NSF configuration: v1, NTSC, internal NES APU');
  const word = at => bytes[at] | bytes[at+1]<<8;
  const count = bytes[6], first = bytes[7], load = word(8), init = word(10), play = word(12);
  if (!count || !first || first > count || Math.min(load,init,play)<0x6000) throw Error('Invalid NSF song count or driver address');
  return {count,first,load,init,play,period:(word(110)||16639)*44100/1e6};
}

export function createNsfDriver(module, bytes, track, forceBanked=false) {
  const {count,load,init,play,period} = readNsfHeader(bytes);
  if (!Number.isInteger(track) || track<1 || track>count) throw Error('Invalid NSF subtune');
  const payload = bytes.subarray(128), banks = bytes.slice(112,120);
  const banked = forceBanked || banks.some(Boolean);
  if (!payload.length || payload.length>0x100000 || (!banked && payload.length>65536-load) || (banked && load<0x8000)) throw Error('Unsupported NSF memory layout');
  let events, at = 0, frame = 0, calls = 0;
  function waitUntil(target){
    if(target>frame)events.push({type:'wait',samples:target-frame});
    frame=target;
  }
  const core = new WebAssembly.Instance(module,{env:{nsf_write:write}}).exports;
  const ram = new Uint8Array(core.memory.buffer,core.nsf_memory(),65536);
  function map(page,bank) {
    const addr=0x8000+page*4096, offset=bank*4096-(load&4095);
    ram.fill(0,addr,addr+4096);
    const begin=Math.max(0,offset),end=Math.min(payload.length,offset+4096);
    if(end>begin)ram.set(payload.subarray(begin,end),addr+begin-offset);
    if(events)events.push({type:'nes-apu-data',offset:addr,data:ram.slice(addr,addr+4096)});
  }
  function write(addr,value,cycle) {
    if(calls)waitUntil(at+Math.floor(cycle*44100/clock));
    if(addr>=0x5ff8){
      const page=addr-0x5ff8;
      if(banked && banks[page]!==value){banks[page]=value;map(page,value);}
    } else if(addr!==0x4014 && addr!==0x4016){
      // $4015 readback approximates the enabled channel bits.
      if(addr===0x4015)ram[addr]=value;
      events.push({type:'nes-apu-write',register:addr-0x4000,value,chipIndex:0});
    }
  }
  if(banked)banks.forEach((bank,page)=>map(page,bank));
  else ram.set(payload,load);
  core.nsf_init();
  let initial=[{type:'nes-apu-data',offset:0x8000,data:ram.slice(0x8000)},
    {type:'nes-apu-write',register:0x15,value:15,chipIndex:0},
    {type:'nes-apu-write',register:0x17,value:0x40,chipIndex:0}];
  ram[0x4015]=15;
  events=initial;
  if(!core.nsf_call(init,track-1,clock))throw Error('NSF INIT routine did not return');
  return function nextBatch(){
    if(initial){const result=initial;initial=null;return result;}
    events=[];
    at=Math.round(++calls*period);
    waitUntil(at);
    if(!core.nsf_call(play,0,Math.ceil(period*clock/44100)))throw Error('NSF PLAY routine did not return within its interval');
    return events;
  };
}

export function captureNsf(module,bytes,track,seconds,fadeSeconds=0,forceBanked=false) {
  const total=Math.round((seconds+fadeSeconds)*44100);
  if(!Number.isSafeInteger(total)||total<0||total>0xffffffff)throw Error('Invalid NSF capture duration');
  const next=createNsfDriver(module,bytes,track,forceBanked);
  let frame=0, pos=256, out=new Uint8Array(65536);
  function emit(...values){
    if(pos+values.length>out.length){
      if(out.length>=16*1024*1024)throw Error('NSF register trace exceeds 16 MiB');
      const larger=new Uint8Array(out.length*2);larger.set(out);out=larger;
    }
    out.set(values,pos);pos+=values.length;
  }
  while(frame<total){
    for(const e of next()){
      if(e.type==='wait'){
        let n=Math.min(total-frame,e.samples);frame+=n;
        while(n){const part=Math.min(n,65535);emit(0x61,part&255,part>>8);n-=part;}
        if(frame===total)break;
      }else if(e.type==='nes-apu-write')emit(0xb4,e.register,e.value);
      else {const n=e.data.length+2;emit(0x67,0x66,0xc2,n&255,n>>8,0,0,e.offset&255,e.offset>>8,...e.data);}
    }
  }
  emit(0x66);out.set([86,103,109,32]);
  const header=new DataView(out.buffer);
  for(const [addr,value] of [[4,pos-4],[8,0x161],[0x18,total],[0x34,0xcc],[0x84,clock]])header.setUint32(addr,value,true);
  return {buffer:out.buffer.slice(0,pos),sourceHeader:{format:'NSF',track,captureSeconds:total/44100,playSeconds:seconds,fadeSeconds}};
}
