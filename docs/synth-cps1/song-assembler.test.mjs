// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {assembleSong, assembleSongWithLines} from './sequencer/assembler.js';
import {Cps1Score} from './sequencer/score.js';
import {readSongHeader} from './sequencer/song-header.js';

const duet = readFileSync(new URL('./sequencer/duet.seq', import.meta.url), 'utf8');

test('original duet assembles, loads and reaches both ENDs in five driver revisions', () => {
  for (const version of ['2.00','3.50','4.25','5.00','5.02']) {
    const options = {base: 0x4000, version};
    const bytes = assembleSong(duet, options);
    const relative = version.startsWith('5.');
    const header = Array(25).fill(0);
    header.splice(1, 2, relative ? 0 : 0x40, 25);
    header.splice(17, 2, relative ? 0 : 0x40, relative ? 34 : 35);
    assert.deepEqual([...bytes], [...header, 8,0,6,255,0x2d,0x0e,1,...(relative ? [4] : [0x40,29]),0x17,0x20,8,1,0x2c,0x17]);
    const score = Cps1Score.fromBinary(bytes, options);
    const trace = [];
    for (let i=0; i<=6; i++) {
      const frame = score.stepTick();
      assert.equal(frame.fault,null);
      for (const row of frame.instructions) trace.push([frame.tick,row.slot,row.mnemonic]);
    }
    assert.deepEqual(trace, version==='4.25' ? [
      [0,'OKI1','REST'],[0,'FM1','INSTR'],[0,'FM1','GATE'],[0,'FM1','NOTE'],
      [3,'OKI1','INSTR'],[3,'OKI1','NOTE'],[3,'FM1','LOOP'],[3,'FM1','NOTE'],
      [6,'OKI1','END'],[6,'FM1','LOOP'],[6,'FM1','END']
    ] : [
      [0,'FM1','INSTR'],[0,'FM1','GATE'],[0,'FM1','NOTE'],[0,'OKI1','REST'],
      [3,'FM1','LOOP'],[3,'FM1','NOTE'],[3,'OKI1','INSTR'],[3,'OKI1','NOTE'],
      [6,'FM1','LOOP'],[6,'FM1','END'],[6,'OKI1','END']
    ]);
    assert.equal(score.ended,true);
  }
});

test('slot pointers follow names; local labels and CRLF survive reverse declaration order', () => {
  const source = ';; intro\r\ntrack oki4\r\na:\r\nGOTO a\r\nTRACK FM8\r\na:\r\nGOTO a';
  const options = {base:0x1000,version:'4.25'};
  const image = assembleSong(source, options);
  assert.deepEqual(readSongHeader(image, options).tracks.map(t=>[t.slot,t.entry]),
    [['FM8',0x101c],['OKI4',0x1019]]);
  assert.deepEqual([...image.slice(25)], [0x16,0x10,0x19,0x16,0x10,0x1c]);
});

test('invalid scores report original line numbers and respect the top of memory', () => {
  const options = {version:'4.25'};
  for (const [source, message] of [
    [';; no tracks', /at least one/], ['END', /Line 1/], ['TRACK FM9', /Line 1/],
    ['TRACK FM1\nEND\ntrack fm1', /Line 3/], ['TRACK FM1\na:\nTRACK FM2\nEND', /Line 1.*empty/],
    ['TRACK FM1\na:\nEND\nTRACK OKI1\nGOTO a', /Line 5.*Unknown label/],
    ['TRACK FM1\nEND\nTRACK OKI1\nNOTE 0, 1', /Line 4/]
  ]) assert.throws(()=>assembleSong(source, options), message);
  assert.equal(assembleSong('TRACK FM1\nEND',{...options, base:0xffe6}).length,26);
  assert.throws(()=>assembleSong('TRACK FM1\nEND',{...options,base:0xffe7}),RangeError);
  assert.throws(()=>assembleSong('TRACK FM1\nEND\nTRACK FM8\nEND',{...options,base:0xffe6}), /Line 3.*no space/);
});

test('source lines follow instruction bytes through labels and revision-dependent loop widths', () => {
  const source = ';; intro\nTRACK OKI4\nagain:\n  REST 1\n  LOOP 0, 1, again\nTRACK FM2\nEND';
  for (const version of ['4.25', '5.00']) {
    const options = {version, base:0x4000};
    const {bytes, lines} = assembleSongWithLines(source, options);
    assert.deepEqual(bytes, assembleSong(source, options));
    assert.equal(lines.has(0x4018), false);
    const loopWidth = version === '5.00' ? 3 : 4;
    assert.deepEqual([...lines.values()], [4, ...Array(loopWidth).fill(5), 7]);
    assert.equal(lines.get(0x401a + loopWidth), 7);
  }
});

test('starter sequences reach END and demonstrate drum changes and held bends', () => {
  const options = {version:'4.25',base:0x4000,okiInstrumentTable:Uint8Array.of(128,1,0,0,128,11,0,0)};
  for (const name of ['bass-and-drums','fm-bend']) {
    const text = readFileSync(new URL('./sequencer/'+name+'.seq',import.meta.url),'utf8');
    const score = Cps1Score.fromBinary(assembleSong(text,options),options);
    const events = [];
    for (let i=0; i<100 && !score.ended; i++) {
      const frame = score.stepTick();
      assert.equal(frame.fault,null);
      events.push(...frame.instructions);
    }
    assert.ok(score.ended);
    if (name==='bass-and-drums')
      assert.deepEqual(events.filter(e=>e.okiPreview).map(e=>e.okiPreview.phrase),[11,1,11,1,11,1,11,1]);
    else assert.deepEqual(events.filter(e=>e.mnemonic==='BEND').map(e=>e.bytes[1]),[128,0,124,0]);
  }
});
