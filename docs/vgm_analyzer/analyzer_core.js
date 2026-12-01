export {exportFmRegisterSnapshot} from './fm_snapshot.js?v=pokey-vgm-1';
import {groupScoreChannels,parseScoreGroups} from './score_groups.js';
import {exportSamples,listSamples} from './sample_core.js?v=pokey-vgm-1';
export {vgmToJson, jsonToVgm} from './vgm_json.js?v=pokey-vgm-1';
import {selectPlaybackConfiguration, playbackMuteControls} from './playback_core.js?v=pokey-vgm-1&mix=console-songs-1';
import {exportSbiSnapshot, exportSbiZip} from './sbi_export.js?v=pokey-vgm-1';
import {exportOpmZip} from './opm_export.js?v=pokey-vgm-1';
import {exportVoiceSnapshot,exportTfiZip,exportVgiZip} from './tfi_archive.js?v=pokey-vgm-1';
// Environment-neutral API shared by the browser, Node adapter and future MCP server.
import { isGymFile, convertGymToVgm } from "./gym_file.js";
import { looksLikeS98, convertS98ToVgm } from '../js/s98_file.js';
import { Ym2612VGM } from '../js/ym2612vgm.js?v=pokey-vgm-1';
import { maybeDecodeVgmFile, parseVgmMetadata } from '../js/vgm_file.js';
import { analyzeLilyPondSource, createLilyPondScore } from './vgm_lilypond.js?v=pokey-vgm-1';
import { createMusicXmlScore } from './vgm_musicxml.js?v=snes-score-1';
import { exportAnalysisMidi } from './vgm_midi.js?v=pokey-vgm-1';
import { exportMucomMml, exportOpnavoidMml } from './vgm_mml.js?v=pokey-vgm-1';
import { exportMxdrvMml } from './opm_mml.js?v=pokey-vgm-1';
import { exportMdx } from './mdx_export.js?v=pokey-vgm-1';
import { exportMgsdrvMml } from './mgsdrv_mml.js?v=pokey-vgm-1';
export { analyzeLilyPondSource, exportLilyPondAnalysis } from './vgm_lilypond.js?v=pokey-vgm-1';
export { exportAnalysisMidi, exportNoteAnalysisMidi } from './vgm_midi.js?v=pokey-vgm-1';
export { createMusicXmlScore } from './vgm_musicxml.js?v=snes-score-1';
export { renderVgmToWav } from './vgm_wav.js';
export const exportFormats = Object.freeze(['sbi', 'sbi-zip', 'tfi', 'vgi', 'opm', 'tfi-zip', 'vgi-zip', 'opm-zip', 'midi', 'musicxml', 'lilypond', 'mucom', 'opnavoid', 'mxdrv', 'mdx', 'mgsdrv']);

/** Decode and normalize input, preserving original S98 information explicitly. */
export async function decodeSourceDocument(input, filename = "") {
  const decoded = await maybeDecodeVgmFile(input);
  const normalized = isGymFile(decoded, filename) ? await convertGymToVgm(decoded) : looksLikeS98(decoded) ? convertS98ToVgm(decoded) : {buffer:decoded};
  const bytes = new Uint8Array(normalized.buffer);
  new Ym2612VGM(bytes);
  return {bytes, ...(normalized.sourceHeader ? {sourceHeader:normalized.sourceHeader} : {})};
}
/** Backward-compatible byte API; use decodeSourceDocument to retain S98 metadata. */
export async function decodeSource(input, filename) { return (await decodeSourceDocument(input, filename)).bytes; }
export function sourceBytes(source) {
  return source instanceof Uint8Array || source instanceof ArrayBuffer ? source : source.bytes;
}

/** JSON-compatible register-stream summary (no rendering or note extraction required). */
export function analyzeSource(source) {
  const bytes = sourceBytes(source);
  const parser = new Ym2612VGM(bytes);
  const { header } = parser;
  const chips = Object.entries(header).filter(([key, value]) => key.endsWith('Clock') && (value & 0x3fffffff))
    .map(([key, value]) => ({ id: key.slice(0, -5), clockHz: value & 0x3fffffff, rawClock: value >>> 0 }));
  return {
    schemaVersion: 1, header, chips, metadata: parseVgmMetadata(bytes),
    ...(source.sourceHeader ? {sourceHeader:source.sourceHeader} : {}),
    declaredDurationSeconds: header.totalSamples / 44100,
    commandUsage: Object.fromEntries(parser.analyzeCommandUsage()),
    dataBlocks: parser.dataBlockSummary(), pcmRamWrites: parser.pcmRamWriteSummary(),
    specialCommands: parser.analyzeSpecialCommands(),
  };
}

/** Export using exactly the browser's existing algorithms and chip restrictions. */
export function exportSource(source, { format, bpm, fileName = 'VGM', atSeconds, channel, channels, groups, group, mergeAll } = {}) {
  source = sourceBytes(source);
  if (!exportFormats.includes(format)) throw new Error(`Unsupported format: ${format}`);
  if (bpm !== undefined && (!Number.isInteger(bpm) || bpm < 4 || bpm > 999)) throw new RangeError('BPM must be an integer from 4 to 999');
  if((groups!==undefined||group!==undefined||mergeAll)&&!['musicxml','lilypond'].includes(format))throw new Error('Grouping requires musicxml or lilypond');
  if(groups!==undefined&&(group!==undefined||mergeAll))throw new Error('Use groups or CLI group options');
  if(channels!==undefined && !['musicxml','lilypond'].includes(format)) throw new Error('Channel selection requires musicxml or lilypond');
  if (format === 'sbi') return exportSbiSnapshot(source,{atSeconds,channel});
  if (['tfi','vgi','opm'].includes(format)) return exportVoiceSnapshot(source,{format,atSeconds,channel});
  if (atSeconds !== undefined || channel !== undefined) throw new Error('Time/channel options require sbi, tfi, vgi or opm snapshot format');
  if (format === 'sbi-zip') return exportSbiZip(source);
  if (format === 'opm-zip') return exportOpmZip(source);
  if (format === 'vgi-zip') return exportVgiZip(source,{fileName});
  if (format === 'tfi-zip') return exportTfiZip(source,{fileName});
  const score = bpm === undefined || ['musicxml','lilypond'].includes(format) ? analyzeLilyPondSource(source) : null;
  const options = { bpm: bpm ?? score.tempo.bpm, fileName };
  if (format === 'mdx') return exportMdx(source, options);
  if (format === 'midi') return exportAnalysisMidi(source, options);
  if (format === 'musicxml' || format === 'lilypond') {
    const create = format === 'musicxml' ? createMusicXmlScore : createLilyPondScore;
    const selected=selectScoreChannels(score.channels,channels);
    return create(groupScoreChannels(selected,groups??parseScoreGroups(group,mergeAll,selected)), score.time, { ...options, warnings: score.warnings });
  }
  const exporters = { mucom: exportMucomMml, opnavoid: exportOpnavoidMml, mxdrv: exportMxdrvMml, mgsdrv: exportMgsdrvMml };
  return { text: exporters[format](source, options) };
}

export { playbackMuteControls, applyPlaybackMutes, selectPlaybackConfiguration, createPlaybackEngine, createPlaybackPlayer, PlaybackError } from './playback_core.js?v=pokey-vgm-1&mix=console-songs-1';


export function listSourceSamples(source, options = {}) {
  return listSamples(sourceBytes(source), options);
}


export function exportSourceSamples(source, options = {}) {
  return exportSamples(sourceBytes(source), options);
}


// IDs derive from existing chip/channel labels, not from score position.
function scoreChannelId(channel) {
  return channel.name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
}
function selectScoreChannels(available,ids) {
  if(ids===undefined)return available;
  if(!Array.isArray(ids)||!ids.length||ids.some(id=>typeof id!=='string')||new Set(ids).size!==ids.length)throw new Error('channels must be a nonempty array of unique channel IDs');
  const known=new Set(available.map(scoreChannelId));
  for(const id of ids)if(!known.has(id))throw new Error('Unknown score channel: '+id);
  return available.filter(ch=>ids.includes(scoreChannelId(ch)));
}
export function listSourceScoreChannels(source) {
  const score=analyzeLilyPondSource(sourceBytes(source));
  const channels=score.channels.map(ch=>({id:scoreChannelId(ch),name:ch.name,noteCount:ch.notes.length}));
  if(new Set(channels.map(ch=>ch.id)).size!==channels.length)throw new Error('Ambiguous score channel IDs');
  return {schemaVersion:1,channels,warnings:score.warnings};
}

/** File-specific preflight. No engine, filesystem or audio device is initialized.
 * Export probes use the real exporters; unavailable can mean no usable data,
 * not necessarily an unsupported chip. Outputs are discarded.
 */
export async function inspectSourceSupport(source) {
  const summary = analyzeSource(source);
  const bytes = sourceBytes(source);
  const probe = async fn => {
    try { return {status:'available', result:await fn()}; }
    catch (error) { return {status:'unavailable', reason:error.message}; }
  };
  let render;
  try {
    const configuration = selectPlaybackConfiguration(new Ym2612VGM(bytes));
    render = {status:configuration.requiredRoms.length ? 'requires-resources' : 'configuration-supported',
      engine:configuration.kind, chips:configuration.chips, ignoredClocks:configuration.ignoredClocks,
      requiredRoms:configuration.requiredRoms, muteIds:playbackMuteControls(configuration).map(c=>c.id)};
  } catch (error) {
    render = {status:'unsupported', code:error.code ?? 'UNSUPPORTED_CONFIGURATION', reason:error.message};
  }
  const exports = {};
  for (const format of exportFormats) {
    const checked = await probe(()=>exportSource(source,{format,bpm:120,atSeconds:['sbi','tfi','vgi','opm'].includes(format)?0:undefined,
      channel:['sbi','tfi','vgi','opm'].includes(format)?1:undefined}));
    exports[format] = {status:checked.status, ...(checked.reason ? {reason:checked.reason} : {}),
      ...(checked.result?.warnings ? {warnings:checked.result.warnings} : {})};
  }
  const samples = await probe(()=>listSourceSamples(source));
  if (samples.result && !samples.result.samples.length) samples.status = 'no-data';
  return {schemaVersion:1, declaredChips:summary.chips, ...(summary.sourceHeader?{sourceHeader:summary.sourceHeader}:{}),
    exportProbeOptions:{bpm:120,snapshot:{atSeconds:0,channel:1}},
    analysis:{status:'available'}, render, exports,
    scoreChannels:await probe(()=>listSourceScoreChannels(source)), samples,
    limitations:[
      ...(render.engine === 'qsound' ? ['QSound preview renders 16 PCM and 3 ADPCM voices. PCM echo uses a centered return. Spatial filtering is omitted.'] : []),
      'Render checks configuration and ROM requirements only; engine initialization and full command playback are not tested.',
      'Export probes use BPM 120; snapshots use time 0 and channel 1. Available outputs may be empty or approximate and may cover only part of a composite source.',
      'Unavailable exports may indicate missing convertible notes or patches; see reason. No files are written.',
    ]};
}
