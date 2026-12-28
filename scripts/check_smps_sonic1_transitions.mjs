// SPDX-License-Identifier: BSD-3-Clause
// Local comparison only. Print counts and first mismatch positions.
import assert from 'node:assert/strict';
import {spawnSync,execFileSync} from 'node:child_process';
import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {parseSonic1} from '../docs/synth-smps/driver.js';
import {startClock,startOneUp,advance} from '../docs/synth-smps/clock.js';
import {sonic1PSG,sonic1DAC} from '../docs/synth-smps/sonic1_banks.js';
const [root,archive,helper]=process.argv.slice(2);
const rom=execFileSync('unzip',['-p',archive],{maxBuffer:524289});
const psg=sonic1PSG(readFileSync(join(root,'PSG.lst')));
const dac=sonic1DAC([81,82,83].map(n=>readFileSync(join(root,'DAC','DAC_'+n+'.bin'))));
const files=readdirSync(root);
function load(id) {
  const prefix=id.toString(16).padStart(2,'0').toUpperCase();
  const song=parseSonic1(readFileSync(join(root,files.find(name=>name.startsWith(prefix+' ') && /\.smp$/i.test(name)))));
  assert.ok(rom.includes(song.bytes));
  return Object.assign(song,{psg,dac,musicId:128+id});
}
function trace(id,n,...args) {
  return execFileSync(helper,[id,n,...args],{input:rom,maxBuffer:16*1024*1024});
}
let comparisons=0,writes=0,transitions=0,open=0,polls=0,delay;
function checkCaller(id) {
  const frames=7200,plain=trace(id,frames,'--startup',-1);
  const run=(n,pal)=>{
    const result=spawnSync(helper,[id,n,'--vblank',pal],{input:rom,maxBuffer:16*1024*1024,timeout:30000});
    assert.equal(result.status,0);
    assert.ok(plain.subarray(0,result.stdout.length).equals(result.stdout));
    const rows=result.stderr.toString().trim().split('\n').map(row=>row.split(' ').map(Number));
    assert.equal(rows.length,n+1);
    return rows;
  };
  const ntsc=run(frames,0),pal=run(360,1);
  for(const [i,[cycle,release]] of pal.entries()) {
    delay??=cycle-ntsc[i][0];
    assert.equal(cycle-ntsc[i][0],delay);
    assert.equal(release,ntsc[i][1]);
  }
  assert.equal(ntsc[0][1],0);
  const ready=trace(id,frames,'--bus');
  for(const extra of [1,2]) {
    const slow=trace(id,frames,'--bus',extra);
    assert.equal(slow.length,ready.length);
    let frame=1,release=false;
    for(let j=0;j<ready.length;) {
      assert.equal(slow[j],ready[j]);
      if(ready[j]===255) {
        assert.equal(+release,ntsc[frame][1]);
        if(!release && extra===1) open++;
        frame++; j++; release=false;
        continue;
      }
      assert.equal(slow[j+1],ready[j+1]);
      if(ready[j]===0 && ready[j+1]===0) release=true;
      const start=ready[j]===0 && ready[j+1]===1;
      assert.equal(slow.readUInt32LE(j+2)-ready.readUInt32LE(j+2),start?0:30*extra);
      if(!start) polls++;
      j+=6;
    }
    assert.equal(frame,frames+1);
  }
}
function compare(id,at) {
  const n=at<0?1:at+440,ref=trace(id,n,'--startup',at);
  const out=[],song=load(id),cue=load(8);
  const clock=startClock(song,(r,v,p)=>out.push(p,r,v),v=>out.push(2,0,v));
  let pos=0,restored;
  for(let i=-1;i<n;i++) {
    if(i>=0 && i===at) startOneUp(clock,cue);
    if(i>=0) advance(clock);
    if(clock.fadeFrames && !restored) restored=i;
    // Only the browser primes the Z80 output at song load. Check the pair
    // explicitly, then compare every 68000 write, including FM6 DAC disable.
    if((i===-1 || i===at) && clock.dac)
      assert.deepEqual(out.splice(40*3,6),[0,0x2a,128,0,0x2b,128]);
    const begin=pos;
    while(ref[pos]!==255) {pos+=3;assert.ok(pos<ref.length);}
    const frame=ref.subarray(begin,pos++);
    assert.ok(frame.equals(Buffer.from(out)),`ID ${id} at ${at}, frame ${i}`);
    comparisons++;
    writes+=frame.length/3;
    out.length=0;
  }
  assert.equal(pos,ref.length);
  if(at<0) return;
  assert.equal(restored,at+211);
  assert.ok(clock.ended || clock.fadeFrames===0);
  transitions++;
}
for(let id=1;id<=19;id++) {
  checkCaller(id);
  if(id===8) compare(id,-1);
  else for(const at of [1,5,13,30,60,103]) compare(id,at);
}
console.log({transitions,comparisons,writes,open,polls,delay});

assert.equal(delay,17940);
assert.equal(open,9);
assert.equal(transitions,108);
assert.equal(writes,197789);
