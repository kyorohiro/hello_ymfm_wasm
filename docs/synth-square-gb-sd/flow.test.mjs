// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {counterBoundary,traceFlow,compilePulseFlow} from './flow.js';

const run=(...data)=>traceFlow(Uint8Array.from(data),0x5000);
test('EB breaks before E2 with counter intact on the final iteration',()=>{
  const {reason,rows}=run(0xe3,3,0xbf,0xeb,1,10,80,0xe2,2,80,0xff);
  assert.equal(reason,'END');
  assert.deepEqual(rows.map(r=>r.pc-0x5000),[0,2,3,7,2,3,7,2,3,10]);
  assert.deepEqual(rows.filter(r=>r.op===0xeb).map(r=>r.counter),[3,2,1]);
  assert.equal(rows.at(-1).call,13);
  assert.equal(rows.at(-1).counter,1);
});
test('E3 overwrites and E2 wraps zero to 255 before branching',()=>{
  const {rows}=run(0xe3,2,0xe3,0,0xbf,0xe2,4,80,0xff);
  assert.equal(rows[3].counter,255);
  assert.equal(rows.filter(r=>r.op===0xbf).length,256);
  assert.equal(rows.at(-1).counter,0);
  assert.equal(rows.at(-1).call,1025);
});
test('E1 uses absolute little-endian addresses and limits repeated execution',()=>{
  assert.deepEqual(run(0xe1,4,80,0,0xff).rows.map(r=>r.pc),[0x5000,0x5004]);
  assert.equal(run(0xe1,0,80).reason,'Repeated state');
  assert.equal(run(0xcf,0xe1,0,80).rows.length,4);
  assert.throws(()=>run(0xe1,0,79),/outside/);
  assert.throws(()=>run(0xeb,0),/outside/);
  assert.throws(()=>run(0xe7,128),/Unsupported/);
  assert.throws(()=>traceFlow(Uint8Array.of(255,255),65535));
});

const settings={period:0x706,volume:{address:0x5100,bytes:Uint8Array.of(1,242,1,146,0,0,81)},
  vibrato:{address:0x5200,bytes:Uint8Array.of(3,128,1,127,0,0,82)}};
test('CH2 loop keeps table phase on continue, resets on attack and suspends on rest',()=>{
  const render=key=>compilePulseFlow(run(0xb0,0xe3,2,key,0xe2,3,80,0xbe,255),settings);
  const attack=render(0xb0),hold=render(0xbe),rest=render(0xbf);
  assert.deepEqual(attack[5],[[7,242],[8,6],[9,135]]);
  assert.deepEqual(attack[6],attack[3]);
  assert.deepEqual(hold[5],[]);
  assert.deepEqual(hold[6],[[7,146],[9,135]]);
  assert.deepEqual(rest[5],[[8,255],[9,7]]);
  assert.deepEqual(rest[6],[]);
  assert.deepEqual(rest[15],hold[6]);
  assert.deepEqual(rest[17],[[8,255],[9,7]]);
});
test('CH2 preview refuses unbounded, excessive, and unsupported inputs',()=>{
  assert.throws(()=>compilePulseFlow(run(0x90,0xe1,0,80),settings),/finite/);
  assert.throws(()=>compilePulseFlow(run(0xe3,0,0xb0,0xe2,2,80,255),settings),/limit/);
  assert.throws(()=>compilePulseFlow(run(0x9e,255),settings),/pulse note/);
  assert.throws(()=>run(0xd7,0x91,255),/pitch range/);
});

test('absolute octave and persistent octave shifts include C and D aliases',()=>{
  const flow=run(0xd0,0x90,0x9c,0x9d,0xd8,0x90,0x91,0xdb,0x90,0xdf,0x90,0xd7,0x90,255);
  assert.deepEqual(flow.rows.filter(r=>r.period!==null).map(r=>r.period),
    [44,1046,1102,1046,1102,1985,1046,2032]);
  assert.throws(()=>run(0xd0,0xdc,0x90,255),/octave shift/);
  assert.throws(()=>run(0xd6,0x9d,255),/pitch range/);
});
test('loop executes relative shifts each time and writes the new base pitch',()=>{
  const flow=run(0xd0,0xe3,3,0xd8,0x90,0xe2,3,80,255);
  const calls=compilePulseFlow(flow,settings);
  assert.deepEqual([1,9,17].map(i=>calls[i].slice(1,3)),
    [[[8,22],[9,132]],[[8,11],[9,134]],[[8,6],[9,135]]]);
});

test('paired pulses dispatch notes before staggered table writes and both end on CH2',()=>{
  const calls=compilePulseFlow(run(0x90,0xff),settings,run(0xd2,0x90,0xff));
  assert.deepEqual(calls[1],[[7,242],[8,6],[9,135],[2,242],[3,11],[4,134],
    [3,139],[4,5],[2,242],[4,134]]);
  assert.deepEqual(calls[3],[[8,134],[9,6],[7,242],[9,135]]);
  assert.deepEqual(calls[4],[[2,146],[4,134]]);
  assert.deepEqual(calls[9],[[8,255],[9,7],[8,255],[9,7]]);
  assert(!calls.flat().some(([r])=>r===0));
});
test('CH1 end precedes a same-call CH2 update',()=>{
  const calls=compilePulseFlow(run(0x80,255),settings,run(0x90,255));
  assert.deepEqual(calls[9],[[8,255],[9,7],[7,242],[9,135]]);
  assert.equal(calls.length,14);
});
test('E5 writes all bits on the addressed pulse before the next note or hold',()=>{
  const calls=compilePulseFlow(run(0x90,0xe5,0x41,0x90,255),settings,run(0x90,0xe5,0xfe,0x9e,255));
  assert.deepEqual(calls[9].slice(0,5),[[6,65],[7,242],[8,6],[9,135],[1,254]]);
  assert.throws(()=>run(0xe5),/outside/);
});

const bank=Uint8Array.from({length:32},(_,i)=>i);
const withWave=(...data)=>compilePulseFlow(run(0x90,255),{...settings,wave:{address:0x5500,bytes:bank}},
  null,traceFlow(Uint8Array.from(data),0x5400,3));
test('E8 gates the DAC around 16 bytes and triggers once, CH3 notes only change level and pitch',()=>{
  const calls=withWave(232,16,85,224,64,144,145,159,255);
  assert.deepEqual(calls[1].slice(3),[[10,0],...Array.from({length:16},(_,i)=>[32+i,16+i]),
    [10,128],[12,0],[14,135],[12,64],[12,64],[13,6],[14,7]]);
  assert.deepEqual(calls[2],[[13,134],[14,6]]);
  assert.deepEqual(calls[9],[[8,255],[9,7],[12,64],[13,20],[14,7]]);
  assert.deepEqual(calls[17],[[12,0]]);
  assert.deepEqual(calls[25],[[13,255],[14,7]]);
});
test('wave playback requires an in-bank E8 and explicit E0',()=>{
  assert.throws(()=>withWave(232,17,85,224,32,144,255),/wave bank/);
  assert.throws(()=>withWave(232,0,85,144,255),/E0/);
  assert.throws(()=>withWave(224,32,144,255),/E8/);
  assert.throws(()=>run(232,0,85,144,255),/Unsupported/);
});

test('E6 keeps other outputs and orders repeated writes by PLAY and track',()=>{
  const two=run(230,1,144,230,2,230,2,158,255);
  const one=run(230,2,144,230,0,158,255);
  const three=traceFlow(Uint8Array.of(230,0,159,230,1,159,255),0x5400,3);
  const calls=compilePulseFlow(two,settings,one,three);
  const routes=i=>calls[i].filter(([r])=>r===21).map(([,v])=>v);
  assert.deepEqual(routes(1),[0xdf,0xde,0x9a]);
  assert.deepEqual(routes(9),[0xb8,0xb8,0xa8,0xac]);
  assert.deepEqual(calls[9].slice(-2),[[7,242],[9,135]]);
  assert.throws(()=>run(230,4,255),/Unverified E6/);
  assert.throws(()=>run(230),/outside/);
});

test('E4 keeps the current delay on hold, starts fresh on attack and preserves volume phase',()=>{
  const bank={...settings,vibrato:{address:0x5200,bytes:Uint8Array.of(5,1,1,2,0,0,82,1,10,2,20,0,7,82)}};
  const render=action=>compilePulseFlow(run(144,228,7,82,action,0x8e,144,255),bank);
  const hold=render(158),note=render(144),rest=render(159);
  assert.deepEqual(hold[9],[[7,242],[9,135]]);
  assert.deepEqual(hold[18],[[8,16],[9,7],[7,146],[9,135]]);
  assert.deepEqual(note[9].slice(3,5),[[8,16],[9,7]]);
  assert.deepEqual(rest[27].slice(0,2),[[8,16],[9,7]]);
  assert.throws(()=>compilePulseFlow(run(228,0,83,144,255),bank),/outside the vibrato bank/);
  assert.throws(()=>run(228,7),/outside/);
});

test('E4 selection is local to each channel',()=>{
  const bank={...settings,vibrato:{address:0x5200,bytes:Uint8Array.of(255,1,255,2,255,3)},
    wave:{address:0x5500,bytes:new Uint8Array(16)}};
  const calls=compilePulseFlow(run(144,255),bank,run(228,2,82,144,255),
    traceFlow(Uint8Array.of(232,0,85,224,64,228,4,82,144,255),0x5400,3));
  assert.deepEqual(calls[1].slice(-4,-2),[[3,8],[4,7]]);
  assert.deepEqual(calls[2],[[13,9],[14,7]]);
  assert.deepEqual(calls[3].slice(0,2),[[8,7],[9,7]]);
});

test('E0 redirects a held CH2 after its countdown but CH1 keeps the old volume loop until attack',()=>{
  const bank={volume:{address:0x5100,bytes:Uint8Array.of(5,240,1,160,0,0,81,1,80,2,64,0,7,81)},
    vibrato:{address:0x5200,bytes:Uint8Array.of(255,0)}};
  const track=run(144,224,7,81,158,158,144,255);
  const calls=compilePulseFlow(track,bank,track);
  assert.deepEqual(calls[9],[]);
  assert.deepEqual(calls[16],[[2,160],[4,135]]);
  assert.deepEqual(calls[18],[[7,80],[9,135]]);
  assert.deepEqual(calls[19],[[2,240],[4,135]]);
  assert.deepEqual(calls[25].slice(0,6),[[7,80],[8,6],[9,135],[2,80],[3,6],[4,135]]);
});
test('Pulse E0 uses a bounded little-endian pointer, Wave E0 uses a byte',()=>{
  assert.throws(()=>run(224,7),/outside/);
  assert.throws(()=>compilePulseFlow(run(144,224,0,82,158,255),settings),/volume bank/);
  assert.equal(traceFlow(Uint8Array.of(224,64,255),0x5400,3).rows[0].volume,64);
});

test('EA/E9 nest around E3/E2 without a false cycle',()=>{
  const {rows,reason}=run(0xea,2,0xe3,3,0x90,0xe2,4,80,0xe9,2,80,255);
  assert.equal(reason,'END');
  assert.deepEqual(rows.filter(r=>r.op===0x90).map(r=>[r.second,r.counter]),
    [[2,3],[2,2],[2,1],[1,3],[1,2],[1,1]]);
  assert.equal(rows.at(-1).call,49);
});
test('E9 wraps independently and EB compares only the first counter',()=>{
  const {rows,reason}=run(0xea,0,0xbf,0xe9,2,80,0xea,1,0xeb,0,13,80,0x90,255);
  assert.equal(reason,'END');
  assert.equal(rows[2].second,255);
  assert.equal(rows.filter(r=>r.op===0xbf).length,256);
  assert.equal(rows.at(-1).second,1);
  assert.equal(rows.at(-2).op,0xeb);
});
test('implicit E9 counter requires a known GBS layout',()=>{
  const bytes=Uint8Array.of(191,233,0,80,255);
  assert.throws(()=>traceFlow(bytes,0x5000),/profile/);
  for(const [profile,count] of [['ffa',256],['ffl2',10]]){
    const {rows}=traceFlow(bytes,0x5000,2,profile);
    assert.equal(rows.filter(r=>r.op===191).length,count);
  }
});

test('only the last FF starts the FFL II reset, with no changes to FF rows',()=>{
  const short=run(227,3,234,6,159,255),long=run(227,4,234,7,143,255);
  assert.deepEqual(counterBoundary([short,long],'ffl2'),{end:13,resetPlay:14,initial:[0,10]});
  assert.deepEqual(counterBoundary([long,short],'ffa'),{end:13,resetPlay:null,initial:[0,0]});
  assert.equal(short.rows.at(-1).second,6);
  assert.equal(long.rows.at(-1).counter,4);
  assert.equal(counterBoundary([short],'unknown'),null);
  assert.equal(counterBoundary([short,run(225,0,80)],'ffl2'),null);
});
