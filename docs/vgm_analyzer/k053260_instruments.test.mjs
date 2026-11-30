// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {scanK053260Instruments} from './k053260_instruments.js';
import {instrumentWav} from './pcm_instrument_samples.js';

function fixture(){
  const commands=[];
  for(let chip=0;chip<2;chip++){
    const write=(r,v)=>commands.push(0xba,r|(chip<<7),v);
    commands.push(0x67,0x66,0x8e,10,0,0,chip<<7,16,0,0,0,1,0,0,0,chip?0x34:0x21,0xf3);
    write(0x0a,2);write(0x2a,16);write(0x28,1);commands.push(0x62);
    write(0x28,0x11); // Direction change without a rising key does not trigger.
    write(0x28,0);write(0x0c,3);write(0x28,0x11);commands.push(0x62);
    write(0x28,0);write(0x0c,9);write(0x28,1);
  }
  commands.push(0x66);
  const file=Buffer.alloc(256+commands.length);
  file.write('Vgm ');file.writeUInt32LE(file.length-4,4);file.writeUInt32LE(0x171,8);
  file.writeUInt32LE(204,0x34);file.writeUInt32LE(3579545+0x40000000,0xac);file.set(commands,256);
  return file;
}
test('K053260 groups both direction-specific predictors by real bytes and chip, and rejects holes',()=>{
  for(const chip of [0,1]){
    const scan=scanK053260Instruments(fixture(),chip);while(!scan.step()){}
    assert.equal(scan.items.length,2);
    const item=scan.items[0],forward=item.variants.get(1),reverse=item.variants.get(-1);
    assert.equal(forward.time,chip*1470);assert.equal(reverse.time,forward.time+735);
    assert.deepEqual([...forward.pcm].map(x=>x/256),chip?[8,12,16,15]:[1,3,7,6]);
    assert.deepEqual([...reverse.pcm].map(x=>x/256),chip?[4,3,11,15]:[4,3,4,6]);
    const wav=Buffer.from(instrumentWav(reverse));assert.equal(wav.readUInt32LE(40),8);
    assert.equal(wav.readInt16LE(44),1024);
    assert.equal(scan.items[1].variants.get(1).pcm,null);
  }
});
