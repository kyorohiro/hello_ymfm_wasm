// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {Mp2kInstrument,clockHz} from '../instrument.mjs';
import {resolveSplit} from '../pcm-files.mjs';
import {waveShapes,waveVolumeCode} from '../pcm-wave.mjs';
import {captureTrace} from './trace.mjs';
import {loopWave,loopStart} from './stimulus.mjs';

const archive=process.argv[2],track='01b Title.minigsf',blocks=16;
if (!archive) throw Error('Pass the Klonoa GSF ZIP path');
const script=fileURLToPath(new URL('./capture.mjs',import.meta.url));
function gateWindows(mode) {
  const csv=execFileSync(process.execPath,[script,archive,track,String(blocks),'1',mode+'-balance'],{encoding:'utf8',stdio:['ignore','pipe','pipe']});
  return new Map(csv.trim().split('\n').map(line=>{
    const [frame,event,wave,pcm,,,nr32]=line.split(',');
    assert.equal(event,'M');
    return [+frame,{wave:+wave>0,pcm:+pcm>0,nr32:+nr32}];
  }));
}
function waveWrites(mode) {
  const csv=execFileSync(process.execPath,[script,archive,track,String(blocks),'1',mode+'-wave-regs'],
    {encoding:'utf8',stdio:['ignore','pipe','pipe']});
  return csv.trim().split('\n').map(line=>line.split(',')).filter(row=>row[1]==='P');
}
function splitInstrument(waveAdsr) {
  const chip=new Mp2kInstrument({trackPresetsOnly:true});
  chip.reverbDepth=0;
  chip.trackSamples[0]=resolveSplit({version:1,ranges:[
    {low:0,high:59,preset:'low'},{low:60,high:71,wave:waveShapes.stairs,adsr:waveAdsr},{low:72,high:127,preset:'high'}
  ]},path=>({samples:Int8Array.from([...loopWave,99],v=>path==='low'?v:-v),rate:13379,
    rootKey:60,loop:true,loopStart,adsr:{attack:255,decay:255,sustain:255,release:0}}));
  return chip;
}
for (const [scenario,off] of [
  ['59',[59]],['60',[60]],['71',[71]],['72',[72]],
  ['low-first',[59,60,72]],['wave-first',[60,72,59]],['high-first',[72,59,60]],
  ['low-reverse',[59,72,60]],['wave-reverse',[60,59,72]],['high-reverse',[72,60,59]],
  ['boundary-run',[59,60,71,72]]
]) {
  const mode='regions-'+scenario;
  const fifo=captureTrace(archive,track,1,mode,blocks);
  const windows=gateWindows(mode);
  const chip=splitInstrument();
  const a=new Int8Array(fifo.A.length),b=new Int8Array(a.length);
  assert.equal(a.length,8992);
  const sequential=scenario==='boundary-run';
  const keys=sequential ? [59] : off.length===1 ? off : [59,60,72];
  for (const [id,key] of keys.entries()) chip.noteOn(id+1,0,key,0,127);
  let offset=480; // Established FIFO lead-in for the 224-sample Title profile.
  for (let phase=0;phase<=off.length;phase++) {
    const end=phase===off.length ? a.length : offset+8*chip.frameLength;
    chip.render(a.subarray(offset,end),b.subarray(offset,end));
    const window=windows.get([6144,12288,18432,25600,31744][phase]);
    const remaining=sequential ? off.slice(phase,phase+1) : keys.filter(key=>!off.slice(0,phase).includes(key));
    const voice=chip.psgVoices[2];
    assert.equal(window.wave,remaining.some(key=>key===60 || key===71));
    assert.equal(window.pcm,remaining.some(key=>key===59 || key===72));
    assert.equal(!!voice,window.wave);
    if (voice) {
      assert.equal(window.nr32,0x40);
      assert.equal(window.nr32,waveVolumeCode(voice.waveLevel ?? voice.env.level));
    }
    if (phase<off.length) chip.releaseNotes(0,0,off[phase]);
    if (sequential && phase+1<off.length) chip.noteOn(phase+2,0,off[phase+1],0,127);
    offset=end;
  }
  for (const [channel,actual] of [['A',a],['B',b]]) {
    const mismatch=actual.findIndex((v,i)=>v!==fifo[channel][i].value);
    assert.equal(mismatch,-1,mode+' FIFO '+channel+' first difference at '+mismatch);
  }
  console.log(mode+': '+(2*a.length)+' FIFO bytes and '+(off.length+1)+' gate windows matched.');
}

// The four neutral notes are controls for both destinations at each split.
for (const [key,direction] of [[59,'up'],[60,'down'],[71,'up'],[72,'down'],
  [59,'center'],[60,'center'],[71,'center'],[72,'center']]) {
  const mode='regions-bend-'+key+'-'+direction,usesWave=key===60 || key===71;
  const fifo=captureTrace(archive,track,1,mode,blocks);
  const windows=gateWindows(mode);
  const writes=waveWrites(mode);
  const chip=splitInstrument(),controls=chip.trackControls[0];
  controls.bendRange=2;
  const a=new Int8Array(fifo.A.length),b=new Int8Array(fifo.B.length);
  assert.equal(a.length,8992);
  let offset=480;
  const pitches=new Map();
  for (let phase=0;phase<4;phase++) {
    if (phase===0) chip.noteOn(1,0,key,0,127);
    if (phase===1) controls.bend={up:32,down:-32,center:0}[direction];
    if (phase===2) controls.bend=0;
    if (phase===3) chip.releaseNotes(0,0,key);
    const end=phase===3 ? a.length : offset+8*chip.frameLength;
    const wave=new Array(end-offset);
    chip.render(a.subarray(offset,end),b.subarray(offset,end),undefined,undefined,wave);
    const gate=windows.get([6144,12288,18432,25600][phase]);
    assert.equal(gate.wave,phase<3 && usesWave);
    assert.equal(gate.pcm,phase<3 && !usesWave);
    assert.equal(!!chip.psgVoices[2],gate.wave);
    if (gate.wave) {
      assert.equal(gate.nr32,0x40);
      pitches.set(8*phase,2048-Math.round(65536/wave.at(-1).hz));
    }
    offset=end;
  }
  for (const [side,actual] of [['A',a],['B',b]]) {
    assert.equal(actual.findIndex((v,i)=>v!==fifo[side][i].value),-1,mode+' FIFO '+side);
  }
  // Count each completed low/high pitch write; startup may repeat the high byte.
  let low;
  const observed=new Map();
  for (const [clock,,byte,data] of writes) {
    const frame=Math.round((clock-writes[0][0])/280896);
    if (+byte===0) low=+data;
    else {
      assert.equal(Boolean(+data&128),frame===0,mode+' Wave trigger');
      const period=low+256*(+data&7);
      assert.equal(period,pitches.get(frame),mode+' Wave pitch at '+frame);
      observed.set(frame,period);
    }
  }
  assert.deepEqual(observed,pitches);
  console.log(mode+': both FIFOs and four gate windows matched; Wave periods ['+[...observed.values()]+'].');
}

// Both Wave keys share one physical voice while the same track holds the PCM bass.
for (const olderFirst of [true,false]) {
  const mode='regions-overlap-'+(olderFirst?'older':'newer')+'-off';
  const fifo=captureTrace(archive,track,1,mode,blocks),windows=gateWindows(mode);
  const writes=waveWrites(mode);
  const chip=splitInstrument();
  let offset=480,low;
  const a=new Int8Array(fifo.A.length),b=new Int8Array(fifo.B.length);
  assert.equal(a.length,8992);
  const expectedPeriods=new Map();
  const keys=[59,60,64,olderFirst?60:64,olderFirst?64:60,59];
  for (const [phase,key] of keys.entries()) {
    if (phase<3) chip.noteOn(phase+1,0,key,0,127);
    else chip.releaseNotes(0,0,key);
    const end=phase===5 ? a.length : offset+4*chip.frameLength;
    const wave=new Array(end-offset);
    chip.render(a.subarray(offset,end),b.subarray(offset,end),undefined,undefined,wave);
    const keyAtPhase=[null,60,64,olderFirst?64:null,null,null][phase];
    const gate=windows.get([4096,7424,10752,13952,17152,20480][phase]);
    assert.equal(gate.wave,keyAtPhase!==null,mode+' reference Wave phase '+phase);
    assert.equal(chip.psgVoices[2]?.key ?? null,keyAtPhase,mode+' Synth Wave phase '+phase);
    assert.equal(gate.pcm,phase<5);
    assert.equal(a.subarray(offset,end).some(Boolean),phase<5);
    if (gate.wave) {
      assert.equal(gate.nr32,waveVolumeCode(wave.at(-1).waveLevel));
      const period=2048-Math.round(65536/wave.at(-1).hz);
      if (phase===1 || phase===2) expectedPeriods.set((phase-1)*4,period);
      else assert.equal(period,expectedPeriods.get(4));
    }
    offset=end;
  }
  const triggers=new Map();
  for (const [clock,,byte,data] of writes) {
    if (+byte===0) low=+data;
    else {
      const frame=Math.round((clock-writes[0][0])/280896);
      assert.equal(+data&128,128,mode+' Wave trigger bit');
      const period=low+256*(+data&7);
      assert.equal(period,expectedPeriods.get(frame),mode+' Wave pitch');
      triggers.set(frame,period);
    }
  }
  assert.deepEqual(triggers,expectedPeriods);
  for (const [side,actual] of [['A',a],['B',b]]) {
    assert.equal(actual.findIndex((v,i)=>v!==fifo[side][i].value),-1,mode+' FIFO '+side);
  }
  console.log(mode+': 17984 FIFO bytes, six gate windows and Wave triggers ['+[...triggers.values()]+'] matched.');
}

// Compare a new Wave's slow attack against the old Wave's releasing level.
for (const gap of [2,10,24]) {
  const mode='regions-reattack-'+gap,count=40;
  const fifo=captureTrace(archive,track,1,mode,count);
  const csv=execFileSync(process.execPath,[script,archive,track,String(count),'1',mode+'-levels'],
    {encoding:'utf8',stdio:['ignore','pipe','pipe'],maxBuffer:8*1024*1024});
  const rows=csv.trim().split('\n').map(line=>line.split(','));
  const start=Number(rows.find(([,event,addr])=>event==='W' && addr==='144')[0]);
  const update=clock=>4+Math.round((clock-start)/280896);
  const chip=splitInstrument({attack:2,decay:0,sustain:8,release:2});
  const a=new Int8Array(fifo.A.length),b=new Int8Array(a.length);
  const newOn=20+gap,newOff=newOn+12,bassOff=newOff+20,states=[];
  assert.ok(a.length>=480+(bassOff+2)*chip.frameLength);
  for (let offset=480,frame=0;offset<a.length;offset+=chip.frameLength,frame++) {
    if (frame===0) chip.noteOn(1,0,59,0,127);
    if (frame===4) chip.noteOn(2,0,60,0,127);
    if (frame===20) chip.releaseNotes(0,0,60);
    if (frame===newOn) chip.noteOn(3,0,64,0,127);
    if (frame===newOff) chip.releaseNotes(0,0,64);
    if (frame===bassOff) chip.releaseNotes(0,0,59);
    const end=Math.min(a.length,offset+chip.frameLength);
    chip.render(a.subarray(offset,end),b.subarray(offset,end));
    const v=chip.psgVoices[2];
    states.push({key:v?.key,level:v?.env.level ?? 0,stage:v?.env.stage,
      period:v && 2048-Math.round(65536/v.hz)});
    assert.equal(a.subarray(offset,end).some(Boolean),frame<bassOff,mode+' PCM update '+frame);
  }
  for (const [side,actual] of [['A',a],['B',b]]) {
    assert.equal(actual.findIndex((v,i)=>v!==fifo[side][i].value),-1,mode+' FIFO '+side);
  }
  let low,lastLevel=0;
  const triggers=new Set(),observed=new Map();
  let firstSound,activeBeforeNewNote;
  for (const [t,event,addr,data,code] of rows) {
    const f=update(+t);
    if (event==='L') {
      const level=Number(addr)-0x08117c48; // Klonoa Title's NR32 lookup.
      assert.equal(level,states[f].level,mode+' envelope at '+f);
      assert.equal(+data,+code);
      assert.equal(+code,waveVolumeCode(level),mode+' NR32 at '+f);
      observed.set(f,level);
      if (f<newOn) lastLevel=level;
    }
    if (event==='W' && +addr===116) low=+data;
    if (event==='W' && +addr===117 && (+data&128)) {
      assert.equal(low+256*(+data&7),states[f].period,mode+' trigger pitch at '+f);
      triggers.add(f);
    }
    if (event==='N' && update(Number(t)*clockHz/48000)<newOn) activeBeforeNewNote=+data>=0;
    if (event==='O' && triggers.has(newOn) && +data!==0) firstSound ??= update(Number(t)*clockHz/48000);
  }
  assert.deepEqual([...triggers],[4,newOn]);
  assert.equal(observed.get(newOn),0);
  assert.equal(states[newOn].stage,'attack');
  assert.equal(firstSound,states.findIndex((s,f)=>f>=newOn && waveVolumeCode(s.level)!==0));
  assert.equal(activeBeforeNewNote,gap!==24,mode+' Wave gate before E4');
  assert.ok(gap===24 ? !states[newOn-1].key : states[newOn-1].stage==='release');
  console.log(mode+': FIFO '+(2*a.length)+' bytes, '+observed.size+' envelope updates; last C4 NR32 level '+
    lastLevel+', E4 trigger '+newOn+', first audible update '+firstSound+'.');
}
