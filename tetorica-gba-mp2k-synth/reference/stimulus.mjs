// SPDX-License-Identifier: BSD-3-Clause
// Private in-memory experiment for a single fingerprinted rip.
export const titleHash = '3c9f37ed7a707c140ad83a69603283d47aabc80569f73411c0c19be34c1e5cd1';
export const wave = Array.from({length:256}, (_, i) => i - 128);
export const loopWave = [-110, 77, 53, -91, 118, 7, -73];
export const loopStart = 2;
export const pitchKeys = new Map([['low',53], ['base',60], ['high',67]]);
export function stimulus(source, hash, voices, mode = 'fixed') {
  if (hash !== titleHash || ![1,2,3].includes(voices)) throw Error('Unsupported stimulus or driver image');
  const pitched = pitchKeys.has(mode);
  if (!pitched && !['fixed','attack','half','impulse','reverb'].includes(mode)) throw Error('Unknown stimulus');
  const base = source.length;
  const rom = new Uint8Array(base+384);
  rom.set(source);
  const view = new DataView(rom.buffer);
  const addr = offset => 0x08000000+base+offset;
  const put = (offset, value) => view.setUint32(base+offset,value,true);
  view.setUint32(0x118ae4,addr(0),true); // Song table, entry selected by Title.
  rom[base] = voices;
  rom[base+3] = 128 + (mode === 'reverb' ? 64 : 0);
  put(4,addr(32));
  for (let i=0;i<voices;i++) {
    put(8+4*i,addr(64));
  }
  rom.set([pitched || mode === 'half' ? 0 : 8,60,0,0],base+32); // Fixed-rate sample.
  put(36,addr(96));
  rom.set([mode === 'attack' ? 32 : 255,255,255,128],base+40);
  rom.set([0xbd,0,0xbe,127,0xbf,64,0xcf,pitchKeys.get(mode) ?? 60,127,0xb0,0xb1],base+64);
  const impulse = mode === 'impulse' || mode === 'reverb';
  rom[base+99]=impulse ? 0 : 0x40;
  put(100,13379*(mode === 'half' ? 512 : 1024));
  put(104,pitched ? loopStart : 0);
  put(108,pitched ? loopWave.length : wave.length);
  const data = pitched ? loopWave : impulse ? wave.map((_,i) => i === 0 ? 127 : 0)
    : mode === 'attack' ? wave.map(() => 127)
    : mode === 'half' ? wave.map((_,i) => i%2 ? 80 : -80) : wave;
  rom.set(data,base+112);
  if (pitched) rom[base+112+data.length] = 99; // Distinguish physical lookahead from wrapping.
  return rom;
}
