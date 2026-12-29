// SPDX-License-Identifier: BSD-3-Clause
import {readFileSync,readdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {parseSonic3,decodeSonic3,sonic3Voice,sonic3Modulations,sonic3Envelope} from '../docs/synth-smps/sonic3.js';
const root=process.argv[2];
const read=name=>readFileSync(join(root,name));
const driver=read('Z80Drv.bin'),shared=read('InsSet.17D8.bin');
const bank=sonic3Modulations(read('Modulat.lst'));
for(const [id,data] of bank) {
  const p=driver.readUInt16LE(0x130e+2*(id-1));
  assert.ok(driver.subarray(p,p+data.length).equals(data),'mod '+id);
}
const songs=new Map(readdirSync(root).filter(n=>/\.s3k$/i.test(n))
  .map(n=>[128+parseInt(n.slice(0,2),16),parseSonic3(read(n),n)]));
assert.equal(songs.size,50);
for(const [id,song] of songs) song.bankId=driver[0xb48+id-129]&15;
let spans=0;
function bankAt(owner,address,length) {
  const matches=[...songs.values()].filter(s=>s.bankId===owner.bankId &&
    address>=s.base && address+length<=s.base+s.bytes.length);
  assert.equal(matches.length,1);
  assert.equal(owner,songs.get(0xa0));
  assert.equal(matches[0],songs.get(0xa1));
  assert.equal(address,0xa8e5);
  spans++;
  return matches[0].bytes.subarray(address-matches[0].base,address-matches[0].base+length);
}
const stats={rows:0,local:0,global:0,external:0},mods=new Set(),ops=new Set();
for(const [id,song] of songs) {
  for(const {label,pc} of song.tracks) {
    const pending=[[pc,false]],seen=new Set();
    while(pending.length) {
      const [addr,mode]=pending.pop(),key=addr*2+Number(mode);
      if(seen.has(key)) continue;
      seen.add(key);
      const row=decodeSonic3(song,addr,label,mode);
      const {op,raw,next,target,instrument,musicId,modulation}=row;
      stats.rows++;
      if(op>=224) ops.add(op.toString(16));
      if(instrument!==undefined) {
        if(musicId!==undefined) stats.external++;
        else if(song.global) stats.global++;
        else stats.local++;
        assert.equal(sonic3Voice(song,row,shared,songs,bankAt).length,25);
      }
      if(modulation!==undefined) mods.add(modulation);
      if(target!==undefined) pending.push([target,mode]);
      if(![0xf6,0xf9,0xf2,0xe3].includes(op)) pending.push([next,op===0xfd?raw[1]===1:mode]);
    }
  }
}
assert.deepEqual(stats,{rows:59902,local:634,global:357,external:0});
assert.equal(spans,1);
assert.deepEqual([...mods].sort(),[1,2,4,6,7,8]);
console.log(stats,{spans,modulations:[...mods],commands:[...ops].sort()});
if(process.argv[3]) {
  const outputs=execFileSync(process.argv[3],[],{input:driver,encoding:'utf8'}).trim().split(/\s+/).map(Number);
  let n=0;
  for(const id of bank.keys()) {
    const envelope=sonic3Envelope(bank,id,driver);
    for(let i=0;i<128;i++) {
      const value=envelope.step(0x400);
      assert.equal(value??-1,outputs[n++],'mod '+id+' step '+i);
      if(value===null) break;
    }
  }
  assert.equal(outputs.length,n);
  console.log({matchedZ80Steps:n});
}
