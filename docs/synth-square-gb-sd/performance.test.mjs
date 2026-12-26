// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {linkTables,newProject,runProject} from './project/files.js';
import {createDriverInstrument} from './driver/apu.js';

for(const profile of ['ffa','ffl2','ffl1','ffl3']){
  test(profile+' · isolated attack and 44 following PLAYs match template CH1',()=>{
    const fs=newProject(profile),path='/sequences/main.seq';
    const {notes,trace}=runProject(fs,path,5);
    const note=notes[0],legend=['ffl1','ffl3'].includes(profile);
    const instrument=createDriverInstrument(null,profile,()=>linkTables(fs),note);
    const key=legend?60:72;
    const pulse=words=>Array.from(words).filter(w=>(w>>8)>=1&&(w>>8)<=4);
    const attack=instrument.noteOn(key);
    // Exclude startup / pre-note writes. Anchor both streams at the first
    // attack volume, then compare every write including silent intervals.
    const envelope=({ffa:0x292,ffl2:0x292,ffl1:0x292,ffl3:0x2b2})[profile];
    function fromAttack(words){
      const start=words.indexOf(envelope);
      assert(start>=0);
      return words.slice(start);
    }
    for(let i=0;i<45;i++){
      const call=note.call+i;
      const score=pulse(trace.words.slice(trace.offsets[call],trace.offsets[call+1]));
      const played=pulse(i?instrument.tick():attack);
      assert.deepEqual(i?played:fromAttack(played),i?score:fromAttack(score),'PLAY '+call);
    }
    if(profile==='ffl1')assert.equal(note.remaining,135);
    let changes=0;
    for(let i=45;i<600;i++)if(instrument.tick().length)changes++;
    assert(changes>0);
    assert.deepEqual(instrument.noteOn(key),attack);
    assert.deepEqual(pulse(instrument.noteOff()),profile==='ffl1'?[0x208,0x480]:[0x3ff,0x407]);
    assert.deepEqual(instrument.tick(),[]);
    assert.deepEqual(instrument.noteOff(),[]);
    assert.throws(()=>instrument.noteOn(0),/Pitch|MIDI/);
    assert.deepEqual(instrument.tick(),[]);
  });
}

test('III · NOISE retains its selected key, REST resets the noise registers',()=>{
  const fs=newProject('ffl3');
  const note=runProject(fs,'/sequences/main.seq',5).notes.find(n=>n.ch===4);
  const instrument=createDriverInstrument(null,'ffl3',()=>linkTables(fs),note);
  assert.deepEqual(instrument.noteOn(60),instrument.noteOn(67));
  assert.deepEqual(instrument.noteOff(),[0x1100,0x1200,0x1380]);
});
