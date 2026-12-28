// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {instruments} from './instruments.js';
import {createTemplate} from './templates.js';
import {exportProject,importProject} from './project_zip.js';
import {readZipEntries} from '../vgm_analyzer/zip_reader.js';
import {crc32} from '../vgm_analyzer/stored_zip.js';

function setup(song=createTemplate('empty').song) {
  const ym=[],writes=[];
  const driver=instruments(song,(...args)=>ym.push(args),v=>writes.push(v));
  return {ym,writes,driver,...driver.client};
}

test('Code assigns project files independently to FM ports and PSG latches',()=>{
  const {ym,writes,driver,fm,psg}=setup();
  fm.setInstrument(0,'fm/00.hex');
  fm.setInstrument(0,'tables/fm/00.hex');
  fm.setInstrument(4,1,{mod:{delay:1,speed:1,delta:2,steps:4}});
  fm.noteOn(0,'C4');
  fm.noteOn(4,60);
  assert.deepEqual(ym.filter(([reg])=>reg===0x28).slice(-4).map(w=>w[1]),[0,240,5,245]);
  assert.ok(ym.some(([reg,v,port])=>reg===0xb1&&v===20&&port===1));
  const pitch=ym.find(w=>w[0]===0xa0)[1];
  assert.equal(ym.find(w=>w[0]===0xa1)[1],pitch);
  fm.noteOff(0);
  psg.setInstrument(2,'/psg/01.hex',{attenuation:5});
  psg.noteOn(2,'C1');
  assert.equal(writes.at(-1),0xd5);
  driver.tick();
  assert.equal(writes.at(-1),0xd7);
  assert.deepEqual(ym.at(-1),[0xa1,(pitch+2)&255,1]);
  psg.noteOff(2);
  assert.equal(writes.at(-1),0xdf);
});

test('DAC streams alongside FM and reserves FM6 only with a sample bank',()=>{
  const {ym,driver,fm,dac}=setup();
  assert.throws(()=>fm.noteOn(5,'C4'),/channel/);
  fm.noteOn(1,'E3');
  dac.play('dac/82.hex');
  const chip={generateStereoView:n=>({left:new Float32Array(n),right:new Float32Array(n)})};
  driver.render(chip,735,44100);
  assert.ok(ym.filter(([r])=>r===0x2a).length>10);
  assert.equal(ym.filter(([r])=>r===0x28).at(-1)[1],241);
  const plain=setup({...createTemplate('empty').song,dac:null,psg:null});
  plain.fm.noteOn(5,60);
  assert.throws(()=>plain.dac.play(129),/No DAC/);
  assert.throws(()=>plain.psg.noteOn(0,60),/No psg/);
});

test('invalid assignments do not replace the previous instrument',()=>{
  const {fm,ym,driver}=setup();
  fm.setInstrument(1,1);
  assert.throws(()=>fm.setInstrument(1,2,{mod:{delay:0,speed:256}}),/speed/);
  assert.throws(()=>fm.setInstrument(1,'psg/01.hex'),/Expected/);
  assert.throws(()=>fm.setInstrument(1,255),/Missing/);
  assert.throws(()=>driver.client.psg.noteOn(0,'C7'),/Unavailable/);
  fm.noteOn(1,60);
  assert.ok(ym.some(([r,v])=>r===0xb1&&v===20));
});

test('Project ZIP restores index.js as text, including an intentionally empty file',async()=>{
  const p=createTemplate('lanterns');
  for(const code of ['throw Error("Do not run on import")','']) {
    p.code=code;
    const restored=await importProject(await readZipEntries(exportProject(p),crc32));
    assert.equal(restored.code,code);
  }
});
