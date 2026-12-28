import test from 'node:test';
import assert from 'node:assert/strict';
import {completions} from './completion.js';

const files=new Map(['fm/00.hex','fm/02.hex','psg/01.hex','dac/81.hex'].map(p=>[p,null]));
function suggest(marked) {
  const [left,right]=marked.split('|');
  return completions(left+right,left.length,left.length,files).map(c=>c.insert);
}
test('completion preserves indentation, inline labels, operands and comments',()=>{
  assert.deepEqual(suggest('lead: voi|'),['VOICE ']);
  assert.deepEqual(suggest('   voi|ce $00 ; patch'),['VOICE']);
  assert.deepEqual(suggest('   VOI|CE:'),[]);
  assert.deepEqual(suggest('   ; VOI|'),[]);
  assert.deepEqual(suggest('   end|'),['END']);
  assert.deepEqual(suggest('NOTE F#|, 24'),Array.from({length:8},(_,i)=>'F#'+i));
  assert.deepEqual(suggest('NOTE C4, |'),[]);
});
test('sound IDs come from the project and replace only the selected token',()=>{
  assert.deepEqual(suggest('VOICE |'),['$00','$02']);
  assert.deepEqual(suggest('PSG_ENV $|'),['$00','$01']);
  assert.deepEqual(suggest('DRUM $8|, 6'),['$81']);
  const text='DRUM $82, 6 ; keep';
  const [c]=completions(text,5,8,files);
  assert.equal(text.slice(0,c.from)+c.insert+text.slice(c.to),'DRUM $81, 6 ; keep');
});
test('branch targets include forward labels and skip comments',()=>{
  assert.deepEqual(suggest('FM1:\n CALL ri|\n; riff2:\nriff: RETURN'),['riff']);
  assert.deepEqual(suggest('loop $00, 3, |\nA:\nB:'),['A','B']);
  assert.deepEqual(suggest('loop 0, |\nA:'),[]);
  assert.deepEqual(suggest('start:\nJump |'),['start']);
});
