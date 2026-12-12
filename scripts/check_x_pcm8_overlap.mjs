// SPDX-License-Identifier: BSD-3-Clause
// Run with an optional local copy of the reference AudioWorklet (see REFERENCES.md).
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {encodeOki6258} from '../docs/js/okim6258synth.js';
import {mdxPlayback} from '../docs/synth-x-fm2151/mdx-playback.js';
import {VgmPlayer} from '../docs/js/vgmplayer.js';
import {Oki6258AudioEngine} from '../docs/js/okim6258audioengine.js';
import factory from '../docs/generated/okim6258_wasm.js';

const rate=15625,outputRate=44100,frames=540*128;
const parts=[0,1].map(part=>{
  const wave=Float32Array.from({length:rate},(_,i)=>{
    const t=i/rate;
    return part ? 0.035*Math.sin(2*Math.PI*98*t)*Math.exp(-2*t)
      : 0.018*(Math.sin(2*Math.PI*957*t)+Math.sin(2*Math.PI*1403*t))*Math.exp(-1.2*t);
  });
  return encodeOki6258({channels:[wave],sampleRate:rate},rate).bytes;
});
const bank=new Uint8Array(768+parts[0].length+parts[1].length);
let address=768;
parts.forEach((bytes,i)=>{
  const table=new DataView(bank.buffer);
  table.setUint32(8*i,address);table.setUint32(8*i+4,bytes.length);
  bank.set(bytes,address);address+=bytes.length;
});
function score(variant,second=9,volume=15){
  const end=[0xf1,0],rest=[95,...end],tracks=Array.from({length:16},()=>rest);
  tracks[0]=[0xe8,0xff,216,...rest];
  const setup=[0xfb,volume,0xfc,3,0xed,4,0xf8,8];
  if(variant.includes('p')) tracks[8]=[...setup,0x80,79,15,...end];
  if(variant.includes('q')) tracks[second]=[...setup,19,0x81,19,55,...end];
  const header=[80,81,13,10,26,75,73,84,0],bytes=Uint8Array.from([...header,...new Uint8Array(34),...tracks.flat()]);
  const view=new DataView(bytes.buffer,header.length);
  let offset=34;
  tracks.forEach((track,i)=>{view.setUint16(2+2*i,offset);offset+=track.length;});
  view.setUint16(0,offset);
  return bytes;
}
async function render(bytes){
  const engine=await Oki6258AudioEngine.create({moduleFactory:factory,clock:8000000,flags:6,outputSampleRate:outputRate});
  try {
    const player=new VgmPlayer(engine),left=new Float32Array(frames),right=new Float32Array(128);
    player.load(mdxPlayback(bytes,bank));player.play();
    for(let i=0;i<frames;i+=128) player.process(left.subarray(i,i+128),right,128);
    return left;
  } finally {engine.dispose();}
}
async function reference(bytes,id){
  let Processor;
  const {promise,resolve}=Promise.withResolvers();
  const context=vm.createContext({sampleRate:outputRate,console,TextDecoder,performance,
    Module:{onRuntimeInitialized:resolve},AudioWorkletProcessor:class {port={postMessage(){}};},
    registerProcessor:(name,ctor)=>{Processor=ctor;}});
  // The worklet has one ESM export for the browser. Evaluate its embedded WASM in
  // a fresh worklet-like realm per run, with its public message/render interface.
  const glue=readFileSync(process.argv[2],'utf8').replace('export default WASMAudioBuffer;','');
  vm.runInContext(glue,context,{filename:'reference-'+id});
  await promise;
  const processor=new Processor(),send=data=>processor.port.onmessage({data});
  send('KIT.PDX');send(bank.buffer);send('MDX');send(bytes.buffer);send('REPLAY');
  const left=new Float32Array(frames),right=new Float32Array(128);
  for(let i=0;i<frames;i+=128) processor.process([],[[left.subarray(i,i+128),right]]);
  return left;
}
function rms(wave,from,to){
  let sum=0;
  for(let i=from;i<to;i++) sum+=wave[i]*wave[i];
  return Math.sqrt(sum/(to-from));
}
async function compare(label,play){
  const p=await play(score('p'),'p'),q=await play(score('q'),'q');
  const pq=await play(score('pq'),'pq');
  const onset=w=>w.findIndex(v=>Math.abs(v)>0.002);
  const delay=onset(q)-onset(p);
  assert.ok(Math.abs(delay-0.2048*outputRate)<16);
  const residual=pq.map((v,i)=>v-p[i]-q[i]);
  const rows=[];
  for(const [from,to] of [[0.08,0.16],[0.28,0.37],[0.52,0.73]]){
    const values=[p,q,pq,residual].map(w=>rms(w,Math.round(from*outputRate),Math.round(to*outputRate)));
    rows.push(values);console.log(label,from,to,...values.map(v=>v.toFixed(6)));
  }
  assert.ok(rows[1][1]>0.005 && rows[1][3]<0.001);
  assert.ok(rows[2][0]>0.005 && rows[2][1]<0.0001 && rows[2][3]<0.001);
  console.log(label,'P to Q onset (frames)',delay);
}
await compare('Tetorica',render);
assert.deepEqual(await render(score('pq',15)),await render(score('pq',9)));
if(process.argv[2]) await compare('MXDRVg',reference);
