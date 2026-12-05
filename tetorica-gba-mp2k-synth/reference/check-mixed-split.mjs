// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {Mp2kInstrument} from '../instrument.mjs';
import {resolveSplit} from '../pcm-files.mjs';
import {waveShapes} from '../pcm-wave.mjs';
import {captureTrace} from './trace.mjs';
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

for (const sound of [{square:1,duty:2},{square:2,duty:2},{noiseWidth:7},{noiseWidth:15}]) {
  const noise=!!sound.noiseWidth,channel=noise ? 3 : sound.square-1;
  const [first,second]=noise ? [72,74] : [60,64];
  const mode=noise ? 'split-noise'+sound.noiseWidth : 'split-square'+sound.square;
  const track='01b Title.minigsf';
  const fifo=captureTrace(archive,track,1,mode,16);
  const csv=execFileSync(process.execPath,[capture,archive,track,'16','1',mode+'-regs'],{encoding:'utf8',stdio:['ignore','pipe','pipe']});
  const triggers=[];
  let low,envelope;
  for (const row of csv.trim().split('\n')) {
    const [clock,event,byte,data]=row.split(',');
    if (+clock<500000) continue;
    if (noise && event==='G' && +byte===0x79) envelope=+data;
    if (event!=='P') continue;
    if (+byte===0) low=+data;
    else if (+data&128) triggers.push({clock:+clock,period:low+256*(+data&7),envelope});
  }
  const chip=new Mp2kInstrument({trackPresetsOnly:true});
  chip.reverbDepth=0;
  chip.trackSamples[0]=resolveSplit({version:1,ranges:[
    {low:0,high:59,preset:'/bass.wav.json'},{low:60,high:127,...sound,adsr:{attack:0,decay:0,sustain:8,release:0}}
  ]},()=>({samples:Int8Array.from([...loopWave,99]),rate:13379,rootKey:60,loop:true,loopStart:2,
    adsr:{attack:255,decay:255,sustain:255,release:0}}));
  const a=new Int8Array(fifo.A.length),b=new Int8Array(a.length);
  assert.ok(a.length>=480+24*chip.frameLength);
  const periods=[];
  for (let f=0,start=480;start<a.length;f++,start+=chip.frameLength) {
    if (f===0 || f===4 || f===8) chip.noteOn(f+1,0,f===0?59:f===4?first:second,0,127);
    if (f===12 || f===16 || f===20) chip.releaseNotes(0,0,f===12?first:f===16?second:59);
    const end=Math.min(a.length,start+chip.frameLength);
    chip.render(a.subarray(start,end),b.subarray(start,end));
    const voice=chip.psgVoices[channel];
    assert.equal(voice?.key,f<4 || f>=16 ? undefined : f<8 ? first : second);
    if (f===4 || f===8) periods.push(noise ? voice.nr43 : 2048-Math.round(131072/voice.hz));
    assert.equal(a.subarray(start,end).some(Boolean),f<20);
  }
  if (noise) assert.deepEqual(triggers.map(t=>t.envelope),[0x88,0x88,8],mode+' NR42 at trigger');
  // Key-off silences the PSG voice via a final hardware trigger.
  assert.deepEqual(triggers.map(t=>Math.round((t.clock-triggers[0].clock)/280896)),[0,4,12]);
  assert.deepEqual(triggers.slice(0,2).map(t=>t.period),periods);
  for (const [side,actual] of [['A',a],['B',b]]) assert.deepEqual(actual,Int8Array.from(fifo[side],e=>e.value));
  console.log(mode+': keys '+first+'/'+second+' register values '+periods.join('/')+' and '+2*a.length+' PCM FIFO bytes matched.');
}
