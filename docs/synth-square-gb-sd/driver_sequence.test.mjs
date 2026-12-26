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

import {encodeSequence,decodeSequence,maxBytes} from './sequencer/file.js';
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
