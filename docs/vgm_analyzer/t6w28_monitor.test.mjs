// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {createPocketCursor} from './t6w28_monitor.js';

test('attenuation history keeps left and right separate across ring wrap and rewind', () => {
  const commands = [
    0x50,0x92, 0x30,0x98, 0x61,0x44,0xac, // CH1 L2/R8, wait 1 s
    0x30,0x95, 0x61,0x44,0xac,             // CH1 R5, wait 1 s
    0x50,0x9c, 0x61,0xb9,0x01, 0x66,       // CH1 L12, wait 10 ms
  ];
  const file=Buffer.alloc(0x100+commands.length);
  file.write('Vgm ');
  file.writeUInt32LE(file.length-4,4);
  file.writeUInt32LE(0x171,8);
  file.writeUInt32LE(0xcc,0x34);
  file.set(commands,0x100);
  const cursor=createPocketCursor(file,true);
  cursor.read(44100);
  cursor.read(88200);
  const {history,ticks}=cursor.read(88641);
  assert.equal(ticks,201);
  assert.deepEqual([history[0][0],history[1][0]],[12,5]);
  assert.deepEqual([history[0][99],history[1][99]],[2,8]);
  assert.deepEqual([history[0][100],history[1][100]],[2,5]);
  const rewind=cursor.read(441);
  assert.equal(rewind.ticks,1);
  assert.deepEqual([rewind.history[0][0],rewind.history[1][0]],[2,8]);
  assert.equal(createPocketCursor(file,false).read(441).history,null);
});
