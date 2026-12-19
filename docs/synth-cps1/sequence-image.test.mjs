// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import test from 'node:test';
import {assembleSong} from './sequencer/assembler.js';
import {revisions} from './sequencer/encoding.js';
import {inspectImage,parseAddress,programWindow} from './sequencer/image.js';
import {Cps1Score} from './sequencer/score.js';

test('hex mapping fields require a 16-bit address',()=>{
  for(const s of ['aBcd','  $ABCD ','0xabcd']) assert.equal(parseAddress(s),0xabcd);
  for(const s of ['','10000','-1','0x','12z']) assert.throws(()=>parseAddress(s));
});

for(const version of revisions) test(version+' follows mapped loop and shared entries',()=>{
  const options={version,base:0x5000,headerAddress:0x5006};
  const song=assembleSong('TRACK FM1\nriff:\nREST 1\nLOOP 0, 1, riff\nEND',{version,base:options.headerAddress});
  const bytes=new Uint8Array(song.length+12).fill(0x19);
  bytes.set(song,6);
  bytes.set(bytes.slice(7,9),9);
  const {tracks,rows,problem}=inspectImage(bytes,options);
  assert.equal(problem,'');
  assert.deepEqual(tracks.map(t=>t.entry),[0x501f,0x501f]);
  assert.equal(rows.size,3);
  assert.equal(rows.get(0x5020).target,0x501f);
  const score=Cps1Score.fromBinary(bytes,options);
  const visited=new Set();
  for(let tick=0;tick<500&&!score.ended;tick++){
    for(const op of score.stepTick().instructions){
      visited.add(op.pc);
      assert.equal(rows.get(op.pc).mnemonic,op.mnemonic);
    }
  }
  assert.ok(score.ended);
  assert.deepEqual(visited,new Set(rows.keys()));
});

function inspect(...body){
  const bytes=new Uint8Array(25+body.length);
  bytes.set([0,0x40,0x19]);
  bytes.set(body,25);
  return inspectImage(bytes,{version:'4.25',base:0x4000,headerAddress:0x4000});
}
test('GOTO follows only its destination and terminates cycles',()=>{
  assert.deepEqual([...inspect(0x16,0x40,0x1d,0x19,0x16,0x40,0x19).rows.keys()],[0x4019,0x401d]);
});
test('unsafe destinations, unknown and incomplete instructions stay inspectable',()=>{
  for(const dest of [0,0x4001,0x401c]) assert.match(inspect(0x16,dest>>8,dest&255).problem,/invalid destination/);
  assert.match(inspect(0x16,0x40,0x1a,0x17).problem,/overlapping/);
  assert.match(inspect(8).problem,/truncated/);
  const unknown=inspect(0x1b,1,0x17);
  assert.match(unknown.problem,/unknown/);
  assert.equal(unknown.rows.size,1);
  assert.deepEqual(unknown.rows.get(0x4019).bytes,[0x1b]);
});

test('1941 inspection never assumes an operand or successor beyond the dispatch table',()=>{
  const options={base:0x4000,headerAddress:0x4000,version:'2.00'};
  for(let op=0x1a;op<=0x1f;op++){
    const bytes=assembleSong('TRACK OKI1\nSKIP_BYTE $17\nDB '+op+', $20\nEND',options);
    const {rows,problem}=inspectImage(bytes,options);
    assert.match(problem,/unknown/);
    assert.deepEqual([...rows.keys()],[0x4019,0x401b]);
    assert.deepEqual(rows.get(0x401b).bytes,[op]);
  }
});

test('program window tracks the bank change inside a mapped TEMPO operand',()=>{
  const options={version:'4.25',base:0xbfe5,headerAddress:0xbfe5};
  const bytes=assembleSong('TRACK FM1\nTEMPO 256\nREST 1\nEND',options);
  const {rows,problem}=inspectImage(bytes,options);
  assert.equal(problem,'');
  const tempo=rows.get(0xbffe);
  assert.deepEqual(programWindow('4.25',tempo.pc,tempo.bytes.length),[
    {bank:0,window:0xbffe},{bank:0,window:0xbfff},{bank:1,window:0x8000}
  ]);
  assert.deepEqual(programWindow('2.00',0xbfff,3),[
    {bank:0,window:0xbfff},{bank:1,window:0x8000},{bank:0,window:0x8001}
  ]);
  assert.deepEqual(programWindow('4.25',0xc010,2),[{bank:1,window:0x8010},{bank:1,window:0x8011}]);
  assert.deepEqual(programWindow('2.00',0xc010,2),[{bank:1,window:0x8010},{bank:0,window:0x8011}]);
  assert.deepEqual(programWindow('4.25',0x5000,2),[]);
  assert.deepEqual(programWindow('3.50',0xc010,2),[]);
});

function bankImage(entry,segments){
  const bytes=new Uint8Array(0xc030-0x7f00);
  bytes.set([entry>>8,entry&255],1);
  for(const [pc,data] of segments)bytes.set(data,pc-0x7f00);
  return bytes;
}

for(const version of ['2.00','4.25']){
  const options={version,base:0x7f00,headerAddress:0x7f00};
  const early=version==='2.00';
  test(version+' reads the mapped GOTO target without rewriting the image',()=>{
    const bytes=bankImage(0xbfff,[[0xbfff,[22,192,16]],[0x8001,[32]],[0xc010,[23]],[0xc020,[23]]]);
    const {rows,problem}=inspectImage(bytes,options);
    assert.equal(problem,'');
    const target=early ? 0xc020 : 0xc010;
    assert.deepEqual([...rows.keys()],[0xbfff,target]);
    assert.equal(rows.get(0xbfff).target,target);
    const score=Cps1Score.fromBinary(bytes,options);
    assert.deepEqual(score.stepTick().instructions.map(row=>row.pc),[0xbfff,target]);
    assert.equal(bytes[0xc001-options.base],16);
  });

  for(const pc of [0xbffd,0xbffe,0xbfff]){
    const end=early && pc===0xbfff ? 0x8003 : pc+4;
    const mirror=pc===0xbfff ? [192,16,23] : [16,23];
    const back=[22,pc>>8,pc&255];
    for(const op of [14,18])test(version+' skips untaken target word at '+pc.toString(16)+' opcode '+op,()=>{
      const bytes=bankImage(pc,[[pc,[op,op===14?1:0,192,16,23]],[0x8001,mirror],[0xc010,back],[0x8011,back.slice(1)]]);
      const {rows,problem}=inspectImage(bytes,options);
      assert.equal(problem,'');
      assert.ok(rows.has(end));
      const score=Cps1Score.fromBinary(bytes,options);
      const result=score.stepTick();
      assert.equal(result.fault??null,null);
      assert.deepEqual(result.instructions.map(r=>[r.pc,r.fetchCount??r.bytes.length]),
        [...(op===14?[[pc,4],[0xc010,3]]:[]),[pc,2],[end,1]]);
    });
  }
}

test('1941 rejects a missing lower-bank operand even if the upper bytes are present',()=>{
  const options={version:'2.00',base:0xbfe6,headerAddress:0xbfe6};
  const bytes=new Uint8Array(28);
  bytes.set([0,191,255]);
  bytes.set([22,192,16],25);
  assert.match(inspectImage(bytes,options).problem,/truncated/);
  assert.match(Cps1Score.fromBinary(bytes,options).stepTick().fault.message,/truncated/);
});
