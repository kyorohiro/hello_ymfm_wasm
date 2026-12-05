// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {compileSong} from '../pcm-song.mjs';
import {wave} from './stimulus.mjs';

let Processor;
globalThis.AudioWorkletProcessor=class {port={postMessage(){}}};
globalThis.registerProcessor=(_,processor)=>{Processor=processor;};
await import('../worklet.mjs');

const [klonoa,guilty]=process.argv.slice(2);
if (!guilty) throw Error('Pass Klonoa and Guilty Gear GSF ZIP paths');
const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
function rows(archive,track,mode) {
  const csv=execFileSync(process.execPath,[capture,archive,track,'24','1',mode],
    {encoding:'utf8',maxBuffer:8*1024*1024,stdio:['ignore','pipe','pipe']});
  return csv.trim().split('\n').map(line=>line.split(','));
}

const note=(tick,duration,note,velocity)=>({tick,duration,note,velocity,priority:0});
const sounds=new Map([
  [0,{samples:Int8Array.from([...wave,0]),playbackRate:'fixed',loop:true,loopStart:0,
    rootKey:60,rate:13379,adsr:{attack:255,decay:255,sustain:255,release:128}}],
  [1,{type:'square2',duty:2,adsr:{attack:0,decay:0,sustain:8,release:0}}]
]);
const song={version:1,ppq:60,bpm:60,endTick:28,tracks:[
  {channel:0,program:0,changes:[{tick:0,control:'pan',value:40}],notes:[note(0,6,48,100),note(4,8,55,80)]},
  {channel:1,program:1,changes:[{tick:0,control:'pan',value:127}],notes:[note(0,4,72,127),note(8,7,67,127),note(16,4,72,127)]}
]};

for (const [archive,track,length,lead] of [
  [klonoa,'01b Title.minigsf',224,480],[guilty,'01 Soul Dealer.minigsf',96,224]
]) {
  const fifo=rows(archive,track,'song-duet');
  const slots=fifo.filter(r=>r[1]==='S');
  const origin=Number(slots.find(r=>+r[3]===0 && +r[4]!==0)[0]);
  assert.ok(Number.isSafeInteger(origin));
  // PCM slots and PSG writes share this origin. Canonicalize negative zero at onset.
  const frame=clock=>0+Math.round((clock-origin)/280896);
  const writes=rows(archive,track,'song-duet-square')
    .filter(r=>r[1]==='Q' && +r[2]>=8 && frame(r[0])>=0)
    .map(([clock,,reg,value])=>[frame(clock),Number(reg),Number(value)]);
  const reference=['A','B'].map(side=>Int8Array.from(fifo.filter(r=>r[1]==='W' && r[2]===side),r=>Number(r[3])));
  assert.equal(reference[0].length,reference[1].length);
  const [a,b]=reference.map(side=>new Int8Array(side.length));
  const {events,endFrame}=compileSong(song,length);
  const processor=new Processor(),chip=processor.chip;
  chip.setFrameLength(length);
  chip.reverbDepth=0;
  processor.startSequence({owner:1,sequence:1,endFrame,sounds,
    events:events.map(e=>({...e,id:e.noteId+1,key:e.note,sound:e.program}))});
  const refSlots=Array(chip.slots.length).fill(null),expectedWrites=[];
  let previous,slotRow=0;
  for (let start=lead,f=0;start<a.length;start+=length,f++) {
    chip.render(a.subarray(start,start+length),b.subarray(start,start+length));
    while (slotRow<slots.length && frame(slots[slotRow][0])===f) {
      const [,,,slot,status,key,,level]=slots[slotRow++];
      refSlots[slot]=+status ? [+key,Boolean(+status&64),+level] : null;
    }
    assert.deepEqual(chip.slots.map(v=>v && [v.key,v.releasing,v.channel.envelope.level]),refSlots,track+' PCM slots at update '+f);
    const voice=chip.psgVoices[1];
    if (voice && voice.id!==previous?.id) {
      const period=Math.round(2048-131072/voice.hz);
      expectedWrites.push([f,8,voice.duty<<6],[f,12,period&255],[f,13,period>>8],
        [f,9,voice.register],[f,13,128|(period>>8)]);
    } else if (previous && !voice) expectedWrites.push([f,9,8],[f,13,128]);
    previous=voice;
  }
  assert.equal(slotRow,slots.length);
  assert.equal(chip.attackOrder,5);
  assert.ok(chip.slots.every(v=>v===null) && !chip.psgVoices.some(Boolean));
  assert.equal(processor.sequence,null);
  assert.deepEqual(writes,expectedWrites,track+' Square 2 writes');
  assert.equal(writes.length,21);
  for (const [i,out] of [a,b].entries()) {
    assert.ok(out.some(Boolean));
    assert.equal(out.findIndex((v,j)=>v!==reference[i][j]),-1,track+' FIFO '+(i?'B':'A')+' first differing byte');
    assert.ok(out.subarray(-length).every(v=>v===0));
  }
  console.log(track,a.length+' bytes/FIFO, '+slots.length+' slot transitions, '+writes.length+' Square 2 writes matched.');
}
