// SPDX-License-Identifier: BSD-3-Clause
import {compileNativeScore} from './pcm-native-score.mjs';
import {frameLength} from './instrument.mjs';
import {defaultAdsr} from './pcm-envelope.mjs';
import {squareAdsr,validSquareAdsr} from './pcm-square.mjs';

import {validWave,waveAdsr} from './pcm-wave.mjs';

function psgProgram(program,voice,invalid) {
  const {type}=voice;
  const adsr=voice.adsr??(type==='wave'?waveAdsr:squareAdsr);
  if (!validSquareAdsr(adsr)) invalid('invalid '+type+' ADSR');
  const entry={program,type,adsr:{...adsr}};
  if (type==='wave') {
    if (!validWave(voice.points)) invalid('expected 32 Wave points in 0–15');
    return {...entry,points:[...voice.points]};
  }
  if (type==='noise') {
    if (![7,15].includes(voice.width)) invalid('expected 7- or 15-bit Noise');
    return {...entry,width:voice.width};
  }
  if (!Number.isInteger(voice.duty) || voice.duty<0 || voice.duty>3) invalid('invalid square duty');
  entry.duty=voice.duty;
  if (type==='square1') {
    entry.sweep=voice.sweep??0;
    if (!Number.isInteger(entry.sweep) || entry.sweep<0 || entry.sweep>255) invalid('invalid square sweep');
  }
  return entry;
}

// resolveProgram returns the same resolved sample that the Synth sends to noteOn.
export function compileNativeBundle(song,resolveProgram,length=frameLength) {
  const {bytes,initialTempo,endFrame}=compileNativeScore(song,length);
  const files={'score.bin':bytes},programs=[],used=new Set();
  for (let offset=0;offset<bytes.length;offset+=12) {
    if (bytes[offset+4]!==4) continue; // VOICE names a program used by a note.
    const program=bytes[offset+6];
    if (used.has(program)) continue;
    used.add(program);
    const voice=resolveProgram(0,program);
    function invalid(reason) { throw new Error('Voice Group 0 program '+program+': '+reason); }
    if (voice?.keys) invalid('key maps are unsupported');
    if (['square1','square2','wave','noise'].includes(voice?.type)) {
      programs.push(psgProgram(program,voice,invalid));
      continue;
    }
    if (!(voice?.samples instanceof Int8Array)) invalid('unsupported instrument');
    const samples=voice.samples;
    const end=voice.loop?(voice.loopEnd??samples.length-1):samples.length-1;
    const loopStart=voice.loop?(voice.loopStart??0):null;
    if (!Number.isInteger(end) || end<1 || end>=samples.length ||
        (loopStart!==null && (!Number.isInteger(loopStart) || loopStart<0 || loopStart>=end)))
      invalid('invalid PCM loop');
    if ((voice.drumPan??64)!==64) invalid('non-centred per-sample drum pan is unsupported');
    const adsr=voice.adsr??defaultAdsr,rootKey=voice.rootKey??60,rate1024=voice.rate*1024;
    if (!Number.isInteger(rootKey) || rootKey<0 || rootKey>127 || !Number.isInteger(rate1024) ||
        rate1024<=0 || rate1024>0xffffffff || !Object.keys(defaultAdsr).every(key=>
          Number.isInteger(adsr[key]) && adsr[key]>=0 && adsr[key]<=255)) invalid('invalid PCM settings');
    const file='program-'+program+'.pcm';
    // Preserve the actual interpolation neighbour at end, including at a shortened loop.
    files[file]=new Uint8Array(samples.subarray(0,end+1));
    programs.push({program,type:'pcm',file,length:end,loopStart,rate1024,rootKey,
      playbackRate:voice.playbackRate??'pitched',adsr:{...adsr}});
  }
  const manifest={version:1,score:'score.bin',updateFrames:length,initialTempo,endFrame,programs};
  files['voice-group.json']=new TextEncoder().encode(JSON.stringify(manifest,null,2)+'\n');
  return files;
}
