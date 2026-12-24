// SPDX-License-Identifier: BSD-3-Clause
import {encodeWav} from '../js/wav.js';
import {decodeDdaData} from './dda_pcm.js';

// Export the source once at root pitch. No PSG mix, ADSR or preview loop.
// DAC 16 is digital silence. Preserve each code with no peak normalization.
export function encodeDdaSelection(dda,{start,end}){
  const samples=decodeDdaData(dda.data);
  if(!Number.isInteger(start)||!Number.isInteger(end)||start<0||end>samples.length||start>=end)
    throw new RangeError('Select a nonempty range inside the DDA sample.');
  const rate=dda.sampleRate*dda.speed;
  const sampleRate=Math.max(1,Math.round(rate));
  const left=new Float32Array(end-start);
  // Invert encodeWav's asymmetric scaling so each code spans exactly 2048 units.
  for(let i=0;i<left.length;i++){
    const value=(samples[start+i]-16)*2048;
    left[i]=value/(value<0?32768:32767);
  }
  return {bytes:encodeWav({sampleRate,left}),sampleRate,rounded:rate!==sampleRate,frames:left.length};
}
