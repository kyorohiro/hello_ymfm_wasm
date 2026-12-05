// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {Mp2kInstrument,clockHz} from '../instrument.mjs';
import {waveShapes} from '../pcm-wave.mjs';

let Processor;
globalThis.AudioWorkletProcessor=class {port={postMessage(){}}};
globalThis.registerProcessor=(_,value)=>{Processor=value;};
await import('../worklet.mjs');

const archive=process.argv[2];
if (!archive) throw Error('Pass the Klonoa GSF ZIP path');
const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
function compare(i,type,release,priority,first,bg=null) {
  const twoPlayers=bg!==null;
  const earlyKey=!twoPlayers || first===bg ? 67 : 72;
  const lateKey=earlyKey===67 ? 72 : 67;
  const leftTrack=twoPlayers ? bg : first;
  const mode=twoPlayers
    ? ['players',bg?'fx-first':'bg-first','psg',i+1,first===bg?'bg':'fx',release?'release':'hold',priority].join('-')
    : ['psg-priority',i+1,release?'release':'hold',priority,first?'second':'first'].join('-');
  const csv=execFileSync(process.execPath,[capture,archive,'01b Title.minigsf','24','1',mode],
    {encoding:'utf8',stdio:['ignore','pipe','pipe']});
  const rows=csv.trim().split('\n').map(l=>l.split(','));
  const base=Number(rows.find(r=>r[1]==='G' && +r[2]===129 && +r[3]===((first===leftTrack?16:1)<<i))[0]);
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
  const processor=twoPlayers ? new Processor() : null;
  const chip=processor?.chip ?? new Mp2kInstrument({trackPresetsOnly:true});
  for (const track of [0,1]) {
    chip.trackSamples[track]={type,duty:2,width:15,points:waveShapes.stairs,adsr:{attack:0,decay:0,sustain:8,release:twoPlayers?1:3}};
    chip.setTrackControl(track,'pan',track===leftTrack?0:127);
  }
  if (!twoPlayers) {chip.advance();chip.advance();} // RAM priority setup.
  let replaced=false;
  const lateOff=twoPlayers?12:16;
  const earlyOff=release?4:twoPlayers?24:12;
  if (twoPlayers) {
    for (const player of [0,1]) {
      const early=player===first;
      const events=[{frame:0,track:0,control:'pan',value:player===leftTrack?0:127},
        {frame:early?0:8,track:0,key:early?earlyKey:lateKey,id:early?1:2,velocity:127,priority:early?8:priority,sound:0},
        {frame:early?earlyOff:lateOff,track:0,key:early?earlyKey:lateKey,id:early?1:2,off:true}];
      if (player===bg) events.push({frame:32,track:0,key:75,id:3,priority:bg===first?8:priority,velocity:127,sound:0},
        {frame:36,track:0,key:75,id:3,off:true});
      processor.port.onmessage({data:{type:'schedule',sequence:player+1,owner:player+1,effect:player===1,
        sounds:new Map([[0,chip.trackSamples[player]]]),events,endFrame:47}});
    }
  }
  const ref={},slot={};
  for (let f=0;f<48;f++) {
    if (twoPlayers) chip.render(new Int8Array(224),new Int8Array(224));
    else {
      if (!f) chip.noteOn(1,first,earlyKey,8,127);
      if (f===earlyOff) chip.releaseNotes(0,first,earlyKey);
      if (f===8) chip.noteOn(2,1-first,lateKey,priority,127);
      if (f===lateOff) chip.releaseNotes(0,1-first,lateKey);
      chip.advance();
    }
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
      const player=twoPlayers ? voice.track/16 : voice.track;
      assert.equal(player,ref.route===(16<<i)?leftTrack:1-leftTrack,label+' owner');
      if (i!==2) assert.equal(voice.register,ref.level,label+' envelope');
      assert.equal(peak[player===leftTrack?0:1],0,label+' inactive side');
    } else assert.deepEqual(peak,[0,0],label+' idle');
    if (f===8) {
      assert.ok(peak.some(v=>v>0),label+' audible decision');
      replaced=voice.track!==(twoPlayers?first*16:first);
      assert.equal(replaced,release || first===1 || priority>8,label+' arbitration');
    }
    if (twoPlayers && replaced && f>=21 && f<32) assert.equal(slot.status,0,label+' no automatic return');
    if (twoPlayers && f===32) {
      assert.equal(slot.key,75,label+' next BGM key-on');
      assert.ok(peak.some(v=>v>0),label+' audible BGM restart');
    }
    if (f===47) assert.equal(voice,null,label+' final release');
  }
  return Number(replaced);
}
for (const twoPlayers of [false,true]) {
  let cases=0,replacements=0;
  for (const [i,type] of ['square1','square2','wave','noise'].entries()) {
    for (const release of [false,true]) for (const priority of [2,8,12]) for (const first of [0,1]) {
      for (const bg of twoPlayers?[0,1]:[null]) {
        replacements+=compare(i,type,release,priority,first,bg);
        cases++;
      }
    }
  }
  console.log(cases+' PSG priority cases ('+(twoPlayers?'two players':'one player')+'), '+replacements+' replacements.');
}
