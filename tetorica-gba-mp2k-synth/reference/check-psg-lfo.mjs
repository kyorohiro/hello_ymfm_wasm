// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {Mp2kInstrument} from '../instrument.mjs';
import {waveShapes,waveVolumeCode} from '../pcm-wave.mjs';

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

// Read NR33/NR34 independently of NR32 so a muted attack still has a measurable pitch.
for (const speed of [8,16]) for (const delay of [0,1,4,12]) for (const gate of ['held','overlap']) {
  const mode='psg-lfo-3-delay-'+[speed,delay,gate].join('-');
  const csv=execFileSync(process.execPath,[capture,archive,'01b Title.minigsf','36','1',mode],{encoding:'utf8'});
  const rows=csv.trim().split('\n').map(line=>line.split(','));
  const firstTrigger=rows.find(([clock,event,byte,value])=>+clock>500000 && event==='P' && +byte===1 && (+value&128));
  assert.ok(firstTrigger,mode+' missing first Wave trigger');
  const writes=new Map();
  for (const [clock,event,byte,value] of rows) {
    const frame=Math.round((Number(clock)-Number(firstTrigger[0]))/280896);
    if (frame<0 || (event!=='P' && !(event==='G' && +byte===0x73))) continue;
    const write=writes.get(frame) ?? {};
    if (event==='G') write.volume=+value;
    else if (+byte===0) write.low=+value;
    else {
      write.high=+value&7;
      if (+value&128) write.trigger=true;
    }
    writes.set(frame,write);
  }
  const chip=new Mp2kInstrument({trackPresetsOnly:true});
  chip.trackSamples[0]={type:'wave',points:waveShapes.stairs,adsr:{attack:2,decay:0,sustain:8,release:2}};
  chip.setPitchLfo(0,speed,8);
  const a=new Int8Array(chip.frameLength),b=new Int8Array(a.length);
  const outputs=Array.from({length:4},()=>new Array(a.length));
  const registers={};
  for (let frame=0;frame<48;frame++) {
    const attack=frame===0 || (gate==='overlap' && frame===13);
    if (attack) chip.noteOn(frame+1,0,frame===0 ? 60 : 64,8,127);
    chip.render(a,b,...outputs);
    const voice=outputs[2][0],write=writes.get(frame);
    const label=mode+' frame '+frame;
    Object.assign(registers,write);
    assert.equal(!!write?.trigger,attack,label+' trigger');
    assert.equal(voice.id,gate==='overlap' && frame>=13 ? 14 : 1,label+' voice');
    assert.equal(2048-Math.round(65536/voice.hz),registers.low+256*registers.high,label+' pitch');
    assert.equal(waveVolumeCode(voice.waveLevel),registers.volume,label+' NR32');
    if (attack) assert.equal(write.volume,0,label+' attack starts muted');
  }
}
console.log('16 mid-note Wave delay conditions matched pitch, trigger and NR32 over 768 updates.');
