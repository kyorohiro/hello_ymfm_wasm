// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {captureTrace} from './trace.mjs';
import {pcmEnvelopeGains} from '../pcm-gain.mjs';

const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
const [archive,emerald]=process.argv.slice(2);
if (!archive) throw Error('Pass the Fire Emblem AE7J GSF ZIP');
const track='000a Chapter Introduction.minigsf';
let checked=0;
const cases=[
  'plain-0','pitch-0','volume-0','pan-0','pan-1','pan-4',
  'pan-0-repeat-left','pan-0-repeat-right','pan-0-repeat-odd','pan-4-repeat-odd'
];
for (const mode of cases) {
  const delay=Number(mode.split('-')[1]);
  const stimulus='chapter-'+(mode.includes('-repeat')?mode:mode+'-repeat');
  const trace=captureTrace(archive,track,1,stimulus,36);
  const raw=execFileSync(process.execPath,[capture,archive,track,'75','1',stimulus,'--scan-song'],{encoding:'utf8',stdio:['ignore','pipe','pipe']});
  const snapshots=new Map(raw.trim().split('\n').map(line=>{
    const row=line.split(',').map(Number);
    return [row[0],row];
  }));
  const odd=mode.endsWith('odd');
  const initialPan=mode.endsWith('left')?0:mode.endsWith('right')?127:64;
  let offset=0;
  for (let frame=0;frame<72;frame++) {
    // Hold the previous pan during the note's delay. The phase restarts
    // when modulation resumes after the gap.
    const age=frame<48?frame:frame-48;
    if (mode.startsWith('pan') && age>=delay) {
      const phase=(((delay===0?frame:age)-delay+1)*(odd?17:16))%256;
      const triangle=phase<64?phase:phase<192?128-phase:phase-256;
      offset=(triangle*(odd?31:32))>>6;
    }
    const pan=(frame<24?initialPan:32)*2+offset;
    // Track gains are stored as bytes before velocity and instrument pan.
    const right=((95*pan)>>7)&255, left=((95*(255-pan))>>7)&255;
    const voiceRight=(right*127*128)>>14, voiceLeft=(left*127*127)>>14;
    if (frame<32 || frame>=48) {
      const row=snapshots.get(frame+3);
      assert.ok(row,mode+' missing active slot at update '+frame);
      assert.deepEqual(row.slice(7,9),[voiceRight,voiceLeft],mode+' slot gains at '+frame);
      const expectedTarget=mode.startsWith('pan')?2:mode.startsWith('volume')?1:0;
      assert.equal(row[13],expectedTarget);
      assert.equal(row[16],delay);
      if (mode.startsWith('volume') && frame===3) assert.equal(row[14],32);
    }
    const gain=pcmEnvelopeGains({right:voiceRight,left:voiceLeft},255,13);
    for (const [side,level] of [['A',gain.right],['B',gain.left]]) {
      const expected=frame>=32 && frame<48?0:(127*level)>>8;
      const start=480+frame*224;
      const samples=trace[side].slice(start,start+224);
      assert.equal(samples.length,224);
      assert.ok(samples.every(sample=>sample.value===expected),
        mode+' '+side+' frame '+frame+' expected '+expected+' got '+samples[0].value);
      checked+=samples.length;
    }
  }
}
console.log('AE7J: ten stereo controls, pan marker, release and reattack; '+checked+' FIFO bytes matched.');

if (emerald) {
  for (const mode of ['plain-0','speed-depth-0','delay-4','target-0']) {
    const trace=captureTrace(emerald,'01 Match Call Registration.minigsf',1,'emerald-'+mode,24);
    const audible=mode==='plain-0' || mode==='speed-depth-0';
    for (const side of [trace.A,trace.B]) {
      assert.equal(side.length,13472);
      assert.equal(side.some(sample=>sample.value!==0),audible,mode);
    }
  }
  console.log('BPEE: four stereo controls checked.');
}
