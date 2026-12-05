// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {Mp2kInstrument} from '../instrument.mjs';
import {resolveSplit} from '../pcm-files.mjs';
import {waveShapes} from '../pcm-wave.mjs';
import {loopWave} from './stimulus.mjs';

const archive=process.argv[2];
if (!archive) throw Error('Pass the Klonoa GSF ZIP path');
const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
for (const firstOff of ['pcm','wave']) {
  const csv=execFileSync(process.execPath,[capture,archive,'01b Title.minigsf','16','1','split-wave-'+firstOff+'-off'],
    {encoding:'utf8',stdio:['ignore','pipe','pipe']});
  const windows=new Map(csv.trim().split('\n').map(line=>{
    const [end,event,wave,pcm,,,nr32]=line.split(',');
    assert.equal(event,'M');
    return [+end,{active:[+pcm>0,+wave>0],nr32:+nr32}];
  }));
  const chip=new Mp2kInstrument({trackPresetsOnly:true});
  chip.reverbDepth=0;
  chip.trackSamples[0]=resolveSplit({version:1,ranges:[
    {low:0,high:59,preset:'/bass.wav.json'}, {low:60,high:127,wave:waveShapes.stairs}
  ]},()=>({samples:Int8Array.from([...loopWave,99]),rate:13379,rootKey:60,loop:true,loopStart:2,
    adsr:{attack:255,decay:255,sustain:255,release:0}}));
  const a=new Int8Array(chip.frameLength),b=new Int8Array(a.length);
  const offKeys=firstOff==='pcm' ? [59,60] : [60,59];
  const phases=[[true,false],[true,true],[offKeys[0]!==59,offKeys[0]!==60],[false,false]];
  for (let phase=0;phase<4;phase++) {
    if (phase<2) chip.noteOn(phase+1,0,59+phase,0,127);
    else chip.releaseNotes(0,0,offKeys[phase-2]);
    for (let frame=0;frame<8;frame++) chip.render(a,b);
    const window=windows.get([6144,12288,18432,25600][phase]);
    assert.deepEqual(window.active,phases[phase],firstOff+' reference phase '+phase);
    if (window.active[1]) assert.equal(window.nr32,0x40);
    assert.deepEqual([a.some(Boolean),!!chip.psgVoices[2]],window.active,firstOff+' Synth phase '+phase);
  }
  console.log('B3 PCM + C4 Wave, '+firstOff+' released first: all four gate states matched.');
}
