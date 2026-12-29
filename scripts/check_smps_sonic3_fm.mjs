// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {parseSonic3,sonic3Modulations} from '../docs/synth-smps/sonic3.js';
import {sonic3FM,sonic3PSG,sonic3DAC} from '../docs/synth-smps/sonic3_fm.js';
const [root,helper,mode]=process.argv.slice(2);
assert.ok(!mode || mode==='psg' || mode==='dac', 'Optional third argument must be psg or dac');
const psg=mode==='psg',dac=mode==='dac';
const read=n=>readFileSync(join(root,n));
const driver=read('Z80Drv.bin'),shared=read('InsSet.17D8.bin'),bank=sonic3Modulations(read('Modulat.lst'));
const songs=new Map(),banks=new Map();
for(const name of readdirSync(root).filter(n=>/\.s3k$/i.test(n))){
  const id=parseInt(name,16),song=parseSonic3(read(name),name);
  song.bankId=driver[0xb48+id-1]&15;
  if(!banks.has(song.bankId)) banks.set(song.bankId,Buffer.alloc(32768));
  song.bytes.copy(banks.get(song.bankId),song.base-32768);
  songs.set(id+128,song);
}
const errors={};
let requests=0,noise=0,tracks=0,frames=0,writes=0,voices=0,cross=0;
for(const [id,song] of songs) for(const track of song.tracks.filter(t=>t.label.startsWith(dac?'DAC':psg?'PSG':'FM'))) {
  const input=Buffer.concat([driver,banks.get(song.bankId)]);
  song.bytes.copy(input,driver.length+song.base-32768);
  tracks++;
  const ref=execFileSync(helper,[song.base,dac?'D':psg?track.label.replace("PSG","P"):track.label.slice(2),7200],{input});
  const out=[];
  function bankAt(owner,address,len) {
    const sources=[...songs.values()].filter(s=>s.bankId===owner.bankId &&
      s.base<=address && address+len<=s.base+s.bytes.length);
    assert.equal(sources.length,1,'Missing or ambiguous bank span');
    const source=sources[0],start=address-source.base;
    return source.bytes.subarray(start,start+len);
  }
  const onVoice=address=>out.push(2,address&255,address>>8);
  const ym=(r,v,p)=>out.push(p,r,v);
  const player=dac
    ? sonic3DAC(song,track,{driver},ym,v=>out.push(5,0,v))
    : psg
    ? sonic3PSG(song,track,{driver,bank},v=>out.push(4,0,v))
    : sonic3FM(song,track,{driver,bank,shared,songs,bankAt,onVoice},ym);
  let pos=0,i=0;
  for(;pos<ref.length;i++) {
    try {
      const start=pos;
      while(ref[pos]!==3) {
        if(ref[pos]===5) requests++;
        else if(ref[pos]===2) {
          voices++;
          if(id===0xa0 && track.label==='FM4' && ref.readUInt16LE(pos+1)===0xa8e5) cross++;
        } else {
          if(ref[pos]===4 && (ref[pos+2]&0xf0)===0xe0) noise++;
          writes++;
        }
        pos+=3;
        if(pos>=ref.length) throw Error('Missing tick boundary');
      }
      player.tick();
      if(!ref.subarray(start,pos).equals(Buffer.from(out)))
        throw Error('Ordered chip writes or voice address');
      if(ref.readUInt16LE(pos+1)!==(player.state.stopped?0:player.state.pc)) throw Error('Next PC or stop');
      pos+=3;
      frames++;
      out.length=0;
    } catch(e) {
      errors[e.message]??=[0,id-128,track.label,i];
      errors[e.message][0]++;
      break;
    }
  }
  if(pos===ref.length) assert.ok(i>0 && (player.state.stopped || i===7200));
}
const totals={songs:songs.size,tracks,frames,writes,voices,cross};
console.log({...totals,noise,requests,errors});
assert.deepEqual(errors,{});
if(dac) assert.deepEqual({...totals,requests},{songs:50,tracks:50,frames:312265,writes:50489,voices:0,cross:0,requests:25074});
else if(!psg) assert.deepEqual(totals,{songs:50,tracks:251,frames:1540867,writes:2423149,voices:3948,cross:2});
else assert.deepEqual({...totals,noise},{songs:50,tracks:150,frames:590267,writes:1551231,voices:0,cross:0,noise:33});
