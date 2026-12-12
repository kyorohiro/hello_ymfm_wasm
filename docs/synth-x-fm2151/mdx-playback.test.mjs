import assert from 'node:assert/strict';
import test from 'node:test';
import {mdxPlayback} from './mdx-playback.js';

function song(track,bank='') {
  const tracks=[track,...Array.from({length:8},()=>[0xf1,0])];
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
