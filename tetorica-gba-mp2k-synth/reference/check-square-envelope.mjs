// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {SquareOutput} from '../pcm-square.mjs';
import {Mp2kInstrument} from '../instrument.mjs';
const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
const archive=process.argv[2];
if (!archive) throw Error('Pass the Klonoa GSF ZIP path');
const cases=[];
for (let n=0;n<=7;n++) cases.push([n,0,9,0,'long'],[0,n,4,0,'long'],[0,0,15,n,'short']);
for (let s=0;s<=15;s++) cases.push([1,2,s,3,'long']);
cases.push([2,0,6,1,'short'],[3,3,8,3,'long'],[0,2,5,4,'again']);
for (const square of [1,2]) for (const [attack,decay,sustain,release,gate] of cases) {
  const mode=['square'+square+'-60-2-env',attack,decay,sustain,release,gate].join('-');
  const rows=execFileSync(process.execPath,[capture,archive,'01b Title.minigsf','100','1',mode],
    {encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim().split('\n').map(l=>l.split(','));
  const base=Number(rows.find(r=>r[1]==='Q' && Number(r[2])===(square===1?2:8))[0]);
  const off=gate==='short'?8:96;
  const duration=gate==='again'?160:off+96;
  const writes=rows.filter(r=>r[1]==='Q' && Number(r[2])===(square===1?3:9) && r[0]>=base)
    .map(r=>[Math.round((r[0]-base)/280896),Number(r[3])]).filter(([f])=>f<duration);
  const chip=new Mp2kInstrument({trackPresetsOnly:true});
  chip.trackSamples[0]={type:'square'+square,duty:2,adsr:{attack,decay,sustain,release}};
  let register,id;
  const got=[];
  const levels=rows.filter(r=>r[1]===(square===1?'V':'H')).map(r=>[Number(r[0]),Number(r[3])]);
  const rate=48000,osc=new SquareOutput();
  // For the hardware-level comparison use the actual CPU trigger times.
  // A two-sample shift across a 64 Hz edge changes the first step by a tick.
  const triggers=rows.filter(r=>r[1]===(square===1?'Z':'J') && +r[0]>=base).map(r=>Number(r[2]));
  const snapshots=[];
  for (let f=0;f<duration;f++) {
    if (!f || (gate==='again' && f===99)) chip.noteOn(f+1,0,60,8,127);
    if (f===off) chip.noteOff(1);
    chip.advance();
    const v=chip.squares[square-1], next=v?.env.register ?? 8;
    if (next!==register || id!==v?.id) got.push([f,next]);
    if (next!==register || id!==v?.id) snapshots.push(v ? {id:v.id,duty:v.duty,hz:v.hz,register:next} : null);
    register=next;id=v?.id;
  }
  assert.deepEqual(got,writes,mode);
  const end=triggers[0]+Math.round(duration*280896*rate/16777216);
  let edge=0,trigger=0,applied=null;
  for (let sample=0;sample<end;sample++) {
    while (trigger<snapshots.length && sample>=triggers[trigger]) applied=snapshots[trigger++];
    osc.next(applied,rate);
    while (edge+1<levels.length && levels[edge+1][0]<=sample) edge++;
    if (sample-levels[edge][0]>32 && (levels[edge+1]?.[0] ?? Infinity)-sample>32)
      assert.equal(osc.level,levels[edge][1],mode+' PSG level at sample '+sample);
  }
  assert.equal(trigger,snapshots.length,mode+' triggers');
}
console.log(cases.length+' ADSR cases per square match envelope writes and stable hardware levels.');
