// SPDX-License-Identifier: BSD-3-Clause
// Local comparison only. Do not export ROM assets or register traces.
import assert from 'node:assert/strict';
import {sonic1Effects} from '../docs/synth-smps/sonic1_sfx_rom.js';
import {execFileSync} from 'node:child_process';
import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {parseSonic1} from '../docs/synth-smps/driver.js';
import {startClock,advance,queueEffect} from '../docs/synth-smps/clock.js';
import {sonic1PSG,sonic1DAC} from '../docs/synth-smps/sonic1_banks.js';


const [root,archive,helper]=process.argv.slice(2);
const rom=execFileSync('unzip',['-p',archive],{maxBuffer:524289});
const {effects,bank}=sonic1Effects(rom);
assert.equal(effects.length,49);
assert.ok(effects.every(e=>e.bytes.buffer.byteLength===e.bytes.length));
const psg=sonic1PSG(readFileSync(join(root,'PSG.lst')));
const dac=sonic1DAC([81,82,83].map(n=>readFileSync(join(root,'DAC','DAC_'+n+'.bin'))));
const frames=360;
let writes=0,failed=0,cases=0;
function check(song,id,schedule) {
  cases++;
  const commands=[...schedule].map(([frame,i])=>frame+':'+(160+i).toString(16));
  const trace=execFileSync(helper,[id,frames,'--sfx',...commands],{input:rom});
  const actual=[];
  const clock=startClock(song,(r,v,p)=>actual.push(p<<16|r<<8|v),v=>actual.push(2<<16|v));
  let pos=0,diff=0,first;
  for(let frame=1;frame<=frames;frame++) {
    const ref=[];
    while(trace[pos]!==255) {
      assert.ok(pos+2<trace.length);
      ref.push(trace[pos++]<<16|trace[pos++]<<8|trace[pos++]);
    }
    pos++;
    actual.length=0;
    if(schedule.has(frame)) queueEffect(clock,effects[schedule.get(frame)],bank);
    advance(clock);
    writes+=ref.length;
    if(actual.length!==ref.length || actual.some((v,j)=>v!==ref[j])) {
      diff++;
      first??=frame;
    }
  }
  assert.equal(pos,trace.length);
  if(diff) {failed++; console.log({id,commands,diff,first});}
}
const regular=effects.slice(0,48);
for(const id of [1,2,6]) {
  const file=readdirSync(root).find(f=>f.startsWith('0'+id+' ') && /\.smp$/i.test(f));
  const song=parseSonic1(readFileSync(join(root,file)));
  assert.ok(rom.includes(song.bytes));
  Object.assign(song,{psg,dac});
  check(song,id,new Map([[30,48]]));
  check(song,id,new Map([[30,48],[31,48]]));
  for(let i=0;i<48;i++) {
    check(song,id,new Map([[30,48],[160,i]]));
    check(song,id,new Map([[30,48],[128,i]]));
    check(song,id,new Map([[30,48],[31,i]]));
    check(song,id,new Map([[30,i],[31,48]]));
  }
  if(process.argv.includes('--special')) continue;
  for(let i=0;i<48;i++) check(song,id,new Map([[30,i]]));
  const priorities=[0,1,10,14,31];
  const pairs=id===1 ? regular.keys() : priorities;
  for(const a of pairs) for(const b of id===1 ? regular.keys() : priorities)
    check(song,id,new Map([[30,a],[31,b]]));
  for(const i of [7,21]) check(song,id,new Map([[30,i],[31,i],[80,i],[170,i]]));
}
console.log({cases,failed,writes});
assert.equal(failed,0);
const specialOnly=process.argv.includes('--special');
assert.equal(cases,specialOnly?582:3086);
assert.equal(writes,specialOnly?1199248:5417192);
