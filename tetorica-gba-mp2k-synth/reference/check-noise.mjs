// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {Mp2kInstrument,clockHz} from '../instrument.mjs';
import {NoiseOutput,noiseRegister} from '../pcm-noise.mjs';

const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
const archive=process.argv[2];
if (!archive) throw Error('Pass the Klonoa GSF ZIP path');
function trace(key,width,gate,blocks) {
  const mode=['noise',key,width===7?1:0,gate].join('-');
  return execFileSync(process.execPath,[capture,archive,'01b Title.minigsf',String(blocks),'1',mode],
    {encoding:'utf8',stdio:['ignore','pipe','pipe'],maxBuffer:12*1024*1024}).trim().split('\n')
    .map(l=>l.split(',').map((v,i)=>i===1?v:Number(v)));
}
for (let key=0;key<128;key++) {
  const writes=trace(key,15,'short',4).filter(r=>r[1]==='D' && r[2]===124);
  assert.equal(writes.at(-1)[3],noiseRegister(key,15),'key '+key);
}
for (const key of [48,67,72,84]) for (const width of [7,15]) for (const gate of ['short','long','env']) {
  const rows=trace(key,width,gate,90);
  const writes=rows.filter(r=>r[1]==='D'),base=writes.find(r=>r[2]===120)[0];
  const chip=new Mp2kInstrument({trackPresetsOnly:true});
  chip.trackSamples[0]={type:'noise',width,adsr:gate==='env'?{attack:1,decay:2,sustain:5,release:3}:undefined};
  const off=gate==='short'?8:96;
  const registers=[],states=[];
  for (let f=0;f<130;f++) {
    if (!f) chip.noteOn(1,0,key,8,127);
    if (f===off) chip.noteOff(1);
    chip.advance();
    const v=chip.psgVoices[3],reg=v?.env.register ?? 8;
    if (registers.at(-1)?.[1]!==reg) {
      registers.push([f,reg]);
      states.push(v ? {id:v.id,nr43:v.nr43,register:reg} : null);
    }
  }
  assert.equal(states[0].nr43,writes.filter(r=>r[2]===124).at(-1)[3]);
  assert.deepEqual(registers,writes.filter(r=>r[0]>=base && r[2]===121)
    .map(r=>[Math.round((r[0]-base)/280896),r[3]]));
  const starts=writes.filter(r=>r[0]>=base && r[2]===125 && (r[3]&128))
    .map(r=>Math.round(r[0]*48000/clockHz));
  const osc=new NoiseOutput(),edges=[],levels=[];
  let n=0,voice=null,last=0;
  for (let t=0;t<starts.at(-1)+100;t++) {
    if (t===starts[n]) voice=states[n++];
    const sign=Math.sign(osc.next(voice,48000));
    if ((levels.at(-1)?.[1] ?? 0)!==osc.level) levels.push([t,osc.level]);
    if (sign!==last) edges.push(t);
    last=sign;
  }
  const expected=rows.filter(r=>r[1]==='E' && r[0]>0);
  assert.deepEqual(levels.map(e=>e[1]),expected.map(r=>r[3]));
  levels.forEach(([t],i)=>assert.ok(Math.abs(t-expected[i][0])<=4,'envelope timing'));
  if (gate==='short') {
    const ref=rows.filter(r=>r[1]==='B');
    for (let i=0;i<40;i++) assert.ok(Math.abs((ref[i][0]-ref[0][0])-(edges[i]-edges[0]))<=5,
      'noise edges '+[key,width,i,ref[i][0]-ref[0][0],edges[i]-edges[0]]);
  }
}
console.log('128 noise keys, 24 mode/gate cases: NR43, envelope writes, levels and initial noise edges match.');

const duet=new Mp2kInstrument({trackPresetsOnly:true});
duet.trackSamples[0]={type:'wave',points:Array(32).fill(12)};
duet.trackSamples[1]={type:'noise',width:7};
duet.noteOn(10,0,48);
duet.noteOn(11,1,67);
duet.advance();
assert.equal(duet.psgVoices[2].id,10);
assert.equal(duet.psgVoices[3].nr43,0x2d);
duet.noteOff(11);
duet.advance();
assert.equal(duet.psgVoices[2].id,10);
assert.equal(duet.psgVoices[3],null);
