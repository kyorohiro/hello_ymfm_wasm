// SPDX-License-Identifier: BSD-3-Clause
// Local retail folder only. Retain aggregate counts, never PCM or song data.
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {sonic3Folder,sonic3LockOn} from '../docs/synth-smps/sonic3_folder.js';
import {instructionView} from '../docs/synth-smps/instructions.js';
import {sonic3Edit} from '../docs/synth-smps/sonic3_edit.js';
import {localVoiceCount} from '../docs/synth-smps/sonic3_sounds.js';
import {sequenceText} from '../docs/synth-smps/project.js';
import {headerFields} from '../docs/synth-smps/header_editor.js';
import {startClock} from '../docs/synth-smps/clock.js';
import {renderFrame} from '../docs/synth-smps/audio.js';
import {createYm2612} from '../docs/js/ym2612.js';
import {SegaPSG} from '../docs/js/segapsg.js';
import ymFactory from '../docs/generated/ym2612_wasm.js';
import psgFactory from '../docs/generated/segapsg_wasm.js';

const root=process.argv[2];
const files=root=>readdirSync(root,{recursive:true}).map(name=>[
  name.replaceAll('\\','/'),{arrayBuffer:()=>readFileSync(join(root,name))}
]);
const folder=process.argv[3]?await sonic3LockOn(files(root),files(process.argv[3])):await sonic3Folder(files(root));
assert.equal(folder.songs.size,folder.lockOn?50:folder.knuckles?29:50);
const wasm=id=>({wasmBinary:readFileSync(new URL('../docs/generated/'+id+'_wasm.wasm',import.meta.url))});
const chip=await createYm2612(ymFactory,wasm('ym2612'));
const psg=await SegaPSG.create({moduleFactory:psgFactory,moduleOptions:wasm('segapsg'),sampleRate:chip.sampleRate()});
const relocation={ok:0,capacity:0,overlap:0};
let tracks=0,audible=0,frames=0,dac=0;
try {
  for(const [musicId,item] of folder.songs) {
    for(const {label} of item.tracks) {
      const view=instructionView(item,label,item.bytes.length);
      assert.ok(Buffer.from(view.assemble(view.text)).equals(item.bytes));
      tracks++;
    }
    const edit=sonic3Edit(folder,musicId);
    const count=localVoiceCount(item,folder);
    assert.equal(count>0,!item.global);
    if(!folder.knuckles && (musicId===0x8d || musicId===0xb2)) {
      assert.equal(count,musicId===0x8d?5:4);
      const draft=item.bytes.slice();
      const pos=item.voice-item.base+(count-1)*25+24;
      draft[pos]^=1;
      edit.text=sequenceText(draft,item.base);
      assert.deepEqual(edit.apply().bytes,draft);
      edit.restore();
      assert.deepEqual(edit.apply().bytes,item.bytes);
      folder.songs.set(musicId,item);
    }
    const source=edit.openTrack('FM1');
    source.draft='+ REST 2\n'+source.text;
    try {
      const resized=edit.apply();
      assert.equal(resized.bytes.length,item.bytes.length);
      assert.equal(resized.voice,item.voice);
      assert.match(edit.openTrack('FM1').text.split('\n')[0],/^\$[A-F0-9]{4}  REST 2(?:  ; shared with .+)?$/);
      edit.restore();
      assert.deepEqual(edit.apply().bytes,item.bytes);
      relocation.ok++;
    } catch(error) {
      if(/^Need [12] more byte/.test(error.message)) relocation.capacity++;
      else if(/Instruction overlaps FM bank/.test(error.message)) relocation.overlap++;
      else throw error;
      assert.equal(folder.songs.get(musicId),item);
      edit.discard();
    }
    const tempo=item.tempo^1;
    edit.text=headerFields(edit.parse(),edit.text).tempo.set(tempo);
    assert.equal(edit.apply().tempo,tempo);
    edit.restore();
    assert.ok(Buffer.from(edit.apply().bytes).equals(item.bytes));
    chip.reset();
    psg.reset();
    const clock=startClock({...item,musicId,folder,psg:true,dac:folder.drums},(r,v,p)=>{
      if(r===0x2a) dac++;
      chip.writeRegister(r,v,p);
    },v=>psg.write(v));
    let peak=0;
    while(!clock.ended && clock.frame<300) {
      const {left,right}=renderFrame(clock,chip,psg);
      for(let i=0;i<left.length;i++) peak=Math.max(peak,Math.abs(left[i]),Math.abs(right[i]));
      frames++;
    }
    assert.ok(Number.isFinite(peak));
    if(peak>0) audible++;
  }
  console.log({tracks,audible,frames,dac,relocation});
  assert.deepEqual(relocation,folder.lockOn?{ok:33,capacity:16,overlap:1}:folder.knuckles?{ok:21,capacity:8,overlap:0}:{ok:32,capacity:16,overlap:2});
  assert.ok(dac>0);
  assert.equal(audible,folder.songs.size);
} finally {
  chip.dispose();
  psg.dispose();
}
