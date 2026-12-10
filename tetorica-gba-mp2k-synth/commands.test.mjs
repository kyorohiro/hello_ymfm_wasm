// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import test from 'node:test';
import {commandPreview,parseCommands} from './pcm-commands.mjs';
import {factorySongs,parseScore} from './pcm-song-files.mjs';
import {compileSong} from './pcm-song.mjs';

test('GOTO repeats just the bass; the lead advances to FINE',()=>{
  const song=parseScore(factorySongs['track-jump.json']);
  const [lead,bass]=commandPreview(song).tracks;
  assert.deepEqual(lead.notes.map(n=>[n.tick,n.note]),[[0,60],[48,64],[96,67],[144,72]]);
  assert.equal(bass.notes.length,16);
  assert.deepEqual(bass.notes.slice(-2).map(n=>[n.tick,n.note]),[[336,48],[360,55]]);
});

test('VOICE and overlapping notes keep source order at the same tick',()=>{
  const song={version:1,commandTracks:['VOICE 1\nN18 Cn3, v096\nVOICE 2\nN12 Gn3, v080\nW24\nFINE']};
  const attacks=compileSong(song).events.filter(e=>e.noteId!==undefined && !e.off);
  assert.deepEqual(attacks.map(e=>[e.frame,e.program,e.note,e.velocity]),[[0,1,60,96],[0,2,67,80]]);
});

test('reject unknown labels, invalid lengths and zero-time GOTO cycles',()=>{
  assert.throws(()=>parseCommands('GOTO missing'),/Line 1: Unknown label/);
  assert.throws(()=>parseCommands('N25 Cn3, v096'),/Unknown instruction/);
  assert.throws(()=>commandPreview({version:1,commandTracks:['a:\nW00\nGOTO a']}),/Track 1.*Loop needs/);
  assert.throws(()=>parseCommands('VOL 128'),/0–127/);
});

test('two PATT calls return independently while the lead continues',()=>{
  const song=parseScore(factorySongs['pattern-calls.json']);
  const [lead,bass]=commandPreview(song,true).tracks;
  assert.deepEqual(lead.notes.map(n=>[n.tick,n.note]),[[0,60],[48,64],[96,67]]);
  assert.deepEqual(bass.notes.map(n=>[n.tick,n.note]),[[0,48],[24,52],[48,48],[72,55]]);
  assert.deepEqual(bass.locations.map(p=>[p.tick,p.line,p.calls]),[
    [0,12,[3]],[24,5,[]],[48,12,[6]],[72,8,[]],[120,0,[]]
  ]);
  const compiled=compileSong(song,224,true);
  assert.deepEqual(compiled.sourceFrames[1].slice(0,4).map(p=>p.frame),
    compiled.events.filter(e=>e.track===1 && e.noteId!==undefined && !e.off).map(e=>e.frame));
});

test('pattern stack and zero-time loop detection include return addresses',()=>{
  const preview=source=>commandPreview({version:1,commandTracks:[source]}).tracks[0].notes;
  assert.equal(preview('PATT a\nPATT a\nFINE\na:\nPATT b\nPEND\nb:\nPATT c\nPEND\nc:\nN01 Cn3, v100\nPEND').length,2);
  assert.equal(preview('PEND\nN01 Cn3, v100\nFINE').length,1);
  assert.throws(()=>preview('a:\nPATT a'),/three levels/);
  assert.throws(()=>preview('a:\nPATT b\nGOTO a\nb:\nPEND'),/positive wait/);
  assert.throws(()=>preview('PATT absent'),/Unknown label/);
});

test('held duet releases each key independently with track controls during sustain',()=>{
  const song=parseScore(factorySongs['held-duet.json']);
  const [track]=commandPreview(song).tracks;
  assert.deepEqual(track.notes.map(n=>[n.note,n.duration]),[[60,96],[67,48]]);
  assert.deepEqual(track.changes.slice(-2).map(c=>[c.tick,c.control,c.value]),[[24,'pan',40],[48,'volume',72]]);
  const notes=compileSong(song).events.filter(e=>e.noteId!==undefined);
  assert.deepEqual(notes.map(e=>[e.note,Boolean(e.off),e.noteId]),[
    [60,false,notes[0].noteId],[67,false,notes[1].noteId],[67,true,notes[1].noteId],[60,true,notes[0].noteId]]);
});

test('EOT handles implicit key, unmatched key, same-tick release and independent tracks',()=>{
  const song={version:1,previewTicks:96,commandTracks:[
    'TIE Cn3, v080\nW24\nTIE Cn3, v070\nEOT\nEOT En3\nW24\nEOT Cn3',
    'TIE Cn3, v080\nW96']};
  const tracks=commandPreview(song).tracks;
  assert.deepEqual(tracks.map(t=>t.notes.map(n=>n.duration)),[[48,0],[96]]);
  const events=compileSong(song).events.filter(e=>e.track===0 && e.noteId!==undefined);
  assert.equal(events[1].frame,events[2].frame);
  assert.equal(events[1].noteId,events[2].noteId);
  assert.equal(events[2].off,true);
  assert.throws(()=>parseCommands('EOT Gn3, v080'),/Expected a key/);
});

test('comments on labels and instructions preserve playback and source line numbers',()=>{
  const source=';; introduction\n# GOTO missing\nriff: # label\nN12 Cn3, v096 ;; play\nW24 # wait\nGOTO riff ; repeat';
  const [track]=commandPreview({version:1,previewTicks:48,commandTracks:[source]},true).tracks;
  assert.deepEqual(track.notes.map(n=>n.tick),[0,24]);
  assert.deepEqual(track.locations.map(p=>p.line),[5,5,0]);
});

test('bend operands accept signed amounts and reject out-of-range or missing values',()=>{
  for (const [op,values] of [['BEND',['-64','0','+63']],['BENDR',['0','127']]]) {
    for (const value of values) assert.equal(parseCommands(op+' '+value).code[0].value,Number(value));
  }
  for (const line of ['BEND -65','BEND 64','BEND','BEND +1.5','BENDR -1','BENDR 128'])
    assert.throws(()=>parseCommands(line),/Line 1/);
});

test('LFOS and MOD retain the other setting per track, including across a pattern call',()=>{
  const song={version:1,commandTracks:['MOD 127\nPATT fast\nFINE\nfast:\nLFOS 127\nW01\nLFOS 0\nPEND','LFOS 2']};
  const states=commandPreview(song).tracks.map(t=>t.changes.map(c=>[c.value.speed,c.value.depth]));
  assert.deepEqual(states,[[[0,127],[127,127],[0,127]],[[2,0]]]);
  for (const source of ['MOD -1','LFOS 128','LFOS','MOD 1.5'])
    assert.throws(()=>parseCommands(source),/Line 1/);
});

test('REPT counts passes per track and resets for the next repeat',()=>{
  const song=parseScore(factorySongs['repeat-duet.json']);
  const attacks=(source)=>commandPreview(source).tracks.map(t=>t.notes.map(n=>[n.tick,n.note]));
  assert.deepEqual(attacks(song),[[[0,48],[6,48],[12,48],[18,48],[24,55]],[[2,72],[10,76],[18,79]]]);
  const seq=commandTracks=>({version:1,previewTicks:5,commandTracks});
  const riff='r:\nN01 Cn2, v096\nW01\nREPT ';
  assert.deepEqual(attacks(seq([riff+'1, r',riff+'2, r'])),[[[0,48]],[[0,48],[1,48]]]);
  assert.equal(attacks(seq([riff+'0, r']))[0].length,5);
  assert.equal(attacks(seq(['PATT a\nPATT a\nFINE\na:\n'+riff+'2, r\nPEND']))[0].length,4);
  assert.doesNotThrow(()=>commandPreview(seq(['r:\nREPT 255, r'])));
  assert.throws(()=>commandPreview(seq(['r:\nREPT 0, r'])),/positive wait/);
  for (const bad of ['REPT 256, r','REPT -1, r','REPT 2 r','REPT 2, missing'])
    assert.throws(()=>parseCommands('r:\n'+bad),/Line 2/);
});

test('TEMPO from the melody retimes repeated bass notes, held notes and source positions',()=>{
  const song=parseScore(factorySongs['tempo-riff.json']);
  const {events,sourceFrames}=compileSong(song,224,true);
  const tempos=commandPreview(song).tempos;
  assert.deepEqual(tempos,[{tick:0,bpm:150},{tick:48,bpm:90},{tick:144,bpm:150}]);
  const bass=events.filter(e=>e.track===0 && !e.off && e.note===48);
  const melody=events.filter(e=>e.track===1 && e.note===67);
  assert.equal(bass.length,8);
  assert.ok(bass[3].frame-bass[2].frame>bass[1].frame-bass[0].frame);
  assert.equal(bass[4].frame,melody[1].frame);
  assert.equal(sourceFrames[1].find(e=>e.line===6).frame,bass[2].frame);
});

test('TEMPO merges track clocks by tick and resolves simultaneous writes in track order',()=>{
  const song={version:1,commandTracks:['W04\nTEMPO 11\nW04\nTEMPO 75','W02\nTEMPO 60\nW02\nTEMPO 255']};
  assert.deepEqual(commandPreview(song).tempos,[{tick:2,bpm:120},{tick:4,bpm:510},{tick:8,bpm:150}]);
  for (const source of ['TEMPO','TEMPO 10','TEMPO 256','TEMPO 75.5'])
    assert.throws(()=>parseCommands(source),/Line 1/);
});

test('KEYSH and TUNE change track pitch while ties retain their written key',()=>{
  const {tracks:[track]}=commandPreview(parseScore(factorySongs['held-keyshift-tune.json']));
  assert.deepEqual(track.notes.map(n=>[n.tick,n.note,n.duration]),[[0,60,72],[78,60,18],[102,60,24]]);
  assert.deepEqual(track.changes.filter(c=>c.control!=='program').map(c=>[c.tick,c.control,c.value]),
    [[24,'keyShift',12],[48,'tune',32],[102,'keyShift',0],[102,'tune',0]]);
  for (const [op,min,max] of [['KEYSH',-128,127],['TUNE',-64,63]]) {
    for (const n of [min,max]) assert.equal(parseCommands(op+' '+n).code[0].value,n);
    for (const n of [min-1,max+1,0.5]) assert.throws(()=>parseCommands(op+' '+n),/Line 1/);
  }
});

test('LFODL survives target and depth changes within a track',()=>{
  const song={version:1,commandTracks:[
    'LFODL 127\nLFOS 8\nMOD 32\nMODT 2\nW08\nMODT 0\nMODT 1\nMOD 16\nLFODL 0\nFINE',
    'MODT 2\nFINE'
  ]};
  const controls=compileSong(song).events.filter(e=>e.control==='pitchLfo');
  assert.deepEqual(controls.filter(e=>e.track===0 && e.value.target).map(e=>[e.value.target,e.value.delay]),
    [['pan',127],['volume',127],['volume',127],['volume',0]]);
  assert.equal(controls.find(e=>e.track===1).value.delay,0);
  for (const n of [-1,128,0.5]) assert.throws(()=>parseCommands('LFODL '+n),/Line 1/);
  const demo=compileSong(parseScore(factorySongs['delayed-pan.json']));
  assert.equal(demo.events.filter(e=>e.noteId!==undefined && !e.off).length,4);
});

test('PRIO is captured at attack in source order, including notes at the same tick',()=>{
  const events=compileSong({version:1,commandTracks:[
    'TIE Cn2, v100\nPRIO 255\nN12 Gn2, v100\nPRIO 0\nW12\nEOT Cn2\nN12 Cn3, v100\nW12',
    'N12 Cn4, v100\nW12'
  ]}).events;
  assert.deepEqual(events.filter(e=>e.noteId!==undefined && !e.off).map(e=>e.priority),[8,255,8,0]);
  for (const value of ['-1','256','1.5','']) assert.throws(()=>parseCommands('PRIO '+value),/Line 1/);
});

test('one PCM slot keeps the bass against PRIO 7 and admits the later PRIO 9 lead',async()=>{
  const {Mp2kInstrument}=await import('./instrument.mjs');
  const chip=new Mp2kInstrument();
  chip.setVoiceLimit(1);
  const {events}=compileSong(parseScore(factorySongs['priority-duet.json']),chip.frameLength);
  const keys=[];
  for (let frame=0;frame<=events.at(-1).frame;frame++) {
    const current=events.filter(e=>e.frame===frame && e.noteId!==undefined);
    for (const e of current) {
      if (e.off) chip.noteOff(e.noteId);
      else chip.noteOn(e.noteId,e.track,e.note,e.priority,e.velocity);
    }
    chip.render(new Int8Array(chip.frameLength),new Int8Array(chip.frameLength));
    if (current.some(e=>!e.off)) keys.push(chip.slots[0]?.key);
  }
  assert.deepEqual(keys,[48,48,48,72]);
});

test('note memory follows executed pattern calls and is private to each track',()=>{
  const song=parseScore(factorySongs['note-memory.json']);
  const [lead,other]=commandPreview({...song,commandTracks:[...song.commandTracks,'N01\nW01\nN01 Cn2, v000\nW01\nN01 Gn2\nFINE']}).tracks;
  assert.deepEqual(lead.notes.map(n=>[n.tick,n.duration,n.note,n.velocity]),
    [[0,12,60,96],[18,12,64,96],[36,12,67,48],[54,12,67,48],[72,36,67,48]]);
  assert.deepEqual(other.notes.map(n=>[n.note,n.velocity]),[[0,0],[48,0],[55,0]]);
  for (const invalid of ['N12 , v096','N12 Cn3,','TIE v096','N12 Gn3, v128','N12 En3, v096, v080'])
    assert.throws(()=>parseCommands(invalid),/Line 1/);
});

test('gate extension changes only the current release, independently of waits',()=>{
  const demo=JSON.parse(factorySongs['gate-length.json']);
  const notes=commandPreview(demo).tracks[0].notes;
  assert.deepEqual(notes.map(n=>[n.tick,n.duration]),[[0,12],[24,13],[48,14],[72,12]]);
  const overlap=commandPreview({version:1,previewTicks:28,commandTracks:['N12 Cn3, v096, 127\nW24\nN12']});
  assert.deepEqual(overlap.tracks[0].notes.map(n=>n.duration),[28,4]);
  for (const args of ['N12 Cn3, v096, 128','N12 Cn3, v096, -1','N12 Cn3, v096,','TIE Cn3, v096, gtp2'])
    assert.throws(()=>parseCommands(args),/Line 1/);
});

test('command clock keeps tick 235 aligned across gate, EOT, attack and source monitor',()=>{
  const wait='W96\nW24\nW18\nW01';
  const song={version:1,commandTracks:['TEMPO 75\nW96\nN12 Cn3, v096, gtp127',
    'W96\nTIE En3, v096\n'+wait+'\nEOT En3','W96\n'+wait+'\nN03 Gn3, v096\nW03']};
  for (const length of [176,224]) {
    const {events,sourceFrames}=compileSong(song,length,true);
    assert.deepEqual(events.filter(e=>e.frame===235 && e.noteId!==undefined).map(e=>[e.note,!!e.off]),
      [[60,true],[64,true],[67,false]]);
    assert.equal(sourceFrames[2].at(-2).frame,235);
  }
});

test('tempo relay keeps the last hit aligned with the bass release across eight passes',()=>{
  const song=parseScore(factorySongs['tempo-relay.json']);
  const {events}=compileSong(song,176);
  const releases=events.filter(e=>e.off && e.note===48).map(e=>e.frame);
  const hits=events.filter(e=>!e.off && e.note===72);
  assert.equal(releases.length,8);
  assert.equal(hits.length,32);
  assert.deepEqual(hits.filter((_,i)=>i%4===3).map(e=>e.frame),releases);
  assert.equal(releases.at(-1),391);
});
