import test from 'node:test';
import assert from 'node:assert/strict';
import {createDefaultPreset,encodeBase64,decodeBase64} from './preset.js';
import {writeSample,readSample} from './adpcm_sample_document.js';

test('OPNA sample ZIP preserves only the selected 32-byte pages and their playback settings',async()=>{
  const sound=createDefaultPreset();
  const bytes=Uint8Array.from({length:128},(_,i)=>i);
  Object.assign(sound.adpcm,{data:encodeBase64(bytes),address:256,start:288,end:352,sampleRate:12345.67,
    repeat:true,rootNote:51,left:false,right:true,volume:91});
  const result=await readSample(writeSample(sound));
  assert.deepEqual(result.adpcm,{...sound.adpcm,address:288,data:encodeBase64(bytes.slice(32,96))});
  assert.deepEqual(decodeBase64(result.adpcm.data),bytes.slice(32,96));
  await assert.rejects(readSample(new Uint8Array(0)));
});
