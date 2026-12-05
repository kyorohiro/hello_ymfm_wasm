// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {Mp2kInstrument} from '../instrument.mjs';
import {resolveSplit} from '../pcm-files.mjs';
import {waveShapes,waveVolumeCode} from '../pcm-wave.mjs';
import {captureTrace} from './trace.mjs';
import {loopWave,loopStart} from './stimulus.mjs';

const archive=process.argv[2],track='01b Title.minigsf',blocks=16;
if (!archive) throw Error('Pass the Klonoa GSF ZIP path');
const script=fileURLToPath(new URL('./capture.mjs',import.meta.url));
for (const [scenario,off] of [
  ['59',[59]],['60',[60]],['71',[71]],['72',[72]],
  ['low-first',[59,60,72]],['wave-first',[60,72,59]],['high-first',[72,59,60]],
  ['low-reverse',[59,72,60]],['wave-reverse',[60,59,72]],['high-reverse',[72,60,59]],
  ['boundary-run',[59,60,71,72]]
]) {
  const mode='regions-'+scenario;
  const fifo=captureTrace(archive,track,1,mode,blocks);
  const csv=execFileSync(process.execPath,[script,archive,track,String(blocks),'1',mode+'-balance'],{encoding:'utf8',stdio:['ignore','pipe','pipe']});
  const windows=new Map(csv.trim().split('\n').map(line=>{
    const [frame,event,wave,pcm,,,nr32]=line.split(',');
    assert.equal(event,'M');
    return [+frame,{wave:+wave>0,pcm:+pcm>0,nr32:+nr32}];
  }));
  const chip=new Mp2kInstrument({trackPresetsOnly:true});
  chip.reverbDepth=0;
  chip.trackSamples[0]=resolveSplit({version:1,ranges:[
    {low:0,high:59,preset:'low'},{low:60,high:71,wave:waveShapes.stairs},{low:72,high:127,preset:'high'}
  ]},path=>({samples:Int8Array.from([...loopWave,99],v=>path==='low'?v:-v),rate:13379,
    rootKey:60,loop:true,loopStart,adsr:{attack:255,decay:255,sustain:255,release:0}}));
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
