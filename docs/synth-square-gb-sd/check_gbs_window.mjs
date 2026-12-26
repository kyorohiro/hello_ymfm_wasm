// SPDX-License-Identifier: BSD-3-Clause
import {auditionNote,modelWindow,compareWrites} from './driver/apu.js';
import {encodeSequence,decodeSequence,compileSong} from './sequencer/file.js';
import {importTracks} from './project/import.js';
import {saveProject,openProject,runProject,sequencePath,auditionProjectNote} from './project/files.js';
import {copySong} from './sequencer/draft.js';
import {extractChannel} from './sequencer/extract.js';
import {compareFetches} from './driver/sequence.js';
// Local comparison only. Never export the sequence, writes or audio.
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {captureGbs,createGbsDriver,readGbsHeader} from '../vgm_analyzer/gbs/driver.js';
import {Ym2612VGM} from '../js/ym2612vgm.js';
import {captureWindow} from './analyzer/gbs_playback.js';
import {observeSequence,describeInstruction} from './analyzer/gbs_sequence.js';

// Look for each predicted table byte in bus order within its PLAY. Other
// CPU reads (instructions, operands, jump pointers) are not classified here.
function checkReads(bytes,track,{reads,trace}){
  const bus=[];
  const next=createGbsDriver(bytes,track,{onRomRead:a=>bus.push(a)});
  let index=0;
  for(let call=0;call<trace.frames.length-1;call++){
    bus.length=0;
    next();
    let pos=0;
    while(reads[index]?.call===call){
      const {kind,address,ch}=reads[index++];
      for(let j=kind==='attack'?1:0;j<(kind==='wave'?16:2);j++){
        const hit=bus.indexOf(address+j,pos);
        assert(hit>=0,'Missing '+kind+' read on track '+track+' PLAY '+call+' CH'+ch);
        pos=hit+1;
      }
    }
  }
  assert.equal(index,reads.length);
  return index;
}

// FFA track 7 only. Run the original CPU without rendering hours of audio.
// Controls reuse the verified original's fetch sites, changing only E2 to
// E1 (same target) in private copies to isolate each fall-through.
function checkRepeatExits(bytes,digest){
  const {load}=readGbsHeader(bytes);
  const at=pc=>112+pc-load;
  const exits=[0x4d83,0x4d0d,0x4dad];
  const last=442690;
  for(const [i,exit] of exits.entries()){
    assert.deepEqual(extractChannel(bytes,7,'ffa',i+1).boundaries,[exit]);
    assert.equal(bytes[at(exit-3)],0xe2);
  }
  function probe(jumps){
    const data=bytes.slice();
    for(const ch of jumps)data[at(exits[ch-1]-3)]=0xe1;
    const driver=observeSequence(data,7,digest);
    for(let call=0;call<last;call++)driver.next(); // includes INIT
    if(jumps.length===3)driver.next();
    else assert.throws(driver.next,/instruction budget/);
    const {events,slot}=driver.sequence();
    assert.equal(slot,3);
    assert(events.length<50000);
    return exits.map((exit,i)=>{
      const track=events.filter(e=>e.channel===i+1);
      const target=data[at(exit-2)]|data[at(exit-1)]<<8;
      const branches=track.filter(e=>e.address===exit-3);
      const count=i===2&&!jumps.length?255:256;
      assert.equal(branches.length,count);
      assert.equal(branches[0].call,2159);
      assert.equal(branches.at(-1).call,count===256?last:440962);
      let n=0;
      for(const [index,event] of track.entries()){
        if(event.address!==exit-3)continue;
        if(n)assert([1727,1728].includes(event.call-branches[n-1].call));
        const next=track[index+1];
        assert.equal(next.address,n===255&&!jumps.includes(i+1)?exit:target);
        n++;
      }
      return track.filter(e=>e.call===last).map(e=>e.address);
    });
  }
  const original=probe([]);
  assert.deepEqual(original[0].slice(-2),[0x4d83,0x4d86]);
  assert(original[1].includes(0x4d0d));
  assert(!original[2].includes(0x4dad));
  assert.equal(probe([1])[2].at(-1),0x4dad);
  probe([1,2,3]);
  console.log('FFA track 7 · repeat exits and two controls checked through PLAY '+last);
}

for(const path of process.argv.slice(2)){
  const bytes=new Uint8Array(await readFile(path));
  const {count}=readGbsHeader(bytes);
  const digest=createHash('sha256').update(bytes).digest('hex');
  const slots=new Set(),auditions=new Set();
  let attacks=0,limited=0;
  let project;
  let size=0,lines=0,edges=0;
  let lookups=0,apu=0,total=0,commands=0;
  for(let track=1;track<=count;track++){
    const {trace:{frames,offsets,words}}=captureWindow(createGbsDriver(bytes,track),5);
    const parser=new Ym2612VGM(captureGbs(bytes,track,5).buffer,{logger:null});
    let sample=0,index=0,call=0;
    for(;;){
      const event=parser.step();
      if(event.type==='end')break;
      if(event.type==='wait'){sample+=event.samples;continue;}
      while(call+1<offsets.length&&offsets[call+1]<=index)call++;
      assert.equal(frames[call],sample);
      assert.equal(words[index++],event.register<<8|event.value);
    }
    assert.equal(sample,frames.at(-1));
    assert.equal(index,words.length);
    total+=index;
    const driver=observeSequence(bytes,track,digest);
    const window=captureWindow(driver.next,30);
    const seq=driver.sequence();
    assert(seq,'Expected a calibrated revision and matching table entry');
    if(seq.profile==='ffa'&&track===7)checkRepeatExits(bytes,digest);
    const check=compareFetches(bytes,track,seq,window.trace.frames.length-2);
    assert.equal(check.error,null,'Track '+track+' after '+check.matched+' commands · '+check.error);
    const model=modelWindow(bytes,track,seq.profile,30);
    project??=openProject(saveProject(importTracks(bytes,seq.profile,digest)));
    const standalone=runProject(project,sequencePath(track),30);
    assert.equal(compareWrites(window.trace,standalone.trace,standalone),null);
    assert.deepEqual(standalone.reads,model.reads);
    assert.deepEqual(standalone.events.map(({call,channel,address})=>({call,channel,address})),model.events);
    const mismatch=compareWrites(window.trace,model.trace,model);
    assert.equal(mismatch,null,'Track '+track+' · '+mismatch);
    lookups+=checkReads(bytes,track,model);
    apu+=model.trace.words.length;
    const decoded=new Map();
    for(const ch of [1,2,3]){
      const source=extractChannel(bytes,track,seq.profile,ch);
      size+=source.size;
      lines+=source.count;
      edges+=source.boundaries.length;
      decoded.set(ch,new Set(source.blocks.flatMap(block=>[...block.lines.keys()])));
    }
    const input={bytes,track,sequence:seq,digest};
    const parts=copySong(input);
    const restored=decodeSequence(input,encodeSequence(input,parts));
    assert.deepEqual(restored,parts);
    const programs=compileSong(restored);
    const copy=modelWindow(bytes,track,seq.profile,30,programs);
    assert.equal(compareWrites(window.trace,copy.trace,copy),null);
    assert.deepEqual(copy.events.map(({call,channel,address})=>({call,channel,address})),model.events);
    assert.deepEqual(copy.notes,model.notes);
    assert.deepEqual(standalone.notes,model.notes);
    for(const note of standalone.notes){
      attacks++;
      const {ch,call,delay,wave,volume,vibrato,pan,duty}=note;
      const key=[ch,call%3,delay,wave,volume,vibrato,pan,duty].join();
      if(auditions.has(key))continue;
      auditions.add(key);
      const step=auditionNote(bytes,seq.profile,null,note,60);
      const {ticks,limit}=auditionProjectNote(standalone.programs,seq.profile,note,60);
      assert(ticks.length>0&&ticks.length<=180);
      assert.equal(Boolean(limit),ticks.length<180);
      if(limit)limited++;
      for(let i=0;i<180;i++){
        const writes=step();
        if(i<ticks.length)assert.deepEqual(ticks[i],writes);
        for(const word of writes)assert(Number.isInteger(word)&&word>=0&&word<=0x2fff);
      }
    }
    slots.add(seq.slot);
    const channels=new Set();
    for(const e of seq.events){
      if(e.call>=window.trace.frames.length-1)continue;
      assert(decoded.get(e.channel).has(e.address),'Missing executed PC on track '+track);
      channels.add(e.channel);
      const op=describeInstruction(bytes,readGbsHeader(bytes).load,seq.profile,e);
      assert(op&&op.name!=='UNKNOWN');
      commands++;
    }
    assert.equal(channels.size,3);
  }
  assert.equal(slots.size,count);
  console.log(project.list().length,"project files replayed without GBS");
  console.log(limited,"project previews limited by imported table range");
  console.log(attacks,"attacks",auditions.size,"distinct audition settings");
  console.log(size,"source bytes",lines,"static instructions",edges,"bounded exits");
  console.log(digest,lookups,"lookups",commands,'command positions matched',count,'tracks',total,'5s VGM writes',apu,'30s independent writes');
}
