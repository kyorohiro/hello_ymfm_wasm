import assert from 'node:assert/strict';
import test from 'node:test';
import {mdxPlayback} from './mdx-playback.js';

import {MockSoundEngine,drainPlayer} from '../../tetorica_src/runtime/test-support/vgm-engine-mock.js';
import {VgmPlayer} from '../js/vgmplayer.js';
import {createOki6258Registers,oki6258Divisor} from '../vgm_analyzer/oki6258_samples.js';

function song(track,bank='',pcm=[0xf1,0]) {
  const tracks=[track,...Array.from({length:7},()=>[0xf1,0]),pcm];
  const header=new Uint8Array(20),v=new DataView(header.buffer);
  let offset=20;
  tracks.forEach((commands,i)=>{v.setUint16(i*2+2,offset);offset+=commands.length;});
  v.setUint16(0,offset);
  const voice=new Uint8Array(27);
  voice.set([0,7,15]);
  return Uint8Array.from([13,10,26,...new TextEncoder().encode(bank),0,...header,...tracks.flat(),...voice,255]);
}
test('two repeated notes produce separate gates at the Timer B rate',()=>{
  const vgm=mdxPlayback(song([0xff,215,0xfd,0,0xfb,0x83,0xf6,2,0,0x80,47,0xf5,0xff,0xfb,0xf1,0]));
  const view=new DataView(vgm.buffer);
  assert.equal(view.getUint32(0x18,true),Math.round(96*41*1024*44100/4000000));
  const gates=[],tl=[];
  let t=0;
  for(let i=64;i<vgm.length;) {
    const op=vgm[i++];
    if(op===0x61){t+=view.getUint16(i,true);i+=2;}
    else if(op===0x54){const reg=vgm[i++],value=vgm[i++];if(reg===8)gates.push([t,value]);if(reg===0x60)tl.push(value);}
    else {assert.equal(op,0x66);break;}
  }
  assert.equal(tl.at(-1),3);
  assert.deepEqual(gates,[[0,120],[Math.round(t/2),0],[Math.round(t/2),120],[t,0]]);
});
test('reports external banks, unsupported instructions and truncated notes',()=>{
  assert.throws(()=>mdxPlayback(song([0xf1,0],'KIT')),/PDX KIT/);
  assert.throws(()=>mdxPlayback(song([0xec,0])),/\$EC on track 1/);
  assert.throws(()=>mdxPlayback(song([0x83])),/Truncated/);
});

test('PDX slots, rate, pan and stop reach MSM6258 alongside FM writes',()=>{
  const bank=new Uint8Array(772),v=new DataView(bank.buffer);
  for(const [slot,offset] of [[5,768],[17,770]]) {
    v.setUint32(slot*8,offset);v.setUint32(slot*8+4,2);
  }
  bank.set([0x12,0x34,0x56,0x78],768);
  const pcm=[0xed,0,0xfc,1,0x85,3,0xed,4,0xfc,2,0x91,3,0xf1,0];
  const bytes=mdxPlayback(song([0xfd,0,0x80,7,0xf1,0],'KIT',pcm),bank);
  const engine=new MockSoundEngine(),writes=[],gates=[];
  const regs=createOki6258Registers(8000000,6);
  engine.writeYm2151=(r,v)=>{if(r===8) gates.push(v);};
  engine.writeOki6258=(r,v)=>{
    regs.write(r,v);
    if(r===1) writes.push([engine.frames,v,regs.state.clock/oki6258Divisor(regs.state.divider),regs.state.pan]);
  };
  const player=new VgmPlayer(engine);player.load(bytes);player.play();drainPlayer(player,128);
  assert.deepEqual(writes.map(w=>w.slice(1)),[[18,3906.25,1],[52,3906.25,1],[86,15625,2],[120,15625,2]]);
  assert.equal(writes[0][0],0);
  assert.equal(writes[2][0],Math.round(4*56*1024*44100/4000000));
  assert.deepEqual(gates,[120,0]);
  assert.equal(regs.state.playing,false);
});
