// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {compareFetches,runSequence} from './driver/sequence.js';

function fixture(profile='ffa'){
  const bytes=new Uint8Array(112+0x1200);
  const offset=addr=>112+addr-0x4000;
  bytes[4]=2;
  bytes[7]=0x40;
  bytes.set([2,1],112+14);
  bytes.set([0,0x50,0,0x51,0,0x51],offset(profile==='ffa'?0x4a12:0x49f5)+6);
  bytes[offset(0x5100)]=0xff;
  return (...commands)=>{
    bytes.set(commands,offset(0x5000));
    return bytes;
  };
}

for(const profile of ['ffa','ffl2']){
  test(profile+' follows the wrapper map, CH order, odd durations and counted branch',()=>{
    const bytes=fixture(profile)(0xe7,128,0xe3,2,0xcf,0xe2,4,0x50,0xff);
    const seq=runSequence(bytes,1,profile,10);
    assert.equal(seq.slot,2);
    assert.deepEqual(seq.events.map(e=>[e.channel,e.call,e.address&255]),[
      [2,1,0],[2,1,2],[2,1,4],[1,1,0],[3,1,0],[2,3,5],[2,3,4],[2,7,5],[2,7,8]]);
    seq.events[5].call++;
    assert.equal(compareFetches(bytes,1,{...seq,profile},10).matched,5);
  });
}

test('tempo 0 stalls all tracks and invalid streams fail within bounds',()=>{
  const make=fixture();
  assert.equal(runSequence(make(0xe7,0,0xcf,0xff),1,'ffa',400).events.length,4);
  assert.throws(()=>runSequence(make(0xe1,0,0x50),1,'ffa',5),/Instruction limit/);
  assert.throws(()=>runSequence(make(0xe1,0,0x30),1,'ffa',5),/PC outside/);
  assert.throws(()=>runSequence(make(0xfd),1,'ffa',5),/CH2 \$5000 .*\$fd/);
});

import {runApu,modelWindow,compareWrites} from './driver/apu.js';

test('pulse attack, scheduled table reads and E8 Wave RAM transfer',()=>{
  const bytes=fixture()(0xe7,128,0xe0,0,0x4c,0xe4,0,0x4d,0xd3,0x80,255);
  bytes.set([1,0xb2,1,0x90,0,0,0x4c],112+0xc00);
  bytes.set([1,1,1,255,0,0,0x4d],112+0xd00);
  bytes[112+0xa12+6+4]=16;
  bytes.set([0xe8,0,0x4e,0xe0,0x20,0x8f,255],112+0x1110);
  bytes.fill(0x15,112+0xe00,112+0xe10);
  const model=modelWindow(bytes,1,'ffa',1);
  const changed=structuredClone(model.trace);
  changed.words[changed.offsets[1]]++;
  assert.match(compareWrites(changed,model.trace,model),/Track 1 · PLAY 1 write 1 · CH2 PC /);
  const {calls,reads}=runApu(bytes,1,'ffa',6);
  assert.deepEqual(reads.map(r=>[r.call,r.kind]),[[1,'attack'],[1,'wave'],
    [3,'vibrato'],[3,'volume'],[6,'vibrato'],[6,'volume']]);
  assert.deepEqual(calls[1].filter(w=>w>>8>=32),Array.from({length:16},(_,i)=>(32+i)*256+0x15));
  assert.equal(calls[3][2],0x7b2);
  assert.equal(calls[6][2],0x790);
});

test('compare INIT, write order, duplicate count and sample boundaries',()=>{
  const bytes=fixture()(0xe7,128,0xff);
  const {trace}=modelWindow(bytes,1,'ffa',1);
  const copy=structuredClone(trace);
  assert.equal(compareWrites(trace,copy),null);
  copy.frames[1]++;
  assert.match(compareWrites(trace,copy),/PLAY 1 · sample/);
  copy.frames[1]--;
  copy.offsets[1]--;
  assert.match(compareWrites(trace,copy),/INIT write/);
  copy.offsets[1]++;
  copy.words.reverse();
  assert.match(compareWrites(trace,copy),/INIT write 1 /);
});

import {extractChannel} from './sequencer/extract.js';

test('extract CH2 tempo and label a repeat once, without decoding bytes beyond END',()=>{
  const bytes=fixture()(0xe7,128,0xe3,2,0xcf,0xe2,4,0x50,0xff,0xfd);
  const result=extractChannel(bytes,1,'ffa',2);
  assert.equal(result.size,9);
  assert.equal(result.count,5);
  assert.equal(result.blocks[0].text,'TEMPO $80\nCOUNTER $02\nL5004:\nREST 3\nREPEAT L5004\nEND');
  assert.equal(result.blocks[0].lines.get(0x5004),4);
});

test('follow forward jumps over gaps, reject branches into operands or outside the image',()=>{
  const make=fixture();
  const result=extractChannel(make(0xe1,4,0x50,0xfd,0xff),1,'ffa',2);
  assert.deepEqual(result.blocks.map(b=>b.base),[0x5000,0x5004]);
  assert.throws(()=>extractChannel(make(0xe1,1,0x50),1,'ffa',2),/overlapping/);
  assert.throws(()=>extractChannel(make(0xe1,0,0x30),1,'ffa',2),/outside/);
});

import {compilePart,copySong} from './sequencer/draft.js';
test('draft jumps relocate while shared channel entries and source stay independent',()=>{
  const bytes=fixture()(0xe7,128,0xff);
  const original=bytes.slice();
  const parts=copySong({bytes,track:1,sequence:{profile:'ffa'}});
  parts[1].text='JUMP finish\nDUTY 64\nfinish: STEREO 3\nEND';
  const programs=[null,...[1,2,3].map(ch=>compilePart(parts[ch],ch))];
  const {events}=runSequence(bytes,1,'ffa',1,null,programs);
  assert.deepEqual(events.filter(e=>e.channel===1).map(e=>e.address),[0x5100,0x5105,0x5107]);
  assert.equal(events.at(-1).instruction.name,'END');
  assert.equal(events.at(-1).channel,3);
  assert.deepEqual(bytes,original);
});
test('draft rejects invalid targets, accidental fallthrough and bad stereo',()=>{
  const compile=text=>compilePart({text,base:0x5000},1);
  assert.throws(()=>compile('JUMP $5001'),/Line 1/);
  assert.throws(()=>compile('DUTY 128'),/END or JUMP/);
  assert.throws(()=>compile('STEREO 4\nEND'),/Line 1/);
  assert.throws(()=>compile('TEMPO 120\nEND'),/CH1/);
});
test('bounded repeat exit stops at the copy boundary without reading the GBS',()=>{
  const bytes=fixture()(0xe7,128,0xff);
  const part=compilePart({base:0x5100,text:'COUNTER 1\nREPEAT $5100',bounded:true},1);
  assert.throws(()=>runSequence(bytes,1,'ffa',1,null,{1:part}),/CH1 \$5102 · Line 2 · Repeat exited the copy/);
});

test('an initially zero counter exits on repeat 256 and respects an explicit END',()=>{
  const bytes=fixture()(0xe7,128,0xff);
  const play=(suffix,plays)=>runSequence(bytes,1,'ffa',plays,null,{
    1:compilePart({base:0x5100,text:'loop: REST 3\nREPEAT loop'+suffix,bounded:true},1)
  });
  const finished=play('\nEND',1000).events.filter(e=>e.channel===1);
  assert.equal(finished.filter(e=>e.address===0x5101).length,256);
  assert.equal(finished.at(-1).address,0x5104);
  const exit=finished.at(-1).call;
  assert.doesNotThrow(()=>play('',exit-1));
  assert.throws(()=>play('',exit),/CH1 \$5101 · Line 2 · Repeat exited the copy/);
});

import {compileSong,encodeSequence,decodeSequence,maxBytes} from './sequencer/file.js';
function fileFixture(){
  const input={bytes:fixture()(0xe7,128,0xff),track:1,sequence:{profile:'ffa'},digest:'a'.repeat(64)};
  const parts=copySong(input);
  parts[1].text='; コメント\nloop: REST 12\nJUMP loop\n';
  parts[2].text='TEMPO 128\nEND';
  parts[3].text='END\n\n';
  return {input,parts,file:encodeSequence(input,parts)};
}
test('sequence file preserves three sources, labels, comments and final blank lines',()=>{
  const {input,parts,file}=fileFixture();
  assert.deepEqual(decodeSequence(input,file),parts);
  const windows=new TextDecoder().decode(file).replaceAll('\n','\r\n');
  assert.deepEqual(decodeSequence(input,new TextEncoder().encode(windows)),parts);
});
test('sequence file checks driver, original GBS and track before resolving pointers',()=>{
  const {input,file}=fileFixture();
  assert.throws(()=>decodeSequence({...input,digest:'b'.repeat(64)},file),/matching GBS/);
  assert.throws(()=>decodeSequence({...input,sequence:{profile:'ffl2'}},file),/matching GBS/);
  assert.throws(()=>decodeSequence({...input,track:2},file),/Select Track 1/);
});
test('sequence file validates every section and rejects malformed or oversized input',()=>{
  const {input,file,parts}=fileFixture();
  const change=(a,b)=>decodeSequence(input,new TextEncoder().encode(new TextDecoder().decode(file).replace(a,b)));
  assert.throws(()=>change('[CH3]','[CH2]'),/in order/);
  assert.throws(()=>change('[CH3]',''),/Missing channel/);
  assert.throws(()=>change('TEMPO 128','INVALID'),/CH2 · Line 1/);
  assert.throws(()=>decodeSequence(input,new Uint8Array(maxBytes+1)),/1 MiB/);
  assert.throws(()=>decodeSequence(input,Uint8Array.of(255)),TypeError);
  parts[3].text='DUTY 64\nEND';
  assert.throws(()=>encodeSequence(input,parts),/CH3 · Line 1/);
});

import {reference,tableView} from './sequencer/tables.js';
test('table references follow assembler syntax and distinguish CH3 direct volume',()=>{
  assert.deepEqual(reference('start: volume $4100 ; ignore',2),{kind:'volume',address:0x4100});
  assert.deepEqual(reference('Volume 32',3),{kind:'level',value:32});
  assert.deepEqual(reference('wave $4000',3),{kind:'wave',address:0x4000});
  assert.equal(reference('wave $4000',1),undefined);
  assert.equal(reference('; VIBRATO 0',1),undefined);
});
test('table patches affect only the preview APU, including attack, later writes and wave nibbles',()=>{
  const bytes=fixture()(0xe7,128,0xe0,0,0x4c,0xe4,0,0x4d,0xd3,0x80,255);
  bytes.set([1,0xb2,1,0x90,0,0,0x4c],112+0xc00);
  bytes.set([1,1,1,255,0,0,0x4d],112+0xd00);
  bytes[112+0xa12+6+4]=16;
  bytes.set([0xe8,0,0x4e,0xe0,0x20,0x8f,255],112+0x1110);
  const original=bytes.slice();
  const patches=new Map([[0x4c00,2],[0x4c01,0x32],[0x4d01,0xfd],[0x4e00,0xa5]]);
  const {reads,calls}=runApu(bytes,1,'ffa',9,{patches});
  assert(calls[1].includes(0x732)&&calls[1].includes(0x20a5));
  assert(calls[3].includes(0x732)&&!calls[6].includes(0x790)&&calls[9].includes(0x790));
  const referenceCalls=runApu(bytes,1,'ffa',9).calls;
  assert.equal((calls[3][0]-referenceCalls[3][0])&255,252);
  assert.deepEqual(bytes,original);
  const view=(kind,address)=>tableView(bytes,patches,kind==='wave'?3:2,{kind,address},reads);
  const volume=view('volume',0x4c00);
  assert.deepEqual(volume.entries.map(e=>e.value),[3,9]);
  assert.deepEqual(volume.visits.map(e=>e.index),[0,0,1]);
  assert.deepEqual(view('vibrato',0x4d00).entries.map(e=>e.value),[-3,-1]);
  assert.deepEqual(view('wave',0x4e00).entries.slice(0,2).map(e=>e.value),[10,5]);
  assert.throws(()=>view('wave',0x51ff),/outside/);
});
test('seq v2 round trips sparse shared table bytes and rejects ambiguous addresses',()=>{
  const {input,parts}=fileFixture();
  parts.patches=new Map([[0x4c01,0],[0x4100,255]]);
  const file=encodeSequence(input,parts);
  const restored=decodeSequence(input,file);
  assert.deepEqual(compileSong(restored).patches,parts.patches);
  const change=token=>decodeSequence(input,new TextEncoder().encode(new TextDecoder().decode(file).replace('4100=ff',token)));
  assert.throws(()=>change('4c01=01'),/Duplicate/);
  assert.throws(()=>change('3fff=01'),/Invalid/);
  assert.throws(()=>change('5200=00'),/Invalid/);
  assert.throws(()=>change('4100=100'),/Malformed/);
});

import {auditionNote} from './driver/apu.js';

test('audition follows executed settings at repeated PCs, including patched volume and phase',()=>{
  const bytes=fixture()(0xe7,128,0xe0,0,0x4c,0xe5,0x40,0xe6,2,0xd2,
    0x80,0xe0,0x10,0x4c,0xe5,0x80,0xe1,10,0x50);
  bytes.set([1,0xb2,1,0x90,0,0,0x4c],112+0xc00);
  bytes.set([1,0x72,0,0x10,0x4c],112+0xc10);
  bytes.set([1,0xfe,0,0x92,0x41],112+0x192);
  const {notes,calls}=runApu(bytes,1,'ffa',16);
  const [a,b]=notes;
  assert.equal(a.address,b.address);
  assert.equal(a.vibrato,0x4192);
  assert.equal(a.delay,2);
  assert.deepEqual([a.volume,a.duty,b.volume,b.duty],[0x4c00,64,0x4c10,128]);
  const step=auditionNote(bytes,'ffa',null,a,60);
  const init=step();
  assert(init.includes(0x640)&&init.includes(0x7b2)&&init.includes(0x15fd));
  assert.deepEqual(step(),[]);
  assert.deepEqual(step(),calls[3]);
  const edited=auditionNote(bytes,'ffa',new Map([[0x4c11,0xa2]]),b,60)();
  assert(edited.includes(0x680)&&edited.includes(0x7a2));
  assert.equal(bytes[112+0xc11],0x72);
});

test('wave audition reloads the selected wave and direct level before the attack',()=>{
  const bytes=fixture('ffl2')(0xe7,128,255);
  bytes.set([0xe8,0,0x4e,0xe0,0x20,0xd2,0x80,255],112+0x1100);
  bytes.set([1,2,0,0x8c,0x41],112+0x18c);
  // CH1 and CH3 start at the same fixture address by default.
  bytes[112+0x9f5+6+2]=16;
  bytes[112+0x1110]=255;
  const {notes,calls}=runApu(bytes,1,'ffl2',4);
  const step=auditionNote(bytes,'ffl2',new Map([[0x4e00,0x36]]),notes[0],60);
  const init=step();
  assert(init.includes(0x2036)&&init.includes(0xc20));
  assert.deepEqual(step(),calls[2]);
  assert.throws(()=>auditionNote(bytes,'ffl2',null,{...notes[0],wave:undefined},60),/No WAVE/);
});

import {createSequenceClock} from './driver/sequence.js';
import {referenceEntries} from './sequencer/reference_view.js';
import {readSequence,sequenceText} from './project/files.js';

test('FFA CH2 · EC and FC share a latch and keep their original encoding',()=>{
  const bytes=fixture()(0xe7,128,0xec,0x80,0xcf,0xfc,0xff,0xff);
  const clock=createSequenceClock(bytes,1,'ffa');
  clock.step();
  assert.equal(clock.controlC1C8,128);
  clock.step();
  clock.step();
  assert.equal(clock.controlC1C8,255);
  assert.deepEqual(clock.events.filter(e=>e.channel===2).map(e=>e.address-0x5000),[0,2,4,5,7]);
  const parts=copySong({bytes,track:1,sequence:{profile:'ffa'}});
  assert.match(parts[2].text,/CONTROL_EC \$80\nREST 3\nCONTROL_FC \$FF/);
  const text=sequenceText(parts);
  assert.deepEqual(compileSong(readSequence(text,'ffa'))[2].bytes,bytes.slice(112+0x1000,112+0x1008));
  assert.throws(()=>compileSong(readSequence(text,'ffl2')),/Unsupported/);
  for(const profile of ['ffa','ffl2','ffl1','ffl3'])for(const ch of [1,2,3]){
    const entries=referenceEntries(profile,ch).map(e=>e.name);
    for(const cmd of ['CONTROL_EC','CONTROL_FC'])assert.equal(entries.includes(cmd),profile==='ffa'&&ch===2);
  }
});

test('F forms preserve original bytes and share E command targets only on tested profiles and channels',()=>{
  for(const profile of ['ffa','ffl2']){
    const bytes=fixture(profile)(0xf7,128,0xf3,2,0xcf,0xf2,4,0x50,0xff);
    const parts=copySong({bytes,track:1,sequence:{profile}});
    assert.match(parts[2].text,/F_TEMPO \$80\nF_COUNTER \$02\nL5004:\nREST 3\nF_REPEAT L5004/);
    assert.deepEqual(compilePart(parts[2],2).bytes,bytes.slice(112+0x1000,112+0x1009));
    assert.deepEqual(runSequence(bytes,1,profile,10).events.filter(e=>e.channel===2).map(e=>e.call),[1,1,1,3,3,7,7]);
    const part={base:0x5000,driverProfile:profile,text:'F_VOLUME lead\nEND',resolveTable(kind,key){
      assert.equal(kind,'volume');assert.equal(key,'LEAD');return 0x5400;
    }};
    assert.deepEqual([...compilePart(part,2).bytes],[0xf0,0,84,255]);
    assert.deepEqual(reference('loop: F_VOLUME lead',2,part.resolveTable),{kind:'volume',address:0x5400});
    assert.throws(()=>compilePart({...part,text:'F_STEREO 4\nEND'},2),/STEREO/);
    assert.throws(()=>compilePart({...part,text:'F_TEMPO 128\nEND'},1),/Unsupported/);
    assert.throws(()=>compilePart({...part,driverProfile:undefined},2),/Unsupported/);
    assert.equal(referenceEntries(profile,3).find(e=>e.name==='F_WAVE').opcode,'$F8');
  }
});

import {streamApu} from './driver/apu.js';
test('II · stream finishes after one postlude, FFA finishes at END',()=>{
  for(const profile of ['ffa','ffl2']){
    const bytes=fixture(profile)(0xe7,128,0xe6,1,0xcf,255);
    const step=streamApu(bytes,1,profile);
    step();step();step();
    const end=step();
    assert.equal(end.call,3);
    assert.equal(end.done,profile==='ffa');
    const post=step();
    assert(post.done);
    assert.equal(post.words.length,profile==='ffa'?0:39);
    if(profile==='ffl2')assert.equal(post.words.at(-1),0x15ce);
    assert.deepEqual(step().words,[]);
  }
});
