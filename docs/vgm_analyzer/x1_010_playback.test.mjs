// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import test from 'node:test';
import {renderSource} from '../../tetorica_src/cli/render.js';
import {createX1010Playback} from './x1_010_playback.js';

test('PCM key edges, partial ROM loads and channel mutes preserve the sample counter',()=>{
  const e=createX1010Playback(16000000);
  const {writeRegister:w,loadSampleMemory}=e.x1010Target;
  loadSampleMemory(Uint8Array.of(10,20),4096,8192);
  loadSampleMemory(Uint8Array.of(30,40),4098,8192);
  w(1,0xf0);w(2,16);w(4,1);w(5,254);w(0,1);
  const first=e.processFrames(1).left[0];
  assert(first>0);
  e.setChannelMuted(0,true);assert.equal(e.processFrames(2).left[0],0);
  e.setChannelMuted(0,false);w(0,1);
  assert.equal(e.processFrames(1).left[0],4*first);
  e.processFrames(4096);w(0,1);assert.equal(e.processFrames(1).left[0],first);
});

function testSong(){
  const commands=[];
  for(let chip=0;chip<2;chip++){
    const write=(address,value)=>commands.push(0xc8,(chip<<7)|(address>>8),address&255,value);
    commands.push(0x67,0x66,0x91,24,0,0,chip<<7,0,16,0,0,0,0,0,0,...Array(16).fill(64));
    write(0x1000,0xc0);write(128,15);
    for(let ch=0;ch<16;ch++){
      const reg=ch*8,wave=ch%2===1;
      write(reg+1,wave?0:0xf0);write(reg+2,wave?0:1);
      write(reg+5,wave?1:255);write(reg,wave?3:1);
      commands.push(0x61,128,0);write(reg,0);
    }
  }
  commands.push(0x66);
  const file=Buffer.alloc(256+commands.length);
  file.write('Vgm ');file.writeUInt32LE(file.length-4,4);file.writeUInt32LE(0x171,8);
  file.writeUInt32LE(204,0x34);file.writeUInt32LE(44100*512+0x40000000,0xd8);
  file.set(commands,256);return file;
}

test('VGM dispatch and all 16 mute controls on each chip isolate PCM and wavetable voices',async()=>{
  const input=testSong();
  for(let muted=0;muted<32;muted++){
    const id=(muted>=16?'x1010-2':'x1010')+'-ch-'+(1+muted%16);
    const {bytes,warnings}=await renderSource(input,{mute:[id]});
    assert.deepEqual(warnings,[]);
    const data=new DataView(bytes.buffer,bytes.byteOffset);
    for(let seg=0;seg<32;seg++){
      const offset=44+4*(128*seg+8);
      assert.equal(data.getInt16(offset,true)>0,seg!==muted && seg%2===0);
      assert.equal(data.getInt16(offset+2,true)<0,seg!==muted && seg%2===1);
    }
  }
});
