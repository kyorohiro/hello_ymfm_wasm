// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {soundPaths} from './code_editor.js';

const files=['sequence.hex','fm/00.hex','fm/01.hex','psg/01.hex','dac/81.hex'];
function complete(source) {
  const column=source.indexOf('|')+1;
  const line=source.replace('|','');
  return soundPaths(line,column,files.values()).map(({start,end,insertText})=>
    line.slice(0,start-1)+insertText+line.slice(end-1));
}
test('only suggest the correct bank and replace the entire path inside quotes',()=>{
  assert.deepEqual(complete('s.fm.setInstrument(CH1, "fm/0|0.hex")'),[
    's.fm.setInstrument(CH1, "fm/00.hex")','s.fm.setInstrument(CH1, "fm/01.hex")']);
  assert.deepEqual(complete("s.psg.setInstrument(PSG2, '/|"),["s.psg.setInstrument(PSG2, 'psg/01.hex'"]);
  assert.deepEqual(complete('s.dac.play("tables/|")'),['s.dac.play("tables/dac/81.hex")']);
  assert.deepEqual(complete('s.dac.play("|")'),['s.dac.play("dac/81.hex")']);
});
test('unrelated strings and unknown paths do not show files',()=>{
  for(const source of ['log("|")','s.fm.noteOn(CH1,"|")','s.dac.play("fm/|")'])
    assert.deepEqual(complete(source),[]);
});
