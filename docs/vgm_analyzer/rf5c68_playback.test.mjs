// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import test from 'node:test';
import {renderSource} from '../../tetorica_src/cli/render.js';

test('RF5C68 standalone VGM can isolate each of its eight PCM voices', async () => {
  const commands = [0x67,0x66,0xc0,5,0,0,0,0,0,0xe0,0xa0,0xff];
  for (let channel = 0; channel < 8; channel++) {
    const registers = [[7,0xc0 | channel],[0,200],[1,0xff],[3,8],[6,0],[8,255 ^ (1 << channel)]];
    for (const [reg,value] of registers) commands.push(0xb0,reg,value);
    commands.push(0x61,0,4); // 1024 frames with only this voice enabled.
  }
  commands.push(0x66);
  const vgm = Buffer.alloc(256 + commands.length);
  vgm.write('Vgm ');
  vgm.writeUInt32LE(vgm.length-4,4);
  vgm.writeUInt32LE(0x171,8);
  vgm.writeUInt32LE(0xcc,0x34);
  vgm.writeUInt32LE(8000000,0x40);
  vgm.set(commands,256);
  for (let channel = 0; channel < 8; channel++) {
    const {bytes,warnings} = await renderSource(vgm,{mute:['rf5c68-ch-'+(channel+1)]});
    assert.deepEqual(warnings,[]);
    for (let segment = 0; segment < 8; segment++) {
      const audio = bytes.subarray(44+segment*4096+16,44+(segment+1)*4096);
      assert.equal(audio.some(Boolean),segment !== channel);
    }
  }
});

for (const [chip,reg,block,memory,clockField] of [
  ['rf5c68',0xb0,0xc0,0xc1,0x40], ['rf5c164',0xb1,0xc1,0xc2,0x6c],
]) test(chip+' restores rewritten Wave RAM and channel registers on seek', async () => {
  const {createRf5cWaveCursor} = await import('./rf5c68_monitor.js');
  const commands = [
    reg,7,0x82,                         // RAM window at 0x2000
    0x67,0x66,block,5,0,0,0,0,0,0x90,0x20,0xff,
    reg,7,0xc7,reg,6,0x20,reg,0,64,reg,8,0x7f,
    0x61,100,0,memory,0,0,0x40,reg,0,128,0x66
  ];
  const vgm = Buffer.alloc(256 + commands.length);
  vgm.write('Vgm '); vgm.writeUInt32LE(vgm.length-4,4);
  vgm.writeUInt32LE(0x171,8); vgm.writeUInt32LE(0xcc,0x34);
  vgm.writeUInt32LE(8000000,clockField); vgm.set(commands,256);
  const cursor = createRf5cWaveCursor(vgm,chip);
  for (const [frame,level,first] of [[99,64,0.125],[100,128,-0.5],[0,64,0.125]]) {
    while (!cursor.seek(frame,false,2)) { /* resume the bounded scan */ }
    const voice = cursor.state.channels[7], wave = cursor.waveform(voice.registers[6]<<8,640);
    assert.equal(voice.enabled,true);
    assert.equal(voice.registers[0],level);
    assert.equal(wave.length,2);
    assert.equal(wave.end,0x2002);
    assert.equal(wave.reason,'0xFF marker');
    const gap = cursor.waveform(0x2003,64);
    assert.equal(gap.length,0);
    assert.equal(gap.reason,'Unwritten RAM');
    assert.deepEqual([...wave.min],[first,-0.25]);
  }
});

test('the YM3438 clock flag selects the FM engine independently of RF5C68',async()=>{
  const {selectPlaybackConfiguration}=await import('./playback_core.js');
  const config=(ym2612Clock,rf5c68Clock=0)=>selectPlaybackConfiguration({
    header:{ym2612Clock,rf5c68Clock},analyzeCommandUsage:()=>new Map([['0x52',1]])});
  for(const pcmClock of [0,8000000]){
    const c=config(0x807a1200,pcmClock);
    const ids=pcmClock?['ym3438','rf5c68']:['ym3438'];
    assert.deepEqual(c.parts.map(p=>p.kind),ids);
    assert.deepEqual(c.chips.map(p=>p.id),ids);
  }
  assert.equal(config(8000000).kind,'ym2612');
  assert.throws(()=>config(0xc07a1200),/Dual\/variant/);
});
