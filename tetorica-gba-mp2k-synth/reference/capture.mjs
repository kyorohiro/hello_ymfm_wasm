// SPDX-License-Identifier: BSD-3-Clause
import {readFile} from 'node:fs/promises';
import {basename} from 'node:path';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {openMusicArchive} from '../../docs/vgm_analyzer/archive_import.js';
import {trackPriorities, allocationEvents} from './allocation.mjs';
import {envelopeWaits, gainSettings, guiltyHash, aceHash} from './stimulus.mjs';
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
const input = voices ? (await import('./stimulus.mjs')).stimulus(rom,hash,Number(voices),mode==='live-master' ? 'gain-127-64-15-127' : mode?.replace(/^lfo-ram-/,'lfo-')) : rom;
const probe = fileURLToPath(new URL('../../build/mp2k-reference/fifo-probe', import.meta.url));
const args = [blocks];
const deadline = /^(?:f(\d+)-)?deadline-/.exec(mode);
if (deadline) args.push("deadline-" + (deadline[1] ?? "224"));
// Synthetic LFO stimuli can also be inspected one video frame at a time.
if (/^(chapter|emerald|aria|zero|stones|sonic)-/.test(mode) && process.argv[7]==='--scan-song') args.push('scan-song');
if (mode?.startsWith('square2-prio-')) args.push('psg-gain2',mode);
if (mode?.startsWith('sequence-prio-')) args.push(mode.includes('-ram-')?mode:'pcm-owners');
if (mode?.startsWith('player-clocks-') || mode?.startsWith('voice-order-') || mode?.startsWith('sequence-mix-') || mode?.startsWith('sequence-bend-') || mode?.startsWith('sequence-lfo-') || mode?.startsWith('sequence-transpose-')) args.push('psg-gain2','groups');
if (mode?.includes('repeat-duet-')) args.push('players');
if (mode?.startsWith('tempo-duet-')) args.push(mode.endsWith('-square')?'square2':'players');
if (mode?.startsWith('pcm-master-live-')) args.push('shared-master');
if (mode==='shared-reverb-live' || mode==='shared-reverb-late') args.push(mode);
if (mode?.startsWith('native-note-echo-')) args.push('note-echo',mode.slice('native-note-echo-'.length));
if (mode?.startsWith('native-psg-kit-')) args.push('psg-gain'+mode.split('-')[3]);
if (mode?.startsWith('kit-native-')) args.push('pcm-owners');
if (mode==='mixed-track-wave') args.push('mixed-wave');
if (mode==='mixed-track-switch') args.push('mixed-tracks');
if (mode==='song-duet') args.push('players'); // Passive PCM slot and FIFO trace.
if (mode==='song-duet-square') args.push('square2');
if (mode==='live-master') args.push(mode);
if (mode?.startsWith('transpose-')) args.push(mode.endsWith('-regs') ? 'psg-gain3' : 'pitch');
if (mode?.startsWith('balance-') || mode?.startsWith('split-wave-') || (mode?.startsWith('regions-') && mode.endsWith('-balance'))) args.push('balance');
if (/^split-noise(7|15)-regs$/.test(mode)) args.push('psg-gain4');
if (/^split-square[12]-regs$/.test(mode)) args.push('psg-gain'+mode[12]);
if (mode?.startsWith('regions-') && mode.endsWith('-wave-regs')) args.push('psg-gain3');
if (/^psg-(gain|bend|lfo|priority)-/.test(mode)) args.push('psg-gain'+mode.split('-')[2]);
if (mode?.startsWith('psg-priority-')) {
  const [, , , ,priority,order]=mode.split('-');
  args.push(order==='first'?'8,'+priority:priority+',8');
}
if (mode?.startsWith('noise-') || mode?.startsWith('kit-noise-')) args.push('noise');
if (mode?.startsWith('regions-') && mode.endsWith('-levels')) args.push('wave');
if (mode==='scan-wave') args.push('scan-wave');
if (mode?.startsWith('wave-') || mode?.startsWith('kit-wave-')) args.push('wave');
if (mode==='kit-square-duet') args.push('square2');
if (mode?.startsWith('kit-square1-')) args.push('square1');
if (/^square[12]-(?!prio-)/.test(mode)) args.push(mode.startsWith('square2-') || mode.endsWith('-duet') ? 'square2' : 'square1');
if (mode?.startsWith('lookup-')) args.push('lookup');
const trioPriority = /-trio-[0-5]-[01]-(low-first|low-second|equal)$/.exec(mode);
if (trioPriority) {
  const priorities = {'low-first':'2,12,0','low-second':'12,2,0',equal:'8,8,0'};
  args.push('slots',priorities[trioPriority[1]]);
} else if (/^players-(?:bg|fx)-first-groups-/.test(mode)) {
  args.push('psg-gain'+mode.split('-')[5],'groups');
} else if (mode?.includes('-psg-') && mode.startsWith('players-')) {
  args.push('psg-gain'+mode.split('-')[4],'players');
} else if (mode?.startsWith('players-')) args.push(mode.includes('-pcm-')?'pcm-owners':'players');
if (hash===guiltyHash && /^short-loop-3-(72|79)-/.test(mode)) args.push('cursor',String(0x08000000+rom.length+112));
else if (mode?.startsWith('lfo-ram-')) args.push('delay-'+mode.split('-')[4]);
else if (mode?.startsWith('lfo-') && mode.includes('-write-')) args.push('pitch-phase');
else if (mode?.startsWith('short-loop-') || mode?.includes('key-') || mode?.startsWith('lfo-') || mode?.startsWith('sweep-')) args.push('pitch');
const allocation = /^(?:f\d+-)?alloc(?:1[0-2]|[1-9])?-(.+)$/.exec(mode);
if (mode === 'alloc4-per-note') args.push('note-slots',...allocationEvents('per-note',4).map(e=>String(e.priority)));
else if (allocation) args.push(allocation[1]==='tail' ? 'tail-slots' : 'slots',trackPriorities(allocation[1]).join(','));
if (/^(?:f(?:176|352)-)?fixed-loop-release$/.test(mode) || /^kit-.*-off-/.test(mode) || envelopeWaits.has(mode) || mode?.startsWith('oneshot-')) args.push('voice');
if (mode==='kit-62-60-repeat') args.push('slots','0,0,0');
const tail = /^(?:f352-)?tail-(\d+-\d+)(?:-natural)?$/.exec(mode);
if (tail) args.push('tail',tail[1]);
const gain = voices && gainSettings(mode);
if (mode?.startsWith('tremolo-ram-')) args.push('modulation-'+mode.split('-')[2]);
else if (mode?.startsWith('isolate-')) args.push('sequence-cursor',String(0x08000000+rom.length+384));
else if (mode?.startsWith('tremolo-')) args.push('modulation');
if (mode === 'live-gain' || /^(direct|drum)-pan-/.test(mode)) args.push('gain','15');
if (mode === 'live-reverb') args.push(mode);
if (gain) args.push('gain',String(gain.master));
const lfoProfiles={chapter:'ae7j',emerald:'bpee',aria:'a2ce',stones:'be8j',sonic:'asoj',zero:'bmxe'};
const profile=lfoProfiles[mode?.split('-')[0]] ?? (hash===aceHash?'baee':hash===guiltyHash?'agxe':'akle');
const env={...process.env,MP2K_REFERENCE_PROFILE:profile};
if (deadline && mode.endsWith("-marker")) env.MP2K_DEADLINE_BYTES="1";
const child = spawn(probe, args, {env, stdio:['pipe','inherit','inherit']});
child.stdin.end(input);
process.exitCode = await new Promise((resolve,reject)=>{
  child.once('error',reject);
  child.once('close',code=>resolve(code ?? 1));
});
