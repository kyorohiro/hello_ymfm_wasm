// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {compileNativeScore} from '../pcm-native-score.mjs';
import {compileNativeBundle} from '../pcm-native-bundle.mjs';
import {zipSync,unzipSync} from '../../docs/playground/vendor/fflate.js';

const [fixture,wasmDir]=process.argv.slice(2);
if (!wasmDir) throw Error('Pass the Native fixture path and the MP2K WASM build directory');
const note=(tick,duration,note)=>({tick,duration,note,velocity:127,priority:8});
const track=(channel,notes)=>({channel,program:channel,notes});
const base={version:1,ppq:24,bpm:150};
const song={...base,patterns:{
  riff:{endTick:8,tracks:[track(0,[note(0,4,48)]),track(1,[note(6,4,72)])]},
  coda:{endTick:8,tracks:[track(0,[note(0,5,55)]),track(1,[note(3,3,67)])]}
},order:[{call:'riff',repeat:3},{call:'coda'}]};
const flat={...base,endTick:32,tracks:[
  track(0,[note(0,4,48),note(8,4,48),note(16,4,48),note(24,5,55)]),
  track(1,[note(6,4,72),note(14,4,72),note(22,4,72),note(27,3,67)])
]};
// These are Synth voices. Only the exported files are visible to either host below.
const source=[
  {samples:Int8Array.from({length:257},(_,i)=>i===256?0:i-128),rate:13379,loop:true,
    loopStart:0,playbackRate:'fixed',rootKey:60,adsr:{attack:255,decay:255,sustain:255,release:128}},
  {type:'square2',duty:2,adsr:{attack:0,decay:0,sustain:8,release:0}}
];
const bundle=song=>unzipSync(zipSync(compileNativeBundle(song,(_,id)=>source[id],224)));
const files=bundle(song);
assert.deepEqual(files,bundle(flat));
const ticks=[0,0,4,6,6,8,10,12,14,16,18,20,22,24,26,27,29,30];
const {default:load}=await import(pathToFileURL(resolve(wasmDir,'mp2k_pcm_wasm.js')));
const w=await load({wasmBinary:await readFile(resolve(wasmDir,'mp2k_pcm_wasm.wasm'))});
function compare(files,stems=false,mapped=false) {
  const json=name=>JSON.parse(new TextDecoder().decode(files[name]));
  const paired=!!files['players.json'];
  const players=paired?json('players.json').players:[{slot:0,group:0,manifest:'voice-group.json'}];
  const line=values=>Buffer.from(values.join(' ')+'\n');
  const parts=[],sequences=[],fifo=[];
  const p=w._mp2k_tracks_create(0,224,48000,4),out=w._malloc(576),samples=[];
  const audio=w._malloc(4*804*4),active=new Set(),writes=[];
  let pos=0;
  function loadPlayer({slot,group,manifest:path}) {
    const manifest=json(path),dir=path.slice(0,path.lastIndexOf('/')+1);
    const bytes=files[dir+manifest.score],events=w._malloc(bytes.length);
    samples.push(events);
    parts.push(line([manifest.programs.length,manifest.updateFrames,manifest.initialTempo]));
    assert.equal(w._mp2k_tracks_player_set_group(p,slot,group),1);
    for (const v of manifest.programs) {
      const {attack,decay,sustain,release}=v.adsr??{},adsr=[attack,decay,sustain,release];
      const loop=v.loopStart??0xffffffff;
      const kind={square1:1,square2:2,wave:3,noise:4,'key-split':5,'drum-kit':6,pcm:v.playbackRate==='fixed'?8:0}[v.type];
      const shape=v.duty??v.width??0;
      parts.push(line([kind,v.program,shape,v.length??0,loop,v.rate1024??v.sweep??0,v.rootKey??0,...adsr.map(x=>x??0)]));
      if (kind===5 || kind===6) {
        const tables=kind===5?[v.map]:[v.map,v.pitches,v.pan];
        const ptrs=tables.map(table=>{
          const bytes=Uint8Array.from(table),ptr=w._malloc(128);
          assert.equal(bytes.length,128);
          samples.push(ptr); parts.push(bytes); w.HEAPU8.set(bytes,ptr);
          return ptr;
        });
        const register=kind===5?w._mp2k_tracks_group_key_split:w._mp2k_tracks_group_drum_kit_pcm_pan;
        assert.equal(register(p,group,v.program,...ptrs),1);
      } else if (kind===1) {
        assert.equal(w._mp2k_tracks_group_square1_program(p,group,v.program,shape,v.sweep,...adsr),1);
      } else if (kind===2 || kind===4) {
        assert.equal(w._mp2k_tracks_group_psg_program(p,group,v.program,kind,shape,...adsr),1);
      } else if (kind===3) {
        const packed=Uint8Array.from({length:16},(_,i)=>v.points[2*i]*16+v.points[2*i+1]);
        parts.push(packed); w.HEAPU8.set(packed,out);
        assert.equal(w._mp2k_tracks_group_wave_program(p,group,v.program,v.program+1,out,...adsr),1);
      } else {
        const data=files[dir+v.file],ptr=w._malloc(data.length);
        samples.push(ptr); parts.push(data); w.HEAPU8.set(data,ptr);
        const args=[p,group,v.program,ptr,v.length,loop];
        const accepted=v.playbackRate==='fixed'?w._mp2k_tracks_group_pcm_program(...args,...adsr):
          w._mp2k_tracks_group_pitched_pcm_program(...args,v.rate1024,v.rootKey,...adsr);
        assert.equal(accepted,1);
      }
    }
    if (paired) parts.push(line([bytes.length/12]));
    parts.push(bytes);
    w.HEAPU8.set(bytes,events);
    const seq=w._mp2k_sequence_create(p,slot,manifest.initialTempo,events,bytes.length/12);
    assert.ok(seq);
    sequences.push(seq);
  }
  try {
    players.forEach(loadPlayer);
    const mode=paired?'compiled-pair':stems?'compiled-score-stems':'compiled-score';
    const native=execFileSync(fixture,[mode],{input:Buffer.concat(parts)});
    const triggers=[];
    for (let frame=0;frame<40;frame++) {
      const count=sequences.reduce((sum,seq)=>sum+w._mp2k_sequence_step(seq),0),n=w._mp2k_tracks_tick_all(p,out);
      if (!paired && !stems) assert.equal(count,ticks.filter(t=>t===frame).length,'dispatch at '+frame);
      assert.equal(w._mp2k_tracks_pcm_render(p,224,out+128,out+352),1);
      const regs=w.HEAPU8.subarray(out,out+2*n);
      for (let i=0;i<regs.length;i+=2) if (regs[i]===0x6d && regs[i+1]&128) triggers.push(frame);
      const data=Buffer.from([count,w._mp2k_tracks_psg_route(p),n,...regs,...w.HEAPU8.subarray(out+128,out+576)]);
      assert.deepEqual(data,native.subarray(pos,pos+data.length),'registers and FIFO at '+frame);
      pos+=data.length;
      if (paired) fifo.push(data.subarray(-448));
      if (stems) {
        for (let i=0;i<regs.length;i+=2) writes.push([regs[i],regs[i+1]]);
        const at=f=>Math.floor(f*48000*280896/16777216);
        const frames=at(frame+1)-at(frame);
        const ptrs=[0,1,2,3].map(ch=>audio+ch*804*4);
        w._mp2k_tracks_psg_render_all(p,frames,...ptrs);
        for (const [ch,ptr] of ptrs.entries()) {
          const view=w.HEAPU8.subarray(ptr,ptr+frames*4);
          if (new Float32Array(view.buffer,view.byteOffset,frames).some(x=>x!==0)) active.add(ch);
          assert.deepEqual(Buffer.from(view),native.subarray(pos,pos+view.length),'PSG '+ch+' at '+frame);
          pos+=view.length;
        }
      }
    }
    assert.equal(pos,native.length);
    if (paired) return fifo;
    if (mapped) {
      assert.ok(active.has(1));
      return createHash('sha256').update(native).digest('hex');
    }
    if (stems) {
      assert.equal(active.size,4);
      assert.ok(writes.some(([addr,value])=>addr===0x60 && value===0x19));
      for (const widthBit of [0,8]) assert.ok(writes.some(([addr,value])=>addr===0x7c && (value&8)===widthBit));
      for (let i=0;i<16;i++) assert.ok(writes.some(([addr,value])=>addr===0x90+i && value===((2*i%16)<<4 | (2*i+1)%16)));
      return;
    }
    // Release may also write the trigger bit. No phase reset at a phrase boundary.
    for (const f of [6,14,22,27]) assert.ok(triggers.includes(f));
    for (const f of [8,16,24]) assert.ok(!triggers.includes(f));
    return createHash('sha256').update(native).digest('hex');
  } finally {
    for (const seq of sequences) w._mp2k_sequence_destroy(seq);
    w._free(audio); w._free(out); w._mp2k_tracks_destroy(p);
    for (const ptr of samples) w._free(ptr);
  }

}
// Fingerprint of the complete prior comparison with host-authored instruments.
const previous='3e3e8f3467b829f4b6d32cc91d89851505fab068dc855b2466387111185abffb';
assert.equal(compare(files),previous);
source[0]={...source[0],playbackRate:'pitched',loop:false,rootKey:48,rate:9600};
assert.notEqual(compare(bundle(song)),previous);
console.log('Repeat ×3 and coda matched the written score: 40 updates, Square 2 writes and 17920 FIFO bytes.');

const env={attack:0,decay:0,sustain:8,release:1};
source.push({type:'square1',duty:1,sweep:0x19,adsr:env},
  {type:'wave',points:Array.from({length:32},(_,i)=>i%16),adsr:env},
  ...[7,15].map(width=>({type:'noise',width,adsr:env})));
const allVoices={...base,endTick:32,tracks:source.map((_,i)=>track(i,[note(i===5?16:0,i===4?12:16,60+i)]))};
compare(bundle(allVoices),true);
console.log('PCM and all four PSG stems matched across 40 updates, including sweep, Wave RAM and both Noise widths.');

// A host-defined control uses explicit SDK program IDs and tables, independent of the exporter.
const pcm={...source[0],loop:true,loopStart:0},square=source[1];
const mappedSong={...base,endTick:32,tracks:[
  {...track(0,[note(0,8,59),note(0,16,60)]),program:8},
  {...track(1,[note(4,16,36),note(4,8,38),note(20,4,39)]),program:9}
]};
const snare={...pcm,samples:Int8Array.from(pcm.samples,(v,i)=>i%3?v:-v)};
source[8]={type:'key-split',keys:{59:{playKey:59,sample:pcm},60:{playKey:60,sample:square}}};
source[9]={type:'drum-kit',keys:{
  36:{playKey:48,sample:{...pcm,drumPan:0}},38:{playKey:72,sample:{...snare,drumPan:127}}
}};
const exported=bundle(mappedSong);
assert.equal(Object.keys(exported).filter(name=>name.endsWith('.pcm')).length,2);
const keyMap=Array(128).fill(255),kitMap=Array(128).fill(255);
const pitches=Array(128).fill(0),pan=Array(128).fill(0);
keyMap[59]=100; keyMap[60]=101; kitMap[36]=100; kitMap[38]=102;
pitches[36]=48; pitches[38]=72; pan[36]=128; pan[38]=255;
const direct={score:'score.bin',initialTempo:compileNativeScore(mappedSong,224).initialTempo,updateFrames:224,programs:[
  {program:100,type:'pcm',file:'host.pcm',length:256,rate1024:9600*1024,rootKey:48,loopStart:0,adsr:pcm.adsr},
  {program:102,type:'pcm',file:'snare.pcm',length:256,rate1024:9600*1024,rootKey:48,loopStart:0,adsr:snare.adsr},
  {program:101,...square},{program:8,type:'key-split',map:keyMap},
  {program:9,type:'drum-kit',map:kitMap,pitches,pan}
]};
const control=()=>compare({'voice-group.json':new TextEncoder().encode(JSON.stringify(direct)),
  'score.bin':compileNativeScore(mappedSong,224).bytes,'host.pcm':new Uint8Array(pcm.samples),'snare.pcm':new Uint8Array(snare.samples)},true,true);
const expected=control();
assert.equal(compare(exported,true,true),expected);
pan[36]=255;
assert.notEqual(control(),expected,'the recorded mix must distinguish the kick pan');
pan[36]=128; pitches[38]=48;
assert.notEqual(control(),expected,'the recorded mix must distinguish the snare pitch');
console.log('Mapped ZIP matched direct SDK registration: B3/C4 split, overlapping kit notes, independent releases and silent unmapped key.');

const bgm={...base,endTick:32,tracks:[{...track(0,[note(0,32,48)]),changes:[{tick:0,control:"pan",value:32}]}]};
const effect={...base,endTick:16,tracks:[{...track(0,[note(8,4,68)]),bank:7,changes:[{tick:0,control:"pan",value:96}]}]};
const pairVoices=[pcm,{...snare,adsr:{...snare.adsr,release:0}}];
const pair=unzipSync(zipSync(compileNativeBundle(bgm,(bank,id)=>{
  assert.equal(id,0); assert.ok([0,7].includes(bank));
  return pairVoices[bank===7?1:0];
},224,effect)));
const mixed=compare(pair);
function directFifo(withEffect) {
  const p=w._mp2k_tracks_create(0,224,48000,4),out=w._malloc(576),ptrs=[],result=[];
  try {
    for (const [slot,v] of pairVoices.entries()) {
      const ptr=w._malloc(257); ptrs.push(ptr); w.HEAPU8.set(v.samples,ptr);
      assert.equal(w._mp2k_tracks_group_pitched_pcm_program(p,slot,0,ptr,256,0,9600*1024,48,255,255,255,v.adsr.release),1);
      assert.equal(w._mp2k_tracks_player_set_group(p,slot,slot),1);
      assert.equal(w._mp2k_tracks_player_select(p,slot,0,0),1);
      assert.equal(w._mp2k_tracks_player_pcm_gain(p,slot,0,127,slot?96:32),1);
    }
    for (let f=0;f<40;f++) {
      if (f===0) w._mp2k_tracks_player_note_on(p,0,0,48,8);
      if (f===8 && withEffect) w._mp2k_tracks_player_note_on(p,1,0,68,8);
      if (f===12 && withEffect) w._mp2k_tracks_player_note_off(p,1,0,68);
      if (f===32) w._mp2k_tracks_player_note_off(p,0,0,48);
      w._mp2k_tracks_tick_all(p,out);
      assert.equal(w._mp2k_tracks_pcm_render(p,224,out+128,out+352),1);
      result.push(Buffer.from(w.HEAPU8.subarray(out+128,out+576)));
    }
    return result;
  } finally {
    w._mp2k_tracks_destroy(p); w._free(out); ptrs.forEach(ptr=>w._free(ptr));
  }
}
assert.deepEqual(mixed,directFifo(true));
const solo=directFifo(false);
assert.deepEqual(mixed.slice(0,8),solo.slice(0,8));
assert.notDeepEqual(mixed.slice(8,12),solo.slice(8,12));
assert.deepEqual(mixed.slice(14),solo.slice(14));
assert.ok(mixed[24].some(x=>x!==0));
assert.notDeepEqual(mixed[24].subarray(0,224),mixed[24].subarray(224));
console.log('Two-player ZIP matched direct SDK calls and resumed the exact bass-only FIFO after the effect.');

// With spare physical slots the same two notes on separate tracks are an
// independent oracle: their ordinary key-based releases cannot collide.
for (const end of [12,28]) {
  const first=note(0,end,60),second={...note(6,12,60),velocity:72};
  const render=tracks=>compare(compileNativeBundle({...base,endTick:36,tracks},
    bank=>pairVoices[bank===7?1:0],224,effect));
  assert.deepEqual(render([track(0,[first,second])]),
    render([track(0,[first]),{channel:1,program:0,notes:[second]}]));
}
console.log('Overlapping same-key PCM matched the separate-track control for both release orders in Native and WASM.');
