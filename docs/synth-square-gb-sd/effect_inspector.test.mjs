// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {effectRow} from './project/effect_inspector.js';

test('Edit only the selected fields, retaining layout, flags, other rows and comments',()=>{
  const text='; hi\nCH1 96 27 00 FF FF\tFA ; test\nCH4 3 58 41';
  const pulse=effectRow(text,text.indexOf('27'),'ffl1');
  assert.equal(pulse.line,2);
  assert.equal(pulse.index,2);
  assert.equal(pulse.read(5,0,2047),767);
  const apply=({start,end,replacement})=>text.slice(0,start)+replacement+text.slice(end);
  assert.equal(apply(pulse.edit(5,0,2047,768)),text.replace('FF\tFA','00\tFB'));
  assert.equal(apply(pulse.edit(6,7,1,0)),text.replace('FA','7A'));
  assert.equal(apply(pulse.edit(1,0,223,1)),text.replace('96','1'));
  const noise=effectRow(text,text.length,'ffl1');
  assert.equal(noise.read(3,4,15),4);
  assert.equal(apply(noise.edit(3,3,1,1)),text.replace('41','49'));
});
test('Non-records, partial edits and profile-specific limits',()=>{
  for(const text of ['CH4 END','CH4 LOOP 4','CH4 INCOMPLETE','CH1 5 81','; comment',''])
    assert.equal(effectRow(text,0,'ffa'),null);
  const line='CH4 224 58 41';
  assert.equal(effectRow(line,0,'ffl1'),null);
  assert.equal(effectRow(line,0,'ffl3').read(1),224);
});
