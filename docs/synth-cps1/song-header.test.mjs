// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import test from 'node:test';
import {readSongHeader} from './sequencer/song-header.js';
import {Cps1Score} from './sequencer/score.js';

const base = 0x6000, headerAddress = base + 8;
function putPointer(image, slotIndex, pointer) {
  const at = headerAddress - base + 1 + slotIndex * 2;
  image[at] = pointer >> 8;
  image[at + 1] = pointer & 255;
}

test('absolute and song-relative headers feed executable PCs for all V2 reader revisions', () => {
  for (const version of ['2.00','3.50','4.25','5.00','5.02']) {
    const relative = version.startsWith('5.');
    const options = {version, base, headerAddress};
    const image = new Uint8Array(64);
    image[8] = 3;
    const fm = relative ? base + 40 : base; // early layouts may point before the header
    const oki = base + 36; // slot order does not imply sorted code addresses
    putPointer(image, 7, relative ? fm - headerAddress : fm);
    putPointer(image, 11, relative ? oki - headerAddress : oki);
    // Both tracks reach the same END. FM branches beyond another track's entry.
    const end = base + 54;
    const jump = relative ? end - (fm + 3) : end;
    image.set([0x16, jump >> 8, jump & 255], fm - base);
    image.set([0x21,0x16,0,0], oki - base);
    const jump2 = relative ? end - (oki + 4) : end;
    image.set([jump2 >> 8,jump2 & 255],oki - base + 2);
    image[end-base] = 0x17;
    const header = readSongHeader(image, options);
    assert.equal(header.flags, 3);
    assert.deepEqual(header.tracks.map(t => [t.slot,t.entry]), [['FM8',fm],['OKI4',oki]]);
    const score = Cps1Score.fromBinary(image, options);
    image.fill(0); // running score owns its loaded bytes
    assert.deepEqual(score.stepTick().instructions.map(r=>r.pc), version==='4.25' ? [oki,fm,end] : [fm,end,oki]);
    score.stepTick();
    score.stepTick();
    assert.deepEqual(score.stepTick().instructions.map(r=>r.pc), [oki+1,end]);
    assert.equal(score.ended,true);
    score.reset();
    assert.equal(score.getState().tracks.OKI4.pc,oki);
  }
});

test('slots may share an entry and keep separate interpreter state', () => {
  const image = new Uint8Array(28);
  image.set([0,25,0,25],1);
  image.set([0x21,0x17],25);
  const score = Cps1Score.fromBinary(image,{version:'5.00',base:0x1000});
  assert.deepEqual(score.stepTick().instructions.map(r=>[r.slot,r.pc]),[['FM1',0x1019],['FM2',0x1019]]);
});

test('rejects unsupported flags, truncated or empty headers, and unmapped addresses', () => {
  const image = new Uint8Array(36);
  const options = {version:'5.02',base,headerAddress};
  assert.throws(()=>readSongHeader(image.subarray(0,32),options), /Incomplete/);
  assert.throws(()=>readSongHeader(image,options), /no active/);
  image[8] = 0x80;
  assert.throws(()=>readSongHeader(image,options), /flag bit 7/);
  image[8] = 0;
  putPointer(image,0,1);
  assert.throws(()=>Cps1Score.fromBinary(image,options), /FM1.*overlaps/);
  putPointer(image,0,0xffff);
  assert.throws(()=>readSongHeader(image,options), /FM1.*outside/);
  assert.throws(()=>readSongHeader(image,{version:'4.25',base:65530}), /16-bit/);
});
