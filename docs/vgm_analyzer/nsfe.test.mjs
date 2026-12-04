// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseNsfe} from './nsf/nsfe.js';
import {captureNsf} from './nsf/driver.js';
import {readHesPlaylists} from './hes/subtunes.js';
import {createPlaybackEngine, createPlaybackPlayer} from './playback_core.js';
import {Ym2612VGM} from '../js/ym2612vgm.js';
import {renderVgmToWav} from './vgm_wav.js';

const cpu = new WebAssembly.Module(readFileSync(new URL('./nsf/driver.wasm', import.meta.url)));
// INIT saves the track index; PLAY alternates its direct DAC level.
const program = Buffer.from([0x85,0,0x60,0xa5,0,0x49,0x3f,0x85,0,0x8d,0x11,0x40,0x60]);
const info = Buffer.from([0,128,0,128,3,128,0,0,2,0]);
function nsfe(...chunks) {
  const parts = [Buffer.from('NSFE')];
  for (const [tag, payload] of chunks) {
    const header = Buffer.alloc(8);
    header.writeUInt32LE(payload.length);
    header.write(tag, 4);
    parts.push(header, Buffer.from(payload));
  }
  return Buffer.concat(parts);
}
async function wav(bytes, entry, format, banked = false) {
  const capture = captureNsf(cpu, new Uint8Array(bytes), entry.id, entry.seconds, entry.fadeSeconds, banked);
  const engine = await createPlaybackEngine(new Ym2612VGM(capture.buffer));
  try {
    const player = createPlaybackPlayer(engine, capture.buffer);
    player.play();
    const {bytes} = await renderVgmToWav(player, {maxSeconds: entry.seconds + entry.fadeSeconds,
      sourceHeader: {...capture.sourceHeader, format}, blockFrames: 128});
    return bytes;
  } finally {engine.dispose();}
}

test('embedded NSFe playlist and faded WAV match NSF plus M3U, including repeated tracks', async () => {
  const parsed = parseNsfe(nsfe(['INFO',info], ['tlbl',Buffer.from('One\0Two\0')],
    ['time',[80,0,0,0,100,0,0,0]], ['fade',[20,0,0,0,40,0,0,0]], ['plst',[1,0,1]],
    ['RATE',[0xff,0x40]], ['text',Buffer.from('optional')], ['DATA',program], ['NEND',[]]));
  const original = Buffer.alloc(128 + program.length);
  original.set([78,69,83,77,26,1,2,1,0,128,0,128,3,128]);
  original.set([0xff,0x40],110);
  original.set(program,128);
  const song = new File([original],'song.nsf');
  const list = new File(['song.nsf::NSF,2,Two,0.1,,0.04\nsong.nsf::NSF,1,One,0.08,,0.02\nsong.nsf::NSF,2,Two,0.1,,0.04'],'song.m3u');
  const entries = (await readHesPlaylists([song,list],[song])).get(song);
  assert.deepEqual(parsed.entries, entries);
  const output = await wav(parsed.nsf, parsed.entries[0], 'NSFe', parsed.banked);
  assert(output.subarray(44).some(Boolean));
  assert.deepEqual(output, await wav(original, entries[0], 'NSF'));
});

test('NSFe preserves zero times and explicit bank switching, skips optional chunks and rejects incompatible input', () => {
  const file = (...extra) => nsfe(['INFO',info], ...extra, ['DATA',program], ['NEND',[]]);
  const parsed = parseNsfe(file(['time',[0,0,0,0]], ['BANK',[0]], ['fade',[5,0,0,0]]));
  assert.equal(parsed.banked, true);
  assert.equal(parsed.entries[0].seconds, 0);
  assert.equal(parsed.entries[1].seconds, undefined);
  assert.throws(() => parseNsfe(file(['NSF2',[1]])), /mandatory/);
  assert.throws(() => parseNsfe(file(['plst',[2]])), /playlist track/);
  assert.throws(() => parseNsfe(file().subarray(0,-1)), /Truncated/);
  for (const offset of [6,7]) {
    const unsupported = Buffer.from(info);
    unsupported[offset] = 1;
    assert.throws(() => parseNsfe(nsfe(['INFO',unsupported],['DATA',program],['NEND',[]])), /NTSC/);
  }
});
