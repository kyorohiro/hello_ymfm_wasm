// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {Mp2kInstrument,clockHz} from '../instrument.mjs';
import {waveShapes} from '../pcm-wave.mjs';

const archive=process.argv[2];
if (!archive) throw Error('Pass the Klonoa GSF ZIP path');
const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
let cases=0,replacements=0;
for (const [i,type] of ['square1','square2','wave','noise'].entries()) {
  for (const release of [false,true]) for (const priority of [2,8,12]) for (const first of [0,1]) {
    const mode=['psg-priority',i+1,release?'release':'hold',priority,first?'second':'first'].join('-');
    const csv=execFileSync(process.execPath,[capture,archive,'01b Title.minigsf','24','1',mode],
      {encoding:'utf8',stdio:['ignore','pipe','pipe']});
    const rows=csv.trim().split('\n').map(l=>l.split(','));
    const base=Number(rows.find(r=>r[1]==='G' && +r[2]===129 && +r[3]===(16<<i))[0]);
    const frame=t=>Math.round((t-base)/280896);
    const changes=new Map(),slots=new Map(),peaks=new Map();
    for (const [time,event,addr,value,priorityByte] of rows) {
      if (event==='C') slots.set(frame(+time),{status:+addr,key:+value,priority:+priorityByte});
      if (event==='S') peaks.set(+time,[+addr,+value]);
      if (event!=='G' || +time<base) continue;
      const f=frame(+time),write=changes.get(f) ?? {};
      write[+addr===129?'route':'level']=+value;
      changes.set(f,write);
    }
    const chip=new Mp2kInstrument({trackPresetsOnly:true});
    for (const track of [0,1]) {
      chip.trackSamples[track]={type,duty:2,width:15,points:waveShapes.stairs,adsr:{attack:0,decay:0,sustain:8,release:3}};
      chip.setTrackControl(track,'pan',track===first?0:127);
    }
    chip.advance();chip.advance(); // Two initialization frames before note 1.
    const ref={},slot={};
    for (let f=0;f<48;f++) {
      if (!f) chip.noteOn(1,first,67,8,127);
      if (f===(release?4:12)) chip.releaseNotes(0,first,67);
      if (f===8) chip.noteOn(2,1-first,72,priority,127);
      if (f===16) chip.releaseNotes(0,1-first,72);
      chip.advance();
      Object.assign(ref,changes.get(f));
      Object.assign(slot,slots.get(f));
      const voice=chip.psgVoices[i],label=mode+' frame '+f;
      assert.equal(!!voice,!!slot.status,label+' live slot');
      if (voice) {
        assert.equal(voice.key,slot.key,label+' key');
        assert.equal(voice.priority,slot.priority,label+' priority');
        assert.equal(voice.env.stage==='release',!!(slot.status&64),label+' release');
      }
      const end=Math.ceil(((base+(f+0.55)*280896)*48000/clockHz)/128)*128;
      const peak=peaks.get(end);
      assert.ok(peak,label+' missing stereo window');
      if (voice) {
        assert.equal(voice.route<<i,ref.route,label+' routing');
        assert.equal(voice.track,ref.route===(16<<i)?first:1-first,label+' owner');
        if (i!==2) assert.equal(voice.register,ref.level,label+' envelope');
        assert.equal(peak[voice.track===first?0:1],0,label+' inactive side');
      } else assert.deepEqual(peak,[0,0],label+' idle');
      if (f===8) {
        assert.ok(peak.some(v=>v>0),label+' audible decision');
        if (voice.track!==first) replacements++;
      }
      if (f===47) assert.equal(voice,null,label+' final release');
    }
    cases++;
  }
}
console.log(cases+' PSG priority cases matched routing, ownership and release; '+replacements+' replacements.');
