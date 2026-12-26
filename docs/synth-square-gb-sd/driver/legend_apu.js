// SPDX-License-Identifier: BSD-3-Clause
import {runLegendSequence} from './legend_sequence.js';

const cursor=(base=0)=>({base,pos:0,wait:1});
const signed=n=>n<128?n:n-256;
export function runLegendApu(bytes,track,profile,plays,programs){
  const first=profile==='ffl1',load=programs?.bank?0:bytes[6]|bytes[7]<<8;
  const calls=[],origins=[],reads=[];
  let origin=null,pan=first?0:255;
  function write(call,r,value){
    (calls[call]??=[]).push(r<<8|(value&255));
    (origins[call]??=[]).push(origin);
  }
  function read(a){
    if(!Number.isInteger(a)||a<0||a>=0x8000)throw Error('Invalid driver table address');
    programs?.access?.('driver',a,1);
    if(programs?.bank)return programs.bank[a];
    if(a<load||112+a-load>=bytes.length)throw Error('Missing table $'+a.toString(16));
    return bytes[112+a-load];
  }
  const word=a=>read(a)|read(a+1)<<8;
  const parts=[null,...[1,2,3,4].map(ch=>({
    ch,r:5*ch-3,level:0,offset:0,base:0,hi:0,lo:0,pending:15,
    macros:Array.from({length:4},()=>cursor())
  }))];
  for(const [r,v] of [[22,128],[20,119],[21,255]])write(0,r,v);
  if(first){
    for(const [r,v] of [[22,143],[0,0],[2,0],[7,0],[12,0],[17,0],[21,0]])write(0,r,v);
    for(const [r,v] of [[22,143],[10,255],[20,119]])write(1,r,v);
  }
  function stereo(call,ch,bits){
    const k=1<<(ch-1);
    pan=(pan&~(17*k))|bits*k;
    write(call,21,pan);
  }
  function wave(call,a){
    write(call,10,0);
    for(let i=0;i<16;i++)write(call,32+i,read(a+i));
    write(call,10,128);
    if(!first)write(call,12,0);
    write(call,14,128|(first?parts[3].hi:7));
  }
  // I uses byte offsets within four independently timed macros.
  function advance(m,i){
    m.wait=(m.wait-1)&255;
    if(m.wait)return;
    const base=word([0x6870,0x68d3,0x69ae,0x692f][i]+2*m.base);
    for(let n=0;n<256;n++){
      const a=base+m.pos,d=read(a);
      if(!d){m.pos=read(a+1);continue;}
      m.pos=(m.pos+(i<2?2:1))&255;
      m.wait=i<2?d:d&63;
      return i<2?read(a+1):d;
    }
    throw Error('Macro cycle');
  }
  function beforeTick(call){
    origin=null;
    write(call,0,0);
    for(const t of parts.slice(1,4)){
      if(t.done)continue;
      origin=t.origin;
      const {ch,r,macros:m}=t,key=t.pending>>4,attack=t.pending!==15&&key<12;
      t.pending=15;
      if(attack){
        t.base=word(0x4412+t.offset+key*2);
        for(const x of m.slice(0,3)){x.pos=0;x.wait=1;}
      }else if(key===12)t.base=65535;
      if(t.base===65535){
        write(call,r,8);
        if(ch!==3)write(call,r+2,128);
      }else{
        const v=advance(m[0],0);
        if(v!==undefined){
          const level=((v>>4)*t.level+16)&240;
          write(call,r,(ch===3?read(0x43ea+(level>>4)):level)|(v&15));
          if(ch!==3)write(call,r+2,t.hi|128);
        }
        const p=advance(m[1],1);
        if(p!==undefined){
          const pitch=t.base+signed(p),lo=pitch&255,hi=pitch>>8&7;
          if(t.lo!==lo)write(call,r+1,t.lo=lo);
          if(t.hi!==hi)write(call,r+2,t.hi=hi);
        }
        const d=advance(m[2],2);
        if(d!==undefined)write(call,r-1,d&192);
      }
      const b=advance(m[3],3);
      if(b!==undefined)stereo(call,ch,(b&128?16:0)|(b>>6&1));
    }
  }
  function command(call,ch,address,op,args){
    const t=parts[ch],{r}=t,[v,h]=args;
    origin=t.origin={ch,address};
    if(first){
      if(op<224)t.pending=op;
      else if(op>224&&op<240)t.level=op&15;
      else if(op>=240&&op<=244)t.offset=24*(op&15);
      else if(op===247)t.macros[v>>6]=cursor(v&63);
      else if(op===248)wave(call,0x69bd+16*v);
      else if(op===255){t.done=true;write(call,r,0);}
      return;
    }
    const noise=ch===4,wav=ch===3;
    function route(n){
      if(n>3)throw Error('CH'+ch+' · Expected stereo 0–3');
      stereo(call,ch,[0,1,16,17][n]);
    }
    if(op===255||(op>>4)===13){
      t.active=false;
      if(noise){write(call,r,0);write(call,r+1,0);write(call,r+2,128);}
      else if(wav&&op!==255)write(call,r,0);
      else {write(call,r+1,255);write(call,r+2,7);}
    }else if(op<224){
      const key=op>>4;
      if(key===12)return;
      if(!noise&&t.mod===undefined)throw Error('CH'+ch+' · Set MODULATION before a note');
      if(!wav&&t.env===undefined)throw Error('CH'+ch+' · Set ENVELOPE before a note');
      t.active=true;
      t.pitch=cursor(t.mod);
      t.volume=cursor(t.env);
      write(call,r,wav?t.level:read(t.env+1));
      t.base=noise?read(0x4619+key)|32768:word(0x4114+t.offset+key*2);
      write(call,r+1,t.base);
      write(call,r+2,wav?t.base>>8&7:t.base>>8);
    }else if(op<240&&!noise){
      const n=op&7;
      t.offset=op<232?n*24:(t.offset+24*[1,2,3,4,-1,-2,-3,-4][n])&255;
    }else{
      switch(op&15){
        case 0:if(wav)write(call,r,t.level=v);else t.env=v|h<<8;break;
        case 4:t.mod=v|h<<8;break;
        case 5:write(call,r-1,v);break;
        case 6:route(v);break;
        case 8:wave(call,v|h<<8);break;
        case 14:{
          const [a,b,c,d,e,f]=args.slice(ch===2?1:0);
          t.mod=a|b<<8;
          if(wav){write(call,r,t.level=c);wave(call,d|e<<8);}
          else {t.env=c|d<<8;write(call,r-1,e);}
          route(f);
        }
      }
    }
  }
  // III uses absolute redirects in its duration/value streams.
  function pair(m){
    if(--m.wait)return;
    if(!read(m.base))m.base=word(m.base+1);
    m.wait=read(m.base);
    m.base+=2;
    return read(m.base-1);
  }
  function update(call){
    for(const ch of [[2],[1],[3,4]][call%3]){
      const t=parts[ch],{r}=t;
      if(!t.active||!t.ready)continue;
      origin=t.origin;
      if(ch!==4){
        const p=pair(t.pitch);
        if(p!==undefined){
          const pitch=t.base+signed(p);
          write(call,r+1,pitch);
          write(call,r+2,pitch>>8&7);
        }
      }
      if(ch!==3&&t.volume.wait!==255){
        const v=pair(t.volume);
        if(v!==undefined){write(call,r,v);write(call,r+2,t.base>>8);}
      }
    }
  }
  const {events}=runLegendSequence(bytes,track,profile,plays,first?{command,beforeTick}:{command,update,wait(ch,n){parts[ch].ready=n;}},programs?.bank?programs:null);
  return {calls,origins,events,reads,notes:[]};
}
