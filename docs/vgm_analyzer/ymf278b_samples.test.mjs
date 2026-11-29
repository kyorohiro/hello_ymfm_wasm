import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createYmf278bSamples,decodeYmf278bSample} from './ymf278b_samples.js';
import {extractSamples,exportSamples,listSamples} from './sample_core.js';
import {renderSamplePreview} from './sample_render.js';
const fixture=name=>readFileSync(new URL(`../../test/fixtures/ymf278b-${name}.vgm`,import.meta.url));
const write=(s,r,v,t=0)=>s.apply({type:'ymf278b-write',port:2,register:r,value:v},t);
function load(s,offset,data){s.apply({type:'opl-sample-data',chip:'ymf278b',chipIndex:0,offset,data:Uint8Array.from(data)},0);}
test('OPL4 embedded and external samples agree; missing ROM is explicit; WAV and inventory work',async()=>{
 const a=await extractSamples(fixture('embedded'));
 assert.equal(a.samples.length,1);assert.equal(a.samples[0].frameCount,256);assert.equal(a.events[0].rate,22050);
 const rom=new Uint8Array(0x200000);rom.set([0,1,0,0,0,255,0,0,0xf0,0,0x0f,0]);rom.set(a.samples[0].data,256);
 const b=await extractSamples(fixture('external'),{roms:{ymf278bWave:rom}});
 assert.deepEqual(a.samples[0].data,b.samples[0].data);
 const missing=await extractSamples(fixture('external'));assert.equal(missing.samples.length,0);assert(missing.warnings.some(w=>/header missing/.test(w)));
 const pcm=await renderSamplePreview(a.samples[0],a.events[0]);assert.equal(pcm.left.length,512);assert(pcm.left.some(v=>v!==0));
 const wav=await exportSamples(fixture('external'),{id:1,format:'wav',roms:{ymf278bWave:rom}});assert.equal(new TextDecoder().decode(wav.bytes.slice(0,4)),'RIFF');
 assert.equal((await listSamples(fixture('embedded'))).samples[0].representation,'raw-pcm');
});
test('OPL4 signed PCM packing decodes 8, 12, and 16 bit extrema',()=>{
 for(const [format,data,expected] of [[8,[128,127],[-1,127/128]],[12,[128,0xf0,127],[-1,2047/2048]],[16,[128,0,127,255],[-1,32767/32768]]])
  assert.deepEqual([...decodeYmf278bSample({format,frameCount:2,data:Uint8Array.from(data)})],expected);
});
test('OPL4 banked headers latch on low wave write; key-on snapshots preserve RAM versions and rates',()=>{
 const s=createYmf278bSamples(33868800);
 load(s,0x80000,[0,1,0,0,1,255,254,0,0,0,0,0]);load(s,256,[1,2]);
 write(s,2,4);write(s,0x20,1);write(s,8,128); // wave384, header bank1
 write(s,0x38,0x10);write(s,0x68,128);
 write(s,0x68,0,100);load(s,256,[3,4]);write(s,0x38,0xf0);write(s,0x68,128,200);s.finish(300);
 assert.equal(s.samples.length,2);assert.deepEqual([...s.samples[0].data],[1,2]);assert.deepEqual([...s.samples[1].data],[3,4]);
 assert.equal(s.samples[0].loopStart,1);assert.equal(s.events[0].rate,44100);assert.equal(s.events[1].rate,11025);
 assert.equal(s.events[0].endTime,100);assert.equal(s.events[1].startTime,200);
});
test('OPL4 partial data cannot be previewed and malformed external ROM is rejected',async()=>{
 const s=createYmf278bSamples(33868800);load(s,0,[0,1,0,0,0,255,254,0,0,0,0,0]);load(s,256,[1]);write(s,8,0);write(s,0x68,128);
 assert.equal(s.samples[0].data,null);await assert.rejects(renderSamplePreview(s.samples[0],s.events[0]),/missing/);
 assert.throws(()=>createYmf278bSamples(33868800,new Uint8Array(1)),/2097152/);
});

test('PCM monitor preserves latched wave, signed pitch, slot 24 gate and rewind', async()=>{
 const {createOpl4PcmCursor}=await import('./ymf278b_pcm_monitor.js');
 const commands=[0xd0,2,0x37,1,0xd0,2,0x1f,2,0xd0,2,0x37,0,0xd0,2,0x4f,0xf0,
   0xd0,2,0x67,64,0xd0,2,0x7f,0x89,0x70,0xd0,2,0x7f,0,0x66];
 const bytes=new Uint8Array(256+commands.length), header=new DataView(bytes.buffer);
 bytes.set([86,103,109,32]);header.setUint32(8,0x171,true);header.setUint32(0x34,204,true);
 header.setUint32(0x60,33868800,true);bytes.set(commands,256);
 const cursor=createOpl4PcmCursor(bytes);cursor.seek(0);
 assert.deepEqual(cursor.voice(23),{wave:258,oct:-1,fnum:0,rate:11025,level:32,pan:-7});
 assert.equal(cursor.keyed(23),true);assert.equal(cursor.keyed(0),false);
 cursor.seek(1);assert.equal(cursor.keyed(23),false);
 cursor.seek(0);assert.equal(cursor.keyed(23),true);
});

test('live slot preview tracks PCM memory writes while pitch and key gate preserve cached waveforms',()=>{
  const s=createYmf278bSamples(33868800,null,{collectEvents:false});
  load(s,0,[0,1,0,0,0,0xff,0xfe,0,0,0,0,0]);
  load(s,256,[32,128]);write(s,8,0);
  const first=s.preview(0);
  assert.deepEqual([...first.pcm],[.25,-1]);
  write(s,0x68,128);write(s,0x38,0x10);
  assert.equal(s.preview(0),first);
  write(s,2,1);write(s,3,0);write(s,4,1);write(s,5,0);write(s,6,64);
  assert.deepEqual([...s.preview(0).pcm],[.5,-1]);
  assert.deepEqual([...first.pcm],[.25,-1]);
  assert.equal(s.samples.length,0);assert.equal(s.events.length,0);
});

test('importing external Wave ROM restores an already selected wave at the same position',async()=>{
  const {createOpl4PcmCursor}=await import('./ymf278b_pcm_monitor.js');
  let rom=null;
  const cursor=createOpl4PcmCursor(fixture('external'),()=>rom);
  cursor.seek(0);
  assert.equal(cursor.voice(0).wave,0);
  assert.match(cursor.preview(0).label,/yrw801\.rom/);
  rom=new Uint8Array(0x200000);rom.set([0,1,0,0,0,255,0]);rom[256]=128;
  cursor.seek(0);
  assert.equal(cursor.preview(0).pcm.length,160);
  assert.equal(cursor.preview(0).pcm[0],-1);
  assert.equal(cursor.preview(23).pcm,null);
});
