// SPDX-License-Identifier: BSD-3-Clause
import {readFileSync, writeFileSync} from 'node:fs';
import {assembleSong, assembleTrack} from '../docs/synth-cps1/sequencer/assembler.js';

try {
  const [version, address, input, output, mode, ...extra] = process.argv.slice(2);
  if (!output || (mode !== undefined && mode !== '--song') || extra.length || !/^(?:0x[0-9a-f]+|[0-9]+)$/i.test(address))
    throw Error('Usage: node scripts/assemble_cps1_track.mjs VERSION BASE SOURCE OUTPUT.bin [--song]');
  const assemble = mode === '--song' ? assembleSong : assembleTrack;
  const bytes = assemble(readFileSync(input, 'utf8'), {version, base: Number(address)});
  writeFileSync(output, bytes);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
