// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import test from 'node:test';
import {createLivePcmCardIndex} from './sample_instruments.js';

test('cards follow ROM replacements and rewind, including late scan results and partial uploads',()=>{
  const index=createLivePcmCardIndex(),coverage={ranges:[[1,3]]};
  const rom=Uint8Array.of(0,12,34);
  const lookup=revision=>index.find('PCM8/1/3',1,3,rom,coverage,revision);
  const first={item:{bytes:rom.slice(1)}},replacement={item:{bytes:Uint8Array.of(12,99)}};
  index.add('PCM8/1/3',first);
  assert.equal(lookup(1),first);
  rom[2]=99;
  assert.equal(lookup(2),undefined);
  index.add('PCM8/1/3',replacement);
  assert.equal(lookup(2),replacement);
  rom[2]=34;assert.equal(lookup(3),first);
  const partial={item:{bytes:null}};index.add('PCM8/1/3',partial);
  coverage.ranges=[[1,2]];assert.equal(lookup(4),partial);
});
