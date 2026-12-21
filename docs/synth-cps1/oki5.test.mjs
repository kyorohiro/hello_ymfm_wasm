// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {assembleSong} from './sequencer/assembler.js';
import {createSequenceApi} from './sequencer/code-api.js';
import {exportTrace} from './sequencer/export.js';
import {OkiPoll5,createOkiAuditionRom} from './sequencer/oki-audition.js';
import {scoreWrites} from '../../scripts/compare_cps1_sequence.mjs';

const source='TRACK OKI1\nTEMPO 256\nVOL 8\nNOTE 12, 1\nNOTE 12, 1\nEND\nTRACK OKI2\nVOL 7\nNOTE 12, 1\nEND';
const expected=[[88,139],[88,16],[176,139],[176,33],[2205,8],[2293,139],[2293,16]];

test('5.x scans one slot per command, including missing acknowledgement and an overwritten request',()=>{
  const poll=new OkiPoll5();
  poll.request(2,[129,64]);
  poll.request(0,[130,16]);
  poll.request(0,[131,17]);
  const send=busy=>poll.scan(busy)?.commands;
  assert.deepEqual(send(0),[131,17]);
  assert.deepEqual(send(0),[8]);
  assert.deepEqual(send(1),[8]);
  assert.deepEqual(send(0),[131,17]);
  assert.deepEqual(send(1),[129,64]);
  assert.equal(send(5),undefined);
  assert.equal(send(0),undefined);
  assert.ok(poll.slots.every(slot=>!slot));
});

for(const version of ['5.00','5.02']){
  const options={version,okiMode:'driver',base:0x4000};
  test(version+' export and CLI replay agree on staggered starts and busy retrigger',async()=>{
    const rom=createOkiAuditionRom();
    const {trace}=await exportTrace(assembleSong(source,options),options,rom,4,7,4);
    assert.deepEqual(trace.writes.map(w=>[w.sample,w.value]),expected);
    assert.deepEqual(scoreWrites(source,{...options,ticks:4}).writes,trace.writes);
  });

  test(version+' Code queues the selected slot, keeps incoming tie over REST and uses master on next NOTE',async()=>{
    const batches=[];
    const {sequence}=createSequenceApi({prepare(){},stop(){},write:(...args)=>batches.push([args[1],args[10]])});
    const song=sequence.create('TRACK OKI4\nVOL 8\nTOGGLE_TIE\nNOTE 1, 1\nREST 1\nTOGGLE_TIE\nNOTE 12, 1\nMASTER_VOL 64\nNOTE 12, 1\nEND',options);
    for(let n=0;n<10;n++)await song.step();
    assert.deepEqual(batches,[[[128,128],[3]],[[139,132],[3]]]);
    assert.deepEqual(song.getTrace().map(e=>e.mnemonic),['NOTE','NOTE skipped · tie','NOTE']);
    song.stop();
  });
}

test('5.x worklet polls the actual chip, preserves pause and cancels on epoch change',async t=>{
  let Processor;
  Object.assign(globalThis,{sampleRate:44100,currentFrame:0,
    AudioWorkletProcessor:class {constructor(){this.port={postMessage(){}};}},
    registerProcessor(name,ctor){if(name==='cps1-oki')Processor=ctor;}
  });
  t.after(()=>{for(const key of ['sampleRate','currentFrame','AudioWorkletProcessor','registerProcessor'])delete globalThis[key];});
  await import('./oki-worklet.js');
  const audio=new Processor(),writes=[];
  const send=data=>audio.port.onmessage({data});
  const render=n=>audio.process([],[[new Float32Array(n),new Float32Array(n)]]);
  const command=audio.chip.command.bind(audio.chip);
  audio.chip.command=value=>{writes.push([audio.renderedFrames,value]);return command(value);};
  send({epoch:1,rom:createOkiAuditionRom()});
  send({requests5:[0,1],commands:[139,16,139,33]});
  render(50);
  send({auditionPaused:true});
  render(256);
  assert.equal(writes.length,0);
  send({auditionPaused:false});
  render(2067);
  send({requests5:[0],commands:[139,16]});
  render(256);
  assert.deepEqual(writes,expected);
  send({requests5:[3],commands:[139,128]});
  send({epoch:2,commands:[0x78]});
  render(256);
  assert.deepEqual(writes,[...expected,[2373,0x78]]);
});

for(let i=0;i<4;i++)test('5.x OKI'+(i+1)+' direct effects retain priority until track update',()=>{
  const p=new OkiPoll5(),busy=1<<i,voice=busy<<4;
  const effect=(id,priority,flags=128)=>p.requestEffect([flags,id,voice|2,priority]);
  const music=()=>p.request(i,[139,voice]);
  const scan=bits=>p.scan(bits)?.commands;
  music();
  assert.deepEqual(scan(0),[139,voice]);
  assert.equal(effect(1,128),true);
  assert.deepEqual(scan(busy),[busy<<3]);
  p.updateTracks();
  assert.equal(music(),false);
  assert.deepEqual(scan(0),[129,voice|2]);
  assert.equal(effect(2,127),false);
  assert.equal(scan(busy),undefined);
  assert.equal(effect(3,128),true);
  assert.deepEqual(scan(busy),[busy<<3]);
  assert.deepEqual(scan(0),[131,voice|2]);
  assert.equal(effect(4,255),true);
  assert.deepEqual(scan(busy),[busy<<3]);
  assert.deepEqual(scan(0),[132,voice|2]);
  scan(busy);
  scan(0);
  assert.equal(effect(5,0),false);
  p.updateTracks();
  assert.equal(music(),true);
  assert.deepEqual(scan(0),[139,voice]);
  assert.equal(effect(6,0,129),true);
  assert.deepEqual(scan(busy),[busy<<3]);
  assert.deepEqual(scan(0),[134,voice|2]);
  scan(busy);
  scan(0);
  p.updateTracks();
  assert.equal(music(),false);
  assert.deepEqual(scan(0),[134,voice|2]);
  assert.equal(effect(7,1),true);
  assert.deepEqual(scan(busy),[busy<<3]);
  assert.deepEqual(scan(0),[135,voice|2]);
  scan(busy);
  scan(0);
  p.updateTracks();
  assert.equal(music(),true);
});

test('5.x effect leaves other slots available and rejects ambiguous records',()=>{
  const poll=new OkiPoll5();
  for(const bad of [[],[0,1,16,1],[128,1,48,1],[128,1,16,256]])
    assert.throws(()=>poll.requestEffect(bad),RangeError);
  poll.requestEffect(Uint8Array.of(128,1,32,0));
  assert.equal(poll.request(0,[139,16]),true);
  assert.equal(poll.request(1,[139,32]),false);
  assert.deepEqual(poll.scan(0).commands,[139,16]);
  assert.deepEqual(poll.scan(1).commands,[129,32]);
});
