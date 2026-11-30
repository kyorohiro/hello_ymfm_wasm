import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {dmgSweepFixture} from '../../test/helpers/dmg_sweep_fixture.mjs';
import {createDmgSweepCursor} from './gameboy_sweep_history.js';
import {extractGameboyNotes} from './gameboy_notes.js';
import {GameboyApu} from '../js/gameboyapu.js';
import factory from '../generated/gameboy_apu_wasm.js';

test('CH1 sweep plateaus and overflow agree with isolated WASM PCM while CH2 keeps playing',async()=>{
  const {buffer,clock,setup}=dmgSweepFixture();
  const chip=await GameboyApu.create({clock,moduleFactory:factory,moduleOptions:{wasmBinary:readFileSync(new URL('../generated/gameboy_apu_wasm.wasm',import.meta.url))}});
  try{
    for(const [reg,v] of setup)chip.writeRegister(reg,v);
    const {right,left}=chip.generateStereo(12000);
    const cursor=createDmgSweepCursor(buffer);
    const result=cursor.read(12000);
    const lastSample=right.findLastIndex(v=>v!==0);
    assert(Math.abs(lastSample-result.overflow)<=1);
    const [ch1,ch2]=extractGameboyNotes(buffer).channels;
    const first=ch1.notes.filter(n=>n.key===1);
    assert(Math.abs(first.at(-1).end-(lastSample+1))<=1);
    assert.equal(first.length,4);
    assert.equal(ch2.notes[0].end,3*44100);
    assert.equal(result.lastHz,clock/(32*(2048-1500)));
    assert(new Set(left.slice(lastSample+2)).size>2);
    for(const reg of [768,960,1200,1500]){
      const hz=Math.fround(clock/(32*(2048-reg))),edges=[];
      for(let i=1;i<12000;i++){
        if(result.pitches[i]===hz && right[i]>0 && right[i-1]<=0)edges.push(i);
      }
      const note=first.find(n=>Math.abs(440*2**((n.midi-69)/12)-hz)<0.001);
      assert(note);
      assert(Math.abs(result.pitches.indexOf(hz)-note.start)<=1);
      assert(edges.length>=3);
      assert(Math.abs((edges.at(-1)-edges[0])/(edges.length-1)-44100/hz)<2);
    }
    assert.equal(cursor.read(2000).on,true);
    assert.equal(cursor.read(12000).overflow,result.overflow);
    assert.equal(createDmgSweepCursor(buffer,1).read(12000).lastHz,null);
  }finally{chip.dispose();}
});
test('overflow at trigger, DAC disable and length expiry report distinct gate states',()=>{
  const h=dmgSweepFixture().buffer.subarray(0,256);
  const run=(...writes)=>createDmgSweepCursor(Buffer.concat([h,Buffer.from([
    ...[[22,128],[2,240],...writes].flatMap(([r,v])=>[0xb3,r,v]),0x61,0xff,0xf,0x66])])).read(4000);
  const immediate=run([0,0x11],[3,255],[4,135]);
  assert.equal(immediate.overflow,0);assert.equal(immediate.lastHz,null);
  for(const state of [run([4,128],[2,0]),run([1,62],[4,192])]){
    assert.equal(state.on,false);assert.equal(state.overflow,null);
  }
});
test('down sweep, negate clear and pace zero keep their distinct pitch and gate behavior',()=>{
  const h=dmgSweepFixture().buffer.subarray(0,256);
  const w=(r,v)=>[0xb3,r,v],wait=n=>[0x61,n&255,n>>8];
  const commands=[...w(22,128),...w(2,240),...w(0,0x19),...w(3,0),...w(4,132),
    ...wait(300),...w(0,0x11),...wait(10),...w(0,1),...w(3,0),...w(4,131),...wait(5000),0x66];
  const c=createDmgSweepCursor(Buffer.concat([h,Buffer.from(commands)]));
  assert.equal(c.read(250).lastHz,4194304/(32*(2048-512)));
  assert.equal(c.read(300).on,false);
  assert.equal(c.read(305).overflow,null);
  assert.equal(c.read(5000).lastHz,4194304/(32*(2048-768)));
});
