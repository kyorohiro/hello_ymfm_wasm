// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {Mp2kInstrument,clockHz} from '../instrument.mjs';
import {SquareOutput} from '../pcm-square.mjs';
import {NoiseOutput} from '../pcm-noise.mjs';
import {WaveOutput,waveShapes,waveVolumeCode} from '../pcm-wave.mjs';

const archive=process.argv[2];
if (!archive) throw Error('Pass the Klonoa GSF ZIP path');
const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
let frames=0;
for (const [index,type] of ['square1','square2','wave','noise'].entries()) {
  for (const keys of [false,true]) for (const [axis,constant,velocity,sustain] of [
    ['pan',127,127,8],['pan',17,50,15],['vol',64,127,11],['vol',0,73,8],
  ]) {
    const mode=['psg-gain',index+1,axis,constant,velocity,sustain].join('-')+(keys?'-keys':'');
    const csv=execFileSync(process.execPath,[capture,archive,'01b Title.minigsf','110','1',mode],
      {encoding:'utf8',stdio:['ignore','pipe','pipe']});
    const rows=csv.trim().split('\n').map(line=>line.split(','));
    const writes=rows.filter(r=>r[1]==='G');
    const base=Number(writes.find(r=>+r[2]===129 && +r[0]>500000)[0]);
    const expected=new Map();
    for (const [clock,,addr,value] of writes) {
      const frame=Math.round((clock-base)/280896);
      if (frame>=0) {
        const state=expected.get(frame) ?? {};
        state[addr==='129'?'route':'reg']=Number(value);
        expected.set(frame,state);
      }
    }
    const chip=new Mp2kInstrument({trackPresetsOnly:true});
    chip.trackSamples[0]={type,duty:2,width:0,points:waveShapes.stairs,adsr:{attack:0,decay:0,sustain,release:0}};
    const controls=chip.trackControls[0];
    if (axis==='pan') controls.volume=constant;
    else controls.pan=constant;
    const peaks=rows.filter(r=>r[1]==='S');
    let observedFrames=0;
    for (let f=0;f<=256;f++) {
      if (f && !(f%2)) controls[axis==='pan'?'pan':'volume']=f/2-1;
      if (!f || (keys && !(f%2))) chip.noteOn(f+1,0,67,8,velocity);
      chip.advance();
      const voice=chip.psgVoices[index];
      const state=expected.get(f);
      if (!state) continue;
      observedFrames++;
      assert.equal(voice.route<<index,state.route,mode+' route frame '+f);
      const reg=index===2 ? waveVolumeCode(voice.env.level) : voice.register;
      assert.equal(reg,state.reg,mode+' level frame '+f);
      if (axis==='pan' && constant===127) {
        const start=(base+(f+0.3)*280896)*48000/clockHz;
        const row=peaks.find(r=>Number(r[0])>=start+128);
        assert.ok(row);
        // SkyEmu's local l/r accumulators use the low/high NR51 bits respectively.
        assert.equal(+row[2]>0,!!(voice.route&1),mode+' low routing bit '+f);
        assert.equal(+row[3]>0,!!(voice.route&16),mode+' high routing bit '+f);
      }
    }
    assert.ok(observedFrames>=129,mode+' incomplete sweep');
    frames+=observedFrames;
  }
}
console.log('32 PSG control sweeps matched across '+frames+' observed driver updates.');

for (const [index,type] of ['square1','square2','wave','noise'].entries()) {
  for (const stage of ['attack','decay','release']) for (const axis of ['pan','vol']) {
    const mode=['psg-gain',index+1,stage,axis].join('-');
    const csv=execFileSync(process.execPath,[capture,archive,'01b Title.minigsf','64','1',mode],
      {encoding:'utf8',stdio:['ignore','pipe','pipe']});
    const rows=csv.trim().split('\n').map(line=>line.split(','));
    const base=Number(rows.find(r=>r[1]==='G' && +r[2]===129 && +r[0]>500000)[0]);
    const updates=new Map();
    for (const [clock,op,addr,value] of rows) {
      if (+clock<base || (op!=='G' && op!=='T')) continue;
      const f=Math.round((clock-base)/280896);
      const change=updates.get(f) ?? {};
      change[op==='T'?'trigger':+addr===129?'route':'register']=+value;
      updates.set(f,change);
    }
    const chip=new Mp2kInstrument({trackPresetsOnly:true});
    chip.trackSamples[0]={type,duty:2,width:0,points:waveShapes.stairs,
      adsr:{attack:stage==='attack'?3:0,decay:stage==='decay'?3:0,sustain:stage==='decay'?4:8,release:4}};
    const a=new Int8Array(chip.frameLength),b=new Int8Array(a.length);
    const outputs=Array.from({length:4},()=>new Array(a.length));
    const expected={};
    const peaks=new Map(rows.filter(r=>r[1]==='S').map(r=>[+r[0],[+r[2],+r[3]]]));
    const osc=index===2 ? new WaveOutput() : index===3 ? new NoiseOutput() : new SquareOutput();
    const sampleAt=f=>Math.round((base+f*280896)*48000/clockHz);
    for (let s=0;s<sampleAt(0);s++) osc.next(null,48000);
    let lastTrigger,windows=0;
    for (let f=0;f<140;f++) {
      if (!f) chip.noteOn(1,0,67,8,127);
      if (f===(stage==='release'?2:107)) chip.noteOff(1);
      if (f===5 || f===11) {
        if (axis==='pan') chip.trackControls[0].pan=f===5?0:127;
        else chip.trackControls[0].volume=f===5?32:80;
      }
      chip.render(a,b,...outputs);
      const voice=outputs[index][0],change=updates.get(f);
      Object.assign(expected,change);
      const label=mode+' frame '+f;
      if (voice) assert.equal(voice.route<<index,expected.route,label+' route');
      if (index!==2 || voice) assert.equal(index===2?waveVolumeCode(voice.waveLevel):voice?.register ?? 8,expected.register,label+' level');
      if (index!==2 && voice) assert.equal(voice.trigger!==lastTrigger,!!change?.trigger,label+' trigger');
      lastTrigger=voice?.trigger;
      // Compare stable 128-sample windows, clear of CPU-write and 64 Hz edges.
      let peak=0;
      for (let s=sampleAt(f);s<sampleAt(f+1);s++) {
        peak=Math.max(peak,Math.abs(osc.next(voice,48000)));
        const end=s+1;
        if (end%128) continue;
        const ref=peaks.get(end);
        if (end-256>=sampleAt(f) && end+128<=sampleAt(f+1) &&
            ref.every((v,i)=>v===peaks.get(end-128)?.[i] && v===peaks.get(end+128)?.[i])) {
          for (const [i,mask] of [1,16].entries()) {
            const routedPeak=voice?.route&mask ? peak : 0;
            assert.equal(routedPeak>0,ref[i]>0,label+' stereo lane '+i);
            if (index!==2) assert.ok(Math.abs(routedPeak/4-ref[i])<0.00001,label+' scaled peak '+i);
          }
          windows++;
        }
        peak=0;
      }
    }
    assert.ok(windows>100,mode+' stereo coverage');
    assert.ok(updates.has(5) && updates.has(11),mode);
  }
}
console.log('24 attack, decay and release control changes match held register values and routing.');
