// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import test from 'node:test';
import {createK053260Playback} from './k053260_playback.js';
import {renderSource} from '../../tetorica_src/cli/render.js';

function programVoice(write,ch) {
  const base = 8+ch*8;
  write(base,0xc0);
  write(base+1,15); // advance once per output sample
  write(base+2,3);
  write(base+7,64);
}

test('PCM and KADPCM follow the key edge, skip the start byte and preserve position while muted', () => {
  for (const packed of [false,true]) {
    const engine = createK053260Playback(44100*64);
    const {writeRegister:write,loadSampleMemory} = engine.k053260Target;
    loadSampleMemory(Uint8Array.of(0,0x21,0x43,0x65),0,4);
    programVoice(write,0);
    write(0x2c,1); // hard left
    write(0x2a,packed ? 16 : 0);
    write(0x2f,2);
    write(0x28,1);
    const output = () => engine.processFrames(1).left[0]*32768/127;
    assert.equal(output(),packed ? 1 : 0x21);
    engine.setChannelMuted(0,true);
    assert.equal(output(),0);
    write(0x28,1); // repeated key-on does not restart
    engine.setChannelMuted(0,false);
    assert.equal(output(),packed ? 7 : 0x65);
    assert.equal(engine.processFrames(1).right[0],0);
  }
});

test('VGM ROM blocks, registers and mutes are independent for all four voices on two chips', async () => {
  const commands = [];
  for (let chip=0; chip<2; chip++) {
    commands.push(0x67,0x66,0x8e,12,0,0,chip<<7,4,0,0,0,0,0,0,0,0,32+chip*32,48,64);
    const write = (r,v) => commands.push(0xba,r|(chip<<7),v);
    write(0x2c,36); write(0x2d,36); write(0x2f,2); write(0x2a,15);
    for(let ch=0; ch<4; ch++) programVoice(write,ch);
  }
  for(let chip=0; chip<2; chip++) {
    for(let ch=0; ch<4; ch++) commands.push(0xba,0x28|(chip<<7),1<<ch,0x61,0,1);
    commands.push(0xba,0x28|(chip<<7),0);
  }
  commands.push(0x66);
  const vgm=Buffer.alloc(256+commands.length);
  vgm.write('Vgm '); vgm.writeUInt32LE(vgm.length-4,4); vgm.writeUInt32LE(0x161,8);
  vgm.writeUInt32LE(204,0x34); vgm.writeUInt32LE(44100*64 + 0x40000000,0xac); vgm.set(commands,256);
  for(let index=0; index<8; index++) {
    const id = index<4 ? 'k053260' : 'k053260-2';
    const {bytes,warnings} = await renderSource(vgm,{mute:[id+'-ch-'+(index%4+1)]});
    assert.deepEqual(warnings,[]);
    for(let segment=0; segment<8; segment++) {
      assert.equal(bytes.subarray(44+1024*segment,44+1024*(segment+1)).some(Boolean),segment!==index);
    }
  }
});
