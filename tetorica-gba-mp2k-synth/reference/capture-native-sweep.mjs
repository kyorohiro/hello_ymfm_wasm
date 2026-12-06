// SPDX-License-Identifier: BSD-3-Clause
// Record both the programmed register stream and independent PSG output.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {Mp2kInstrument} from '../instrument.mjs';

const archive=process.argv[2];
if (!archive) throw Error('Pass the local Klonoa GSF ZIP path');
const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
const cases=[];
function record(raw, control) {
  const mode='square1-60-2-sweep-'+raw+(control?'-'+control:'');
  const lines=execFileSync(process.execPath,[capture,archive,'01b Title.minigsf',control?'18':'44','1',mode],
    {encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim().split('\n').map(line=>line.split(','));
  const writes=lines.filter(r=>r[1]==='Q' && +r[0]>500000);
  const groups=new Map();
  for (const [clock,,address,value] of writes) {
    const tick=Math.round((clock-writes[0][0])/280896);
    const group=groups.get(tick) ?? {writes:[]};
    group.at=Math.round(clock*48000/16777216);
    group.writes.push(+address,+value);
    groups.set(tick,group);
  }
  const last=Math.max(...groups.keys());
  const chip=new Mp2kInstrument({trackPresetsOnly:true});
  chip.trackSamples[0]={type:'square1',duty:2,sweep:raw};
  chip.trackControls[0].bendRange=12;
  const commands=[];
  for (let tick=0;tick<=last;tick++) {
    const on=tick===0 || (control && tick===20);
    if (on) chip.noteOn(tick+1,0,60,8,127);
    if (control) {
      if (tick===4 && control==='lfo') chip.setPitchLfo(0,17,32);
      if ((tick===4 && control==='bend') || tick===8 || tick===12) chip.setTrackControl(0,'bend',tick===12?0:-32);
      if (tick===16) chip.setPitchLfo(0,control==='lfo'?17:0,0);
    }
    if (tick===last) chip.noteOff(control?21:1);
    chip.advance();
    const group=groups.get(tick);
    const at=group?.at ?? Math.round(groups.get(0).at+tick*280896*48000/16777216);
    const op=on?'on':tick===last?'off':group?'pitch':'tick';
    commands.push({at,op,period:op==='pitch'?2048-Math.round(131072/chip.square.hz):0,writes:group?.writes ?? []});
  }
  const start=commands[0].at, end=commands.at(-1).at;
  const observed=event=>lines.filter(r=>r[1]===event && +r[0]>=start && +r[0]<end-5)
    .map(r=>[+r[0],+r[3]]);
  const freq=observed('F'), level=observed('V'), edges=observed('Y');
  assert.ok(freq.length && end>start);
  cases.push({raw,control,commands,freq,level,edges});
}
for (const raw of [0,7,8,9,16,24,17,19,27,35,43,55,79,95,111,127,128,145]) record(raw,'');
for (const raw of [19,27,55,63]) for (const control of ['bend','lfo']) record(raw,control);
console.log('[\n'+cases.map(c=>JSON.stringify(c)).join(',\n')+'\n]');
