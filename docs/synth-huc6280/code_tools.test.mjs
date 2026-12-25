// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {selectHuc6280CodeDeclarations} from './code_declarations.js';
import {apiEntries} from './code_tools.js';

const source=await readFile(new URL('../playground/tetorica-playground-globals.d.ts',import.meta.url),'utf8');
const types=selectHuc6280CodeDeclarations(source);
const entries=apiEntries(types);
const find=name=>entries.find(row=>row.title===name);

test('Reference resolves Synth overrides, shared fade methods and wrapped signatures',()=>{
  assert.equal(new Set(entries.map(entry=>entry.title)).size,entries.length);
  assert.match(find('cd.list').syntax,/\):ReadonlyArray/);
  assert.match(find('cd.play').syntax,/end\?:number/);
  assert.match(find('adpcm.loadMemory').syntax,/packedFrames\?:number;[\s\S]*Promise<Readonly/);
  assert.match(find('pce.noteOn').syntax,/stolenId/);
  for(const name of ['adpcm','cd'])assert.match(find(name+'.fadeOut').syntax,/2\.5\|6/);
  assert(!find('pce.fadeOut'));
  assert.match(find('fx.delay').syntax,/DelayFXUnit/);
  assert.equal(find('file').syntax.split('file').length,5);
  assert.equal(find('cycle').syntax.split('\n').length,2);
  for(const [,name] of types.matchAll(/^declare function (\w+)/gm))assert(find(name),name);
});
