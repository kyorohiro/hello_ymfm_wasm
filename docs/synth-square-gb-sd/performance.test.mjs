// SPDX-License-Identifier: BSD-3-Clause
import {projectZip,importProject} from './project/archive.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {saveInstrument,projectInstruments,openProject,saveProject,linkTables,newProject,runProject,readSequence,sequenceText,tableText} from './project/files.js';
import {createDriverInstrument} from './driver/apu.js';

for(const profile of ['ffa','ffl2','ffl1','ffl3']){
  test(profile+' · isolated attack and 44 following PLAYs match template CH1',()=>{
    const fs=newProject(profile),path='/sequences/main.seq';
    // A held key has no score END. Keep the comparison inside the note
    // so FFL II's whole-song reset cannot be mistaken for an envelope step.
    if(profile==='ffl2')fs.writeText(path,fs.get(path).data.replace('NOTE C, 24','NOTE C, 96'));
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


function ensemble(profile){
  const fs=newProject(profile),path='/sequences/main.seq';
  const parts=readSequence(fs.get(path).data,profile);
  if(profile==='ffl1'){
    parts[2].text='LEVEL 12\nMACRO $00\nMACRO $40\nMACRO $80\nOCTAVE 2\nNOTE 0, 0\nEND';
    parts[3].text=parts[3].text.replace('REST 2\nNOTE 0, 2','NOTE 0, 0');
  }else if(profile==='ffl3'){
    parts[2].text='TEMPO 128\n'+parts[1].text;
    parts[3].text=parts[3].text.replace('WAVE wave_triangle\nWAVE_LEVEL $40','WAVE_LEVEL $40\nWAVE wave_triangle').replace('REST 3\nNOTE 0, 3','NOTE 0, 0');
    parts[4].text=parts[4].text.replace('REST 1\nNOISE 3, 8','NOISE 3, 0');
  }else{
    parts[1].text=parts[1].text.replace('C, 24','C, 96');
    parts[2].text='TEMPO 128\nDUTY $80\nVOLUME lead\nVIBRATO steady\nOCTAVE 2\nNOTE C, 96\nEND';
    parts[3].text='WAVE triangle\nVOLUME $20\nVIBRATO steady\nOCTAVE 2\nNOTE C, 96\nEND';
    fs.writeText('/tables/vibrato/steady.vib',tableText(profile==='ffa'?0x4192:0x418c,
      [2,0,2,3,0,profile==='ffa'?0x92:0x8c,0x41]));
  }
  fs.writeText(path,sequenceText(parts));
  return fs;
}

function at(trace,call){
  return Array.from(trace.words.subarray(trace.offsets[call],trace.offsets[call+1]));
}

function from(words,anchor){
  const start=words.indexOf(anchor);
  assert.notEqual(start,-1,'Missing attack $'+anchor.toString(16));
  return words.slice(start);
}

for(const profile of ['ffa','ffl2','ffl1','ffl3']){
  for(const ch of profile==='ffl3'?[2,3,4]:[2,3]){
    test(profile+' · CH'+ch+' attack, channel writes and 44 PLAYs',()=>{
      const fs=ensemble(profile);
      const {notes,trace}=runProject(fs,'/sequences/main.seq',5);
      const note=notes.find(n=>n.ch===ch);
      const instrument=createDriverInstrument(null,profile,()=>linkTables(fs),note);
      const anchor=ch===3?0xa00:ch===4?0x11b2:profile==='ffl3'?0x7b2:0x792;
      const select=words=>words.filter(w=>Math.floor((w>>8)/5)===ch-1||ch===3&&w>>8>=32);
      let updates=0;
      for(let i=0;i<45;i++){
        const score=select(at(trace,(note.attackCall??note.call)+i));
        const played=select(i?instrument.tick():instrument.noteOn(60));
        if(!i&&ch===3)assert.equal(played.filter(w=>w>>8>=32).length,16);
        if(i&&played.length)updates++;
        assert.deepEqual(i?played:from(played,anchor),i?score:from(score,anchor),'offset '+i);
      }
      assert(updates>0);
    });
  }
}

test('III · CH3 pitch precedes CH4 envelope on a shared PLAY',()=>{
  const {trace}=runProject(ensemble('ffl3'),'/sequences/main.seq',5);
  assert.deepEqual(at(trace,2).map(w=>w>>8),[13,14,17,19]);
});

for(const profile of ['ffa','ffl2'])test(profile+' · CH1 END also writes CH2 frequency',()=>{
  const fs=ensemble(profile),path='/sequences/main.seq';
  fs.writeText(path,fs.get(path).data.replace('C, 96','C, 24'));
  const {trace,origins}=runProject(fs,path,5);
  const writes=at(trace,25).filter((w,i)=>origins[25][i]?.ch===1);
  assert.deepEqual(writes,[0x8ff,0x907]);
});

function laterAttack(){
  const fs=newProject('ffl1'),path='/sequences/main.seq';
  const parts=readSequence(fs.get(path).data,'ffl1');
  parts[1].text=parts[1].text.replace('NOTE 0, 2','NOTE 0, 12\nNOTE 0, 0');
  parts[2].text='REST 12\nTEMPO 90\nEND';
  parts[3].text='END';
  fs.writeText(path,sequenceText(parts));
  fs.writeText('/tables/driver/pan_center.dat',tableText(0x5300,[0x88,0x44,0,0]));
  return fs;
}

test('I · second attack inherits pitch shadow, pan countdown and tempo at attack',()=>{
  const fs=laterAttack(),{notes,trace}=runProject(fs,'/sequences/main.seq',5);
  const n=notes[1];
  assert.deepEqual([n.call,n.attackCall,n.tempo,n.attackTempo],[2,3,60,90]);
  assert.deepEqual(n.panCursor,{base:0,pos:1,wait:4});
  const instrument=createDriverInstrument(null,'ffl1',()=>linkTables(fs),n);
  const select=words=>words.filter(w=>w>>8===21||w>>8>=1&&w>>8<=4)
    .map(w=>w>>8===21?w&0xff11:w);
  const attack=select(instrument.noteOn(60));
  assert.equal(attack[attack.indexOf(0x292)-1],0x1510);
  for(let i=0;i<45;i++){
    assert.deepEqual(i?select(instrument.tick()):from(attack,0x292),
      select(at(trace,n.attackCall+i)),'offset '+i);
  }
  assert.deepEqual(select(instrument.noteOn(60)),attack);
});

for(const profile of ['ffa','ffl2','ffl1','ffl3']){
  test(profile+' · named attacks survive score removal and ZIP round trip',async()=>{
    const fs=ensemble(profile),path='/sequences/main.seq';
    const notes=runProject(fs,path,5).notes;
    const expected=new Map();
    for(let ch=1;ch<=(profile==='ffl3'?4:3);ch++){
      const n=notes.find(note=>note.ch===ch);
      expected.set(saveInstrument(fs,'音色 '+ch,n),n);
    }
    const parts=readSequence(fs.get(path).data,profile);
    for(const part of Object.values(parts))part.text='END';
    fs.writeText(path,sequenceText(parts));
    const copy=await importProject(projectZip(fs));
    const saved=projectInstruments(copy,profile);
    assert.equal(saved.length,expected.size);
    for(const n of saved){
      const a=createDriverInstrument(null,profile,()=>linkTables(fs),expected.get(n.instrumentPath));
      const b=createDriverInstrument(null,profile,()=>linkTables(copy),n);
      assert.deepEqual(b.noteOn(60),a.noteOn(60));
      for(let i=1;i<180;i++)assert.deepEqual(b.tick(),a.tick());
      assert.deepEqual(b.noteOff(),a.noteOff());
    }
  });
}

test('I · named second attack retains its continuing pan cursor',async()=>{
  const fs=laterAttack(),n=runProject(fs,'/sequences/main.seq',5).notes[1];
  const instrumentPath=saveInstrument(fs,'Pan',n);
  const copy=await importProject(projectZip(fs));
  assert.deepEqual(projectInstruments(copy,'ffl1'),[{...JSON.parse(JSON.stringify(n)),instrumentPath}]);
});

test('named instrument shares the current table and rejects malformed or duplicate files',()=>{
  const fs=ensemble('ffa'),n=runProject(fs,'/sequences/main.seq',5).notes[0];
  const path=saveInstrument(fs,'Lead',n);
  assert.throws(()=>saveInstrument(fs,'lead',n),/already/);
  assert.throws(()=>saveInstrument(fs,'../Lead',n),/letters/);
  const copy=openProject(saveProject(fs));
  const inst=createDriverInstrument(null,'ffa',()=>linkTables(copy),projectInstruments(copy,'ffa')[0]);
  const before=inst.noteOn(60);
  copy.writeText('/tables/volume/lead.vol',tableText(0x4200,[32,0x72,0,0,0x42]));
  assert.notDeepEqual(inst.noteOn(60),before);
  const entries=JSON.parse(saveProject(fs)),entry=entries.find(f=>f.path===path);
  const value=JSON.parse(entry.data);
  for(const v of [{...value,profile:'ffl2'},{...value,attack:{...value.attack,ch:4}}]){
    entry.data=JSON.stringify(v);
    assert.throws(()=>openProject(JSON.stringify(entries)),/instrument/);
  }
});
