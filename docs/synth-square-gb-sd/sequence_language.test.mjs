// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {instructions,suggestions,hover,signature,branchAt,labelUses} from './sequencer/language.js';
import {assemble,commands} from './sequence_text.js';

const list=(ch,line,lines=[])=>suggestions(line,line.length,instructions(ch),()=>lines).map(item=>item.label);
for(const ch of [1,2,3]){
  test('CH'+ch+' command help matches the assembler',()=>{
    const entries=instructions(ch);
    assert.deepEqual(list(ch,''),['NOTE','HOLD','REST','OCTAVE','SHIFT',...commands(ch,true).keys()]);
    for(const name of entries.keys()){
      const hit=hover('  loop: '+name.toLowerCase()+' ; text',8,entries);
      assert.equal(hit.entry.name,name);
      assert(hit.entry.description.length>10);
    }
    assert.equal(entries.has('TEMPO'),ch===2);
    assert.equal(entries.has('WAVE'),ch===3);
    assert.equal(entries.has('DUTY'),ch!==3);
    assert.equal(entries.get('VOLUME').args[0],ch===3?'level':'address');
    for(const length of list(ch,'NOTE C#, '))assemble('NOTE C#, '+length,ch,0);
    assert.equal(list(ch,'HOLD ').length,13);
  });
}
test('only suggest local labels and pointers of the same kind',()=>{
  const lines=['intro: VOLUME $4010','end_2: END','; other:','WAVE $4020','VOLUME $4010'];
  assert.deepEqual(list(1,'jumpif 2, ',lines),['intro','end_2']);
  assert.deepEqual(list(1,'volume $',lines),['$4010']);
  assert.deepEqual(list(3,'VOLUME ',lines),['$00','$20','$40','$60']);
  assert.deepEqual(list(2,'STEREO '),['0','1','2','3']);
});
test('completion replaces the whole token and skips comments and label definitions',()=>{
  const entries=instructions(1);
  const item=suggestions('a: NOTE C#, 12',9,entries,()=>[])[0];
  assert.deepEqual([item.start,item.end],[8,10]);
  assert.deepEqual(list(1,'END ; NO'),[]);
  assert.equal(hover('END ; NOTE',7,entries),undefined);
  assert.equal(hover('NOTE: END',1,entries),undefined);
});

test('hover resolves encoded operands and keeps help during incomplete input',()=>{
  const entries=instructions(2);
  assert.equal(hover('loop: REST 3',7,entries).entry.opcode,'$CF');
  assert.equal(hover('SHIFT -1',1,entries).entry.opcode,'$DC');
  assert.equal(hover('HOLD ',1,entries).entry.syntax,'HOLD length');
});

test('signature tracks the cursor, including labels and comments',()=>{
  const line='  intro: note C#, 12 ; duration';
  const at=n=>signature(line,n,instructions(1));
  assert.equal(at(14).activeParameter,0);
  assert.equal(at(17).activeParameter,1);
  assert.match(at(19).signatures[0].parameters[1].documentation,/96, 72/);
  assert.equal(at(10),undefined);
  assert.equal(at(line.length),undefined);
  for(const s of ['END ','TEMPO ','NOTE C, 12,','; NOTE ','JUMPIF 2, target ; '])
    assert.equal(signature(s,s.length,instructions(1)),undefined);
});

test('signature distinguishes table pointers, wave level and conditional targets',()=>{
  function hint(line,ch){
    const result=signature(line,line.length,instructions(ch));
    return result.signatures[0].parameters[result.activeParameter].documentation;
  }
  assert.match(hint('VOLUME ',1),/NR12/);
  assert.match(hint('VOLUME ',2),/NR22/);
  assert.match(hint('VOLUME ',3),/NR32/);
  assert.match(hint('JUMPIF ',2),/counter/);
  assert.match(hint('JUMPIF 1,',2),/label/);
});

test('branches resolve local labels across blank lines, aliases and comments',()=>{
  const lines=['  Start:','; skip','','alias: REST 3 ; short','JUMP START'];
  const entries=instructions(1);
  for(const cmd of ['JUMP','JUMPIF 1,','REPEAT','REPEAT2']){
    const line='exit: '+cmd+' start ; start';
    const hit=branchAt(line,line.indexOf('start'),entries,()=>lines);
    assert.equal(hit.dest.line,1);
    assert.equal(hit.dest.column,2);
    assert.equal(hit.dest.next.line,4);
    assert.match(hit.detail,/REST 3$/);
    assert.equal(branchAt(line,line.lastIndexOf('start'),entries,()=>lines),undefined);
  }
  const items=suggestions('JUMP ',5,entries,()=>lines);
  assert.deepEqual(items.map(i=>i.label),['Start','alias']);
  assert.equal(items[1].detail,'Line 4 · REST 3');
});
test('invalid or ambiguous targets do not navigate',()=>{
  for(const lines of [['here: END','HERE: END'],['here:','; no command'],['there: END']]){
    assert.equal(branchAt('JUMP here',6,instructions(2),()=>lines),undefined);
  }
  for(const line of ['JUMP $4020','VOLUME here','JUMPIF here','; JUMP here']){
    assert.equal(branchAt(line,line.length-1,instructions(2),()=>['here: END']),undefined);
  }
});

test('rename only touches local branch operands and the exact definition',()=>{
  const lines=['  END: JUMPIF 1, end ; END','REPEAT End','REPEAT2 END','JUMP end','END'];
  const entries=instructions(1);
  const hit=labelUses(lines,1,3,entries);
  assert.deepEqual(hit.references.map(r=>r.line),[1,2,3,4]);
  assert.deepEqual(labelUses(lines,1,18,entries).definition,hit.definition);
  assert.equal(labelUses(lines,1,24,entries),undefined);
  assert.equal(labelUses(lines,5,1,entries),undefined);
  const result=lines.slice();
  for(const {line,from,end} of [hit.definition,...hit.references].reverse()){
    const s=result[line-1];
    result[line-1]=s.slice(0,from)+'out'+s.slice(end);
  }
  assert.equal(result[0],'  out: JUMPIF 1, out ; END');
  assert.deepEqual(assemble(lines.join('\n'),1,0),assemble(result.join('\n'),1,0));
});

test('label rename rejects duplicate, invalid and unresolved destinations',()=>{
  const lines=['intro: END','tail: END','JUMP orphan','JUMP $1234'];
  const entries=instructions(3);
  const hit=labelUses(lines,1,0,entries);
  for(const name of ['TAIL','Orphan','1start','two words','', 'new:'])assert.ok(hit.conflict(name));
  for(const name of ['INTRO','_new2'])assert.equal(hit.conflict(name),undefined);
  assert.equal(labelUses(lines,4,7,entries),undefined);
  assert.equal(labelUses([...lines,'INTRO: END'],1,1,entries),undefined);
});
