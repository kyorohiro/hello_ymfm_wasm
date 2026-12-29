// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {localVoiceCount,soundBank,saveSounds,restoreSounds,soundPreview,soundTarget} from './sonic3_sounds.js';

function fixture() {
  const folder={driver:new Uint8Array(7168),shared:new Uint8Array(875)};
  folder.driver.set([0xd5,0x13],0x1387);
  folder.driver.set([2,5,0x83],0x13d5);
  folder.driver.set([0x34,2],0xb30);
  folder.sounds=soundBank(folder);
  return folder;
}
test('Sonic 3 shared sound drafts and applied values restore independently',()=>{
  const f=fixture(),fm=f.sounds.get('fm:1');
  fm.draft[0]=5;
  assert.equal(f.shared[25],0);
  fm.apply();
  fm.draft[0]=2;
  const copy=fixture();
  restoreSounds(copy,JSON.parse(JSON.stringify(saveSounds(f))));
  const restored=copy.sounds.get('fm:1');
  assert.equal(copy.shared[25],5);
  assert.equal(restored.draft[0],2);
  restored.discard();
  assert.equal(restored.draft[0],5);
  restored.restore();
  restored.apply();
  assert.deepEqual(saveSounds(copy),[]);
  assert.throws(()=>restoreSounds(copy,[{key:'psg:1',applied:[128,1]}]),/Invalid/);
  assert.throws(()=>restoreSounds(copy,[{key:'psg:1',applied:[1]}]),/Invalid/);
});
test('Sonic 3 FM audition writes OP2 in retail order and holds the key through edits',()=>{
  const f=fixture(),bytes=f.sounds.get('fm:0').draft,writes=[];
  bytes[22]=0x87;
  const preview=soundPreview(f,bytes,(r,v)=>writes.push([r,v]));
  preview.play(0x81);
  assert.deepEqual(writes.filter(([r])=>r===0x48),[[0x48,7]]);
  assert.deepEqual(writes.at(-1),[0x28,240]);
  writes.length=0;
  bytes[22]=10;
  preview.refresh();
  preview.refresh();
  assert.deepEqual(writes.filter(([r])=>r===0x48),[[0x48,10],[0x48,10]]);
  assert.ok(!writes.some(([r])=>r===0x28));
  preview.play(null);
  assert.deepEqual(writes.at(-1),[0x28,0]);
});
test('PSG audition uses a private envelope and respects its stop command',()=>{
  const f=fixture(),bytes=f.sounds.get('psg:1').draft,writes=[];
  const preview=soundPreview(f,bytes,v=>writes.push(v),1);
  preview.play(0x81);
  assert.equal(writes.at(-1),0x92);
  bytes[1]=7;
  preview.refresh();
  preview.tick();
  assert.equal(writes.at(-1),0x97);
  preview.tick();
  assert.equal(writes.at(-1),0x9f);
  assert.equal(f.driver[0x13d6],5);
});
test('sound links distinguish voice ownership, PSG commands and drum IDs',()=>{
  const s={global:true,bankId:2,folder:{songs:new Map([[3,{bankId:2}]])}};
  assert.equal(soundTarget(s,{op:0xef,instrument:2},'FM1'),'fm:2');
  assert.deepEqual(soundTarget(s,{op:0xef,instrument:2,musicId:3},'FM1'),{musicId:3,key:'local:2'});
  for(const op of [0xef,0xf5]) assert.equal(soundTarget(s,{op,raw:[op,4]},'PSG2'),'psg:4');
  assert.equal(soundTarget(s,{op:0x81},'DAC'),'dac:129');
  assert.equal(soundTarget(s,{op:0x80},'DAC'),null);
});
test('local FM editing excludes overlapping instructions and partial records',()=>{
  const s={profile:'sonic3',base:0,voice:1,offset:p=>p,bytes:new Uint8Array(49),tracks:[{label:'FM1',pc:0}]};
  s.bytes[0]=0xf2;
  assert.equal(localVoiceCount(s),1);
  s.bytes[0]=0xef;
  assert.equal(localVoiceCount(s),0);
});
test('local voices end before later code or a shorter same-bank copy',()=>{
  const s={profile:'sonic3',base:0,voice:1,bankId:1,offset:p=>p,bytes:new Uint8Array(100),tracks:[{label:'FM1',pc:60}]};
  s.bytes[60]=0xf2;
  assert.equal(localVoiceCount(s),2);
  const copy={...s,bytes:s.bytes.slice(0,26)};
  assert.equal(localVoiceCount(s,{songs:new Map([[1,copy]])}),1);
  copy.bankId=2;
  assert.equal(localVoiceCount(s,{songs:new Map([[1,copy]])}),2);
});
test('overlapping modulation IDs share draft bytes, protecting controls on ZIP import',()=>{
  const f=fixture();
  f.driver.set([0x1f,0x13,0x1e,0x13],0x130e);
  f.driver.set([1,2,0x82,4],0x131e);
  f.bank=new Map([[1,Uint8Array.of(2,0x82,4)],[2,Uint8Array.of(1,2,0x82,4)]]);
  f.sounds=soundBank(f);
  const m=f.sounds.get('mod');
  m.draft[m.runs[0].start]=-9;
  assert.equal(f.bank.get(1)[0],2);
  m.apply();
  assert.equal(f.bank.get(1)[0],247);
  assert.equal(f.bank.get(2)[1],247);
  assert.equal(soundTarget({}, {modulation:2},'PSG1'),'mod:2');
  const records=saveSounds(f);
  m.restore();
  m.apply();
  restoreSounds(f,records);
  assert.equal(f.bank.get(1)[0],247);
  for(const pos of [0,2,3]) {
    const applied=[...m.bytes];
    applied[pos]=pos===0?0x81:0;
    assert.throws(()=>restoreSounds(f,[{key:'mod',applied}]),/controls/);
  }
});

test('Sonic & Knuckles preview reads the relocated FM and PSG periods',()=>{
  const f=fixture(),fm=[],psg=[];
  f.knuckles=true;
  f.driver.set([0x56,2],0xb4d);
  f.driver.set([0x23,1],0xaa5);
  soundPreview(f,f.sounds.get('fm:0').draft,(r,v)=>fm.push([r,v])).play(0x81);
  soundPreview(f,f.sounds.get('psg:1').draft,v=>psg.push(v),1).play(0x81);
  assert.ok(fm.some(([r,v])=>r===0xa0 && v===0x56));
  assert.deepEqual(psg.slice(-3),[0x83,0x12,0x92]);
});
