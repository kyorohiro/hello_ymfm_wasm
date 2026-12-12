// SPDX-License-Identifier: BSD-3-Clause
// MXDRV command layout: https://github.com/vampirefrog/mdxtools/blob/master/docs/MDX.md
import {readMdxLayout} from './mdx.js';

const clock=4000000;
const steps=[42,40,37,34,32,29,26,24,21,18,16,13,10,8,5,2];
const carriers=[8,8,8,8,12,14,14,15];
const semitones=[0,1,2,4,5,6,8,9,10,12,13,14];

// Fine volume encodes the attenuation in the low seven bits (YURAYSAN, MXDRV data notes).
// https://w.atwiki.jp/mxdrv/pages/23.html
// Compile a finite FM performance to timed OPM writes for the existing song worklet.
export function mdxPlayback(bytes) {
  const {bank,patches,sequences}=readMdxLayout(bytes);
  if (bank) throw Error('This MDX uses PDX '+bank+'; song playback currently supports FM only.');
  const events=[];
  let lastTick=0, operations=0;
  function event(tick,register,value) {
    if (events.length>=500000) throw Error('MDX exceeds the playback event limit.');
    events.push({tick,register,value});
  }
  for (const [ch,track] of sequences.entries()) {
    let sensitivity=0;
    let pos=0,tick=0,volume=8,pan=3,patch,gate=8,detune=0,legato=false,held=false,delay=0;
    const repeats=[];
    function byte() {
      if (pos>=track.length) throw Error('Truncated MDX track '+(ch+1)+'.');
      return track[pos++];
    }
    function word() {const value=byte()*256+byte();return value>=32768?value-65536:value;}
    function write(reg,value) {event(tick,reg,value);}
    function levels() {
      if (!patch) return;
      const mask=carriers[patch[1]&7];
      for (let i=0;i<4;i++) {
        const attenuation=volume>=128 ? volume&127 : steps[volume];
        write(0x60+8*i+ch,Math.min(127,(patch[7+i]&127)+((mask>>i&1)?attenuation:0)));
      }
    }
    function setVoice(id) {
      patch=patches.get(id);
      if (!patch) throw Error('Missing MDX voice '+id+'.');
      write(0x20+ch,(pan<<6)|(patch[1]&63));
      for (let group=0;group<6;group++) {
        if (group===1) continue;
        for (let slot=0;slot<4;slot++) write(0x40+32*group+8*slot+ch,patch[3+group*4+slot]);
      }
      levels();
    }
    function off(at) {
      if (held) event(at,8,ch);
      held=false;
    }
    while (pos<track.length) {
      if (++operations>250000 || tick>1000000) throw Error('MDX exceeds the playback sequence limit.');
      const op=byte();
      if (op<128) {off(tick);tick+=op+1;continue;}
      if (op<224) {
        if (ch>=8) throw Error('PCM notes require PDX playback.');
        const length=byte()+1;
        const pitch=Math.max(0,Math.min(95*64+63,(op-128)*64+detune));
        const note=pitch>>6;
        write(0x28+ch,(Math.floor(note/12)<<4)|semitones[note%12]);
        write(0x30+ch,(pitch&63)<<2);
        const sounding=gate<=8 ? Math.max(1,Math.floor(length*gate/8)) : Math.max(1,length-(256-gate));
        if (!held && delay<sounding) {event(tick+delay,8,ch|((patch?.[2]??15)&15)<<3);held=true;}
        if (!legato) off(tick+sounding);
        legato=false;
        tick+=length;
        continue;
      }
      switch (op) {
        case 0xff: event(tick,-1,byte()); break;
        case 0xfe: write(byte(),byte()); break;
        case 0xfd: {const id=byte();if(ch<8)setVoice(id);break;}
        case 0xfc: pan=byte()&3;if(ch<8)write(0x20+ch,(pan<<6)|((patch?.[1]??0)&63));break;
        case 0xfb: volume=byte();if(volume>15 && volume<128)throw Error('Invalid MDX volume.');levels();break;
        case 0xfa: volume=volume>=128?Math.min(255,volume+1):Math.max(0,volume-1);levels();break;
        case 0xf9: volume=volume>=128?Math.max(128,volume-1):Math.min(15,volume+1);levels();break;
        case 0xf8: gate=byte();break;
        case 0xf7: legato=true;break;
        case 0xf6: {const count=byte();byte();repeats.push({remaining:count||256,start:pos});break;}
        case 0xf5: {
          const offset=word(),repeat=repeats.at(-1);
          if (!repeat || pos+offset!==repeat.start) throw Error('Invalid MDX repeat.');
          if (--repeat.remaining) pos=repeat.start;
          else repeats.pop();
          break;
        }
        case 0xf4: {
          const offset=word();
          const target=pos+offset;
          if (!repeats.length || target+2>track.length || track[target-1]!==0xf5) throw Error('Invalid MDX repeat exit.');
          if (repeats.at(-1).remaining===1) {pos=target+2;repeats.pop();}
          break;
        }
        case 0xf3: detune=word();break;
        case 0xf1: {if(byte())byte();pos=track.length;break;} // Play one pass of song loops.
        case 0xf0: delay=byte();break;
        case 0xed: {const noise=byte();if(ch<8)write(15,noise);break;}
        case 0xea: {
          const mode=byte();
          if (mode===0x80 || mode===0x81) write(0x38+ch,mode===0x81?sensitivity:0);
          else {
            if (mode&0x40) throw Error('Unsupported MDX hardware LFO key sync.');
            write(0x1b,mode&3);write(0x18,byte());write(0x19,byte()|128);write(0x19,byte()&127);
            sensitivity=byte();write(0x38+ch,sensitivity);
          }
          break;
        }
        case 0xe8: break; // Enabling PCM8 alone produces no sound.
        default: throw Error('Unsupported MDX command $'+op.toString(16).toUpperCase()+' on track '+(ch+1)+'.');
      }
    }
    off(tick);
    lastTick=Math.max(lastTick,tick);
  }
  events.sort((a,b)=>a.tick-b.tick);
  const output=new Array(64).fill(0);
  let timer=200,tick=0,exact=0,samples=0;
  function advance(next) {
    exact+=(next-tick)*(256-timer)*1024*44100/clock;
    if (exact>44100*3600) throw Error('MDX exceeds the playback duration limit.');
    let wait=Math.round(exact)-samples;
    while (wait>0) {
      const count=Math.min(65535,wait);
      output.push(0x61,count&255,count>>8);
      wait-=count;samples+=count;
    }
    tick=next;
  }
  for (const e of events) {
    advance(e.tick);
    if (e.register===-1) timer=e.value;
    else output.push(0x54,e.register,e.value);
  }
  advance(lastTick);
  output.push(0x66);
  const result=Uint8Array.from(output),view=new DataView(result.buffer);
  result.set([86,103,109,32]);
  for (const [offset,value] of [[4,result.length-4],[8,0x150],[0x18,samples],[0x30,clock],[0x34,12]])
    view.setUint32(offset,value,true);
  return result;
}
