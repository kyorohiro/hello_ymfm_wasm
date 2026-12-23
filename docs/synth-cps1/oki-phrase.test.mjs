// SPDX-License-Identifier: BSD-3-Clause
import {assignSample,sampleCommand,encodeAdpcmMap,decodeAdpcmMap} from './sequencer/adpcm-table.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {assembleSong} from './sequencer/assembler.js';
import {Cps1Score} from './sequencer/score.js';
import {readOkiInstrumentTable} from './sequencer/oki-phrase.js';

function note(version, source, okiInstrumentTable) {
  const options = {version,base:0x4000,okiInstrumentTable};
  const bytes = assembleSong('TRACK OKI3\n'+source+'\nEND',options);
  return Cps1Score.fromBinary(bytes,options).stepTick().instructions.at(-1).okiPreview;
}

test('the same score selects an instrument, a table entry or a packed note by revision', () => {
  const source = 'INSTR 1\nNOTE 12, 1';
  const table = Uint8Array.of(128,1,0,0,128,7,0,0);
  for (const version of ['2.00','3.50']) assert.deepEqual(note(version,source),{phrase:1,selectByte:129});
  assert.deepEqual(note('4.25',source,table),{phrase:7,selectByte:135});
  for (const version of ['5.00','5.02']) {
    assert.deepEqual(note(version,source),{phrase:11,selectByte:139});
    assert.deepEqual(note(version,'OCTAVE 1\nTOGGLE_OCTAVE\nNOTE 1, 1'),{phrase:36,selectByte:164});
  }
});

test('missing, terminated, truncated and out-of-range records are explicit', () => {
  const source = 'INSTR 1\nNOTE 2, 1';
  assert.match(note('4.25',source).reason,/Load/);
  assert.match(note('4.25',source,Uint8Array.of(128,2,0,0,0,0,0,0,128,4,0,0)).reason,/Missing/);
  assert.throws(()=>readOkiInstrumentTable(Uint8Array.of(128,2)),/Incomplete/);
  assert.match(note('2.00','NOTE 2, 1').reason,/INSTR/);
  assert.deepEqual(note('5.02','NOTE 1, 1'),{phrase:0,selectByte:128});
  assert.deepEqual(note('5.00','OCTAVE 15\nNOTE 31, 1'),{phrase:10,selectByte:138});
  assert.match(note('4.25','INSTR 0\nNOTE 1, 1',Uint8Array.of(128,255,0,0)).reason,/range/);
});

import {createOkiAuditionRom, okiStartBytes, okiStopByte} from './sequencer/oki-audition.js';
import {Oki6295AudioEngine} from '../js/okim6295audioengine.js';

test('audition starts two hardware voices and stopping one leaves the other sounding', () => {
  const chip = new Oki6295AudioEngine({clock:0x80000000 + 1000000,outputSampleRate:44100});
  chip.loadOki6295Rom(createOkiAuditionRom());
  for (const [voice, attenuation, expected] of [[1,1,0x11],[2,4,0x24]]) {
    const pair = okiStartBytes(11,voice,attenuation);
    assert.deepEqual(pair,[0x8b,expected]);
    pair.forEach(byte => chip.command(byte));
    assert.equal(chip.readStatus() & 15,voice === 1 ? 1 : 3);
    assert.ok(chip.processFrames(128).left.some(value => value !== 0));
  }
  chip.command(okiStopByte(1));
  assert.equal(chip.readStatus() & 15,2);
  assert.ok(chip.processFrames(128).left.some(value => value !== 0));
  chip.command(okiStopByte(2));
  assert.equal(chip.readStatus() & 15,0);
});

test('V4.25 phrase 11 plays the waveform stored at the selected bank entry', () => {
  const instrumentTable = Uint8Array.of(128,1,0,0,128,11,0,0);
  const {phrase} = note('4.25','INSTR 1\nNOTE 12, 1',instrumentTable);
  const commands = okiStartBytes(phrase,2,4);
  assert.deepEqual(commands,[0x8b,0x24]);
  const chip = new Oki6295AudioEngine({clock:0x80000000+1000000,outputSampleRate:44100});
  const render = rom => {
    chip.reset();
    chip.loadOki6295Rom(rom);
    commands.forEach(byte => chip.command(byte));
    return chip.processFrames(256).left;
  };
  const bank = createOkiAuditionRom();
  const kick = render(bank);
  bank.copyWithin(11*8,8,16); // Place the original snare in the same slot.
  const snare = render(bank);
  assert.ok(kick.some(v=>v!==0) && snare.some(v=>v!==0));
  assert.notDeepEqual(kick,snare);
});

test('SF2CE OKI volume boundaries on original generated scores',()=>{
  const options={version:'4.25',base:0x4000,okiInstrumentTable:Uint8Array.of(128,1,0,0)};
  const cases=[
    [0,15,8],[2,16,7],[3,15,8],[7,15,7],[30,8,null],[31,8,8],[35,8,7],
    [62,9,0],[63,9,null],[63,8,0],[64,8,0],[66,8,0],[67,8,null],[67,15,8],
    [127,8,0],[128,8,null],[128,15,8],[255,16,7]
  ];
  const source=['TRACK OKI1','INSTR 0',...cases.flatMap(([m,v])=>
    ['MASTER_VOL '+m,'VOL '+v,'NOTE 13, 1']),'END'].join('\n');
  const score=Cps1Score.fromBinary(assembleSong(source,options),options);
  const levels=[];
  while(!score.ended) {
    const frame=score.stepTick();
    assert.equal(frame.fault,null);
    for(const row of frame.instructions) if(row.mnemonic==='NOTE') levels.push(row.okiAttenuation);
  }
  assert.deepEqual(levels,cases.map(c=>c[2]));
});


test('ADPCM Table commands resolve to the displayed IDs on all direct and octave drivers',()=>{
  for(const version of ['2.00','3.50','5.00','5.02']) {
    const late=version.startsWith('5.');
    for(let id=late?0:1;id<128;id++) {
      const command=sampleCommand(version,id)+(late?'':'\nNOTE 1, 1');
      assert.equal(note(version,command).phrase,id,version+' '+command);
    }
  }
});

test('4.25 mapping edits preserve imported flags and change the sequenced phrase',()=>{
  const src=Uint8Array.of(131,11,4,8);
  const changed=assignSample(src,0,2);
  assert.deepEqual([...changed],[131,2,4,8]);
  assert.equal(src[1],11);
  const next=assignSample(changed,1,11);
  assert.equal(note('4.25','INSTR 0\nNOTE 1, 1',next).phrase,2);
  assert.equal(note('4.25','INSTR 1\nNOTE 1, 1',next).phrase,11);
  const padded=Uint8Array.of(...src,0,0,0,0,255,255,255,255);
  assert.deepEqual(readOkiInstrumentTable(assignSample(padded,1,2)),[11,2]);
  assert.throws(()=>assignSample(src,0,0));
  assert.throws(()=>assignSample(src,128,1));
});

test('saved INSTR mappings drive the restored V4.25 OKI command',()=>{
  const table=assignSample(assignSample(undefined,0,1),1,2);
  const text=encodeAdpcmMap(table);
  assert.deepEqual(JSON.parse(text),{driver:'4.25',instruments:{0:1,1:2}});
  assert.deepEqual(note('4.25','INSTR 1\nNOTE 12, 1',decodeAdpcmMap(text)),{phrase:2,selectByte:130});
});

test('binary flags, terminator and padding survive JSON edits',()=>{
  const original=Uint8Array.of(137,11,23,42,1,0,9,0,128,7,0,0);
  const map=JSON.parse(encodeAdpcmMap(original));
  assert.deepEqual(decodeAdpcmMap(JSON.stringify(map)),original);
  map.instruments[0]=2;
  assert.deepEqual(decodeAdpcmMap(JSON.stringify(map)),assignSample(original,0,2));
});

test('reject malformed ADPCM assignments and mismatched binary templates',()=>{
  for(const instruments of [{},{1:5},{0:-1},{0:256},{0:1.5},{0:'11'},Array(129).fill(1)])
    assert.throws(()=>decodeAdpcmMap(JSON.stringify({driver:'4.25',instruments})));
  for(const template of [[0,1,2,3],[128,1],[128,1,2,256],Array(513).fill(128)])
    assert.throws(()=>decodeAdpcmMap(JSON.stringify({driver:'4.25',instruments:{0:1},template})));
});
