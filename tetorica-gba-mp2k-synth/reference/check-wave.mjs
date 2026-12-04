// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {Mp2kInstrument,clockHz} from '../instrument.mjs';
import {waveShapes,WaveOutput} from '../pcm-wave.mjs';

const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
const [klonoa,guilty]=process.argv.slice(2);
if (!klonoa) throw Error('Pass Klonoa ZIP and optionally Guilty Gear ZIP');
for (const [archive,name] of [[klonoa,'01b Title.minigsf'],[guilty,'01 Soul Dealer.minigsf']]) {
  if (!archive) continue;
  for (const mode of ['switch','repeat','duet']) {
    const rows=execFileSync(process.execPath,[capture,archive,name,'28','1','wave-'+mode],
      {encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim().split('\n').map(line=>line.split(','));
    const writes=rows.filter(r=>r[1]==='W');
    const duet=mode==='duet';
    const base=Number(duet ? rows.find(r=>r[1]==='Q' && r[2]==='2')[0] : writes.find(r=>r[2]==='144')[0]);
    const frame=t=>Math.round((t-base)/280896);
    const loads=writes.filter(r=>+r[2]>=144);
    const chip=new Mp2kInstrument({trackPresetsOnly:true});
    const wave=points=>({type:'wave',points});
    chip.trackSamples[0]=duet ? {type:'square1',duty:2} : wave(waveShapes.stairs);
    chip.trackSamples[1]=wave(waveShapes.triangle);
    const gates=[],samples=[];
    let active=false,lastPoints,firstVoice;
    for (let f=0;f<=19;f++) {
      if (!f) chip.noteOn(1,0,60);
      if (f===4 && duet) chip.noteOn(2,1,48);
      if (f===4 && mode==='switch') chip.trackSamples[0]=wave(waveShapes.triangle);
      if (f===8) chip.noteOff(1);
      if (!duet && f===10) chip.noteOn(3,0,60);
      if (f===12 && duet) chip.noteOff(2);
      if (f===18 && !duet) chip.noteOff(3);
      chip.advance();
      const voice=chip.psgVoices[2];
      firstVoice ??= voice;
      if (duet) assert.equal(!!chip.square,f<8);
      if (active!==!!voice) gates.push([f,!!voice]);
      active=!!voice;
      if (voice && voice.points!==lastPoints) {
        for (let i=0;i<32;i+=2) samples.push([f,144+i/2,16*voice.points[i]+voice.points[i+1]]);
        lastPoints=voice.points;
      }
    }
    assert.deepEqual(samples,loads.map(r=>[frame(r[0]),+r[2],+r[3]]));
    const changes=rows.filter(r=>r[1]==='N' && +r[0]>0);
    let prior=false;
    const refGates=[];
    for (const [t,,,value] of changes) {
      const sounding=+value>=0;
      if (sounding!==prior) refGates.push([frame(t*clockHz/48000),sounding]);
      prior=sounding;
    }
    assert.deepEqual(gates,refGates);
    if (!duet) {
      const oscillator=new WaveOutput();
      const voice=firstVoice;
      const generated=[];
      for (let s=0;s<500;s++) {
        const n=8+8*oscillator.next(voice,48000);
        if (generated.at(-1)?.[1]!==n) generated.push([s,n]);
      }
      const start=Number(changes[0][0]);
      for (const [i,[s,n]] of generated.entries()) {
        assert.equal(n,Number(changes[i][3]));
        assert.ok(Math.abs(s-(changes[i][0]-start))<=4);
      }
    }
  }
  console.log(name+' Wave RAM bytes, held/same/changed program, waveform steps and independent gates match.');
}
