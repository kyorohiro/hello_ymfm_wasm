// SPDX-License-Identifier: BSD-3-Clause
// Local-only comparison. Print aggregate counts, never music or register data.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {parseSonic1} from '../docs/synth-smps/driver.js';
import {startClock,advance} from '../docs/synth-smps/clock.js';
import {sonic1PSG,sonic1DAC} from '../docs/synth-smps/sonic1_banks.js';

const [root,archive,helper,limit='7200']=process.argv.slice(2);
const frames=Number(limit);
assert.ok(Number.isInteger(frames) && frames>0 && frames<=7200);
const rom=execFileSync('unzip',['-p',archive],{maxBuffer:524289});
assert.equal(rom.length,524288);
const psg=sonic1PSG(readFileSync(join(root,'PSG.lst')));
const dac=sonic1DAC([81,82,83].map(n=>readFileSync(join(root,'DAC','DAC_'+n+'.bin'))));
const files=readdirSync(root);
const categories=['key','pitch','psg','other','ordered'];
const totals=Object.fromEntries(categories.map(k=>[k,{reference:0,actual:0,differentFrames:0}]));
let compared=0;
for(let id=1;id<=19;id++) {
  const prefix=id.toString(16).padStart(2,'0').toUpperCase();
  const matches=files.filter(name=>name.startsWith(prefix+' ') && /\.smp$/i.test(name));
  assert.equal(matches.length,1,prefix);
  const song=parseSonic1(readFileSync(join(root,matches[0])));
  assert.ok(rom.includes(song.bytes),prefix+' SMP is not in this ROM');
  song.psg=psg;
  if(!song.tracks.some(t=>t.label==='FM6')) song.dac=dac;
  const trace=execFileSync(helper,[id,frames],{input:rom,maxBuffer:32*1024*1024});
  let pos=0;
  const actual=[];
  const clock=startClock(song,(reg,v,port)=>actual.push(port<<16|reg<<8|v),v=>actual.push(2<<16|v));
  const first={};
  for(let i=1;i<=frames && !clock.ended;i++) {
    const ref=[];
    while(trace[pos]!==255) {
      assert.ok(pos+2<trace.length);
      ref.push(trace[pos++]<<16|trace[pos++]<<8|trace[pos++]);
    }
    pos++;
    actual.length=0;
    advance(clock);
    compared++;
    for(const k of categories) {
      const filter=w=>{
        const r=w>>8&255;
        return k==='ordered' || (w>>16===2?'psg':r===0x28?'key':r>=0xa0&&r<=0xa6?'pitch':'other')===k;
      };
      const a=actual.filter(filter), b=ref.filter(filter);
      const t=totals[k];
      t.actual+=a.length;
      t.reference+=b.length;
      if(a.length!==b.length || a.some((v,j)=>v!==b[j])) {
        t.differentFrames++;
        first[k]??=i;
      }
    }
  }
  if(first.ordered) console.log(prefix,first);
}
console.log({compared,totals});
assert.equal(totals.ordered.differentFrames,0);
if(frames===7200) {
  assert.equal(compared,83535);
  assert.equal(totals.ordered.reference,292826);
}
