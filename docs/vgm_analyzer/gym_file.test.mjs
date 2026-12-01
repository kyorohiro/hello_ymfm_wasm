import test from 'node:test';
import assert from 'node:assert/strict';
import {deflateSync} from 'node:zlib';
import {convertGymToVgm, isGymFile} from './gym_file.js';

const commands = Uint8Array.of(2, 0x40, 7, 0, 1, 42, 128, 3, 159, 1, 42, 255, 0);
test('headerless GYM keeps port order and spaces DAC writes over a frame', async () => {
  assert.equal(isGymFile(commands, 'DEMO.GYM'), true);
  const {buffer} = await convertGymToVgm(commands);
  assert.deepEqual([...new Uint8Array(buffer, 64)], [
    0x53, 0x40, 7, 0x62, 0x52, 42, 128, 0x50, 159, 0x61, 111, 1, 0x52, 42, 255, 0x61, 112, 1, 0x66
  ]);
  assert.equal(new DataView(buffer).getUint32(0x18, true), 1470);
});
test('packed GYMX preserves source tags and loop position', async () => {
  const header = Buffer.alloc(428);
  header.write('GYMXDemo');
  header.writeUInt32LE(1, 420);
  header.writeUInt32LE(commands.length, 424);
  const {buffer, sourceHeader} = await convertGymToVgm(Buffer.concat([header, deflateSync(commands)]));
  assert.equal(sourceHeader.title, 'Demo');
  const view = new DataView(buffer);
  assert.equal(view.getUint32(0x1c, true) + 0x1c, 68);
  assert.equal(view.getUint32(0x20, true), 735);
});
test('rejects malformed streams', async () => {
  for (const bytes of [[], [1, 42], [4], [71, 89, 77, 88]]) {
    await assert.rejects(convertGymToVgm(Uint8Array.from(bytes)));
  }
});
