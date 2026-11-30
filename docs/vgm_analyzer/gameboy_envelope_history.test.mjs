import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import factory from '../generated/gameboy_apu_wasm.js';
import {GameboyApu} from '../js/gameboyapu.js';
import {createDmgEnvelopeCursor} from './gameboy_envelope_history.js';

const clock=44100*128;
function fixture(ch,config,second=false){
  const h=Buffer.alloc(256);h.write('Vgm ');h.writeUInt32LE(0x171,8);
  h.writeUInt32LE(0xcc,0x34);h.writeUInt32LE(clock+(second?0x40000000:0),0x80);
  const base=[0,5,15][ch],w=(r,v)=>[0xb3,r+(second?128:0),v];
  const setup=[[22,128],[20,0],[21,[1,2,8][ch]],[base+1,128],[base+2,config],
    [base+3,ch===2?0x23:0xe0],[base+4,0x87]];
  const bytes=Buffer.concat([h,Buffer.from([...setup.flatMap(args=>w(...args)),0x61,0,16,...w(base+4,0x87),0x61,0,16,0x66])]);
  bytes.writeUInt32LE(bytes.length-4,4);
  return {bytes,setup};
}
const module=await factory({wasmBinary:readFileSync(new URL('../generated/gameboy_apu_wasm.wasm',import.meta.url))});
for(const [ch,config] of [[0,0x39],[1,0x80],[2,0xf1]])test('DMG envelope follows isolated WASM voice '+[1,2,4][ch],async()=>{
  const {bytes,setup}=fixture(ch,config,true),cursor=createDmgEnvelopeCursor(bytes,1);
  const chip=await GameboyApu.create({clock,moduleFactory:async()=>module});
  try{
    for(const [r,v] of setup)chip.writeRegister(r,v);
    for(let pass=0;pass<2;pass++){
      if(pass)chip.writeRegister(setup.at(-1)[0],0x87);
      const pcm=chip.generateStereo(4096).right;
      const {rings}=cursor.read((pass+1)*4096);
      // Compare the envelope against PCM at the full-amplitude oscillator peaks
      // of each plateau, excluding samples that straddle an envelope tick.
      let start=0;
      for(let i=1;i<=pcm.length;i++){
        const levelAt=j=>Math.round((rings[ch][(pass*4096+j)%4410]+1)*7.5);
        if(i<pcm.length && levelAt(i)===levelAt(start))continue;
        if(i-start>45){
          const min=Math.min(...pcm.subarray(start+1,i-1));
          assert.equal(Math.round((15-min*480)/2),levelAt(start));
        }
        start=i;
      }
    }
    assert.equal(createDmgEnvelopeCursor(bytes,0).read(4096).levels[ch],0);
    assert.equal(cursor.read(1).levels[ch],config>>4);
  }finally{chip.dispose();}
});

test('DMG power pauses the frame sequencer and live envelope writes retain its countdown',()=>{
  const h=fixture(2,0xf1).bytes.subarray(0,256);
  const w=(r,v)=>[0xb3,r,v],wait=n=>[0x61,n&255,n>>8];
  const commands=[...w(17,0xf1),...wait(1),...w(22,128),...w(17,0xf2),...w(19,128),
    ...wait(448),...w(17,0x71),...wait(512),...w(22,0),...w(17,0xf1),...wait(300),
    ...w(22,128),...w(17,0x29),...w(19,128),...wait(512),0x66];
  const b=Buffer.concat([h,Buffer.from(commands)]);b.writeUInt32LE(b.length-4,4);
  const cursor=createDmgEnvelopeCursor(b);
  for(const [time,level] of [[0,0],[1,15],[449,7],[960,7],[961,0],[1261,2],[1772,2],[1773,3],[449,7]]){
    assert.equal(cursor.read(time).levels[2],level);
  }
});
