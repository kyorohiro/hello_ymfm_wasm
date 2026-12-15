// SPDX-License-Identifier: BSD-3-Clause
import {readFileSync, writeFileSync} from 'node:fs';
import {assembleTrack} from '../docs/synth-cps1/sequencer/assembler.js';

try {
  const [version, address, input, output, ...extra] = process.argv.slice(2);
  if (!output || extra.length || !/^(?:0x[0-9a-f]+|[0-9]+)$/i.test(address))
    throw Error('Usage: node scripts/assemble_cps1_track.mjs VERSION BASE SOURCE OUTPUT.bin');
  const bytes = assembleTrack(readFileSync(input, 'utf8'), {version, base: Number(address)});
  writeFileSync(output, bytes);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
