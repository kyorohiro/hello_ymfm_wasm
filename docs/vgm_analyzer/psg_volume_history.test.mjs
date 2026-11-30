import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createPsgVolumeCursor} from './psg_volume_history.js';

test('Dual PSG keeps separate latches, restores wrapped history and handles timed primary volume writes',()=>{
  const header=readFileSync(new URL('../../test/fixtures/dual-psg.vgm',import.meta.url)).subarray(0,256);
  const commands=[0x30,0x95,0x50,0xf2,0x61,0x3a,0x11,0x50,6,0x30,7,
    0x67,0x66,0,3,0,0,0,1,8,15,0x90,0,0,0,0xf0,0x91,0,0,1,0,
    0x92,0,0x11,0x2b,0,0,0x93,0,0,0,0,0,1,3,0,0,0,0x61,20,0,0x66];
  const buffer=Buffer.concat([header,Buffer.from(commands)]);buffer.writeUInt32LE(buffer.length-4,4);
  const primary=createPsgVolumeCursor(buffer),second=createPsgVolumeCursor(buffer,1);
  const height=n=>Math.fround(1-2*n/15);
  for(const t of [4430,4414,4430]){
    const a=primary.read(t),b=second.read(t);
    assert.equal(a.rings[3][0],height(1));
    if(t===4430){assert.equal(a.rings[3][4],height(8));assert.equal(a.rings[3][8],-1);}
    assert.equal(a.rings[3][4409],height(2));
    assert.equal(b.rings[0][4409],height(5));assert.equal(b.rings[0][0],height(7));
    assert(a.rings.slice(0,3).every(r=>r.every(v=>v===-1)));
    assert(b.rings.slice(1).every(r=>r.every(v=>v===-1)));
  }
});
