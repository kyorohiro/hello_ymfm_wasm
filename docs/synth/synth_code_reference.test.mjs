// SPDX-License-Identifier: BSD-3-Clause
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {selectSynthCodeDeclarations} from './synth_code_declarations.js';
import {apiEntries} from './synth_code_reference.js';

test('FM2612 reference exposes the Synth overloads and all five Code chips',()=>{
  const types=readFileSync(new URL('../playground/tetorica-playground-globals.d.ts',import.meta.url),'utf8');
  const entries=new Map(apiEntries(selectSynthCodeDeclarations(types)).map(entry=>[entry.title,entry.syntax]));
  assert.equal(entries.get('fm.noteOn').match(/fm\.noteOn\(/g).length,2);
  for(const name of ['psg.keyOn','pcm.noteOn','cd.list','pwm.getState'])assert(entries.has(name),name);
  for(const name of ['fm.read','fm.readStatus','fm.setClock'])assert(!entries.has(name),name);
});
