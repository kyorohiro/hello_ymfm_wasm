// SPDX-License-Identifier: BSD-3-Clause
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import factory from '../generated/ym2151_wasm.js';
import {Ym2151} from '../js/ym2151.js';
import {demoLfoBank, demoFm425, fm200Patch, fm425Patch, fm425VolumeWrites} from './sequencer/fm-audition.js';
import {createSequenceApi} from './sequencer/code-api.js';

test('SF2CE separates the shared LFO, local sensitivity and reset after attack',async()=>{
  const table=demoLfoBank('4.25','vibrato');
  table[1]=0xc2;
  table.set(demoFm425.slice(40),40);
  const batches=[];
  const {sequence}=createSequenceApi({prepare(){},write(w){batches.push(w);},stop(){},pause(){}});
  const song=sequence.create({FM1:[['INSTR',0],['PAN',0],['TOGGLE_TIE'],['NOTE',13,1],
    ['TOGGLE_TIE'],['NOTE',14,1],['INSTR',1],['NOTE',15,1],['END']]},
    {fmInstrumentTable:table,okiMode:'driver'});
  const bytes=()=>batches.at(-1).map(w=>[w.register,w.value]);
  await song.step();
  const prefix=[[27,2],[24,200],[25,176],[25,0],[56,80]];
  assert.deepEqual(bytes().slice(0,5),prefix);
  assert.deepEqual(bytes().slice(-3),[[8,120],[1,2],[1,0]]);
  song.fade(0xf8,255);
  assert.deepEqual(bytes().slice(22,28),[...prefix,[32,0xc7]]);
  for(let i=0;i<3;i++) await song.step();
  assert.ok(!bytes().some(([r])=>r===1 || r===8));
  for(let i=0;i<3;i++) await song.step();
  assert.deepEqual(bytes().slice(-29,-27),[[56,0],[32,0xe4]]);
  assert.ok(!bytes().some(([r])=>[1,24,25,27].includes(r)));
  song.stop();
});

test('YM2151 example banks modulate pitch and amplitude independently on both profiles',async()=>{
  const module=await factory({wasmBinary:readFileSync(new URL('../generated/ym2151_wasm.wasm',import.meta.url))});
  for(const version of ['2.00','4.25']) for(const mode of ['vibrato','tremolo']){
    const record=demoLfoBank(version,mode);
    const writes=version==='2.00'?fm200Patch(0,record).writes:
      [...fm425Patch(0,record).writes,...fm425VolumeWrites(0,record)];
    const chip=await Ym2151.create({moduleFactory:async()=>module});
    try{
      for(const {register,value} of [...writes,{register:40,value:0x4a},{register:8,value:120}]){
        chip.write(0,register);
        chip.write(1,value);
      }
      const data=chip.generateStereo(65536).left;
      const {span,ratio}=modulation(data,450);
      if(mode==='vibrato') assert.ok(span>=4 && ratio<1.1);
      else assert.ok(span<=1 && ratio>5);
    } finally {chip.dispose();}
  }
});

function modulation(data,minPeriods=60){
  const levels=[],periods=[];
  let last=0;
  for(let i=512;i+512<=data.length;i+=512){
    const block=data.subarray(i,i+512);
    levels.push(Math.sqrt(block.reduce((sum,x)=>sum+x*x,0)/block.length));
    for(let j=i;j<i+512;j++) if(data[j-1]<=0 && data[j]>0){
      if(last) periods.push(j-last);
      last=j;
    }
  }
  assert.ok(periods.length>minPeriods);
  return {ratio:Math.max(...levels)/Math.min(...levels),span:Math.max(...periods)-Math.min(...periods)};
}

test('tied instrument changes modulate a held FM1 through shared YM2151 writes',async()=>{
  const probe=fileURLToPath(new URL('../../scripts/cps1_lfo_probe.mjs',import.meta.url));
  const trials=JSON.parse(execFileSync(process.execPath,[probe,'--tie-lfo']));
  assert.equal(trials.length,8);
  const module=await factory({wasmBinary:readFileSync(new URL('../generated/ym2151_wasm.wasm',import.meta.url))});
  for(const {early,mode,competing,expected} of trials){
    const chip=await Ym2151.create({moduleFactory:async()=>module});
    try{
      assert.deepEqual(expected.filter(([,r])=>r===1),early?[]:[[42,1,2],[42,1,0]]);
      assert.deepEqual(expected.filter(([t,r])=>t===24 && (r===57 || r<32)),[[24,57,0]]);
      assert.ok(!expected.some(([t,r,v])=>t>0 && t<36 &&
        ((r===8 && (v&7)===0) || (r>=32 && r%8===0))));
      const frames=Math.round(chip.sampleRate()*0.016);
      const data=new Float32Array(36*frames);
      for(let tick=0;tick<36;tick++){
        for(const [t,r,v] of expected){
          // Silence the writers by omitting their key commands only.
          if(t!==tick || (r===8 && (v&7)!==0)) continue;
          chip.write(0,r);
          chip.write(1,v);
        }
        data.set(chip.generateStereo(frames).left,tick*frames);
      }
      for(const start of [0,12,24]){
        const {ratio,span}=modulation(data.subarray(start*frames,(start+12)*frames));
        const active=start!==0 && !competing;
        const context=JSON.stringify({early,mode,competing,start,ratio,span});
        assert.ok(active && mode==='vibrato' ? span>=4 : span<=1,context);
        assert.ok(active && mode==='tremolo' ? ratio>5 : ratio<1.1,context);
      }
    } finally {chip.dispose();}
  }
});
