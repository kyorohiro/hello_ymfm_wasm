// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {renderSource} from '../../tetorica_src/cli/render.js';
import {CLOCK} from '../synth-ngp/t6w28.js';

test('Pocket VGM uses one tone generator with independent left and right attenuation', async () => {
  const commands = [
    0x50,0x80,0x50,0x10, // CH1 period 256
    0x50,0x90,0x30,0x9f,0x62, // left only for one NTSC frame
    0x50,0x9f,0x30,0x90,0x62, // right only
    0x66,
  ];
  const file = Buffer.alloc(0x100 + commands.length);
  file.write('Vgm ');
  file.writeUInt32LE(file.length-4,4);
  file.writeUInt32LE(0x171,8);
  file.writeUInt32LE(0xc0000000+CLOCK,12);
  file.writeUInt32LE(0xcc,0x34);
  file.set(commands,0x100);
  const {bytes,warnings} = await renderSource(file);
  assert.deepEqual(warnings,[]);
  const pcm = Buffer.from(bytes);
  for (const segment of [0,1]) {
    const peaks=[0,0];
    for (let i=0; i<735; i++) for (const side of [0,1]) {
      const offset = 44 + 4*(segment*735+i) + 2*side;
      peaks[side]=Math.max(peaks[side], Math.abs(pcm.readInt16LE(offset)));
    }
    assert.ok(peaks[segment]>0);
    assert.equal(peaks[1-segment],0);
  }
  const silent = await renderSource(file,{mute:['psg-ch-1']});
  assert.equal(silent.bytes.subarray(44).some(Boolean),false);
});
