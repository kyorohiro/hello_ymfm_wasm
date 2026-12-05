// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {Mp2kInstrument,clockHz} from '../instrument.mjs';
import {demoFiles} from '../pcm-demo.mjs';
import {NoiseOutput,noiseRegister} from '../pcm-noise.mjs';

const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
const [archive,guilty]=process.argv.slice(2);
if (!archive) throw Error('Pass the Klonoa GSF ZIP path');
function trace(key,width,gate,blocks,mode=['noise',key,width===7?1:0,gate].join('-'),
    source=archive,track='01b Title.minigsf') {
  return execFileSync(process.execPath,[capture,source,track,String(blocks),'1',mode],
    {encoding:'utf8',stdio:['ignore','pipe','pipe'],maxBuffer:12*1024*1024}).trim().split('\n')
    .map(l=>l.split(',').map((v,i)=>i===1?v:Number(v)));
}
for (const [source,track] of [[archive,'01b Title.minigsf'],[guilty,'01 Soul Dealer.minigsf']]) {
  if (!source) continue;
  for (let key=0;key<128;key++) {
    const rows=trace(key,15,'short',4,undefined,source,track);
    const pitch=rows.filter(r=>r[1]==='D' && r[2]===124).at(-1);
    const label=track+' key '+key;
    assert.ok(pitch,label+' missing NR43 write');
    // The second reference image had one nonzero entry across the same 128-key scan.
    const expected=track==='01b Title.minigsf' ? noiseRegister(key,15) : (key===56 ? 0x54 : 0);
    assert.equal(pitch[3],expected,label+' NR43');
    assert.ok(rows.some(r=>r[1]==='D' && r[0]>=pitch[0] && r[2]===125 && (r[3]&128)),label+' trigger');
    assert.ok(rows.some(r=>r[1]==='E' && r[3]>0),label+' active noise level');
  }
}
for (const key of [48,67,72,84]) for (const width of [7,15]) for (const gate of ['short','long','env']) {
  checkEnvelope(key,width,gate);
}
function checkEnvelope(key,width,gate,kit) {
  const mode=kit && ['kit-noise',kit.input,key,width,'hats'].join('-');
  const rows=trace(key,width,gate,90,mode);
  const writes=rows.filter(r=>r[1]==='D'),base=writes.find(r=>r[2]===120)[0];
  const chip=new Mp2kInstrument({trackPresetsOnly:true});
  const sample={type:'noise',width,adsr:kit?.adsr ?? (gate==='env'?{attack:1,decay:2,sustain:5,release:3}:undefined)};
  chip.trackSamples[0]=kit ? {keys:{[kit.input]:{playKey:key,sample}}} : sample;
  const off=gate==='short'?8:96;
  const registers=[],states=[];
  for (let f=0;f<130;f++) {
    if (!f) chip.noteOn(1,0,kit?.input ?? key,8,127);
    if (f===off) chip.releaseNotes(0,0,kit?.input ?? key);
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
  if (gate==='short' && !kit) {
    const ref=rows.filter(r=>r[1]==='B');
    for (let i=0;i<40;i++) assert.ok(Math.abs((ref[i][0]-ref[0][0])-(edges[i]-edges[0]))<=5,
      'noise edges '+[key,width,i,ref[i][0]-ref[0][0],edges[i]-edges[0]]);
  }
}
console.log('128 noise keys, 24 mode/gate cases: NR43, envelope writes, levels and initial noise edges match.');

const hats=demoFiles().get('demo-noise-hats.json').keys;
for (const input of [62,64]) {
  const {playKey,noiseWidth,adsr}=hats[input];
  assert.equal(playKey,67);
  assert.equal(noiseWidth,15);
  checkEnvelope(playKey,noiseWidth,'short',{input,adsr});
}
console.log('Two mapped Noise hat envelopes match reference register writes and audible levels through release.');

// Vary the input note independently of the drum tone's own playback key.
for (const [input,playKey] of [[62,67],[64,67],[64,72]]) for (const width of [7,15]) {
  const mode=['kit-noise',input,playKey,width].join('-');
  const csv=execFileSync(process.execPath,[capture,archive,'01b Title.minigsf','12','1',mode],
    {encoding:'utf8',stdio:['ignore','pipe','pipe']});
  const rows=csv.trim().split('\n').map(line=>line.split(','));
  const chip=new Mp2kInstrument({trackPresetsOnly:true});
  chip.trackSamples[0]={keys:{[input]:{playKey,sample:{type:'noise',width}}}};
  chip.noteOn(1,0,input,8,127);
  chip.advance();
  const nr43=Number(rows.filter(r=>r[1]==='D' && +r[2]===124).at(-1)[3]);
  assert.equal(nr43,(playKey===67?0x25:0x14)|(width===7?8:0),mode);
  assert.equal(chip.psgVoices[3].nr43,nr43,mode);
  const levels=rows.filter(r=>r[1]==='E');
  assert.deepEqual(levels.map(r=>+r[3]),[0,15,0],mode+' gate');
  const triggers=rows.filter(r=>r[1]==='D' && +r[2]===125 && (+r[3]&128)).slice(-2);
  assert.equal(Math.round((triggers[1][0]-triggers[0][0])/280896),8,mode+' gate updates');
  for (const [index,trigger] of triggers.entries()) {
    assert.ok(Math.abs(levels[index+1][0]-trigger[0]*48000/clockHz)<=4,mode+' audible gate');
  }
  for (let f=1;f<8;f++) chip.advance();
  chip.releaseNotes(0,0,input);
  chip.advance();
  assert.equal(chip.psgVoices[3],null,mode+' input key off');
}
console.log('Noise drum kit: three independent key mappings × two widths match NR43 and input-key release.');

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
