// SPDX-License-Identifier: BSD-3-Clause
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
  assert.deepEqual(bytes().slice(22,28),[...prefix,[32,0x47]]);
  for(let i=0;i<3;i++) await song.step();
  assert.ok(!bytes().some(([r])=>r===1 || r===8));
  for(let i=0;i<3;i++) await song.step();
  assert.deepEqual(bytes().slice(-29,-27),[[56,0],[32,0x64]]);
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
      const levels=[],periods=[];
      let last=0;
      for(let i=512;i<data.length;i+=512){
        const block=data.subarray(i,i+512);
        levels.push(Math.sqrt(block.reduce((sum,x)=>sum+x*x,0)/block.length));
        for(let j=i;j<i+512;j++) if(data[j-1]<=0 && data[j]>0){
          if(last) periods.push(j-last);
          last=j;
        }
      }
      assert.ok(periods.length>450);
      const ratio=Math.max(...levels)/Math.min(...levels);
      const span=Math.max(...periods)-Math.min(...periods);
      if(mode==='vibrato') assert.ok(span>=4 && ratio<1.1);
      else assert.ok(span<=1 && ratio>5);
    } finally {chip.dispose();}
  }
});
