// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {apiEntries,aiGuide,aiName,typeName,types,opcodeEntries,scoreExample} from './reference.js';
import {cps1Declarations} from './code-declarations.js';
import {assembleSong} from './sequencer/assembler.js';
import {revisions} from './sequencer/encoding.js';

test('downloadable files match Monaco and Copy for AI',async()=>{
  for(const [name,content] of [[typeName,types],[aiName,aiGuide()]]){
    assert.equal(await readFile(new URL(name,import.meta.url),'utf8'),content,
      'Run node scripts/generate_cps1_reference.mjs after changing the API or command help');
    assert.ok(content.includes(cps1Declarations().trim()));
  }
});
test('public methods and helpers have one reference entry each',()=>{
  const api=apiEntries();
  const names=api.map(x=>x.title);
  assert.equal(names.length,new Set(names).size);
  const methods=types.split('interface Cps1Sequencer {')[1].split('interface TimedWrite')[0]+
    types.split('interface ChipTiming')[1];
  const signatures=methods.match(/^ *(?:declare function )?\w+\(/gm);
  assert.equal(names.length,signatures.length+4); // Shared ChipTiming methods on both chips.
  assert.match(api.find(x=>x.title==='seq.triggerSequence').help,/mixed/);
  assert.ok(api.every(x=>x.help && x.syntax.startsWith(x.title+'(')));
});
for(const version of revisions)test('reference follows the '+version+' decoder',()=>{
  assembleSong(scoreExample,{version});
  const rows=opcodeEntries(version);
  const codes=rows.flatMap(row=>row.bytes??[]);
  assert.equal(new Set(codes).size,version==='2.00'?250:version.startsWith('5.')?256:251);
  assert.equal(rows.find(row=>row.bytes?.includes('$19')).title,
    ['3.50','4.25'].includes(version)?'TL_BIAS':'SKIP_BYTE');
  assert.equal(rows.some(x=>x.title==='VIB_DEPTH'),version.startsWith('5.'));
});

test('Reference separates the sequence factory from the returned sequencer',async()=>{
  const api=apiEntries();
  assert.equal(api[0].group,'cps1.sequence');
  assert.equal(api.find(entry=>entry.title==='seq.play').group,'seq · Cps1Sequencer');
  assert.match(api.find(entry=>entry.title==='cps1.sequence.load').syntax,/Promise<Cps1Sequencer>/);
  assert.match(types,/type Cps1Song = Cps1Sequencer;/);
  const example=await readFile(new URL('examples/sequence.js',import.meta.url),'utf8');
  for(const text of [example,aiGuide()]){
    assert.match(text,/const seq = await cps1\.sequence\.load/);
    assert.doesNotMatch(text,/\bsong\./);
  }
});
