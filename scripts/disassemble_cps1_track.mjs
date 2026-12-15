// SPDX-License-Identifier: BSD-3-Clause
import {readFileSync} from 'node:fs';
import {disassembleTrack, formatInstruction, formatSource} from '../docs/synth-cps1/sequencer/disassembler.js';

try {
  const [version, address, file, mode, ...extra] = process.argv.slice(2);
  if (!file || (mode !== undefined && mode !== '--source') || extra.length || !/^(?:0x[0-9a-f]+|[0-9]+)$/i.test(address))
    throw Error('Usage: node scripts/disassemble_cps1_track.mjs VERSION BASE TRACK.bin [--source]');
  for (const row of disassembleTrack(readFileSync(file), {version, base: Number(address)})) {
    console.log(mode === '--source' ? formatSource(row, version) : formatInstruction(row));
    if (row.status === 'truncated') process.exitCode = 1;
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
