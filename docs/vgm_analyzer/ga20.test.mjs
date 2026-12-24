// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {renderSource} from '../../tetorica_src/cli/render.js';
import {createGa20Playback} from './ga20_playback.js';
import {createGa20Cursor,scanGa20Instruments} from './ga20_monitor.js';
import {selectPlaybackConfiguration} from './playback_core.js';
import {Ym2612VGM} from '../js/ym2612vgm.js';

test('PCM monitor and player resolve the same versioned VGM header parser',()=>{
  const html=readFileSync(new URL('./index.html',import.meta.url),'utf8');
  const {imports}=JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
  function parserUrl(file){
    const source=readFileSync(new URL(file,import.meta.url),'utf8');
    const specifier=source.match(/from ['"]([^'"]*ym2612vgm\.js[^'"]*)['"]/)[1];
    const key='../js/'+specifier.split('/').pop();
    return imports[key]??key;
  }
  const monitor=parserUrl('./pcm_monitor_cursor.js');
  assert.match(monitor,/ym2612vgm\.js\?v=.+/);
  assert.equal(parserUrl('../js/vgmplayer.js'),monitor);
  assert.equal(parserUrl('./vgm_analyzer.js'),monitor);
});

const clock=3528000;
function fixture({dual=false,fm=false,romOnly=false,partial=false}={}){
  const commands=[];
  for(let i=0;i<=(dual?1:0);i++){
    const rom=[129+i,255,128,1,...partial?[]:[0]];
    commands.push(0x67,0x66,0x93,8+rom.length,0,0,i<<7,32,0,0,0,16,0,0,0,...rom);
    if(!romOnly)for(const [reg,value] of [[0,1],[2,5],[4,216],[5,10],[6,2]])
      commands.push(0xbf,(i<<7)+24+reg,value);
  }
  if(fm)commands.push(0x54,0x14,0);
  commands.push(0x61,0,1,0x66);
  const bytes=Buffer.alloc(256+commands.length);
  bytes.write('Vgm ');bytes.writeUInt32LE(bytes.length-4,4);bytes.writeUInt32LE(0x171,8);
  bytes.writeUInt32LE(204,0x34);bytes.writeUInt32LE(clock+(dual?0x40000000:0),0xe0);
  if(fm)bytes.writeUInt32LE(3579545,0x30);
  bytes.set(commands,256);
  return bytes;
}

test('GA20 register latch, live rate/volume, mute, stop and zero terminator',()=>{
  const chip=createGa20Playback(clock);
  const {writeRegister:w,loadSampleMemory}=chip.ga20Target;
  assert.throws(()=>loadSampleMemory(Uint8Array.of(0),1,1),RangeError);
  loadSampleMemory(Uint8Array.of(129,1,255,0),0,4);
  w(4,253);w(5,10);w(6,2);w(0,5);
  assert.deepEqual([...chip.processFrames(3).left],Array(3).fill(1/1024));
  w(4,255);w(5,0);
  assert.equal(chip.processFrames(1).left[0],0);
  chip.setChannelMuted(0,true);w(5,255);
  assert.equal(chip.processFrames(1).right[0],0);
  assert.equal(chip.inspection.settings(0).position,3);
  chip.inspection.advance(1);assert.equal(chip.inspection.active(0),false);
  w(6,2);assert.equal(chip.inspection.settings(0).start,80);
  w(6,0);assert.equal(chip.inspection.active(0),false);
});

test('GA20 cursor follows chip ticks, rewinds, separates dual ROMs and rejects holes',()=>{
  const data=fixture({dual:true});
  const c=createGa20Cursor(data);
  c.seek(9);assert.equal(c.state.active(3),false);
  c.seek(4);assert.equal(c.state.settings(3).position,18);
  assert.equal(c.state.settings(3).second,80);
  for(let i=0;i<2;i++){
    const scan=scanGa20Instruments(data,i);
    assert.ok(scan.step());
    assert.deepEqual([...scan.items[0].pcm],[256*(1+i),32512,0,-32512]);
    assert.equal(scan.items[0].rate,22050);
  }
  const partial=scanGa20Instruments(fixture({partial:true}));
  partial.step();assert.equal(partial.items[0].pcm,null);
});

test('GA20 alone, dual and mixed YM2151 routing and independent channel mutes',async()=>{
  for(const dual of [false,true]){
    const data=fixture({dual,fm:dual});
    const audible=async mute=>(await renderSource(data,{mute})).bytes.subarray(44,60).some(Boolean);
    assert.equal(await audible([]),true);
    assert.equal(await audible(['ga20-ch-4']),dual);
    if(dual)assert.equal(await audible(['ga20-ch-4','ga20-2-ch-4']),false);
  }
});
test('FM-only logs with unused GA20 ROM do not create an extra mixer strip',async()=>{
  const data=fixture({fm:true,romOnly:true});
  const cfg=selectPlaybackConfiguration(new Ym2612VGM(data));
  assert.equal(cfg.kind,'ym2151');assert.equal(cfg.header.ga20Clock,0);
  assert.deepEqual((await renderSource(data)).warnings,[]);
});
