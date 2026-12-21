// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {suggestions} from './sequencer/language.js';
import {controls,settings} from './sequencer/encoding.js';
import {demoFm425} from './sequencer/fm-audition.js';

const options = {version:'4.25',fmInstrumentTable:demoFm425,okiInstrumentTable:Uint8Array.of(128,9,0,0)};
const labels = items => items.map(item=>item.label);

test('command help covers all named opcodes and limits long loops to 5.x',()=>{
  const items = suggestions([''],0,'',options);
  for (const name of [...controls,...settings.filter(Boolean),'NOTE','REST','END','LOOP_BREAK','GOTO']) {
    assert.ok(items.find(item=>item.label===name)?.documentation,name);
  }
  assert.ok(!labels(items).includes('LOOP.L'));
  assert.ok(labels(suggestions([''],0,'LOOP.',{version:'5.02'})).includes('LOOP.L'));
  assert.deepEqual(suggestions([';;'],0,';; NOTE',options),[]);
});

test('completion resolves track-local labels, unused slots and active tables',()=>{
  const lines = ['track fm1','intro:','INSTR ','LOOP 0, 2, ','TRACK OKI1','hit:','INSTR ','GOTO ','tail: ;; forward'];
  const at = index=>suggestions(lines,index,lines[index],options);
  assert.deepEqual(labels(at(3)),['intro']);
  assert.deepEqual(labels(at(7)),['hit','tail']);
  assert.deepEqual(labels(at(2)),['0','1']);
  assert.match(at(6)[0].detail,/Phrase 9/);
  assert.deepEqual(suggestions(lines,6,lines[6],{version:'5.00'}),[]);
  const slots = labels(suggestions(lines,4,'TRACK ',options));
  assert.ok(slots.includes('OKI1') && !slots.includes('FM1'));
});

test('command suggestions follow the selected dispatch table',()=>{
  for(const version of ['2.00','3.50','4.25','5.00','5.02']){
    const names=labels(suggestions([''],0,'',{version}));
    assert.equal(names.includes('TL_BIAS'),version==='3.50'||version==='4.25');
    assert.equal(names.includes('SKIP_BYTE'),version==='2.00'||version.startsWith('5.'));
    assert.equal(names.includes('MASTER_VOL'),version!=='2.00');
    for(const cmd of ['SKIP_1C','SKIP_1F','VIB_DEPTH','VIB_RATE','VIB_FLAGS'])
      assert.equal(names.includes(cmd),version.startsWith('5.'),cmd);
  }
});
