// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';

test('Direct Sound holds signed bytes across render blocks and silences the tail after the final tick',async()=>{
  let Preview;
  const events=[];
  const source=await readFile(new URL('./direct_sound_processor.js',import.meta.url),'utf8');
  vm.runInNewContext(source,{sampleRate:48000,
    AudioWorkletProcessor:class {port={postMessage:value=>events.push(value)};},
    registerProcessor(name,ctor){Preview=ctor;}
  });
  const voice=new Preview({processorOptions:{samples:Int8Array.of(-128,64,127),rate:32000,left:false,right:true}});
  const block=()=>[new Float32Array(3),new Float32Array(3)];
  const first=block();
  assert.equal(voice.process([], [first]),true);
  assert.deepEqual([...first[0]],[0,0,0]);
  assert.deepEqual([...first[1]],[-1,-1,.5]);
  voice.port.onmessage({data:{left:true,right:false}});
  const last=block();
  assert.equal(voice.process([], [last]),false);
  assert.deepEqual([...last[0]],[127/128,127/128,0]);
  assert.deepEqual([...last[1]],[0,0,0]);
  assert.deepEqual(events,['ended']);
});
