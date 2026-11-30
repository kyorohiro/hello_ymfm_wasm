import test from 'node:test';
import assert from 'node:assert/strict';
import {createOpnEnvelopeCursor} from './opn_ssg_envelope.js';

function vgm(offset,clock,commands){
  const header=Buffer.alloc(256);
  header.write('Vgm ');header.writeUInt32LE(0x171,8);header.writeUInt32LE(0xcc,0x34);
  header.writeUInt32LE(clock>>>0,offset);
  const bytes=Buffer.concat([header,Buffer.from([...commands,0x66])]);
  bytes.writeUInt32LE(bytes.length-4,4);
  return bytes;
}
for(const [kind,offset,op,divider,flags] of [
  ['ym2203',0x44,0x55,16,0],['ym2608',0x48,0x56,32,0],
  ['ym2610',0x4c,0x58,32,0],['ym2610',0x4c,0x58,32,0x80000000],
])test(kind+' SSG hold, retrigger, prescale and rewind, flags '+flags,()=>{
  const w=(r,v)=>[op,r,v],wait=n=>[0x61,n,0];
  const buffer=vgm(offset,divider*44100+flags,[...w(8,16),...w(9,8),...w(10,16),...w(11,3),...w(13,0),
    ...wait(100),...w(13,0),...wait(3),...w(0x2e,0),...wait(3),...w(0x2f,0),...wait(3),...w(0x2e,0),...wait(3)]);
  const cursor=createOpnEnvelopeCursor(buffer,kind);
  for(const [time,level] of [[99,0],[100,31],[102,30],[106,kind==='ym2610'?29:28],
    [112,kind==='ym2610'?27:20],[100,31]]){
    const state=cursor.read(time);
    assert.equal(state.level,level);
    assert.deepEqual([...state.registers.slice(8,11)],[16,8,16]);
  }
});
for(const [kind,offset,op] of [['ym2608',0x48,0x56],['ym2610',0x4c,0x58]])test(kind+' isolates both register ports and physical chips',()=>{
  const buffer=vgm(offset,0x40000000+44100*32,[op,13,8,op+0x50,13,8,0x61,15,0,
    op,13,8,op+0x51,13,8,0x61,4,0]);
  assert.equal(createOpnEnvelopeCursor(buffer,kind,0).read(19).level,27);
  assert.equal(createOpnEnvelopeCursor(buffer,kind,1).read(19).level,12);
});
