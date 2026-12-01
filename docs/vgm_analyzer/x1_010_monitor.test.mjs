// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import test from 'node:test';
import {createX1010Cursor} from './x1_010_monitor.js';

test('one channel switches from PCM to a one-shot Wave and restores both RAM and mode on rewind',()=>{
  const commands=[];
  const write=(address,value)=>commands.push(0xc8,address>>8,address&255,value);
  const wait=frames=>commands.push(0x61,frames&255,frames>>8);
  commands.push(0x67,0x66,0x91,9,0,0,0,0,16,0,0,0,0,0,0,64);
  write(1,255);write(2,16);write(5,255);write(0,1);
  wait(4097); // PCM releases after its exclusive end.
  wait(3);write(0x1000,99);write(128,0x53);
  write(1,0);write(4,128);write(5,1);write(0,7);
  wait(1025);write(0x1000,42);commands.push(0x66);
  const buffer=Buffer.alloc(256+commands.length);
  buffer.write('Vgm ');buffer.writeUInt32LE(buffer.length-4,4);buffer.writeUInt32LE(0x171,8);
  buffer.writeUInt32LE(204,0x34);buffer.writeUInt32LE(44100*512,0xd8);buffer.set(commands,256);
  const c=createX1010Cursor(buffer);
  for(const [time,status,wave] of [[20,1,0],[4097,0,0],[4101,7,99],[5125,6,42],[4101,7,99],[20,1,0]]){
    assert(c.seek(time));assert.equal(c.ram[0],status);assert.equal(c.ram[4096],wave);
    assert.equal(c.rom[0],64);
  }
});
