// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {Mp2kInstrument,clockHz} from '../instrument.mjs';
import {waveShapes,waveVolumeCode} from '../pcm-wave.mjs';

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
      const reg=index===2 ? waveVolumeCode(voice.env.level) : voice.env.register;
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
