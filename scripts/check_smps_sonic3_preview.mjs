// SPDX-License-Identifier: BSD-3-Clause
// Local retail folder only. Retain aggregate counts, never PCM or song data.
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {sonic3Folder} from '../docs/synth-smps/sonic3_folder.js';
import {instructionView} from '../docs/synth-smps/instructions.js';
import {sonic3Edit} from '../docs/synth-smps/sonic3_edit.js';
import {headerFields} from '../docs/synth-smps/header_editor.js';
import {startClock} from '../docs/synth-smps/clock.js';
import {renderFrame} from '../docs/synth-smps/audio.js';
import {createYm2612} from '../docs/js/ym2612.js';
import {SegaPSG} from '../docs/js/segapsg.js';
import ymFactory from '../docs/generated/ym2612_wasm.js';
import psgFactory from '../docs/generated/segapsg_wasm.js';

const root=process.argv[2];
const folder=await sonic3Folder(readdirSync(root,{recursive:true}).map(name=>[
  name.replaceAll('\\','/'),{arrayBuffer:()=>readFileSync(join(root,name))}
]));
assert.equal(folder.songs.size,50);
const wasm=id=>({wasmBinary:readFileSync(new URL('../docs/generated/'+id+'_wasm.wasm',import.meta.url))});
const chip=await createYm2612(ymFactory,wasm('ym2612'));
const psg=await SegaPSG.create({moduleFactory:psgFactory,moduleOptions:wasm('segapsg'),sampleRate:chip.sampleRate()});
let tracks=0,audible=0,frames=0,dac=0;
try {
  for(const [musicId,item] of folder.songs) {
    for(const {label} of item.tracks) {
      const view=instructionView(item,label,item.bytes.length);
      assert.ok(Buffer.from(view.assemble(view.text)).equals(item.bytes));
      tracks++;
    }
    const edit=sonic3Edit(folder,musicId);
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
  console.log({tracks,audible,frames,dac});
  assert.ok(dac>0);
  assert.equal(audible,50);
} finally {
  chip.dispose();
  psg.dispose();
}
