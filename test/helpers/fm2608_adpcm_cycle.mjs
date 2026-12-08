// SPDX-License-Identifier: BSD-3-Clause
import {decodeAdpcm} from '../../docs/synth-fm2608/preset.js';

// Assemble the sequence clocked by ymfm at End, then decode from reset.
export function decodePlayedCycle(bytes) {
  const packed=bytes.slice(0,-1);
  packed[packed.length-1]=(bytes.at(-1)&15)<<4;
  return decodeAdpcm(packed).slice(0,-1);
}
