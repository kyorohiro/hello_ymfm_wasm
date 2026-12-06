// SPDX-License-Identifier: BSD-3-Clause
import {compileNativeScore} from './pcm-native-score.mjs';
import {frameLength} from './instrument.mjs';
import {defaultAdsr} from './pcm-envelope.mjs';
import {squareAdsr,validSquareAdsr} from './pcm-square.mjs';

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
    if (voice?.type==='square2') {
      const adsr=voice.adsr??squareAdsr;
      if (!validSquareAdsr(adsr) || !Number.isInteger(voice.duty) || voice.duty<0 || voice.duty>3)
        invalid('invalid Square 2 settings');
      programs.push({program,type:'square2',duty:voice.duty,adsr:{...adsr}});
      continue;
    }
    if (!(voice?.samples instanceof Int8Array) || voice.keys) invalid('export supports PCM and Square 2');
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
