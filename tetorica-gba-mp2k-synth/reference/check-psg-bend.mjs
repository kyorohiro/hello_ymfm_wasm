// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {Mp2kInstrument} from '../instrument.mjs';
import {waveShapes} from '../pcm-wave.mjs';

const archive=process.argv[2];
if (!archive) throw Error('Pass the Klonoa GSF ZIP path');
const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
let count=0;
for (const [index,type] of ['square1','square2','wave','noise'].entries()) {
  for (const [key,range] of [[12,12],[24,2],[36,2],[60,2],[67,1],[75,12],[84,12],[96,24],[64,64]]) {
    const mode=['psg-bend',index+1,key,range].join('-');
    const csv=execFileSync(process.execPath,[capture,archive,'01b Title.minigsf','60','1',mode],
      {encoding:'utf8',stdio:['ignore','pipe','pipe']});
    const writes=csv.trim().split('\n').map(line=>line.split(',')).filter(r=>r[1]==='P' && +r[0]>500000);
    const base=Number(writes[0][0]),frames=new Map();
    for (const [clock,,offset,data] of writes) {
      const f=Math.round((clock-base)/280896);
      const state=frames.get(f) ?? {};
      if (+offset===0) state.low=+data;
      else {state.high=+data&7; if (+data&128) state.trigger=true;}
      frames.set(f,state);
    }
    const chip=new Mp2kInstrument({trackPresetsOnly:true});
    chip.trackSamples[0]={type,duty:2,width:15,points:waveShapes.stairs,
      adsr:{attack:0,decay:0,sustain:8,release:0}};
    const controls=chip.trackControls[0];
    controls.bendRange=range;
    const fifo=new Int8Array(chip.frameLength),right=new Int8Array(fifo.length);
    const outputs=Array.from({length:4},()=>new Array(fifo.length));
    const bends=[0,32,-17,...Array.from({length:128},(_,i)=>i-64),0,32,32,32];
    chip.noteOn(1,0,key,8,127);
    let trigger;
    for (const [f,bend] of bends.entries()) {
      controls.bend=bend;
      if (f===133) controls.bendRange=12;
      if (f===134) controls.bendRange=0;
      chip.render(fifo,right,...outputs);
      const voice=outputs[index][0],ref=frames.get(f);
      const observed=index===3 ? ref.low : ref.low+256*ref.high;
      const actual=index===3 ? voice.nr43 : 2048-Math.round((index===2?65536:131072)/voice.hz);
      assert.equal(actual,observed,mode+' frame '+f);
      assert.equal(!!ref.trigger,f===0,mode+' reference trigger '+f);
      if (f) assert.equal(index===2 ? voice.id : voice.trigger,trigger);
      trigger=index===2 ? voice.id : voice.trigger;
      count++;
    }
  }
}
console.log(count+' PSG pitch writes matched, including held bend range changes and trigger bits.');
