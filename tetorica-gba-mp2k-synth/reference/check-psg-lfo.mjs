// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {Mp2kInstrument} from '../instrument.mjs';
import {waveShapes} from '../pcm-wave.mjs';

const archive=process.argv[2];
if (!archive) throw Error('Pass the Klonoa GSF ZIP path');
const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
let matched=0;
for (const [index,type] of ['square1','square2','wave','noise'].entries()) {
  for (const [speed,depth] of [[8,4],[17,32],[64,63]]) for (const gate of ['hold','gap']) {
    const mode=['psg-lfo',index+1,speed,depth,gate].join('-');
    const csv=execFileSync(process.execPath,[capture,archive,'01b Title.minigsf','36','1',mode],
      {encoding:'utf8',stdio:['ignore','pipe','pipe']});
    const writes=csv.trim().split('\n').map(row=>row.split(',')).filter(row=>row[1]==='P' && +row[0]>500000);
    const base=+writes[0][0],frames=new Map();
    for (const [clock,,byte,data] of writes) {
      const f=Math.round((clock-base)/280896),write=frames.get(f) ?? {};
      if (+byte===0) write.low=+data;
      else {write.high=+data&7; if (+data&128) write.trigger=true;}
      frames.set(f,write);
    }
    const chip=new Mp2kInstrument({trackPresetsOnly:true});
    chip.trackSamples[0]={type,duty:2,width:15,points:waveShapes.stairs,
      adsr:{attack:0,decay:0,sustain:8,release:0}};
    const a=new Int8Array(chip.frameLength),b=new Int8Array(a.length);
    const outputs=Array.from({length:4},()=>new Array(a.length));
    const reg={};
    let previousTrigger;
    for (let f=0;f<64;f++) {
      if (f===0 || f===35 || f===51) chip.setPitchLfo(0,speed,depth);
      if (f===0 || f===12) chip.noteOn(f+1,0,67,8,127);
      if (gate==='gap' && f===5) chip.noteOff(1);
      if (f===19) chip.trackControls[0].bend=23;
      if (f===27) chip.setPitchLfo(0,speed,0);
      if (f===43) chip.setPitchLfo(0,0,depth);
      chip.render(a,b,...outputs);
      const voice=outputs[index][0],write=frames.get(f),label=mode+' frame '+f;
      Object.assign(reg,write);
      if (gate==='gap' && f>=5 && f<12) {assert.ok(!voice,label);continue;}
      assert.equal(!!write?.trigger,f===0 || f===12,label+' reference trigger');
      const trigger=index===2 ? voice.id : voice.trigger;
      if (f!==0 && f!==12) assert.equal(trigger,previousTrigger,label+' synth trigger');
      previousTrigger=trigger;
      const actual=index===3 ? voice.nr43 : 2048-Math.round((index===2?65536:131072)/voice.hz);
      assert.equal(actual,index===3 ? reg.low : reg.low+256*reg.high,label);
      matched++;
    }
  }
}
console.log('24 PSG vibrato cases matched '+matched+' sounding updates, including restart and held bend.');
