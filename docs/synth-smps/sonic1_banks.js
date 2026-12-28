// SPDX-License-Identifier: BSD-3-Clause
import {crc32} from '../vgm_analyzer/stored_zip.js';
import {decodeDPCM} from './dac.js';

// Rounded tone dividers from retail tuning frequencies. See SOURCES.md.
const periods=[
  854,806,761,718,677,640,604,570,538,507,479,452,
  427,403,381,359,339,320,302,285,269,254,239,226,
  214,201,190,180,169,160,151,143,135,127,120,113,
  107,101,95,90,85,80,75,71,67,64,60,57,
  54,51,48,45,43,40,38,36,34,32,31,29,
  27,26,24,23,22,21,19,18,17,0,
];

export function sonic1PSG(bytes) {
  const fail=()=>{throw Error('Invalid retail Sonic 1 PSG.lst');};
  if(new TextDecoder().decode(bytes.subarray(0,7))!=='LST_ENV' || bytes[7]!==9) fail();
  const envelopes=[null];
  let pos=8;
  for(let id=1;id<=9;id++) {
    const size=bytes[pos]*256+bytes[pos+1];
    pos+=2;
    const end=pos+size-1;
    if(!size || bytes[end]!==128) fail();
    envelopes.push(bytes.slice(pos,end));
    pos=end+1;
  }
  if(pos!==bytes.length) fail();
  return {sonic1:true,periods,envelopes};
}

export const sonic1Cycles=delay=>(301+26*(delay-1))/2;
export const sonic1Drums=[129,130,131,136,137,138,139];
export function sonic1DAC(samples) {
  const deltas=Uint8Array.from({length:16},(_,i)=>i===0?0:i<=8?2**(i-1):-(2**(i-9)));
  const bank=new Map();
  function add(event,id,delay,pcm) {
    // DAC.ini lists cycles per pair of decoded nibbles.
    bank.set(event,{id,delay,pcm,cycles:sonic1Cycles(delay)});
  }
  for(const [i,size] of [850,1904,4118].entries()) {
    const id=129+i;
    if(samples[i]?.length!==size) throw Error('Check DAC/DAC_'+id.toString(16)+'.bin');
    add(id,id,[23,1,27][i],decodeDPCM(samples[i],deltas));
  }
  for(const [i,delay] of [18,21,28,29].entries()) add(136+i,131,delay,bank.get(131).pcm);
  return bank;
}

export async function sonic1Banks(files) {
  const read=async path=>{
    const f=files.get(path);
    if(!f) return;
    if(f.size>65536) throw Error('Oversized bank file '+path);
    return new Uint8Array(await f.arrayBuffer());
  };
  const result={};
  const lst=await read('psg.lst');
  if(lst) result.psg=sonic1PSG(lst);
  const samples=await Promise.all([81,82,83].map(n=>read('dac/dac_'+n+'.bin')));
  if(samples.every(Boolean)) result.dac=sonic1DAC(samples);
  else if(files.has('z80drv.bin')) {
    const bytes=await read('z80drv.bin');
    if(bytes.length!==7110 || crc32(bytes)!==0x92adfe73) throw Error('Expected retail Sonic 1 Z80Drv.bin');
    result.dac=sonic1DAC([bytes.subarray(238,1088),bytes.subarray(1088,2992),bytes.subarray(2992)]);
  } else if(samples.some(Boolean)) throw Error('Select the folder with all three Sonic 1 DAC files.');
  return result;
}
