// SPDX-License-Identifier: BSD-3-Clause
import {createOki6295Cursor} from './oki6295_monitor.js';
import {decodeSongSample} from '../synth-cps1/song-samples.js';
import {mountSampleInstruments,saveFile} from './sample_instruments.js';
import {encodeMonoSampleWav} from './vgm_wav.js';

const hex=n=>'0x'+n.toString(16).toUpperCase();

export function scanOkiInstruments(buffer){
  const items=[],seen=new WeakMap();
  const cursor=createOki6295Cursor(buffer,hit=>{
    // One entry per original ROM snapshot and sample mapping, across all voices.
    let keys=seen.get(hit.rom);
    if(!keys){keys=new Set();seen.set(hit.rom,keys);}
    const key=[hit.sample,hit.bank,hit.nmkMode,...hit.nmkBanks].join(',');
    if(keys.has(key))return;
    keys.add(key);items.push(hit);
  });
  return {items,step:()=>cursor.seek(Infinity,false,4096)};
}

export function okiSampleWav(hit){
  const bytes=hit.bytes();
  if(!bytes)return null;
  const {pcm}=decodeSongSample({bytes,attenuation:0},1);
  return encodeMonoSampleWav(pcm.length,Math.round(hit.rate),i=>pcm[i]);
}

export function mountOkiInstruments(root,jump){
  return mountSampleInstruments(root,jump,{
    name:'MSM6295',scan:scanOkiInstruments,audition:okiSampleWav,wav:okiSampleWav,
    label:h=>'Sample '+h.sample+' · '+hex(h.start)+'–'+hex(h.stop)+' (inclusive) · ROM offset '+hex(h.address),
    wavName:(h,i)=>'msm6295-'+(i+1)+'-sample'+h.sample+'-'+hex(h.address)+'.wav',
    extraLabel:'Download ROM',
    extra:(_,h,i)=>saveFile(h.rom,'msm6295-'+(i+1)+'-sample'+h.sample+'.rom','application/octet-stream'),
    notice:h=>{
      const supplied=h.memory.ranges.reduce((total,[start,end])=>total+end-start,0);
      return supplied===h.rom.length?'':'Partial ROM: '+supplied+' / '+h.rom.length+' bytes supplied. Missing bytes are saved as 0xFF.';
    },
  });
}
