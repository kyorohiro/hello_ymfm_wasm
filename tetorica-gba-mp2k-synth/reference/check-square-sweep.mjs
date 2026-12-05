// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {Mp2kInstrument} from '../instrument.mjs';
import {SquareOutput,squareFrequency} from '../pcm-square.mjs';

const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
const archive=process.argv[2];
if (!archive) throw Error('Pass the Klonoa GSF ZIP path');
const cases=[0,7,8,9,16,24,17,19,27,35,43,55,79,95,111,127,128,145];
for (const raw of cases) {
  const mode='square1-60-2-sweep-'+raw;
  const rows=execFileSync(process.execPath,[capture,archive,'01b Title.minigsf','44','1',mode],
    {encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim().split('\n').map(l=>l.split(','));
  const reg=Number(rows.find(r=>r[1]==='Q' && r[2]==='0')[3]);
  assert.equal(reg,raw>=16 && raw<128 ? raw : 8,mode);
  const [,start,stop]=rows.filter(r=>r[1]==='Z').map(r=>Number(r[2]));
  assert.ok(stop>start);
  const osc=new SquareOutput(), rate=48000;
  const voice={id:1,hz:squareFrequency(60),duty:2,sweep:raw<128 ? raw : 0};
  const changes=(event)=>rows.filter(r=>r[1]===event && +r[0]>=start && +r[0]<stop-5)
    .map(r=>[+r[0],+r[3]]);
  const expectedFreq=changes('F'),expectedLevel=changes('V');
  const freq=[],level=[],edges=[];
  let previous=0;
  for (let i=0;i<stop-5;i++) {
    const sign=Math.sign(osc.next(i>=start ? voice : null,rate));
    if (i<start) continue;
    if (freq.at(-1)?.[1]!==osc.frequency) freq.push([i,osc.frequency]);
    if ((level.at(-1)?.[1] ?? 0)!==osc.level) level.push([i,osc.level]);
    if (sign!==previous) edges.push(i);
    previous=sign;
  }
  for (const [actual,expected] of [[freq,expectedFreq],[level,expectedLevel]]) {
    assert.deepEqual(actual.map(v=>v[1]),expected.map(v=>v[1]),mode);
    actual.forEach(([t],i)=>assert.ok(Math.abs(t-expected[i][0])<=4,mode+' timing '+t+' vs '+expected[i][0]));
  }
  // Compare a full wave period within every stable, audible frequency interval.
  const refEdges=changes('Y').map(r=>r[0]);
  for (let i=0;i<freq.length;i++) {
    const from=freq[i][0]+5,to=Math.min(freq[i+1]?.[0] ?? stop-5,level.find(r=>!r[1])?.[0] ?? stop-5)-5;
    const period=es=>{const j=es.findIndex(t=>t>=from);return j>=0 && es[j+2]<to ? es[j+2]-es[j] : null;};
    const reference=period(refEdges),actual=period(edges);
    if (reference!==null && actual!==null) assert.ok(Math.abs(reference-actual)<=2,mode+' wave period');
  }
}
console.log(cases.length+' Square 1 sweep cases match NR10, pitch, waveform periods and mute timing.');

// Compare the driver's programmed pitch separately from the hardware sweep.
for (const raw of [19,27,55,63]) for (const control of ['bend','lfo']) {
  const mode='square1-60-2-sweep-'+raw+'-'+control;
  const csv=execFileSync(process.execPath,[capture,archive,'01b Title.minigsf','18','1',mode],
    {encoding:'utf8',stdio:['ignore','pipe','pipe']});
  const rows=csv.trim().split('\n').map(line=>line.split(','));
  const writes=rows.filter(r=>r[1]==='Q' && +r[0]>500000);
  const base=+writes[0][0],commands=new Map();
  let low;
  for (const [clock,,reg,data] of writes) {
    const frame=Math.round((clock-base)/280896);
    if (+reg===4) low=+data;
    if (+reg===5 && frame<28) commands.set(frame,{pitch:low+256*(+data&7),clock:+clock,gate:!!(+data&128)});
  }
  const chip=new Mp2kInstrument({trackPresetsOnly:true});
  chip.trackSamples[0]={type:'square1',duty:2,sweep:raw};
  chip.trackControls[0].bendRange=12;
  const a=new Int8Array(chip.frameLength),b=new Int8Array(a.length),states=new Array(a.length);
  const snapshots=new Map();
  let previous;
  for (let f=0;f<28;f++) {
    if (!f || f===20) chip.noteOn(f+1,0,60,8,127);
    if (f===4 && control==='lfo') chip.setPitchLfo(0,17,32);
    if ((f===4 && control==='bend') || f===8 || f===12) {
      chip.setTrackControl(0,'bend',f===12?0:-32);
    }
    if (f===16) chip.setPitchLfo(0,control==='lfo'?17:0,0);
    chip.render(a,b,states);
    const voice=states[0],command=commands.get(f);
    const changed=voice.id!==previous?.id || voice.pitchWrite!==previous?.pitchWrite;
    assert.equal(changed,!!command,mode+' pitch write frame '+f);
    if (command) {
      assert.equal(2048-Math.round(131072/voice.hz),command.pitch,mode+' programmed pitch '+f);
      assert.equal(voice.id!==previous?.id,command.gate,mode+' trigger '+f);
      snapshots.set(Math.round(command.clock*48000/16777216),voice);
    }
    previous=voice;
  }
  const osc=new SquareOutput();
  const first=Math.min(...snapshots.keys()),end=+rows.filter(r=>r[1]==='Z').at(-1)[2]-5;
  const frequencies=[],levels=[];
  let voice=null;
  for (let i=0;i<end;i++) {
    voice=snapshots.get(i) ?? voice;
    osc.next(voice,48000);
    if (i<first) continue;
    if (frequencies.at(-1)?.[1]!==osc.frequency) frequencies.push([i,osc.frequency]);
    if (levels.at(-1)?.[1]!==osc.level) levels.push([i,osc.level]);
  }
  for (const [op,actual] of [['F',frequencies],['V',levels]]) {
    const ref=rows.filter(r=>r[1]===op && +r[0]>=first-4 && +r[0]<end).map(r=>[+r[0],+r[3]]);
    assert.deepEqual(actual.map(r=>r[1]),ref.map(r=>r[1]),mode+' '+op);
    actual.forEach(([sample],i)=>assert.ok(Math.abs(sample-ref[i][0])<=4,mode+' '+op+' sample '+sample));
  }
}
console.log('8 combined Square 1 sweep cases match programmed pitch, hardware frequency and audible level.');

// Change the drum's input key independently of the child descriptor's play key.
for (const input of [62,64]) for (const playKey of [60,67]) {
  const mode='kit-square1-'+input+'-'+playKey;
  const csv=execFileSync(process.execPath,[capture,archive,'01b Title.minigsf','16','1',mode],
    {encoding:'utf8',stdio:['ignore','pipe','pipe']});
  const rows=csv.trim().split('\n').map(row=>row.split(','));
  const writes=rows.filter(([clock,event])=>event==='Q' && +clock>500000);
  const reg=addr=>Number(writes.find(([, ,r])=>Number(r)===addr)[3]);
  const chip=new Mp2kInstrument({trackPresetsOnly:true});
  chip.trackSamples[0]={keys:{[input]:{playKey,sample:{type:'square1',duty:2,sweep:0x1b}}}};
  chip.noteOn(1,0,input,8,127);
  chip.advance();
  const voice=chip.square;
  assert.equal(reg(0),voice.sweep);
  assert.equal(reg(2)>>6,voice.duty);
  const period=2048-Math.round(131072/voice.hz);
  assert.equal(reg(4)+((reg(5)&7)<<8),period,mode+' initial pitch');
  const frequencies=rows.filter(r=>r[1]==='F' && +r[3]>0).map(r=>Number(r[3]));
  assert.deepEqual(frequencies.slice(0,2),[period,period-(period>>3)],mode+' first downward sweep');
  const levels=writes.filter(r=>+r[2]===3);
  assert.deepEqual(levels.map(r=>Number(r[3])),[248,8],mode+' envelope key-on/off');
  assert.equal(Math.round((levels[1][0]-levels[0][0])/280896),8,mode+' input key-off');
  chip.releaseNotes(0,0,input);
  chip.advance();
  assert.ok(!chip.square);
}
console.log('Four Square 1 drum mappings match initial pitch, duty, NR10 and first sweep step.');
