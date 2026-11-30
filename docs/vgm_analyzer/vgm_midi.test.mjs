import {nesPulseSweepFixture} from '../../test/helpers/nes_pulse_sweep_fixture.mjs';
import {nesTriangleGateFixture} from '../../test/helpers/nes_triangle_gate_fixture.mjs';
import {nesPulseLengthFixture} from '../../test/helpers/nes_pulse_length_fixture.mjs';
import {dmgSweepFixture} from '../../test/helpers/dmg_sweep_fixture.mjs';
import {dmgLengthFixture} from '../../test/helpers/dmg_length_fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { exportAnalysisMidi, exportNoteAnalysisMidi } from './vgm_midi.js';
function vgm(commands, clock=7670454) {
  const b=new Uint8Array(256+commands.length);b.set([86,103,109,32]);
  const v=new DataView(b.buffer);v.setUint32(8,0x171,true);v.setUint32(0x2c,clock,true);v.setUint32(0x34,0xcc,true);
  b.set(commands,256);return b;
}
const on=[0x52,0xa4,0x22,0x52,0xa0,0x1d,0x52,0x28,0xf0];
const wait=n=>[0x61,n&255,n>>>8];
// Parse emitted SMF bytes independently of the writer helpers.
function decode(bytes) {
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const ascii=(p,n)=>String.fromCharCode(...bytes.slice(p,p+n));
  assert.equal(ascii(0,4),'MThd');assert.equal(view.getUint32(4),6);assert.equal(view.getUint16(8),1);
  const count=view.getUint16(10),ppqn=view.getUint16(12);let pos=14;
  const tracks=[];
  function variable() { let value=0;for(let i=0;i<4;i++){const b=bytes[pos++];value=value*128+(b&127);if(!(b&128))return value;}assert.fail('invalid VLQ'); }
  for(let i=0;i<count;i++) {
    assert.equal(ascii(pos,4),'MTrk');const end=pos+8+view.getUint32(pos+4);pos+=8;
    const events=[];let tick=0;
    while(pos<end) {
      tick+=variable();const status=bytes[pos++];
      if(status===255) { const type=bytes[pos++],length=variable(),data=bytes.slice(pos,pos+length);pos+=length;events.push({tick,status,type,data}); }
      else {assert.ok([0x80,0x90,0xb0,0xc0,0xe0].includes(status&0xf0));const data=bytes.slice(pos,pos+((status&0xf0)===0xc0?1:2));pos+=data.length;assert.ok([...data].every(n=>n<128));events.push({tick,status,data});}
    }
    assert.equal(pos,end);assert.equal(events.at(-1).type,47);assert.equal(events.at(-1).data.length,0);tracks.push(events);
  }
  assert.equal(pos,bytes.length);return {ppqn,tracks};
}
const notes=track=>track.filter(e=>(e.status&0xf0)===0x90||(e.status&0xf0)===0x80);
test('SMF format 1, conductor tempo, six channel tracks, note-off before retrigger, trailing silence',()=>{
  const source=vgm([...on,...wait(22050),0x52,0x28,0xf0,...wait(22050),0x52,0x28,0,...wait(22050),0x66]);
  const result=exportAnalysisMidi(source,{fileName:'曲.vgm'});const d=decode(result.bytes);
  assert.equal(d.ppqn,960);assert.equal(d.tracks.length,7);assert.equal(result.noteCount,2);
  assert.deepEqual([...d.tracks[0].find(e=>e.type===0x51).data],[7,161,32]);
  assert.deepEqual(notes(d.tracks[1]).map(e=>[e.tick,e.status,...e.data]),[[0,144,57,100],[960,128,57,0],[960,144,57,100],[1920,128,57,0]]);
  for(const t of d.tracks)assert.equal(t.at(-1).tick,2880);
  assert.equal(new TextDecoder().decode(d.tracks[0][0].data),'曲.vgm');
});
test('manual tempo changes beat positions while real time and off-grid timing are preserved',()=>{
  for(const bpm of [60,120,137.3]) {
    const result=exportAnalysisMidi(vgm([...wait(1000),...on,...wait(12345),0x52,0x28,0,0x66]),{bpm});
    const d=decode(result.bytes),n=notes(d.tracks[1]);
    for(const [i,samples] of [[0,1000],[1,13345]]) assert.ok(Math.abs(n[i].tick*result.tempo/(960*1e6)-samples/44100)<=result.tempo/(960*1e6)/2);
    assert.notEqual(n[0].tick%120,0);
  }
});
test('held pitches use bend without retriggering and other channels remain independent',()=>{
  const source=vgm([...on,...wait(1000),0x52,0xa0,0x1d,...wait(1000),0x52,0xa4,0x2a,0x52,0xa0,0x1d,
    0x53,0xa4,0x22,0x53,0xa0,0x1d,0x52,0x28,0xf4,...wait(1000),0x66]);
  const result=exportAnalysisMidi(source);const d=decode(result.bytes);
  assert.equal(result.noteCount,2);assert.deepEqual(notes(d.tracks[1]).filter(e=>e.status===144).map(e=>e.data[0]),[57]);
  assert.ok(d.tracks[1].some(e=>e.status===0xe0 && e.tick>0 && e.tick<130));
  assert.equal(notes(d.tracks[4])[0].status,0x93);
});
test('unknown notes omitted, loop not expanded, and warnings retained in MIDI',()=>{
  const source=vgm([...on,...wait(22050),0x52,0x28,0x10,...wait(22050),0x52,0x28,0,0x50,0x90,0x66]);
  new DataView(source.buffer).setUint32(0x1c,256-0x1c,true);
  const r=exportAnalysisMidi(source);assert.equal(r.noteCount,1);assert.equal(r.skippedNotes,1);
  const text=decode(r.bytes).tracks[0].filter(e=>e.type===1).map(e=>new TextDecoder().decode(e.data)).join('\n');
  assert.match(text,/loop is not expanded/);assert.match(text,/PSG writes omitted/);
});
test('reject unsupported sources, empty extraction and invalid tempo',()=>{
  assert.throws(()=>exportAnalysisMidi(vgm([0x66],0)),/YM2612/);
  assert.throws(()=>exportAnalysisMidi(vgm([0x66])),/No convertible/);
  for(const bpm of [0,1,-1,NaN,Infinity,1e9])assert.throws(()=>exportAnalysisMidi(vgm([...on,...wait(1000),0x66]),{bpm}));
});

function opnVgm(kind, registers, clock) {
  const b=vgm(registers,0),v=new DataView(b.buffer);
  v.setUint32(kind==='ym2203'?0x44:0x48,clock,true);return b;
}
const opnOn=(command,key=0)=>[command,0xa4,0x22,command,0xa0,0x1d,0x55===command?0x55:0x56,0x28,0xf0|key];
test('YM2203 exports three FM and three SSG tracks at their own clocks',()=>{
  const source=opnVgm('ym2203',[0x55,0,255,0x55,8,15,...opnOn(0x55,4),0x55,0x2b,128,...wait(22050),0x55,0x28,4,0x66],3835227);
  const result=exportAnalysisMidi(source),d=decode(result.bytes);
  assert.equal(result.chipName,'YM2203');assert.equal(d.tracks.length,7);
  // YM2203 ignores KEY bit 2; half the YM2612 clock gives the same FM pitch.
  assert.deepEqual(notes(d.tracks[1]).map(e=>[e.tick,e.data[0]]),[[0,57],[960,57]]);
  assert.equal(notes(d.tracks[4]).length,2);
});
test('YM2608 exports both FM ports; rhythm and ADPCM-B/DAC-like addresses are excluded',()=>{
  const source=opnVgm('ym2608',[0x56,0x29,0x80,0x56,0x10,255,0x57,0,128,0x57,0x10,255,
    ...opnOn(0x56),...opnOn(0x57,4),0x56,0x2b,128,...wait(22050),0x56,0x28,0,0x56,0x28,4,0x66],7670454);
  const result=exportAnalysisMidi(source),d=decode(result.bytes);
  assert.equal(result.chipName,'YM2608');assert.equal(d.tracks.length,10);assert.equal(result.noteCount,2);
  assert.equal(notes(d.tracks[1])[0].data[0],57);assert.equal(notes(d.tracks[4])[0].data[0],57);
  assert.equal(new TextDecoder().decode(d.tracks[4][0].data),'YM2608 CH4');
  assert.ok(result.warnings.some(w=>w.includes('ADPCM writes omitted')));
});
test('OPN prescaler changes bend held notes; 2E is conditional',()=>{
  for(const kind of ['ym2203','ym2608']) {
    const c=kind==='ym2203'?0x55:0x56,clock=kind==='ym2203'?3835227:7670454;
    const source=opnVgm(kind,[...opnOn(c),...wait(22050),c,0x2e,0,...wait(22050),c,0x2e,0,...wait(22050),c,0x2d,0,...wait(22050),c,0x28,0,0x66],clock);
    const result=exportAnalysisMidi(source), d=decode(result.bytes);
    const pb=d.tracks[1].filter(e=>e.status===0xe0 && e.tick>0 && e.tick<3840);
    assert.deepEqual(pb.map(e=>e.tick),[960,2880]);
    assert.ok(pb[0].data[1]>pb[1].data[1]);
    assert.ok(result.bendRanges[0]>=12);
    assert.deepEqual(notes(d.tracks[1]).filter(e=>(e.status&0xf0)===0x90).map(e=>[e.tick,e.data[0]]),[[0,57]]);
  }
});
test('YM2608 CH4–6 only produce notes while six-channel mode is enabled',()=>{
  const source=opnVgm('ym2608',[...opnOn(0x57,4),...wait(22050),0x56,0x29,0x80,...wait(22050),0x56,0x29,0,...wait(22050),0x66],7670454);
  const result=exportAnalysisMidi(source),d=decode(result.bytes);
  assert.equal(result.noteCount,1);assert.deepEqual(notes(d.tracks[4]).map(e=>e.tick),[960,1920]);
});
test('mixed OPN headers select one chip and do not mix other register streams',()=>{
  const source=opnVgm('ym2608',[...opnOn(0x56),...wait(22050),0x56,0x28,0,0x55,0x28,0xf0,0x66],7670454);
  new DataView(source.buffer).setUint32(0x44,3835227,true);
  const result=exportAnalysisMidi(source);assert.equal(result.chipKind,'ym2608');assert.equal(result.noteCount,1);
  assert.ok(result.warnings.some(w=>w.includes('YM2203 FM omitted')));
});

test('vibrato retains one KEY note with accurate signed 14-bit bends and RPN sensitivity',()=>{
  const commands=[...on];
  for(const fnum of [558,524,541]) commands.push(...wait(22050),0x52,0xa4,0x22,0x52,0xa0,fnum&255);
  commands.push(...wait(22050),0x52,0x28,0,0x66);
  const result=exportAnalysisMidi(vgm(commands)),d=decode(result.bytes),t=d.tracks[1];
  assert.equal(result.noteCount,1);assert.equal(result.bendRanges[0],2);
  assert.deepEqual(notes(t).map(e=>e.tick),[0,3840]);
  assert.deepEqual(t.filter(e=>e.status===0xb0).map(e=>[...e.data]),[[101,0],[100,0],[6,2],[38,0],[101,127],[100,127]]);
  const sounding=t.filter(e=>e.status===0xe0 && e.tick<3840).slice(1); // omit setup center
  assert.deepEqual(sounding.map(e=>e.tick),[0,960,1920,2880]);
  [541,558,524,541].forEach((fnum,i)=>{
    const target=69+12*Math.log2((fnum*7670454*8/(144*2**20))/440);
    const value=sounding[i].data[0]+128*sounding[i].data[1];
    const actual=57+(value-8192)*result.bendRanges[0]/8192;
    assert.ok(Math.abs(actual-target)<=result.bendRanges[0]/16384+1e-9);
  });
  assert.ok(t.findIndex(e=>e.status===0x90)>t.indexOf(sounding[0]));
  assert.deepEqual([...t.filter(e=>e.status===0xe0).at(-1).data],[0,64]);
});
test('retrigger sets the new note bend before Note On and independent MIDI channels do not share bends',()=>{
  const result=exportAnalysisMidi(vgm([...on,...wait(22050),0x52,0xa4,0x2a,0x52,0xa0,0x1d,...wait(22050),
    0x52,0x28,0xf0,0x53,0xa4,0x22,0x53,0xa0,0x1d,0x52,0x28,0xf4,...wait(22050),0x66]));
  const d=decode(result.bytes),boundary=d.tracks[1].filter(e=>e.tick===1920);
  assert.deepEqual(boundary.map(e=>e.status),[0x80,0xe0,0x90]);
  assert.equal(boundary[2].data[0],69);
  assert.equal(result.bendRanges[3],2);
  assert.ok(d.tracks[4].filter(e=>(e.status&0xf0)===0xe0).every(e=>e.status===0xe3));
});
test('multiple pitch changes in one tick use the final value without extra notes',()=>{
  const result=exportAnalysisMidi(vgm([...on,0x70,0x52,0xa0,0x21,0x70,0x52,0xa0,0x25,...wait(22050),0x66]));
  const t=decode(result.bytes).tracks[1];
  assert.equal(result.noteCount,1);
  assert.equal(t.filter(e=>e.status===0xe0&&e.tick===0).length,2); // setup center + final pitch at tick zero
  assert.deepEqual(notes(t).map(e=>e.status),[0x90,0x80]);
});

test('SSG-only melody exports pitch, mixer off, retrigger and bends without FM notes',()=>{
  for(const kind of ['ym2203','ym2608']) {
    const c=kind==='ym2203'?0x55:0x56;
    // Effective SSG clock 2 MHz; period 284 is near A4.
    const src=opnVgm(kind,[c,7,0x3e,c,0,28,c,1,1,c,8,15,...wait(1000),
      c,0,30,...wait(1000),c,8,0,...wait(500),c,8,15,...wait(1000),c,7,0x3f,0x66],kind==='ym2203'?4000000:8000000);
    const r=exportAnalysisMidi(src), d=decode(r.bytes), index=kind==='ym2203'?4:7;
    assert.equal(r.noteCount,2);
    assert.equal(notes(d.tracks[index])[0].data[0],69);
    assert.equal(notes(d.tracks[1]).length,0);
    assert.ok(d.tracks[index].some(e=>(e.status&0xf0)===0xe0 && e.tick>0));
    assert.match(new TextDecoder().decode(d.tracks[index][0].data),/SSG 1/);
  }
});
test('PSG-only tones respect latch/data and attenuation; noise produces no notes',()=>{
  const src=vgm([0x50,0x8e,0x50,0x0f,0x50,0x90,...wait(1000),0x50,0x9f,
    0x50,0xe4,0x50,0xf0,...wait(1000),0x66],0);
  new DataView(src.buffer).setUint32(0x0c,3579545,true);
  const r=exportAnalysisMidi(src),d=decode(r.bytes);
  assert.equal(d.tracks.length,4);assert.equal(r.noteCount,1);
  assert.equal(notes(d.tracks[1])[0].data[0],69);
  assert.ok(notes(d.tracks[1])[1].tick<d.tracks[1].at(-1).tick);
});
test('combined FM SSG PSG tracks skip MIDI percussion channel',()=>{
  const src=opnVgm('ym2608',[0x50,0x8e,0x50,0x0f,0x50,0x90,...wait(1000),0x66],8000000);
  new DataView(src.buffer).setUint32(0x0c,3579545,true);
  const d=decode(exportAnalysisMidi(src).bytes);
  assert.equal(d.tracks.length,13);
  assert.equal(notes(d.tracks[10])[0].status,0x9a);
  assert.ok(d.tracks.flat().filter(e=>e.status!==255).every(e=>(e.status&15)!==9));
});
test('YM2610/B MIDI selects hardware FM channels and includes SSG',()=>{
 for(const variant of [false,true]) {
  const src=vgm([0x58,0xa4,0x22,0x58,0xa0,0x69,0x58,0x28,0xf0,
    0x58,0xa5,0x22,0x58,0xa1,0x69,0x58,0x28,0xf1,
    0x58,7,0x3e,0x58,0,28,0x58,1,1,0x58,8,15,...wait(1000),0x66],0);
  new DataView(src.buffer).setUint32(0x4c,(8000000|(variant?0x80000000:0))>>>0,true);
  const result=exportAnalysisMidi(src),d=decode(result.bytes);
  assert.equal(result.chipName,variant?'YM2610B':'YM2610');
  assert.equal(notes(d.tracks[1]).length,variant?2:0);
  assert.equal(notes(d.tracks[2]).length,2);
  assert.equal(notes(d.tracks[7])[0].data[0],69);
 }
});

test('MIDI ignores high-only intermediate pitches but keeps genuine low commits', async()=>{
  const {extractOpnNotes}=await import('./vgm_notes.js');
  for(const [command,offset,clock] of [[0x52,0x2c,7670454],[0x55,0x44,3835227],[0x56,0x48,7670454],[0x58,0x4c,0x80750ab6]]) {
    const make=commands=>{
      const bytes=vgm(commands,0);
      new DataView(bytes.buffer).setUint32(offset,clock,true);
      return bytes;
    };
    for(const low of [0x21,0xb6]) for(const gap of [2,100]) {
      const prefix=[command,0xa5,0x23,command,0xa1,low,command,0x28,0xf1,...wait(100)];
      const suffix=[command,0xa1,0xc6,...wait(1000),command,0x28,1,0x66];
      const separated=make([...prefix,command,0xa5,0x2b,...wait(gap),...suffix]);
      const adjacent=make([...prefix,...wait(gap),command,0xa5,0x2b,...suffix]);
      const extracted=extractOpnNotes(separated).channels[1].notes;
      assert.deepEqual(extracted.map(n=>[n.start,n.end]),[[0,100+gap],[100+gap,1100+gap]]);
      assert.match(extracted[0].info,/block=4/);
      assert.match(extracted[1].info,/fnum=966 block=5/);
      assert.deepEqual(exportAnalysisMidi(separated).bytes,exportAnalysisMidi(adjacent).bytes);

      const real=make([...prefix,command,0xa5,0x2b,command,0xa1,low,...wait(gap),...suffix]);
      assert.deepEqual(extractOpnNotes(real).channels[1].notes.map(n=>[n.start,n.end]),
        [[0,100],[100,100+gap],[100+gap,1100+gap]]);
    }
  }
});

test('MIDI folds only fresh onset pitch setup, preserving KEY times and later bends',()=>{
  for(const gap of [0,4,5,8,9,100]) for(const initialLow of [0x9e,0]) {
    const old=[0x52,0xa5,initialLow?0x2b:0,0x52,0xa1,initialLow];
    const pitch=[0x52,0xa5,0x2b,0x52,0xa1,0x0b];
    const tail=[...wait(1000),0x52,0xa1,0xc6,...wait(1000),0x52,0x28,1,0x66];
    const actual=decode(exportAnalysisMidi(vgm([...old,...wait(1000),0x52,0x28,0xf1,...wait(gap),...pitch,...tail])).bytes).tracks[2];
    const expected=decode(exportAnalysisMidi(vgm([...old,...wait(1000),...pitch,0x52,0x28,0xf1,...wait(gap),...tail])).bytes).tracks[2];
    const musical=t=>t.filter(e=>[0x80,0x90,0xe0].includes(e.status&0xf0));
    if(gap<=8) assert.deepEqual(musical(actual),musical(expected));
    else if(initialLow) assert.notEqual(notes(actual)[0].data[0],notes(expected)[0].data[0]);
    else assert.equal(notes(actual)[0].tick,Math.round((1000+gap)*1920/44100));
    assert.ok(actual.some(e=>(e.status&0xf0)===0xe0 && e.tick>80 && e.tick<100));
  }
});

test('MIDI preserves a short pitch change after a held-key retrigger',()=>{
  const src=vgm([...on,...wait(1000),0x52,0x28,0xf0,...wait(5),
    0x52,0xa4,0x2b,0x52,0xa0,0x0b,...wait(1000),0x52,0x28,0,0x66]);
  const track=decode(exportAnalysisMidi(src).bytes).tracks[1];
  const ons=notes(track).filter(e=>(e.status&0xf0)===0x90);
  assert.equal(ons.length,2);
  assert.equal(ons[0].data[0],ons[1].data[0]);
});

function opmVgm(commands,psg=false){const b=vgm(commands,0),v=new DataView(b.buffer);v.setUint32(0x30,3579545,true);if(psg)v.setUint32(0x0c,3579545,true);return b;}
function gbVgm(commands){const b=vgm(commands,0),v=new DataView(b.buffer);v.setUint32(0x80,4194304,true);return b;}
const gbw=(register,value)=>[0xb3,register,value];
test('Game Boy DMG square-channel note exports MIDI',()=>{
  const src=gbVgm([...gbw(0x02,15<<4),...gbw(0x03,1750&0xff),...gbw(0x04,0x80|((1750>>8)&7)),
    ...wait(22050),...gbw(0x02,0),...wait(22050),0x66]);
  const r=exportAnalysisMidi(src);
  assert.equal(r.chipKind,'gameboy');
  assert.equal(r.noteCount,1);
  const d=decode(r.bytes);
  assert.equal(d.tracks.length,4);
  assert.deepEqual(notes(d.tracks[1]).map(e=>[e.tick,e.status,...e.data]),[[0,0x90,69,100],[960,0x80,69,0]]);
});
test('YM2151 KC/KF exports eight tracks with a continuous note and fractional bend',()=>{
 const b=opmVgm([0x54,0x28,0x4a,0x54,8,0x78,...wait(22050),0x54,0x30,128,...wait(22050),0x54,8,0,...wait(22050),0x66]);
 const r=exportAnalysisMidi(b),d=decode(r.bytes);assert.equal(r.chipKind,'ym2151');assert.equal(d.tracks.length,9);assert.equal(r.noteCount,1);
 assert.deepEqual(notes(d.tracks[1]).map(e=>[e.tick,e.status,...e.data]),[[0,0x90,69,100],[1920,0x80,69,0]]);
 assert(d.tracks[1].some(e=>e.status===0xe0&&e.tick===960&&e.data[0]===0&&e.data[1]===80));
 assert.equal(d.tracks[1].at(-1).tick,2880);assert(r.warnings.some(w=>w.includes('partial key masks')));
});
test('YM2151 re-key, all channels, exclusions and PSG MIDI channel allocation',()=>{
 const cmds=[];for(let ch=0;ch<8;ch++)cmds.push(0x54,0x28+ch,0x4a,0x54,8,0x78|ch);
 cmds.push(0x50,0x80,0x50,0x10,0x50,0x90,...wait(22050),0x54,8,0,0x54,8,0x78,...wait(22050),0x54,15,128,...wait(22050),0x54,0x14,128,...wait(22050),0x66);
 const r=exportAnalysisMidi(opmVgm(cmds,true)),d=decode(r.bytes);
 assert.equal(d.tracks.length,12);
 assert.deepEqual(notes(d.tracks[1]).map(e=>e.tick),[0,960,960,2880]);
 assert.deepEqual(notes(d.tracks[8]).map(e=>e.tick),[0,1920]);
 for(const t of d.tracks)for(const e of notes(t))assert.notEqual(e.status&15,9);
 assert(d.tracks[9].some(e=>e.status===0x98));
 assert.throws(()=>exportAnalysisMidi(opmVgm([0x54,0x28,0x4a,0x54,8,8,...wait(22050),0x66])),/No convertible/);
 const dual=opmVgm([0x66]);new DataView(dual.buffer).setUint32(0x30,3579545|0x40000000,true);assert.throws(()=>exportAnalysisMidi(dual),/Dual/);
});

for(const [kind,opcode,clockOffset] of [['ym3526',0x5b,0x54],['ym3812',0x5a,0x50]]) {
 test(`${kind} + PSG: MIDI preserves bends, retriggers, CH9 and trailing silence`,()=>{
  const write=(r,v)=>[opcode,r,v];
  const source=vgm([
   ...write(0xa0,68),...write(0xb0,50),...write(0xa8,68),...write(0xb8,50),
   0x50,0x80,0x50,0x10,0x50,0x90,...wait(22050),
   ...write(0xa0,80),...wait(22050),
   ...write(0xb0,18),...write(0xb0,50),...wait(22050),
   ...write(0xb0,18),...write(0xb8,18),0x50,0x9f,...wait(22050),0x66,
  ],0);
  const header=new DataView(source.buffer);header.setUint32(clockOffset,3579545,true);header.setUint32(0x0c,3579545,true);
  const result=exportAnalysisMidi(source,{bpm:120}),midi=decode(result.bytes);
  assert.equal(midi.tracks.length,13);assert.equal(result.noteCount,4);
  assert.deepEqual(notes(midi.tracks[1]).map(e=>[e.tick,e.status&0xf0]),[[0,0x90],[1920,0x80],[1920,0x90],[2880,0x80]]);
  assert.equal(notes(midi.tracks[1])[0].data[0],69);
  assert.ok(midi.tracks[1].some(e=>e.status===0xe0&&e.tick===960),'held pitch becomes a bend');
  assert.deepEqual(notes(midi.tracks[9]).map(e=>[e.tick,e.status]),[[0,0x98],[2880,0x88]]);
  assert.deepEqual(notes(midi.tracks[10]).map(e=>[e.tick,e.status]),[[0,0x9a],[2880,0x8a]]);
  for(const track of midi.tracks)assert.equal(track.at(-1).tick,3840);
 });
}

test('YMF278B MIDI assigns 18 simultaneous voices to distinct port/channel pairs',()=>{
 const commands=[0xd0,1,5,3];
 for(let i=0;i<18;i++)commands.push(0xd0,Math.floor(i/9),0xa0+i%9,68,0xd0,Math.floor(i/9),0xb0+i%9,50);
 commands.push(...wait(22050),0x66);
 const b=vgm(commands,0);new DataView(b.buffer).setUint32(0x60,33868800,true);
 const result=exportAnalysisMidi(b),d=decode(result.bytes),destinations=[];
 assert.equal(result.noteCount,18);assert.equal(d.tracks.length,19);
 for(const t of d.tracks.slice(1)){
  const port=t.find(e=>e.type===0x21);assert(port);assert.equal(t[0],port);
  const n=notes(t);assert.equal(n.length,2);assert.notEqual(n[0].status&15,9);
  destinations.push(`${port.data[0]}:${n[0].status&15}`);
  assert.equal(n[1].tick,960);assert.equal(t.at(-1).tick,960);
 }
 assert.equal(new Set(destinations).size,18);
 assert(result.warnings.some(w=>/multi-port/.test(w)));
});

function snesAnalysis(voiceNotes = [], time = 88200) {
  return {chipKind:'snes',chipName:'SNES',displayRate:44100,time,
    channels:Array.from({length:8},(_,i) => ({name:`SNES Voice ${i+1}`,notes:voiceNotes[i] ?? []})),
    warnings:['BRR reference is provisional; correct the tuning before relying on note names.']};
}

test('SNES precomputed MIDI retains eight voices, fixed velocity/program and analyzed real time',()=>{
  // Noninteger display ticks retain SPC clock timing; they are not 32-kHz frames.
  const start = 12345 * 44100 / 1024000, end = 901234 * 44100 / 1024000;
  const analysis = snesAnalysis([[{start,end,midi:69.25,key:1}]]);
  for (const bpm of [60,120,137.3]) {
    const result = exportNoteAnalysisMidi(analysis,{bpm,fileName:'song.spc'}), decoded = decode(result.bytes);
    assert.equal(result.chipKind,'snes'); assert.equal(result.chipName,'SNES');
    assert.equal(decoded.tracks.length,9); assert.equal(result.noteCount,1);
    for (const [i,samples] of [[0,start],[1,end]]) {
      const event = notes(decoded.tracks[1])[i];
      assert.ok(Math.abs(event.tick * result.tempo / (960 * 1e6) - samples / 44100) <= result.tempo / (960 * 1e6) / 2);
    }
    assert.equal(notes(decoded.tracks[1])[0].data[1],100);
    for (const [i,track] of decoded.tracks.slice(1).entries()) {
      assert.equal(new TextDecoder().decode(track.find(e=>e.type===3).data),`SNES Voice ${i+1}`);
      assert.deepEqual([...track.find(e=>e.status===(0xc0|i)).data],[0]);
      assert.deepEqual(track.filter(e=>e.status===(0xb0|i)).map(e=>[...e.data]),[[101,0],[100,0],[6,2],[38,0],[101,127],[100,127]]);
      assert.equal(track.at(-1).tick,Math.round(analysis.time * 1000000 * 960 / (44100 * result.tempo)));
    }
    assert.equal(new TextDecoder().decode(decoded.tracks[0][0].data),'song.spc');
    const notices = decoded.tracks[0].filter(e=>e.type===1).map(e=>new TextDecoder().decode(e.data)).join('\n');
    assert.match(notices,/analyzed interval only/); assert.match(notices,/original BRR timbres/);
    assert.match(notices,/provisional/); assert.doesNotMatch(notices,/PCM.*omitted|VGM loop/);
  }
  assert.equal(analysis.warnings.length,1,'output notices do not mutate cached analysis');
});

test('SNES MIDI keeps initial short pitch changes, bends, retriggers and independent voices',()=>{
  const analysis = snesAnalysis([
    [
      {start:0,end:5,midi:60.25,key:1,freshOnset:true,endReason:'pitch'},
      {start:5,end:22050,midi:60.5,key:1},
      {start:22050,end:44100,midi:72.5,key:1},
      {start:44100,end:66150,midi:64,key:2},
    ],
    [{start:0,end:66150,midi:55,key:1}],
  ]);
  const result = exportNoteAnalysisMidi(analysis), decoded = decode(result.bytes), voice = decoded.tracks[1];
  assert.equal(result.noteCount,3); assert.equal(result.bendRanges[0],13);
  assert.deepEqual(notes(voice).map(e=>[e.tick,e.status,...e.data]),[
    [0,0x90,60,100],[1920,0x80,60,0],[1920,0x90,64,100],[2880,0x80,64,0],
  ]);
  const firstBend = voice.filter(e=>e.status===0xe0 && e.tick===0).at(-1);
  const value = firstBend.data[0] + firstBend.data[1] * 128;
  // Both first points round to tick zero: retain the final 60.5, not a folded 61 onset.
  assert.ok(Math.abs(60 + (value - 8192) * result.bendRanges[0] / 8192 - 60.5) <= 13 / 16384);
  assert.deepEqual(voice.filter(e=>e.tick===1920).map(e=>e.status),[0x80,0xe0,0x90]);
  assert.deepEqual(notes(decoded.tracks[2]).map(e=>[e.status,e.data[0]]),[[0x91,55],[0x81,55]]);
  assert.ok(decoded.tracks[2].filter(e=>e.status===0xe1).every(e=>e.data[0]===0 && e.data[1]===64));
});

test('SNES MIDI omits unknown, out-of-range and sub-tick intervals explicitly',()=>{
  const analysis = snesAnalysis([[
    {start:0,end:1000,midi:null,key:1},
    {start:1000,end:2000,midi:200,key:2},
    {start:2000,end:2000.001,midi:60,key:3},
    {start:22050,end:44100,midi:60,key:4},
  ]]);
  const result = exportNoteAnalysisMidi(analysis);
  assert.equal(result.noteCount,1); assert.equal(result.skippedNotes,3);
  assert.match(result.warnings.at(-1),/3 unknown, out-of-range or sub-tick/);
  assert.throws(()=>exportNoteAnalysisMidi(snesAnalysis()),/No convertible SNES/);
});

test('precomputed MIDI rejects malformed, nonfinite or overlapping analysis and wrong timebase',()=>{
  const valid = snesAnalysis([[{start:0,end:44100,midi:60,key:1}]]);
  for (const time of [NaN,Infinity,-1]) assert.throws(()=>exportNoteAnalysisMidi({...valid,time}),/Invalid MIDI note analysis/);
  for (const changes of [
    {start:NaN},{start:-1},{end:Infinity},{end:88201},{end:-1},{midi:NaN},{midi:Infinity},{key:NaN},{key:undefined},
  ]) {
    const bad = snesAnalysis([[{...valid.channels[0].notes[0],...changes}]]);
    assert.throws(()=>exportNoteAnalysisMidi(bad),/Invalid or overlapping MIDI note intervals/);
  }
  assert.throws(()=>exportNoteAnalysisMidi(snesAnalysis([[
    {start:0,end:22050,midi:60,key:1},{start:1000,end:44100,midi:62,key:2},
  ]])),/overlapping/);
  for (const changes of [{displayRate:32000},{warnings:new Map()},{warnings:[{}]},{channels:[]},{chipName:null}]) {
    assert.throws(()=>exportNoteAnalysisMidi({...valid,...changes}),/Invalid MIDI note analysis/);
  }
  for (const bpm of [0,-1,NaN,Infinity,1e9]) assert.throws(()=>exportNoteAnalysisMidi(valid,{bpm}),/BPM/);
});

test('dense SNES capture exports twenty thousand key intervals without argument-limit failures',()=>{
  const count = 20000, length = 100;
  const voice = Array.from({length:count},(_,i) => ({start:i*length,end:(i+1)*length,midi:48+i%24,key:i}));
  const result = exportNoteAnalysisMidi(snesAnalysis([voice],count*length)), decoded = decode(result.bytes);
  assert.equal(result.noteCount,count); assert.equal(result.skippedNotes,0);
  assert.equal(notes(decoded.tracks[1]).length,count*2);
  assert.equal(decoded.tracks[1].at(-1).tick,Math.round(count*length*1920/44100));
});

test('Game Boy length expiry and retrigger set independent SMF note-offs',()=>{
  const {tracks}=decode(exportAnalysisMidi(dmgLengthFixture().buffer).bytes);
  const gates=track=>notes(track).map(e=>[e.tick,e.status&0xf0]);
  assert.deepEqual(gates(tracks[1]),[[0,144],[473,128],[1920,144],[2160,128]]);
  assert.deepEqual(gates(tracks[2]),[[0,144],[5760,128]]);
});

test('DMG sweep closes CH1 twice while CH2 sustains without extra note events',()=>{
  const midi=exportAnalysisMidi(dmgSweepFixture().buffer);
  const {tracks}=decode(midi.bytes);
  const base=notes(tracks[1])[0].data[0];
  const bends=tracks[1].filter(e=>e.status===0xe0 && e.tick<293).slice(1);
  assert.deepEqual(bends.map(e=>e.tick),[0,68,143,218]);
  for(const [i,reg] of [768,960,1200,1500].entries()){
    const [lo,hi]=bends[i].data;
    const pitch=base+(((hi<<7)|lo)-8192)*midi.bendRanges[0]/8192;
    assert(Math.abs(pitch-(69+12*Math.log2(131072/(2048-reg)/440)))<0.002);
  }
  assert.equal(tracks[2].filter(e=>e.status===0xe1 && e.tick>0 && e.tick<5760).length,0);
  const gates=track=>notes(track).map(e=>[e.tick,e.status&0xf0]);
  assert.deepEqual(gates(tracks[1]),[[0,144],[293,128],[1920,144],[2213,128]]);
  assert.deepEqual(gates(tracks[2]),[[0,144],[5760,128]]);
});

test('NES pulse length ends each MIDI note at expiry and leaves the held pulse sounding',()=>{
  const {tracks}=decode(exportAnalysisMidi(nesPulseLengthFixture().buffer).bytes);
  const gates=track=>notes(track).map(e=>[e.tick,e.status&0xf0]);
  assert.deepEqual(gates(tracks[1]),[[0,144],[640,128],[1920,144],[2544,128]]);
  assert.deepEqual(gates(tracks[2]),[[0,144],[3840,128]]);
});

test('NES triangle exports equal-pitch notes with distinct linear and length cutoffs',()=>{
  const {tracks}=decode(exportAnalysisMidi(nesTriangleGateFixture().buffer).bytes);
  const events=notes(tracks[3]).map(e=>[e.tick,e.status&0xf0,e.data[0]]);
  assert.deepEqual(events,[[8,144,69],[392,128,69],[1920,144,69],[2224,128,69]]);
});

test('NES pulse sweeps bend each held MIDI key independently',()=>{
  const result=exportAnalysisMidi(nesPulseSweepFixture().buffer);
  const {tracks}=decode(result.bytes);
  for(const [ch,period] of [221,222].entries()){
    const track=tracks[ch+1];
    assert.deepEqual(notes(track).map(e=>[e.tick,e.status&0xf0]),[[0,144],[960,128],[1920,144],[2880,128]]);
    const bend=track.find(e=>e.tick===16 && e.status===(0xe0|ch));
    const value=(bend.data[1]<<7)|bend.data[0];
    const pitch=notes(track)[0].data[0]+(value-8192)*result.bendRanges[ch]/8192;
    assert(Math.abs(pitch-(69+12*Math.log2(1789773/(16*(period+1)*440))))<.003);
    assert.equal(track.some(e=>(e.status&0xf0)===0xe0 && e.tick>1920 && e.tick<2880),ch===0);
  }
});

test('WonderSwan CH3 sweep in Song and SMF follows each SoundChip step with one note-on',async()=>{
  const {wonderSwanSweepFixture}=await import('../../test/helpers/wonderswan_sweep_fixture.mjs');
  const {extractWonderSwanNotes}=await import('./wonderswan_notes.js');
  const {createWonderSwanVoiceCursor}=await import('./wonderswan_monitor.js');
  const {buffer}=wonderSwanSweepFixture(),cursor=createWonderSwanVoiceCursor(buffer);
  const intervals=extractWonderSwanNotes(buffer).channels[2].notes;
  const midi=exportAnalysisMidi(buffer),track=decode(midi.bytes).tracks[3];
  const keys=notes(track);
  assert.equal(intervals.length,47);
  assert.deepEqual(keys.map(e=>[e.tick,e.status]),[[0,0x92],[3840,0x82]]);
  for(const [index,n] of intervals.entries()){
    assert.equal(n.start,Math.ceil(index*131072*44100/3072000));
    const hz=cursor.read(n.start)[2].sweep.hz;
    assert.equal(n.midi,69+12*Math.log2(hz/440));
    const tick=Math.round(n.start*1920/44100);
    const bend=track.filter(e=>e.status===0xe2 && e.tick===tick).at(-1);
    assert(bend,'missing bend at tick '+tick);
    const pitch=keys[0].data[0]+((bend.data[0]+128*bend.data[1])-8192)*midi.bendRanges[2]/8192;
    assert(Math.abs(pitch-n.midi)<0.001);
  }
});

test('VSU MIDI preserves repeated keys, hardware length expiry and held CH5 pitch bends', async () => {
  const {readFile} = await import('node:fs/promises');
  const {analyzeVsuNotes} = await import('./vsu_song_timeline.js');
  const {instance} = await WebAssembly.instantiate(await readFile(new URL('../synth-vsu/vsu.wasm',import.meta.url)));
  const plan = {durationTicks:1000, writes:Uint32Array.of(
    0,0x400,128, 0,0x508,128, 0,0x514,0x40, 0,0x51c,0x1a, 0,0x500,128, 0,0x540,128,
    256,0x400,0xa0
  )};
  const analysis = analyzeVsuNotes(instance.exports,plan);
  assert.deepEqual(analysis.channels[0].notes.map(n=>[n.start,n.end]),[[0,256],[256,426]]);
  const result = exportNoteAnalysisMidi(analysis), {tracks} = decode(result.bytes);
  assert.equal(tracks.length,6);
  assert.equal(result.noteCount,3);
  assert.deepEqual(notes(tracks[1]).map(e=>[e.status,e.tick]),[[0x90,0],[0x80,11],[0x90,11],[0x80,19]]);
  assert.equal(notes(tracks[1])[0].data[0],notes(tracks[1])[2].data[0]);
  assert.deepEqual(notes(tracks[5]).map(e=>e.status),[0x94,0x84]);
  assert.ok(tracks[5].some(e=>e.status===0xe4 && e.tick>0 && e.tick<notes(tracks[5])[1].tick));
});
