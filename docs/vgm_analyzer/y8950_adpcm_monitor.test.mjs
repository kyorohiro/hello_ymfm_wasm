import test from 'node:test';
import assert from 'node:assert/strict';
import {createY8950AdpcmCursor} from './y8950_adpcm_monitor.js';

test('Y8950 ADPCM follows memory units, Delta-N, reset and seek independently of other chips',()=>{
  const commands = [];
  const write = (r,v) => commands.push(0x5c,r,v);
  write(8,1); write(9,2); write(11,5); write(17,128); write(18,192);
  write(7,0xb0); commands.push(0x61,100,0);
  write(8,0); write(7,1); commands.push(0xac,7,0xa0,0x66);
  const bytes = vgm(commands);
  const cursor = createY8950AdpcmCursor(bytes);
  const start = cursor.read(0);
  assert.deepEqual([start.command,start.start,start.end,start.external,start.repeat,start.playbackRate,start.volume],
    ['Start',64,192,true,true,25000,192]);
  assert.equal(cursor.read(100).command,'Reset');
  assert.equal(cursor.read(100).end,24);
  assert.deepEqual(cursor.read(0),start);
});

function vgm(commands) {
  const bytes = new Uint8Array(256+commands.length), view = new DataView(bytes.buffer);
  bytes.set([86,103,109,32]); view.setUint32(8,0x171,true);
  view.setUint32(0x34,0xcc,true); view.setUint32(0x58,3600000,true); bytes.set(commands,256);
  return bytes;
}

test('Y8950 retains start-time bytes across ROM replacement, RAM port writes and paused seeks',()=>{
  const block = value => [0x67,0x66,0x88,12,0,0,0,4,0,0,0,0,0,0,0,...Array(4).fill(value)];
  const wait = [0x61,100,0], start = [0x5c,7,0xa0];
  const cursor = createY8950AdpcmCursor(vgm([...block(0x17),...start,...wait,...block(0x88),...wait,
    ...start,...wait,0x5c,7,0x60,0x5c,15,0x54,...start,...wait,0x5c,7,0x80,0x66]),true);
  const first = cursor.read(0).hit;
  assert.deepEqual([...first.bytes],Array(4).fill(0x17));
  assert.equal(cursor.read(100).hit,first);
  assert.deepEqual([...cursor.read(200).hit.bytes],Array(4).fill(0x88));
  assert.deepEqual([...cursor.read(300).hit.bytes],[0x54,0x88,0x88,0x88]);
  assert.match(cursor.read(400).hit.message,/CPU-fed/);
  assert.deepEqual(cursor.read(0).hit,first);
});
