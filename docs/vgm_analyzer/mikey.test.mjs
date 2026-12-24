// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createMikeyPlayback} from './mikey_playback.js';
import {createMikeyCursor} from './mikey_monitor.js';
import {Ym2612VGM} from '../js/ym2612vgm.js';
import {selectPlaybackConfiguration} from './playback_core.js';
import {renderSource} from '../../tetorica_src/cli/render.js';

// libvgm reference at 16 MHz, signed output pairs. See docs/issues/mikey.md.
const hashes={
  basic: "20b80aacdb21de96920f6acecfa08c2512457aec250967576e119f043120d2f9",
  noise: "39f6352822f95151df75cdb160d3c1f506cc6f681f4d3eb92806b2998f2faacf",
  stereo: "bda6cc8206d73ffd85c36ea60a1b099cb8a14acdbfa86a1ec715fe48c263cc43",
  linked: "d0f052f2299855e3421cb3df66066f5449f124ec66dbccccd56886f57e828355",
  timer: "ce3ac1ea84dd8c561d47b802b3dcf2f91f3f2b9bdf61daa837b530c79bf35a9d",
  one: "88f1c835a37a65c0b13e6f60d6672d8d40c2259eb91fbb5fc3a4b19254c5177a",
  live: "915297480fd0143e8269940ebf6f6de16a0f8b95ee42df6222f445fdd944ad24",
  integrated: "4b36c080130a82ca3dcb0b24ff6251dfdfe46a3ddb6d68f76c949290469c4e2a",
  direct: "da798d80779971858c6028c70ba232c585b8ed5d3f01a5f1134b23e341f1f6ad",
};
const base=[[32,77],[33,1],[36,2],[37,24]];
for(const [name,ops] of Object.entries({
 basic:base,noise:[[32,201],[33,231],[35,123],[36,7],[39,192],[37,185]],
 stereo:[...base,[64,210],[68,17],[-1,13],[80,16]],
 linked:[...base,[40,51],[41,1],[44,0],[45,31]],
 timer:[[28,1],[29,24],[32,20],[33,1],[36,2],[37,31]],
 one:[[32,42],[33,1],[38,2],[37,8]],
 live:[...base,[-1,13],[37,25],[36,9],[-1,318],[37,0],[34,216]],
 integrated:[[32,127],[33,3],[36,1],[37,56]],
 direct:[[34,47],[42,219],[50,1],[58,3],[68,255],[64,32],[65,71],[66,240],[67,136]],
})){
  test('Mikey reference: '+name,()=>{
    const m=createMikeyPlayback(16000000), samples=[];
    for(const [reg,value] of [...ops,[-1,4096]]){
      if(reg>=0)m.mikeyTarget.writeRegister(reg,value);
      else {
        const {left,right}=m.processFrames(value);
        for(let i=0;i<value;i++)samples.push(left[i]*32768,right[i]*32768);
      }
    }
    assert.equal(createHash('sha256').update(samples.join(',')).digest('hex'),hashes[name]);
  });
}
function fixture(dual=false) {
  const commands=[0x40,0x22,40];
  if(dual)commands.push(0x40,0xba,61);
  commands.push(0x61,128,0,0x40,0x22,0,0x61,128,0,0x66);
  const data=Buffer.alloc(256+commands.length);
  data.write('Vgm '); data.writeUInt32LE(data.length-4,4); data.writeUInt32LE(0x172,8);
  data.writeUInt32LE(204,0x34);data.writeUInt32LE(16000000+(dual?0x40000000:0),0xe4);
  data.set(commands,256);
  return data;
}
test('Mikey dual routing, mute and monitor rewind',async()=>{
  for(const dual of [false,true]){
    const data=fixture(dual);
    const parts=selectPlaybackConfiguration(new Ym2612VGM(data)).parts;
    assert.equal(parts.length,dual?2:1);
    const audible=async mute=>(await renderSource(data,{mute})).bytes.subarray(44,80).some(Boolean);
    assert.equal(await audible([]),true);
    assert.equal(await audible(['mikey-ch-1']),dual);
    if(dual)assert.equal(await audible(['mikey-ch-1','mikey-2-ch-4']),false);
    const cursor=createMikeyCursor(data);
    cursor.seek(140);assert.equal(cursor.settings(0).output,0);
    cursor.seek(0);assert.equal(cursor.settings(0).output,40);
  }
});
test('Mikey timer phase survives muting, chunking and reset',()=>{
  const chip=createMikeyPlayback(16000000), ref=createMikeyPlayback(16000000);
  for(const [a,v] of base)for(const c of [chip,ref])c.mikeyTarget.writeRegister(a,v);
  chip.setChannelMuted(0,true);
  assert.ok(!chip.processFrames(73).left.some(Boolean));
  chip.setChannelMuted(0,false);
  assert.deepEqual(chip.processFrames(100).right,ref.processFrames(173).right.slice(73));
  chip.reset();
  assert.equal(chip.inspection.settings(0).output,0);
  assert.throws(()=>createMikeyPlayback(0),RangeError);
});
test('reserved 0x40 is skipped without a VGM 1.72 Mikey clock',()=>{
  for(const version of [0x171,0x172]){
    const data=fixture();
    data.writeUInt32LE(version,8);
    if(version===0x172)data.writeUInt32LE(0,0xe4);
    const vgm=new Ym2612VGM(data);
    assert.equal(vgm.header.mikeyClock,0);
    assert.equal(vgm.readCommand(),undefined);
    assert.equal(vgm.position,259);
  }
});
