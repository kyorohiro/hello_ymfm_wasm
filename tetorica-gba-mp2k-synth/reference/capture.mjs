// SPDX-License-Identifier: BSD-3-Clause
import {readFile} from 'node:fs/promises';
import {basename} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {openMusicArchive} from '../../docs/vgm_analyzer/archive_import.js';
import {envelopeWaits, gainSettings} from './stimulus.mjs';
import {assembleTwoSf} from '../../docs/synth-nitro-ds/2sf_source.js';

const [archivePath, name, blocks = '32', voices, mode] = process.argv.slice(2);
if (!name) throw Error('Usage: node capture.mjs set.zip track.minigsf [2048-frame blocks] [voices [stimulus-mode]] > trace.csv');
const members = await openMusicArchive(new File([await readFile(archivePath)], basename(archivePath)), 0);
const entries = members.map(file => ({path:file.webkitRelativePath, size:file.size, arrayBuffer:()=>file.arrayBuffer()}));
const matches = entries.filter(entry => basename(entry.path) === name);
if (matches.length !== 1) throw Error('Expected exactly one track: '+name);
const {rom} = await assembleTwoSf(matches[0].path, entries, {gsf:true});
const hash = createHash('sha256').update(rom).digest('hex');
console.error(name, 'assembled SHA256', hash);
const input = voices ? (await import('./stimulus.mjs')).stimulus(rom,hash,Number(voices),mode) : rom;
const probe = fileURLToPath(new URL('../../build/mp2k-reference/fifo-probe', import.meta.url));
const args = [blocks];
if (envelopeWaits.has(mode)) args.push('voice');
const gain = voices && gainSettings(mode);
if (mode === 'live-gain') args.push('gain','15');
if (gain) args.push('gain',String(gain.master));
const result = spawnSync(probe, args, {input, stdio:['pipe','inherit','inherit']});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
