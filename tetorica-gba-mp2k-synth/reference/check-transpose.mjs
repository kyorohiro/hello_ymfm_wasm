// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {Mp2kInstrument} from '../instrument.mjs';
import {commandPreview} from '../pcm-commands.mjs';
import {waveShapes} from '../pcm-wave.mjs';
import {captureTrace} from './trace.mjs';
import {loopStart,loopWave} from './stimulus.mjs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const archive=process.argv[2],track='01b Title.minigsf';
if (!archive) throw Error('Pass the Klonoa GSF ZIP path');
for (const kind of ['low','drum','fixed','root','wave','retrigger']) {
  const mode='transpose-'+kind;
  const reference=captureTrace(archive,track,1,mode,18);
  const chip=new Mp2kInstrument({trackPresetsOnly:true});
  chip.reverbDepth=0;
  const drum=kind==='drum',wave=kind==='wave';
  const key=drum ? 62 : wave ? 60 : 59;
  const sample=wave ? {type:'wave',points:waveShapes.stairs,adsr:{attack:0,decay:0,sustain:8,release:0}} :
    {samples:Int8Array.from([...loopWave,99]),rate:13379,rootKey:kind==='root'?48:60,loop:true,loopStart,
      playbackRate:kind==='fixed'?'fixed':'pitched',adsr:{attack:255,decay:255,sustain:255,release:drum?128:0}};
  chip.trackSamples[0]={keys:{[key]:{sample,playKey:drum?67:key}}};
  const a=new Int8Array(reference.A.length),b=new Int8Array(a.length),periods=[];
  const pitch=drum?'Dn3':wave?'Cn3':'Bn2';
  const commands=[
    'KEYSH +1','TUNE 0','TIE '+pitch+', v127','W08','TUNE +16','W08',
    'KEYSH -2','TUNE -32','BEND +32','W08',kind==='retrigger'?'KEYSH +12':'KEYSH 0',kind==='retrigger'?'TUNE +32':'TUNE 0','BEND 0','W08','EOT '+pitch
  ];
  if (kind==='retrigger') commands.push('W02','TIE '+pitch+', v127','W04','EOT '+pitch);
  const {tracks:[sequence]}=commandPreview({version:1,commandTracks:[commands.join('\n')]});
  let at=480;
  for (let tick=0;tick<=38;tick++) {
    for (const n of sequence.notes) if (tick===n.tick+n.duration) chip.releaseNotes(0,0,n.note);
    for (const c of sequence.changes) if (tick===c.tick) chip.setTrackControl(0,c.control,c.value);
    for (const n of sequence.notes) if (tick===n.tick) chip.noteOn(1,0,n.note,0,n.velocity);
    const end=at+chip.frameLength;
    chip.render(a.subarray(at,end),b.subarray(at,end));
    if (wave && tick<32 && tick%8===7) periods.push(2048-Math.round(65536/chip.psgVoices[2].hz));
    at=end;
  }
  chip.render(a.subarray(at),b.subarray(at));
  for (const [side,actual] of [['A',a],['B',b]]) {
    const mismatch=actual.findIndex((v,i)=>v!==reference[side][i].value);
    assert.equal(mismatch,-1,mode+' FIFO '+side+' first difference at '+mismatch);
  }
  if (wave) {
    const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
    const rows=execFileSync(process.execPath,[capture,archive,track,'18','1',mode+'-regs'],{encoding:'utf8'});
    let low,first;
    const observed=new Map();
    for (const line of rows.trim().split('\n')) {
      const [clock,event,byte,data]=line.split(',');
      if (event!=='P') continue;
      first??=Number(clock);
      if (+byte===0) low=+data;
      else observed.set(Math.round((clock-first)/280896),low+256*(data&7));
    }
    assert.deepEqual([...observed],periods.map((p,i)=>[8*i,p]));
  }
  console.log(mode,2*a.length,'FIFO bytes matched',wave?periods:reference.pitch);
}
