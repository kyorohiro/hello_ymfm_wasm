import {mountUpd7759Monitor} from './upd7759_monitor.js';
import {mountMikeyMonitor} from './mikey_monitor.js';
import {mountK007232Monitor,mountK007232Instruments} from './k007232_monitor.js';
import {mountGa20Monitor,mountGa20Instruments} from './ga20_monitor.js';
import {useContinuousDriver,registerContinuousDriver} from './continuous_driver.js';
import {createGbsDriver,readGbsHeader} from './gbs/driver.js';
import {prepareDriverTrace} from './hes/import.js';
import {prepareNsf} from './nsf/import.js';
import {loadNsfe} from './nsf/nsfe.js';
import {readNsfHeader} from './nsf/driver.js';
import {registerContinuousHes, useContinuousHes} from './hes/continuous.js';
import {expandHesPlaylist, hesPlaylistRow, readHesPlaylists} from './hes/subtunes.js';
import {processWithHesFade} from './hes/fade.js';
import {mountHuc6280Instruments} from './huc6280_instruments.js';
import {mountK054539Instruments,mountK054539PcmList} from './k054539_instruments.js';
import {mountYmz280bInstruments,mountYmz280bPcmList} from './ymz280b_instruments.js';
import {mountMultipcmInstruments} from './multipcm_instruments.js';
import {mountK053260Instruments} from './k053260_instruments.js';
import {createPcmMonitorCursor} from './pcm_monitor_cursor.js';
import {mountSegaPcmMonitor} from './segapcm_monitor.js';
import {createWonderSwanNoteCursor,mountWonderSwanMonitor} from './wonderswan_monitor.js';
import {mountOpl3FmMonitor} from './opl3_fm_monitor.js';
import {mountOpl4PcmMonitor} from './ymf278b_pcm_monitor.js';
import {mountY8950AdpcmMonitor} from './y8950_adpcm_monitor.js';
import {mountYm2612DacMonitor} from './ym2612_dac_monitor.js';
import {mountPwmMonitor} from './pwm_monitor.js';
import {mountOki6258Monitor} from './oki6258_monitor.js';
import {mountMsm5205Monitor} from './msm5205_monitor.js';
import {mountHuc6280Monitor} from './huc6280_monitor.js';
import {mountSccMonitor} from './scc_monitor.js';
import {mountK054539Monitor} from './k054539_monitor.js';
import {mountX1010Instruments,mountX1010PcmList,x1010InstrumentMatch} from './x1_010_instruments.js';
import {mountX1010Monitor} from './x1_010_monitor.js';
import {mountYmz280bMonitor} from './ymz280b_monitor.js';
import {mountMultipcmMonitor} from './multipcm_monitor.js';
import {mountK053260Monitor} from './k053260_monitor.js';
import {mountC352Monitor} from './c352_monitor.js';
import {mountC140Monitor} from './c140_monitor.js';
import {mountRf5cWaveMonitor} from './rf5c68_monitor.js?v=rf5c-range-1';
import {mountNamcoPcmInstruments,scanC352Instruments} from './c140_instruments.js';
import {mountOkiInstruments} from './oki6295_instruments.js';
import {mountQSoundInstruments} from './qsound_instruments.js';
import {mountScspSlotView,mountSpuVoiceView,mountSidVoiceView} from './scsp_slot_view.js';
import {mountVsuInstruments} from './vsu_instruments.js';
import {mountDsVoices} from './ds_voice_view.js';
import {mountVsuNotes, mountVsuVoiceView} from './vsu_voice_view.js';
import {mountNesVoiceView} from './nes_voice_view.js';
import {mountQSoundMonitor} from './qsound_monitor.js';
import {mountOki6295Monitor} from './oki6295_monitor.js';
import {mountFm2612VoiceView,mountOpmEnvelope} from './fm2612_voice_view.js?v=channel-cards-1';
import {createSynthOutputVisualizer} from '../synth/synth_output_visualizer.js';
import {consoleVgmChip} from './console_vgm.js';
import {createWonderSwanMonitor,describeWonderSwanNotes,extractWonderSwanNotes} from './wonderswan_notes.js?v=pokey-vgm-1';
import {createAudioPreferences, effectDefaults} from './audio_preferences.js?v=pokey-vgm-1&mix=console-songs-1';
import {mountSpcAnalyzer} from './spc_analyzer.js?v=voice-preview-1';
import {mountSpcNoteish} from './spc_noteish.js?v=snes-score-1';
import {prepareSnesScore} from './snes_score.js?v=pokey-vgm-1';
import {createMixerUi} from './mixer_ui.js?v=pokey-vgm-1&mix=console-songs-1';
import {connectDesktop} from './desktop_interface.js';
import {exportFmRegisterSnapshot} from './fm_snapshot.js?v=pokey-vgm-1';
import {updateNoteishHtml, updateNoteishGraph} from './noteish_dom.js';
import {mountCommandEditor} from './command_editor.js?v=pokey-vgm-1';
import {createMsxNoteMonitor, describeMsxNotes, observeMsxNotes} from './msx_notes.js?v=pokey-vgm-1';
import {createHuc6280Monitor,applyHuc6280Write,describeHuc6280Notes,extractHuc6280Notes} from './huc6280_notes.js?v=pokey-vgm-1';
import {isOpl,createOplMonitor,applyOplWrite,describeOplNotes} from './opl_notes.js?v=pokey-vgm-1';
import {mountOplMonitor} from './opl_monitor.js?v=pokey-vgm-1';
import {mountSbiExports} from './sbi_ui.js?v=pokey-vgm-1';
import {mountScoreGroups,getScoreGroups} from './score_group_ui.js';
import {createOpl3Monitor,applyOpl3Write,describeOpl3Notes} from './ymf262_notes.js?v=pokey-vgm-1';
import {advanceNesNotes,createNesMonitor,applyNesWrite,describeNesNotes} from './nes_notes.js?v=pokey-vgm-1';
import {createDefaultTfiPreset, findOperatorFromSlotOffset, cloneTfiPreset, presetSignature, decodeKeyOnChannel, extractTfiPatchesFromVgm} from './tfi_extract.js?v=pokey-vgm-1';
import {createStoredZipBytes} from './stored_zip.js';
import {mountPocketDac} from './pocket_dac_monitor.js';
import {mountPocketMonitor} from './t6w28_monitor.js';
import {isPocketClock} from './t6w28_playback.js';
import { arcadePartChannels, dualOpnParts, createPlaybackEngine, selectPlaybackConfiguration, detectPlaybackChipKindFromVgm, detectPlaybackChipKind } from './playback_core.js?v=pokey-vgm-1&mix=console-songs-1';
import { mountMusicSheet } from "./music_sheet.js?v=snes-score-1";
import { renderVgmToWav } from "./vgm_wav.js";
import { createExportTempoSettings } from "./export_tempo.js?v=snes-score-1";
import { analyzeLilyPondSource as analyzeScoreSource, exportLilyPondAnalysis } from "./analyzer_core.js?v=pokey-vgm-1&mix=console-songs-1";
import {createOpmTfiFiles,OPM_TFI_NOTICE} from './opm_tfi.js?v=pokey-vgm-1';
import {mountOpmInfo} from './opm_info.js?v=pokey-vgm-1';
import {mountSbiInfo} from './sbi_info.js?v=pokey-vgm-1';
import {exportMxdrvMml} from './opm_mml.js?v=pokey-vgm-1';
import {exportOpm, extractOpmPatches} from './opm_export.js?v=pokey-vgm-1';
import {createOpmNoteTracker} from './opm_notes.js?v=pokey-vgm-1';
import {mountOpmMonitor, observeOpmEngine} from './opm_monitor.js?v=channel-list-1';
import { msxMuteControls, applyMsxMute } from './msx_mutes.js';
import {DmgLengths,mountDmgLengths} from './gameboy_length.js';
import {mountDmgSweep} from './gameboy_sweep_history.js';
import {mountDmgEnvelopeHistory} from './gameboy_envelope_history.js';
import {mountPsgVolumeHistory} from './psg_volume_history.js';
import {createOpnEnvelopeCursor} from './opn_ssg_envelope.js';
import {mountAy8910Monitor,mountAyEnvelope} from './ay8910_monitor.js?v=shared-envelope-1';
import {mountYm2413Monitor} from './ym2413_monitor.js';
import {mountPokeyMonitor} from './pokey_monitor.js?v=pokey-vgm-1';
import { mountTfiInfo } from "./tfi_info.js?v=instrument-chips-1";
import { mountSampleExplorer } from './sample_explorer.js?v=gb-jump-1';
import { renderAllFretboard } from './fretboard_all.js';
import { createNoteTimeline } from './note_timeline_view.js?v=pokey-vgm-1';
import { seekPlayback } from './seek_playback.js';
import { timelinePlaybackPosition } from './note_timeline.js';
import { describeToneNotes } from './tone_notes.js?v=pokey-vgm-1';
import {drawGameboyWave} from '../js/gameboy_wave_canvas.js';
import { advanceGameboyNotes, createGameboyMonitor, gameboyChannelSettings, applyGameboyWrite, describeGameboyNotes } from './gameboy_notes.js?v=gb-jump-1';
import { midiChipKind, opnBaseFrequency } from "./vgm_notes.js?v=pokey-vgm-1";
import { renderFretboard, FRET_TRAIL_MS, createFretboardTracker } from "./fretboard.js?v=hand-position-2";
import { exportAnalysisMidi, exportNoteAnalysisMidi } from "./analyzer_core.js?v=pokey-vgm-1&mix=console-songs-1";
import { createRf5c164Monitor, describeRf5c164Monitor, observeRf5c164Engine } from "./rf5c164_monitor.js?v=pcm-jump-1";
import { sourcesForChip, applySourceMutes, allSourcesMuted } from "./source_mutes.js?v=pokey-vgm-1";
import {installOpnChannelMutes} from './opn_channel_mutes.js';
import {mountAdpcmAHitWaves,mountAdpcmBWave,mountOpnaRhythmWaves} from './opn_adpcm_a_waves.js';
import {rhythmNames, createOpnAdpcmMonitor, writeOpnAdpcm, opnAdpcmRows} from './opn_adpcm_monitor.js';
import { createPsgMonitor, describePsgMonitor, observePsgEngine, applySsgWrite } from "./psg_monitor.js?v=ym2610-vgm-2";
import { exportMucomMml, exportOpnavoidMml } from "./vgm_mml.js?v=pokey-vgm-1";
import { exportMdx } from "./mdx_export.js?v=pokey-vgm-1";
import { exportMgsdrvMml } from "./mgsdrv_mml.js?v=pokey-vgm-1";
import {
  Ym2612VGM,
} from "../js/ym2612vgm.js?v=pokey-vgm-1";
import { createTfiFromPreset } from "../js/tfi.js";
import { createVgiFromPreset } from "../js/vgi.js";
import ym2612ModuleFactory from "../generated/ym2612_wasm.js";
import nukedOpn2ModuleFactory from "../generated/nuked_opn2_wasm.js";
import segaPsgModuleFactory from "../generated/segapsg_wasm.js?v=channel-mute-1";
const segaPsgWasmUrl = new URL('../generated/segapsg_wasm.wasm?v=channel-mute-1', import.meta.url);
const gameboyApuWasmUrl = new URL('../generated/gameboy_apu_wasm.wasm?v=seek-state-1', import.meta.url);
import { VgmPlayer } from "../js/vgmplayer.js?v=pokey-vgm-1";
import {associateMdxBanks,importMdx} from './mdx_import.js';
import { isGymFile, convertGymToVgm } from "./gym_file.js";
import { looksLikeS98, convertS98ToVgm } from "../js/s98_file.js";
import { maybeDecodeVgmFile, parseVgmMetadata, VGM_METADATA_FIELDS } from "../js/vgm_file.js";

const ym2612EngineSelect = document.getElementById("ym2612EngineSelect");
const engineStorageKey = "tetorica-vgm-analyzer.ym2612-engine";
const engineParameter = new URLSearchParams(window.location.search).get("engine");
let selectedYm2612Engine = "ymfm";
try {
  if (window.localStorage.getItem(engineStorageKey) === "nuked") selectedYm2612Engine = "nuked";
} catch { /* Storage may be unavailable in embedded players. */ }
if (engineParameter === "ymfm" || engineParameter === "nuked") selectedYm2612Engine = engineParameter;
const engineBadge = document.createElement("span");
engineBadge.className = "engine-badge";
engineBadge.textContent = "Nuked-OPN2 engine";
function showEngineSelection() {
  ym2612EngineSelect.value = selectedYm2612Engine;
  if (selectedYm2612Engine === "nuked") document.getElementById("pageTitle")?.appendChild(engineBadge);
  else engineBadge.remove();
}
showEngineSelection();
let preparingVgmPlay = false;

const fileInput = document.getElementById("fileInput");
const playlistList = document.getElementById("playlistList");
const playlistSummary = document.getElementById("playlistSummary");
const detectedChipsOutput = document.getElementById("detectedChips");
const romFileStatus = document.getElementById("romFileStatus");
const playButton = document.getElementById("playButton");
const playbackSeek = document.getElementById("playbackSeek");
const playbackSeekTime = document.getElementById("playbackSeekTime");
let seekSelection = null;
let seekDragging = false;

let songPlayer = null, songClock = null;
const hesShowAll = new WeakSet();
const hesAllNumbers = document.getElementById('hesAllNumbers');
const sidSubtune = document.getElementById('sidSubtune');
let sidModulePromise;
function loadSidModule() {
  return sidModulePromise ??= import('./sid_song.js?v=sid-mixer-1').catch(error => {
    sidModulePromise = null;
    throw error;
  });
}
const loadingMessages = new Map();
function setLoadProgress(owner, message = '') {
  if (message) loadingMessages.set(owner, message);
  else loadingMessages.delete(owner);
  message = Array.from(loadingMessages.values()).at(-1) || '';
  const indicator = document.getElementById('fileLoadProgress');
  const label = indicator.querySelector('span');
  if (label.textContent !== message) label.textContent = indicator.title = message;
  indicator.hidden = !message;
}
function clearSong() {
  vsuMidiJob?.abort();
  vsuLilyJob?.abort();
  setLoadProgress('song');
  const previous = songPlayer;
  songPlayer = null;
  scspSlotPanel.hidden = true;
  scspSlotView.reset();
  spuVoicePanel.hidden = true;
  spuVoiceView.reset();
  gbaVoicePanel.hidden = true;
  dsVoicePanel.hidden = true;
  dsVoices.update(null);
  sidVoicePanel.hidden = true;
  sidVoiceView.reset();
  vsuVoicePanel.hidden = true;
  vsuVoiceView.show(null);
  vsuNotes.show(null);
  vsuInstruments.show(null);
  vsuInstruments.setExportTrack(null);
  previous?.dispose();
  if (previous) renderMonitorToggles();
  clearInterval(songClock);
  songClock = null;
  hesAllNumbers.parentElement.hidden = true;
  hesAllNumbers.onchange = null;
  sidSubtune.onchange = null;
  sidSubtune.parentElement.hidden = true;
}
function refreshSong() {
  if (!songPlayer) return;
  const state = songPlayer.read();
  if (songPlayer.timelinePlan) vsuNotes.position(state.positionSeconds);
  if (!spuVoicePanel.hidden && !document.hidden) spuVoiceView.update(state.liveState);
  if (songPlayer.chip === 'SCSP') {
    if (!scspSlotPanel.hidden && !document.hidden) scspSlotView.update(state.slotRegisters,state.keyOnMask,state.slotWaves);
    for (const button of monitorToggles.querySelectorAll('[data-scsp-slot]')) {
      const slot = Number(button.dataset.scspSlot);
      if (Number.isInteger(slot)) button.classList.toggle('is-key-on', Boolean(state.keyOnMask & (1 << slot)));
    }
  }
  playButton.disabled = !(state.canPlay || state.canResume);
  pauseButton.disabled = !state.canPause;
  stopButton.disabled = !state.canStop;
  replayButton.disabled = !(state.canPause || state.canResume || state.canPlay);
  playButton.textContent = state.paused ? 'Resume' : 'Play';
  playbackSeek.disabled = !state.canSeek || !(state.seekMax > 0);
  if (state.seekMax > 0) playbackSeek.max = String(Math.round(state.seekMax*44100));
  setLoadProgress('song', state.loading ? state.message : '');
  setStatus(state.message);
  if (state.error) setPlaybackError(state.message);
  else setPlaybackError();
  updateSeekPosition();
  if (state.canPause && !songClock) songClock = setInterval(updateSeekPosition,250);
  if (!state.canPause) {clearInterval(songClock); songClock = null;}
}

function renderSeekPosition(sample, showSeekLimit = false) {
  const untimed = currentBuffer && lastParseInfo?.sourceHeader?.untimed;
  if (untimed && sample > Number(playbackSeek.max)) playbackSeek.max = String(Math.ceil(sample));
  const duration = Number(playbackSeek.max);
  const position = Math.max(0, Math.min(duration, sample || 0));
  playbackSeek.value = String(position);
  const time = value => {
    const seconds = Math.floor(value / (spcView.active ? 1000 : 44100));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  };
  playbackSeekTime.textContent = untimed ? time(position)+' / ∞' : showSeekLimit ? `${time(position)} (seek limit ${time(duration)})` : `${time(position)} / ${time(duration)}`;
  playbackSeek.setAttribute("aria-valuetext", playbackSeekTime.textContent);
}

function playbackHeadSample() {
  if (!player) return 0;
  const queued=player.queuedFrames+(activeStream?.workletQueuedFrames??0);
  return Math.max(0,player.processedWaitSamples-queued*44100/player.sampleRate());
}

function monitorPlaybackPosition() {
  return timelineSelectionPending ? (seekSelection ?? songTimeline.selected()) : playbackHeadSample();
}

function updateSeekPosition() {
  if (songPlayer) {
    refreshGbaVoices();
    refreshDsVoices();
    refreshSidVoice();
    const state = songPlayer.read();
    if (state.seekMax > 0) {
      if (!seekDragging && !state.seeking) renderSeekPosition(Math.round(state.positionSeconds*44100),state.showSeekLimit);
      return;
    }
    const seconds = Math.floor(state.positionSeconds);
    const label = Math.floor(seconds/60) + ':' + String(seconds%60).padStart(2,'0');
    playbackSeekTime.textContent = label;
    return;
  }
  if (spcView.active) {
    if (!seekDragging) renderSeekPosition(timelineSelectionPending ? (seekSelection??songTimeline.selected()) * 1000 / 44100 : spcView.state.positionSeconds * 1000);
    return;
  }
  if (seekDragging || timelineSeekController) return;
  if (timelineSelectionPending) {
    renderSeekPosition(seekSelection ?? songTimeline.selected());
  } else if (player) {
    const sample = playbackHeadSample();
    renderSeekPosition(lastParseInfo?.sourceHeader?.untimed ? sample : timelinePlaybackPosition(sample, Number(playbackSeek.max), noteishHeader?.loopSamples || 0, loopCheckbox.checked));
  }
}
const pauseButton = document.getElementById("pauseButton");
const replayButton = document.getElementById("replayButton");
const stopButton = document.getElementById("stopButton");
const playbackFade = document.getElementById("playbackFade");
playbackFade.addEventListener("change", () => {
  if (activeStream?.mode === "worklet") activeStream.node.port.postMessage({type: "fade", frames: playbackFade.checked ? Math.round(audioContext.sampleRate * 0.01) : 0});
});
const loopCheckbox = document.getElementById("loopCheckbox");
const playlistLoopCheckbox = document.getElementById("playlistLoopCheckbox");
const playlistLoopControl = document.getElementById("playlistLoopControl");
const monitorToggles = document.getElementById("monitorToggles");
const effectEnabled = document.getElementById("effectEnabled");
const effectControls = document.getElementById("effectControls");
const effectGain = document.getElementById("effectGain");
const effectBass = document.getElementById("effectBass");
const effectMiddle = document.getElementById("effectMiddle");
const effectTreble = document.getElementById("effectTreble");
const effectReverb = document.getElementById("effectReverb");
const effectCompressor = document.getElementById("effectCompressor");
const effectNoiseGate = document.getElementById("effectNoiseGate");

const prefetchFactorSelect = document.getElementById("prefetchFactorSelect");
const workletQueueSelect = document.getElementById("workletQueueSelect");
const dockVolumeRange = document.getElementById("dockVolumeRange");
const dockVolumeValue = document.getElementById("dockVolumeValue");
const playlistPrevButton = document.getElementById("playlistPrevButton");
const playlistNextButton = document.getElementById("playlistNextButton");
const exportAllTfiButton = document.getElementById("exportAllTfiButton");
const exportAllVgiButton = document.getElementById("exportAllVgiButton");
let midiExportAvailable = false;
const exportAllOpmButton = document.getElementById('exportAllOpmButton');
const exportOpmButton = document.getElementById('exportOpmButton');
const exportLilyPondButton = document.getElementById("exportLilyPondButton");
const lilyPondExportDialog = document.getElementById("lilyPondExportDialog");
const lilyPondBpmInput = document.getElementById("lilyPondBpmInput");
const exportMidiButton = document.getElementById("exportMidiButton");
const exportMmlButton = document.getElementById("exportMmlButton");
const mmlBpmInput = document.getElementById("mmlBpmInput");
const mmlFormatDialog = document.getElementById("mmlFormatDialog");
const midiBpmInput = document.getElementById("midiBpmInput");
const midiExportDialog = document.getElementById("midiExportDialog");
const exportWavButton = document.getElementById("exportWavButton");
const wavExportDialog = document.getElementById("wavExportDialog");
const wavMaxSecondsInput = document.getElementById("wavMaxSecondsInput");
const wavExportStatus = document.getElementById("wavExportStatus");
const exportParseInfoButton = document.getElementById("exportParseInfoButton");
const exportSnapshotTfiButton = document.getElementById("exportSnapshotTfiButton");
const exportSnapshotVgiButton = document.getElementById("exportSnapshotVgiButton");
const exportSnapshotButton = document.getElementById("exportSnapshotButton");
const status = document.getElementById("status");
const headerOutput = document.getElementById("headerOutput");
const metadataOutput = document.getElementById("metadataOutput");

function renderMetadata(metadata) {
  metadataOutput.replaceChildren();
  for (const [key, label] of VGM_METADATA_FIELDS) {
    if (!metadata?.[key]?.trim()) continue;
    const term = document.createElement("dt");
    const value = document.createElement("dd");
    term.textContent = label;
    value.textContent = metadata[key];
    metadataOutput.append(term, value);
  }
  if (!metadataOutput.childElementCount) {
    metadataOutput.textContent = "No GD3 metadata available.";
  }
}
const commandUsageOutput = document.getElementById("commandUsageOutput");
const dataBlocksOutput = document.getElementById("dataBlocksOutput");
const specialCommandsOutput = document.getElementById("specialCommandsOutput");
const pcmRamWriteOutput = document.getElementById("pcmRamWriteOutput");
const command92ContextOutput = document.getElementById("command92ContextOutput");
const operatorInfoTab = document.getElementById("operatorInfoTab");
const parsedOutputTab = document.getElementById("parsedOutputTab");
const noteishTab = document.getElementById("noteishTab");
const operatorInfoPanel = document.getElementById("operatorInfoPanel");
const parsedOutputPanel = document.getElementById("parsedOutputPanel");
let musicSheet;
const sheetMusicTab = document.getElementById("sheetMusicTab");
const sheetMusicPanel = document.getElementById("sheetMusicPanel");
const noteishPanel = document.getElementById("noteishPanel");
const noteishOverview = document.getElementById("noteishOverview");
const noteishGrid = document.getElementById("noteishGrid");
const noteishMode = document.getElementById("noteishMode");
let noteishViewMode = "live";
const noteishInstrument = document.getElementById("noteishInstrument");
const fretboardStrings = document.getElementById("fretboardStrings");
const noteishDetailHelp = document.getElementById("noteishDetailHelp");
const notesDialog = document.getElementById("notesDialog");
const notesDialogTitle = document.getElementById("notesDialogTitle");
const notesDialogOutput = document.getElementById("notesDialogOutput");
const notesDialogCloseButton = document.getElementById("notesDialogCloseButton");

let currentBuffer = null;
let spcScoreSource = null, spcScore = null, midiPreparedSource = null;
let vsuMidiJob = null, vsuLilyJob = null;
function notationSource() {return songPlayer?.timelinePlan ?? scoreExportSource();}
function scoreExportSource() {return spcView.active ? spcScore : currentBuffer;}
function scoreExportBuffer() {return spcView.active ? spcScoreSource : currentBuffer;}
function scoreExportAvailable() {
  if (currentChipKind === 'pokey') return false;
  return spcView.active ? !!spcScore : !!currentBuffer && (midiExportAvailable || (currentChipKind === 'ymf262' && !(noteishHeader.ymf262Clock & 0xc0000000)));
}
const sampleTab = document.getElementById('sampleExplorerTab');
const samplePanel = document.getElementById('sampleExplorerPanel');
const sampleExplorer = mountSampleExplorer(samplePanel, () => currentBuffer, () => ({roms:{ymf278bWave:ymf278bWaveRomBytes}}));
sampleTab.addEventListener('click', () => setOutputTab('samples'));
let audioContext = null;
let engine = null;
let player = null;
let activeStream = null;
const audioPreferences = createAudioPreferences();
const effectSettings = audioPreferences.getEffect();
let effectsChain = null;
let masterBoost = null;
const sidVoicePanel = document.getElementById('sidVoicePanel');
const sidVoiceView = mountSidVoiceView(sidVoicePanel);
const gbaVoicePanel = document.getElementById('gbaVoicePanel');
const gbaDirectWaves = document.getElementById('gbaDirectWaves');
gbaDirectWaves.addEventListener('change',refreshGbaVoices);

function drawGbaWave(canvas, samples, fifo) {
  const ctx = canvas.getContext('2d'), width = canvas.width, half = canvas.height/2;
  ctx.clearRect(0,0,width,canvas.height);
  ctx.strokeStyle = '#857971';
  ctx.beginPath(); ctx.moveTo(0,half); ctx.lineTo(width,half); ctx.stroke();
  if (!samples) return;
  ctx.strokeStyle = '#9c2819';
  ctx.beginPath();
  for (let x=0; x<width; ++x) {
    const begin = Math.floor(x*4800/width), end = Math.floor((x+1)*4800/width);
    let low = 127, high = -128;
    for (let i=begin; i<end; ++i) {
      const value = samples[2*i+fifo];
      low = Math.min(low,value); high = Math.max(high,value);
    }
    ctx.lineTo(x,half-high*half/128);
    ctx.lineTo(x,half-low*half/128);
  }
  ctx.stroke();
}
function refreshGbaVoices() {
  const show = gbaDirectWaves.checked && !gbaVoicePanel.hidden && !document.hidden;
  songPlayer?.setWaveCapture?.(show);
  if (gbaVoicePanel.hidden || document.hidden || songPlayer?.chip !== 'GBA') return;
  const body = gbaVoicePanel.querySelector('tbody');
  if (!body.rows.length) {
    for (const name of songPlayer.channelLabels) {
      const row = body.insertRow();
      row.insertCell().textContent = name;
      for (const side of ['Left','Right']) {
        const meter = document.createElement('meter');
        meter.min = -60;
        meter.max = 0;
        meter.setAttribute('aria-label',name + ' ' + side);
        row.insertCell().append(meter);
      }
      row.insertCell();
      const waveCell = row.insertCell();
      if (body.rows.length > 4) {
        const canvas = document.createElement('canvas');
        canvas.width = 256; canvas.height = 54;
        canvas.setAttribute('aria-label',name+' PCM waveform');
        waveCell.append(canvas);
      }
    }
  }
  gbaVoicePanel.querySelector('thead th:last-child').hidden = !show;
  const samples = show ? songPlayer.readDirectSoundWaves() : null;
  const levels = songPlayer.readLevels();
  for (let ch=0; ch<body.rows.length; ++ch) {
    const cells = body.rows[ch].cells;
    cells[4].hidden = !show;
    if (show && ch >= 4) drawGbaWave(cells[4].firstChild,samples,ch-4);
    for (let side=0; side<2; ++side) {
      const peak = levels?.[2*ch+side] || 0;
      const db = Math.max(-60,Math.min(0,Math.round(20*Math.log10(peak))));
      const meter = cells[1+side].firstChild;
      if (meter.value !== db) meter.value = db;
    }
    const status = (songPlayer.muteMask & (1 << ch)) ? 'Muted' : '—';
    if (cells[3].textContent !== status) cells[3].textContent = status;
  }
}
const dsVoicePanel = document.getElementById('dsVoicePanel');
const dsVoices = mountDsVoices(dsVoicePanel, refreshDsVoices);
function refreshDsVoices() {
  if (!dsVoicePanel.hidden && !document.hidden && songPlayer?.chip === 'NDS') dsVoices.update(songPlayer);
}
function refreshSidVoice() {
  if (sidVoicePanel.hidden || document.hidden || songPlayer?.chip !== 'SID') return;
  sidVoiceView.update(songPlayer.observation);
  void songPlayer.observe(state => {if (!sidVoicePanel.hidden) sidVoiceView.update(state);});
}
const spuVoicePanel = document.getElementById('spuVoicePanel');
const spuVoiceView = mountSpuVoiceView(spuVoicePanel,syncSpuWaveforms,
  voice => songPlayer?.setSpuVoice?.(voice),
  enabled => {
    const track = songPlayer;
    track?.setSpuAudition?.(enabled).catch(error => {if (songPlayer === track) reportPlaybackError(error);});
  });
function syncSpuWaveforms() {
  const track = songPlayer;
  if (track?.chip === 'SPU') void track.setSpuWaveforms(spuVoiceView.enabled && !spuVoicePanel.hidden && !document.hidden)
    .catch(error => {if (songPlayer === track) reportPlaybackError(error);});
}
document.addEventListener('visibilitychange',syncSpuWaveforms);
const scspSlotPanel = document.getElementById('scspSlotPanel');
const scspSlotView = mountScspSlotView(scspSlotPanel,syncScspWaveforms);
function syncScspWaveforms() {
  const track = songPlayer;
  if (track?.chip === 'SCSP') void track.setScspWaveforms(scspSlotView.enabled && !scspSlotPanel.hidden && !document.hidden)
    .catch(error => {if (songPlayer === track) reportPlaybackError(error);});
}
document.addEventListener('visibilitychange',syncScspWaveforms);
const vsuVoicePanel = document.getElementById('vsuVoicePanel');
const vsuVoiceView = mountVsuVoiceView(vsuVoicePanel);
function inspectVsuChannel(channel) {
  setOutputTab('operator-info');
  vsuVoiceView.select(channel);
  operatorInfoTab.focus();
}
const vsuNotes = mountVsuNotes(document.getElementById('vsuNotesPanel'), noteNameFromMidiFloat, inspectVsuChannel);
const vsuInstruments = mountVsuInstruments(document.getElementById('vsuInstrumentPanel'), inspectVsuChannel,
  document.getElementById('exportVsuPresets'), document.getElementById('vsuPresetExportStatus'));
const spcPanel = document.getElementById('spcInfoPanel');
const spcView = mountSpcAnalyzer({
  root:spcPanel, voiceRoot:document.getElementById('spcVoicePanel'),
  getAudioContext() {
    if (!audioContext || audioContext.state === 'closed') {
      const Context = window.AudioContext || window.webkitAudioContext;
      audioContext = new Context();
    }
    return audioContext;
  },
  getMasterVolume:() => masterVolume,
  onAudioReady:() => rewireAudioGraph(),
  onState:state => {updatePlaybackButtons(state); if(state.active)requestNoteishRender();},
  onStatus:setStatus,
  onEnded() {
    if (loopCheckbox.checked) void spcAction(async () => {await spcView.stop(); await spcView.play();});
    else {setStatus('SPC playback finished.'); void advancePlaylist();}
  },
});
const spcNoteish = mountSpcNoteish({root:document.getElementById('spcNoteishControls'),
  onChange(analysis,{exportReady=true}={}) {
    if(currentChipKind!=='snes'||!spcView.active)return;
    spcScore=analysis&&exportReady?prepareSnesScore(analysis):null;
    const selected=timelineSelectionPending?(seekSelection??songTimeline?.selected()):null;
    if(selected!==null)seekSelection=selected;
    songTimeline?.loadAnalysis(analysis);
    if(selected!==null&&analysis){songTimeline.cursor(selected,false);seekSelection=songTimeline.selected();}
    lastNoteishSignature=null;requestNoteishRender();renderNoteishGrid();
    updatePlaybackButtons();
  }});
async function spcAction(fn) {
  try {await fn();} catch (error) {if (error.name !== 'AbortError') {reportPlaybackError(error); setStatus(`SPC: ${error.message}`);}}
}

// A short burst of white noise with an exponential decay makes a plausible
// synthetic room impulse response, so ConvolverNode-based reverb needs no
// external audio asset.
function createReverbImpulse(context, duration = 2, decay = 3) {
  const length = Math.max(1, Math.round(context.sampleRate * duration));
  const impulse = context.createBuffer(2, length, context.sampleRate);
  for (let channel = 0; channel < impulse.numberOfChannels; channel++) {
    const data = impulse.getChannelData(channel);
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, decay);
    }
  }
  return impulse;
}

const outputMonitor = createSynthOutputVisualizer({waveformMinRange: 1 / 64});
const outputCanvas = document.getElementById('outputScope');
const outputContext = outputCanvas.getContext('2d');
const outputPane = document.getElementById('dockOutputPane');
let outputMode = 'waveform';
let observedBus = null;
let outputFrame = 0;

function drawOutput() {
  // Playback can replace or suspend its context while this pane stays open.
  const bus = masterBoost?.context.state === 'running' ? masterBoost : null;
  if (bus !== observedBus) {
    if (bus) outputMonitor.connect(bus.context, [bus]);
    else outputMonitor.disconnect();
    observedBus = bus;
  }
  const width = outputCanvas.clientWidth, height = outputCanvas.clientHeight;
  const scale = window.devicePixelRatio || 1;
  if (outputCanvas.width !== Math.round(width * scale) || outputCanvas.height !== Math.round(height * scale)) {
    outputCanvas.width = Math.round(width * scale);
    outputCanvas.height = Math.round(height * scale);
  }
  outputContext.setTransform(scale, 0, 0, scale, 0, 0);
  outputMonitor.draw({width, height}, outputContext, outputMode);
  outputFrame = requestAnimationFrame(drawOutput);
}

for (const button of outputPane.querySelectorAll('[data-output-mode]')) {
  button.addEventListener('click', () => {
    outputMode = button.dataset.outputMode;
    outputCanvas.setAttribute('aria-label', 'Output ' + outputMode);
    for (const option of outputPane.querySelectorAll('[data-output-mode]')) {
      option.setAttribute('aria-pressed', String(option === button));
    }
  });
}

const dockTabs = document.querySelectorAll('.playback-dock-tools button[aria-controls]');
for (const button of dockTabs) {
  button.addEventListener('click', () => {
    for (const tab of dockTabs) {
      document.getElementById(tab.getAttribute('aria-controls')).hidden = tab !== button;
      tab.setAttribute('aria-pressed', String(tab === button));
    }
    if (outputPane.hidden) {
      cancelAnimationFrame(outputFrame);
      outputFrame = 0;
      outputMonitor.disconnect();
      observedBus = null;
    } else if (!outputFrame) {
      drawOutput();
    }
  });
}

// Textbook chain order: EQ -> Noise Gate -> Compressor -> time-based effects
// (Reverb) -> final output Gain. Gate ahead of Compressor keeps the noise
// floor from being lifted before it's gated; Reverb stays after the dynamics
// stage so the compressor reacts to the dry signal, not the reverb tail;
// Gain sits last as an overall output-level trim rather than an input drive.
function ensureEffectsChain(context) {
  if (effectsChain && effectsChain.context === context) return effectsChain;
  if (effectsChain) releaseEffectsChain();
  const bassNode = context.createBiquadFilter();
  bassNode.type = 'lowshelf';
  bassNode.frequency.value = 200;
  const middleNode = context.createBiquadFilter();
  middleNode.type = 'peaking';
  middleNode.frequency.value = 1000;
  middleNode.Q.value = 0.7;
  const trebleNode = context.createBiquadFilter();
  trebleNode.type = 'highshelf';
  trebleNode.frequency.value = 3000;

  const gateNode = context.createScriptProcessor(1024, 2, 2);
  const gateState = { envelope: 0, threshold: 0 };
  gateNode.onaudioprocess = (event) => {
    const inL = event.inputBuffer.getChannelData(0);
    const inR = event.inputBuffer.getChannelData(1);
    const outL = event.outputBuffer.getChannelData(0);
    const outR = event.outputBuffer.getChannelData(1);
    const attack = 0.3, release = 0.02;
    for (let i = 0; i < inL.length; i++) {
      const level = Math.max(Math.abs(inL[i]), Math.abs(inR[i]));
      gateState.envelope += (level - gateState.envelope) * (level > gateState.envelope ? attack : release);
      const gain = gateState.threshold <= 0 || gateState.envelope >= gateState.threshold
        ? 1 : gateState.envelope / gateState.threshold;
      outL[i] = inL[i] * gain;
      outR[i] = inR[i] * gain;
    }
  };

  const compressorNode = context.createDynamicsCompressor();

  const dryGain = context.createGain();
  const wetGain = context.createGain();
  const convolver = context.createConvolver();
  convolver.normalize = true;
  convolver.buffer = createReverbImpulse(context);
  const reverbOutput = context.createGain();

  const gainNode = context.createGain();
  const output = context.createGain();

  bassNode.connect(middleNode);
  middleNode.connect(trebleNode);
  trebleNode.connect(gateNode);
  gateNode.connect(compressorNode);
  compressorNode.connect(dryGain);
  compressorNode.connect(convolver);
  convolver.connect(wetGain);
  dryGain.connect(reverbOutput);
  wetGain.connect(reverbOutput);
  reverbOutput.connect(gainNode);
  gainNode.connect(output);

  effectsChain = {
    context, input: bassNode, output, gainNode, bassNode, middleNode, trebleNode,
    dryGain, wetGain, compressorNode, convolver, reverbOutput, gateState, gateNode, gateConnected: true,
  };
  applyEffectSettings();
  return effectsChain;
}

function applyEffectSettings() {
  if (!effectsChain) return;
  effectsChain.gainNode.gain.value = effectSettings.gain / 100;
  effectsChain.bassNode.gain.value = effectSettings.bass;
  effectsChain.middleNode.gain.value = effectSettings.middle;
  effectsChain.trebleNode.gain.value = effectSettings.treble;
  const reverb = effectSettings.reverb / 100;
  effectsChain.dryGain.gain.value = 1 - reverb * 0.3;
  effectsChain.wetGain.gain.value = reverb * 2.0;

  const compressorAmount = effectSettings.compressor / 100;
  effectsChain.compressorNode.threshold.value = -compressorAmount * 40;
  effectsChain.compressorNode.ratio.value = 1 + compressorAmount * 11;
  effectsChain.compressorNode.knee.value = 30;
  effectsChain.compressorNode.attack.value = 0.003;
  effectsChain.compressorNode.release.value = 0.25;

  effectsChain.gateState.threshold = (effectSettings.noiseGate / 100) * 0.1;
  const gateNeeded = effectSettings.noiseGate > 0;
  if (effectsChain.gateConnected !== gateNeeded) {
    effectsChain.trebleNode.disconnect();
    effectsChain.gateNode.disconnect();
    if (gateNeeded) {
      effectsChain.gateState.envelope = 0;
      effectsChain.trebleNode.connect(effectsChain.gateNode);
      effectsChain.gateNode.connect(effectsChain.compressorNode);
    } else {
      // A zero-strength gate must not route audio through the main thread.
      effectsChain.trebleNode.connect(effectsChain.compressorNode);
    }
    effectsChain.gateConnected = gateNeeded;
  }
}

// Rewires the currently active stream node between the effects chain and the
// destination. Effect stays off the graph entirely when disabled, so it never
// costs CPU or colors the signal for analysis-focused listening.
function releaseEffectsChain() {
  const chain = effectsChain;
  if (!chain) return;
  effectsChain = null;
  // Fade on the audio clock even if file parsing blocks the main thread.
  const now = chain.context.currentTime;
  chain.output.gain.cancelScheduledValues(now);
  chain.output.gain.setValueAtTime(chain.output.gain.value, now);
  chain.output.gain.linearRampToValueAtTime(0, now + 0.005);
  setTimeout(() => {
    chain.gateNode.onaudioprocess = null;
    for (const node of new Set([chain.input, chain.output, chain.gainNode,
      chain.bassNode, chain.middleNode, chain.trebleNode, chain.gateNode,
      chain.compressorNode, chain.dryGain, chain.wetGain, chain.convolver, chain.reverbOutput])) {
      node.disconnect();
    }
  }, 20);
}

function rewireAudioGraph() {
  const node = songPlayer?.outputNode ?? (spcView.active ? spcView.outputNode : activeStream?.node);
  if (!node) return;
  const context = node.context;
  node.disconnect();
  if (masterBoost?.context !== context) {
    masterBoost?.disconnect();
    masterBoost = context.createGain();
    masterBoost.connect(context.destination);
  }
  masterBoost.gain.value = songPlayer?.outputNode ? 1 : Math.max(1,masterVolume / 3.8);
  if (effectSettings.enabled) {
    const chain = ensureEffectsChain(context);
    chain.output.disconnect();
    node.connect(chain.input);
    chain.output.connect(masterBoost);
  } else {
    releaseEffectsChain();
    node.connect(masterBoost);
  }
}

function updateEffectValueOutputs() {
  document.getElementById('effectGainValue').textContent = `${effectSettings.gain}%`;
  document.getElementById('effectBassValue').textContent = `${effectSettings.bass} dB`;
  document.getElementById('effectMiddleValue').textContent = `${effectSettings.middle} dB`;
  document.getElementById('effectTrebleValue').textContent = `${effectSettings.treble} dB`;
  document.getElementById('effectReverbValue').textContent = `${effectSettings.reverb}%`;
  document.getElementById('effectCompressorValue').textContent = `${effectSettings.compressor}%`;
  document.getElementById('effectNoiseGateValue').textContent = `${effectSettings.noiseGate}%`;
}

function updateEffectEnabledUi() {
  effectEnabled.textContent = effectSettings.enabled ? 'Effect On' : 'Effect Off';
  effectEnabled.classList.toggle('is-muted', !effectSettings.enabled);
  effectEnabled.setAttribute('aria-pressed', String(effectSettings.enabled));
  // Keep the sliders visible (not hidden) but disabled while off, so the
  // saved settings stay legible without looking like they're being applied.
  for (const input of effectControls.querySelectorAll('input[type="range"]')) {
    input.disabled = !effectSettings.enabled;
  }
}
effectEnabled.addEventListener('click', () => {
  effectSettings.enabled = !effectSettings.enabled;
  updateEffectEnabledUi();
  audioPreferences.setEffect(effectSettings);
  rewireAudioGraph();
});
for (const [input, key] of [[effectGain, 'gain'], [effectBass, 'bass'], [effectMiddle, 'middle'], [effectTreble, 'treble'], [effectReverb, 'reverb'], [effectCompressor, 'compressor'], [effectNoiseGate, 'noiseGate']]) {
  input.addEventListener('input', () => {
    effectSettings[key] = Number(input.value);
    updateEffectValueOutputs();
    applyEffectSettings();
    audioPreferences.setEffect(effectSettings);
  });
}
function restoreEffectControls() {
  for (const [input, key] of [[effectGain, "gain"], [effectBass, "bass"], [effectMiddle, "middle"], [effectTreble, "treble"], [effectReverb, "reverb"], [effectCompressor, "compressor"], [effectNoiseGate, "noiseGate"]]) input.value = String(effectSettings[key]);
  updateEffectValueOutputs(); updateEffectEnabledUi();
}
document.getElementById("effectReset").addEventListener("click", () => {
  Object.assign(effectSettings, effectDefaults());
  audioPreferences.setEffect(effectSettings); restoreEffectControls(); rewireAudioGraph();
});
restoreEffectControls();
let workletModuleReady = false;
let wavExportBusy = false;
let extractedTfiPatches = [];
let channelMuteStates = [false, false, false, false, false, false];
let currentChipKind = "ym2612";
let currentHasPcm = false;
let currentPcmClock = 0;
let pcmMonitor = createRf5c164Monitor();
let engineClockKey = null;
const sourceChipKind = () => noteishHeader?.pwmClock && currentChipKind === "ym2612" ? "32x" : currentHasPcm && currentChipKind === "ym2612" ? "megacd" : currentChipKind;
const hasOkiSource = () => Boolean(noteishHeader?.okim6258Clock);
let noteishHeader = {};
let channelMonitor = createChannelMonitorState();
let monitorFrequencyHigh = [0, 0];
let opnAdpcm = null;
let psgMonitor = createPsgMonitor(currentChipKind);
let toneChannels = [];
let wonderSwanNoteCursor;
let apuNoteMonitor = createGameboyMonitor();
let apuNoteChannels = [];
let ym2413NoteChannels = [];
let psgHighlightActive = false;
let baseEngineWriteYm2612 = null;
let baseEngineWriteYm2203 = null;
let baseEngineWriteYm2608 = null;
let baseEngineWriteYm2610 = null;
let channelMonitorRenderTimer = null;
let noteishRenderTimer = null;
let channelMonitorDirty = false;
let noteishDirty = false;
let lastNoteishSignature = "";
let lastLoadedFileName = "snapshot";
const msxMutes = new Map();
const opllChannelMutes = Array(9).fill(false);
const opl3ChannelMutes = Array(18).fill(false);
let opmNoteTracker;
let opmNoteChannels = [];
const opmChannelMutes = Array(8).fill(false);
const ym3526ChannelMutes = Array(9).fill(false);
const ym3812ChannelMutes = Array(9).fill(false);
const ymf278bFmChannelMutes = Array(18).fill(false);
const ymf278bPcmChannelMutes = Array(24).fill(false);
const gameboyChannelMutes = Array(4).fill(false);
const wonderswanChannelMutes = Array(4).fill(false);
const qsoundChannelMutes = Array(19).fill(false);
const pokeyChannelMutes = Array(4).fill(false);
const huc6280ChannelMutes = Array(6).fill(false);
const nesChannelMutes = Array(6).fill(false);
let mixedPlaybackParts = [];
let dualFm = [];
let dualPsg = [];
let inspectedPsg = null;
let dualDmg = [];
let inspectedDmg = null;
let inspectedFm = 0;
function resetDualFmRegisters() {
  for (const fm of dualFm) {
    fm.channels = Array.from({length:6}, (_,ch) => buildMonitorChannel(ch,fm.part.kind));
    fm.high = [0,0];
    if (fm.ssgMuted) {
      fm.ssg = createPsgMonitor(fm.part.kind);
      fm.adpcm = createOpnAdpcmMonitor(fm.part.kind);
    }
  }
}
const sourceMutes = { t6w28: false, psg: false, ssg: false, rhythm: false, adpcmB: false, pcm: false, pwm: false, oki: false, oki6295: false, segapcm: false, msm5205:false };
const adpcmAChannelMutes = {ym2608:Array(6).fill(false), ym2610:Array(6).fill(false)};
const ym3438ChannelMutes = Array(6).fill(false);
const arcadeChannelMutes = new Map();
const rf5c68ChannelMutes=Array(8).fill(false);
const segaPcmChannelMutes = Array(16).fill(false);
let hasSegaPcmVoices = false;
const rf5c164ChannelMutes = Array(8).fill(false);
const ssgChannelMutes = [false, false, false];
const oki6295VoiceMutes = Array(4).fill(false);
const oki6295VoiceLabels = ['Voice 1','Voice 2','Voice 3','Voice 4'];
const psgChannelMutes = [false, false, false, false];
// Without the rhythm ROM, decoding its all-zero sample stream is audible
// noise, not silence (see YM2608_RHYTHM_ROM_WARNING) - force the source
// mute so the chip stays quiet there regardless of the user's toggle,
// without touching sourceMutes.rhythm itself (the toggle still reflects
// what the user actually chose, for when the ROM does get imported).
function effectiveSourceMutes() {
  if (currentChipKind === 'ym2608' && ym2608NeedsRhythmRom && !ym2608AdpcmARomBytes) {
    return { ...sourceMutes, rhythm: true };
  }
  return sourceMutes;
}
const CHANNEL_MUTE_CHIPS = ['qsound', 'wonderswan', 'pokey', 'huc6280', 'ym2151', 'ymf262', 'ym2413', 'ym3526', 'ym3812', 'gameboy', 'nes'];
function channelMutesForChip(chipKind) {
  return chipKind === 'ym2413' ? opllChannelMutes
    : chipKind === 'ymf262' ? opl3ChannelMutes
    : chipKind === 'ym3526' ? ym3526ChannelMutes
    : chipKind === 'ym3812' ? ym3812ChannelMutes
    : chipKind === 'wonderswan' ? wonderswanChannelMutes
    : chipKind === 'qsound' ? qsoundChannelMutes
    : chipKind === 'pokey' ? pokeyChannelMutes
    : chipKind === 'huc6280' ? huc6280ChannelMutes
    : chipKind === 'nes' ? nesChannelMutes
    : chipKind === 'gameboy' ? gameboyChannelMutes
    : chipKind === 'ym2151' ? opmChannelMutes
    : null;
}
let lastYm2612DacEnable = 0x00;
let monitorToggleHandlerBound = false;
let workletQueueMultiplier = 2;
let workletPumpScheduled = false;
let playbackUiDirty = false;
let playbackUiRenderScheduled = false;
let lastParseInfo = null;
let masterVolume = audioPreferences.getMaster();
const mixerUi = createMixerUi({
  container: document.getElementById('mixerStrips'),
  resetButton: document.getElementById('mixerReset'),
  preferences: audioPreferences,
  onError(error) {setStatus(`Source Mixer update failed: ${error.message}`);},
  onChange() {
    if (spcView.active) spcView.setChipMix(audioPreferences.getChip('spc'));
    if (songPlayer?.setChipMix) songPlayer.setChipMix(audioPreferences.getChip(songPlayer.mixerId));
    player?.clearCheckpoints();
    flushPendingAudio();
  },
  onReset() {masterVolume = 1; updateMasterVolumeUi(); applyMasterVolume(); flushPendingAudio();},
});
document.getElementById('mixerMaster').addEventListener('input', event => {
  masterVolume = Number(event.target.value) / 100;
  updateMasterVolumeUi(); applyMasterVolume(); flushPendingAudio();
});
let playbackPreparePromise = null;
let activeYm2203ModuleFactoryPromise = null;
let activeYm2608ModuleFactoryPromise = null;
let ymf278bWaveRomBytes = null;
let ymf278bWaveRomName = "";
let ymf278bNeedsWaveRom = false;
const YMF278B_ROM_WARNING = 'This YMF278B track needs yrw801.rom (2 MiB). Import it using the file selector or drag and drop, then press Play.';
let ym2608AdpcmARomBytes = null;
let ym2608AdpcmARomName = "";
const rhythmWaves=mountOpnaRhythmWaves(document.getElementById('rhythmMonitor'),requestChannelMonitorRender);
let ym2608NeedsRhythmRom = false;
const YM2608_RHYTHM_ROM_WARNING = 'This YM2608 track uses rhythm samples. Without ym2608_adpcm_rom.bin the rhythm channel decodes silence as noise. Import it using the file selector or drag and drop.';

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const NOTEISH_REFERENCE_MIDI = 62;
const NOTEISH_REFERENCE_BLOCK = 4;
const NOTEISH_REFERENCE_FNUM = 553;
const NOTEISH_GRAPH_MIN_MIDI = 24;
const NOTEISH_GRAPH_MAX_MIDI = 96;
const NOTEISH_HISTORY_WINDOW_MS = 8000;

const playbackWarnings = new Set();
function setPlaybackError(message = '') {
  const panel = document.getElementById('playbackError');
  panel.textContent = panel.title = message;
  panel.hidden = !message;
}
function reportPlaybackError(error) {
  const message = error?.message || String(error);
  setPlaybackError(`Playback could not start: ${message}`);
  setStatus(`Error: ${message}`);
}

function renderPlaybackWarnings() {
  const panel = document.getElementById('playbackWarnings');
  panel.textContent = panel.title = [...playbackWarnings].join('\n');
  panel.hidden = playbackWarnings.size === 0;
}
function reportPlaybackWarning(message) {
  const block = /^Skipping unsupported VGM data block (0x[0-9a-f]+) \(size=\d+\)$/i.exec(message);
  if (block) {
    message = `Unsupported VGM data block ${block[1].toLowerCase()} was skipped. Playback may be incomplete.`;
  } else if (!message.startsWith('Unsupported DAC stream skipped:') && !message.includes('OKIM6258') &&
      !message.startsWith('Sega PCM mixed with YM2151')) { console.warn(message); return; }
  if (playbackWarnings.has(message) || playbackWarnings.size >= 100) return;
  playbackWarnings.add(message);
  renderPlaybackWarnings();
}
function clearPlaybackWarnings() {
  playbackWarnings.clear();
  renderPlaybackWarnings();
}

function setStatus(message) {
  status.textContent = status.title = message;
  status.hidden = !message;
}

function currentStatusSuffix() {
  if (currentChipKind === 'ymf278b') {
    if (ymf278bWaveRomBytes) return ` Wave ROM: ${ymf278bWaveRomName}.`;
    if (ymf278bNeedsWaveRom) return ' Sample data is not embedded. Import yrw801.rom (2 MiB) to play this track.';
  }
  return ym2608AdpcmARomBytes
    ? ` YM2608 ADPCM-A ROM: ${ym2608AdpcmARomName || `${ym2608AdpcmARomBytes.length} bytes`}.`
    : "";
}

function updateMasterVolumeUi() {
  dockVolumeRange.value = String(Math.round(masterVolume * 100));
  dockVolumeValue.textContent = `${Math.round(masterVolume * 100)}%`;
  document.getElementById('mixerMaster').value = String(Math.round(masterVolume * 100));
  document.getElementById('mixerMasterValue').textContent = `${Math.round(masterVolume * 100)}%`;
}

function applyMasterVolume() {
  songPlayer?.setVolume(masterVolume);
  audioPreferences.setMaster(masterVolume);
  const level = Math.min(masterVolume,3.8);
  if (masterBoost) masterBoost.gain.value = songPlayer?.outputNode ? 1 : Math.max(1,masterVolume / 3.8);
  spcView.setMasterVolume(level);
  engine?.setMasterVolume?.(level);
  player?.setMasterVolume?.(level);
}

function requestPlaybackUiRender() {
  playbackUiDirty = true;
  if (playbackUiRenderScheduled) {
    return;
  }
  playbackUiRenderScheduled = true;
  window.requestAnimationFrame(() => {
    playbackUiRenderScheduled = false;
    if (!playbackUiDirty) {
      return;
    }
    playbackUiDirty = false;
    const stats = player ? player.stats() : {};
    updatePlaybackButtons(stats);
  });
}

function createDockButtonAppender(root, chip) {
  const groups = new Map();
  return (button,label = chip.toUpperCase()) => {
    let group = groups.get(label);
    if (!group) {
      group = document.createElement('fieldset');
      const legend = document.createElement('legend');
      legend.textContent = label;
      group.append(legend);
      root.append(group);
      groups.set(label,group);
    }
    group.append(button);
  };
}

// Solo is scoped to one MultiPCM, Mikey or GA20 chip. Keep the previous mute mix for restore.
const pcmSolos = new Map();
function toggleArcadeChannel(id,ch,solo=false) {
  const mutes = arcadeChannelMutes.get(id);
  if (!mutes) return;
  if(solo && (id.startsWith('multipcm') || id.startsWith('k007232') || id.startsWith('ga20') || id.startsWith('mikey'))){
    const prior=pcmSolos.get(id);
    const restore=prior?.ch===ch;
    if(restore)pcmSolos.delete(id);
    else pcmSolos.set(id,{ch,previous:prior?.previous??mutes.slice()});
    for(let i=0;i<mutes.length;i++){
      mutes[i]=restore?prior.previous[i]:i!==ch;
      engine?.setPartChannelMuted(id,i,mutes[i]);
    }
  }else{
    pcmSolos.delete(id);
    mutes[ch] = !mutes[ch];
    engine?.setPartChannelMuted(id,ch,mutes[ch]);
  }
  renderMonitorToggles();
  flushPendingAudio();
}

function renderMonitorToggles() {
  ensureMonitorToggleHandler();
  if (currentChipKind === 'snes') {
    if (spcView.active) {
      if (spcView.dockControls.parentNode !== monitorToggles) monitorToggles.replaceChildren(spcView.dockControls);
    } else monitorToggles.replaceChildren();
    return;
  }
  monitorToggles.innerHTML = "";
  const append = createDockButtonAppender(monitorToggles,currentChipKind);
  if (['sid','vsu','scsp','spu','nds','gba'].includes(currentChipKind)) {
    const keyOnMask = currentChipKind === 'scsp' ? songPlayer?.read().keyOnMask : 0;
    for (let channel = 0; songPlayer && channel < (songPlayer.channelCount ?? 3); channel++) {
      const button = document.createElement('button');
      const bit = 1 << channel;
      const muted = Boolean(songPlayer.muteMask & bit);
      button.type = 'button'; button.className = 'channel-toggle' + (muted ? ' is-muted' : '');
      button.textContent = songPlayer.channelLabels?.[channel] ?? ('CH' + (channel+1));
      button.setAttribute('aria-label',currentChipKind.toUpperCase()+' '+button.textContent);
      button.setAttribute('aria-pressed',String(!muted));
      if (currentChipKind === 'scsp') {
        button.dataset.scspSlot = String(channel);
        button.title = 'SCSP slot ' + (channel + 1) + ' · Indicator: Key On';
        button.classList.toggle('is-key-on', Boolean(keyOnMask & bit));
      }
      button.onclick = () => {songPlayer.setMuteMask(songPlayer.muteMask ^ bit); renderMonitorToggles(); refreshGbaVoices();};
      append(button);
    }
    return;
  }
  if(currentChipKind==='mixed'){
    for(const part of mixedPlaybackParts){
      const muted=Boolean(sourceMutes[part.id]),button=document.createElement('button');
      button.type='button';button.className=`channel-toggle${muted?' is-muted':''}`;
      button.setAttribute('aria-pressed',String(!muted));
      button.setAttribute('data-monitor-toggle-kind','mixed-source');
      const fmIndex = dualFm.findIndex(fm => fm.part.id === part.id);
      const index = part.chipIndex ?? 0;
      const dmg = part.kind === 'gameboy' && dualDmg[index];
      const psg = part.chips.includes('psg') && dualPsg[index];
      const label = dualFm[fmIndex]?.label && part.chips.length === 1 ? dualFm[fmIndex].label : part.chips.map(chip => {
        const paired = noteishHeader[chip+'Clock'] & 0x40000000;
        const name = part.kind==='upd7759'?'µPD7759':part.kind==='mikey'?'Mikey':part.kind==='multipcm'?'MultiPCM':part.kind==='x1010'?'X1-010':part.kind==='c219'?'C219':part.kind==='ym3438'?'YM3438':chip === 'gameBoyDmg' ? 'Game Boy DMG' : chip === 'psg' ? 'Sega PSG' : chip.toUpperCase();
        return name + (paired ? ' ' + (index+1) : '');
      }).join(' + ');
      button.textContent = 'All';
      button.setAttribute('aria-label',label + ' All');
      button.setAttribute('data-mixed-source',part.id);
      append(button,label);
      const fm = dualFm[fmIndex];
      function addChannels(states,kind,labels) {
        states.forEach((muted,ch) => {
          if (kind === 'dual-fm-channel' && fm.channels[ch].unavailable) return;
          const toggle = document.createElement('button');
          toggle.type = 'button';
          toggle.className = 'channel-toggle' + (muted ? ' is-muted' : '');
          toggle.textContent = labels ? labels[ch] : 'CH' + (ch+1);
          toggle.dataset.monitorToggleKind = kind;
          toggle.dataset.chipIndex = (dmg || psg) ? index : fmIndex;
          if (kind === 'arcade-channel') toggle.dataset.partId = part.id;
          if(part.kind==='multipcm' || part.kind==='k007232' || part.kind==='ga20' || part.kind==='mikey'){
            toggle.title='Click to mute or unmute. Shift-click to solo or restore this chip.';
            if(pcmSolos.get(part.id)?.ch===ch)toggle.textContent+=' · Solo';
          }
          toggle.dataset.channelIndex = ch;
          toggle.setAttribute('aria-pressed',String(!muted));
          append(toggle,label);
        });
      }
      if (part.kind === 'okim6295') addChannels(oki6295VoiceMutes,'oki6295-voice',oki6295VoiceLabels);
      if (psg) addChannels(psg.mutes,'dual-psg-channel',['CH1','CH2','CH3','CH4 Noise']);
      if (part.kind === 'ym3438') addChannels(ym3438ChannelMutes,'ym3438-channel');
      if (arcadeChannelMutes.has(part.id)) addChannels(arcadeChannelMutes.get(part.id),'arcade-channel');
      if(part.kind==='rf5c68')addChannels(rf5c68ChannelMutes,'rf5c68-channel');
      if (dmg) addChannels(dmg.mutes,'dual-dmg-channel');
      if (!fm) continue;
      addChannels(fm.muted,'dual-fm-channel');
      if (fm.ssgMuted) {
        addChannels(fm.ssgMuted,'dual-ssg-channel',['SSG A','SSG B','SSG C']);
        const names = fm.part.kind === 'ym2608' ? rhythmNames : Array.from({length:6},(_,ch) => 'ADPCM-A CH' + (ch+1));
        addChannels(fm.sampleMutes,'dual-sample-channel',[...names,'ADPCM-B']);
      }
    }
    return;
  }

  function appendChannelToggles(states, kind, labels, group) {
    states.forEach((muted, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `channel-toggle${muted ? ' is-muted' : ''}`;
      button.textContent = labels[index];
      button.setAttribute('aria-pressed', String(!muted));
      button.dataset.monitorToggleKind = kind;
      button.dataset.channelIndex = String(index);
      append(button,group);
    });
  }
  if (['ym2203','ym2608','ym2610'].includes(currentChipKind)) {
    appendChannelToggles(ssgChannelMutes, 'ssg-channel', ['SSG A','SSG B','SSG C']);
  } else if (currentChipKind === 't6w28') {
    appendChannelToggles(psgChannelMutes, 'psg-channel', ['CH1','CH2','CH3','Noise'], 'T6W28');
  } else if (noteishHeader?.psgClock & 0x3fffffff) {
    appendChannelToggles(psgChannelMutes, 'psg-channel', ['PSG CH1','PSG CH2','PSG CH3','PSG CH4 Noise'], 'Sega PSG');
  }
  if (currentChipKind === 'ym2608' || currentChipKind === 'ym2610') {
    const labels = currentChipKind === 'ym2608' ? rhythmNames : Array.from({length:6}, (_,i) => 'ADPCM-A CH' + (i+1));
    appendChannelToggles(adpcmAChannelMutes[currentChipKind], 'adpcm-a-channel', labels);
  }
  if (hasSegaPcmVoices && ['segapcm','ym2151'].includes(currentChipKind)) {
    appendChannelToggles(segaPcmChannelMutes,'segapcm-channel',segaPcmChannelMutes.map((_,i) => 'CH'+(i+1)),'Sega PCM');
  }
  if (currentChipKind === 'ym2612' && (noteishHeader?.rf5c164Clock & 0x3fffffff)) {
    appendChannelToggles(rf5c164ChannelMutes, 'rf5c164-channel', rf5c164ChannelMutes.map((_,i) => 'PCM ' + (i+1)), 'RF5C164');
  }
  if (['msx', 'y8950'].includes(currentChipKind)) {
    for (const control of msxMuteControls(currentChipKind, noteishHeader)) {
      const muted = msxMutes.get(control.key) ?? false;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `channel-toggle${muted ? ' is-muted' : ''}`;
      button.textContent = control.label;
      if (control.chip !== 'ay8910' && control.channel >= 6) button.title = 'Rhythm: CH7 bass drum, CH8 hi-hat/snare, CH9 tom/cymbal.';
      button.setAttribute('aria-pressed', String(!muted));
      button.setAttribute('data-monitor-toggle-kind', 'msx-control');
      button.setAttribute('data-msx-control', control.key);
      append(button,control.chip.toUpperCase());
    }
    return;
  }
  if (currentChipKind === 'ay8910') {
    for (const control of ayMonitor.controls()) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `channel-toggle${control.muted ? ' is-muted' : ''}`;
      button.textContent = control.label;
      button.setAttribute('aria-pressed', String(!control.muted));
      button.setAttribute('data-monitor-toggle-kind', 'ay-control');
      button.setAttribute('data-ay-control', control.key);
      append(button,control.key === 'opll' ? 'YM2413' : 'AY / YM2149');
    }
    return;
  }
  for (const source of sourcesForChip(sourceChipKind(), hasOkiSource(), Boolean(noteishHeader?.okim6295Clock), Boolean(noteishHeader?.msm5205Clock))) {
    const button = document.createElement("button");
    if (source.key === 'psg' && !(noteishHeader?.psgClock & 0x3fffffff)) continue;
    const muted = sourceMutes[source.key];
    button.type = "button";
    button.className = `channel-toggle${muted ? " is-muted" : ""}`;
    button.textContent = source.label;
    button.setAttribute("aria-pressed", String(!muted));
    button.setAttribute("data-monitor-toggle-kind", source.key);
    if (source.key === 'oki6295') {
      button.textContent = 'All';
      button.setAttribute('aria-label','OKIM6295 All');
      append(button,'OKIM6295');
      appendChannelToggles(oki6295VoiceMutes,'oki6295-voice',oki6295VoiceLabels,'OKIM6295');
      continue;
    }
    append(button,({t6w28:"T6W28",psg:"Sega PSG",pcm:"RF5C164",pwm:"PWM",oki:"OKIM6258",oki6295:"OKIM6295",msm5205:"MSM5205",segapcm:"Sega PCM"})[source.key]);
  }

  if (CHANNEL_MUTE_CHIPS.includes(currentChipKind)) {
    channelMutesForChip(currentChipKind).forEach((muted, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `channel-toggle${muted ? ' is-muted' : ''}`;
      button.textContent = currentChipKind === 'pokey' ? `POKEY${pokeyChannelMutes.length > 4 ? ` ${Math.floor(index / 4) + 1}` : ''} CH${index % 4 + 1}` : `CH${index + 1}`;
      if (currentChipKind === 'qsound' && index >= 16) button.textContent = 'ADPCM ' + (index-15);
      button.setAttribute('aria-pressed', String(!muted));
      button.setAttribute('data-monitor-toggle-kind', 'opm-channel');
      if (currentChipKind === 'ym2413') button.title = 'Rhythm: CH7 bass drum, CH8 hi-hat/snare, CH9 tom/cymbal.';
      if (currentChipKind === 'ymf262') button.title = '4-op: either channel mutes the pair. Rhythm: CH7 bass drum, CH8 hi-hat/snare, CH9 tom/cymbal.';
      if (currentChipKind === 'wonderswan') button.title = 'CH1 wave; CH2 wave / Voice PCM; CH3 wave / Sweep; CH4 wave / Noise.';
      if (currentChipKind === 'pokey') button.title = 'Physical output channel. Joined lower channels and filter clocks may drive other voices; muting their output preserves those timer dependencies.';
      if (['gameboy','nes'].includes(currentChipKind)) button.title = currentChipKind==='nes'?'CH1/CH2 pulse, CH3 triangle, CH4 noise, CH5 DMC, CH6 FDS (when present).':'CH1/CH2 square, CH3 wave, CH4 noise.';
      button.setAttribute('data-channel-index', String(index));
      append(button,currentChipKind === 'pokey' && pokeyChannelMutes.length > 4 ? 'POKEY ' + (1 + Math.floor(index/4)) : undefined);
    });
  }
  if (currentChipKind === 'ymf278b') {
    const groups = [['FM', ymf278bFmChannelMutes, 'ymf278b-fm-channel'], ['PCM', ymf278bPcmChannelMutes, 'ymf278b-pcm-channel']];
    for (const [label, mutes, kind] of groups) {
      mutes.forEach((muted, index) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `channel-toggle${muted ? ' is-muted' : ''}`;
        button.textContent = `${label} CH${index + 1}`;
        button.setAttribute('aria-pressed', String(!muted));
        button.setAttribute('data-monitor-toggle-kind', kind);
        button.setAttribute('data-channel-index', String(index));
        append(button);
      });
    }
  }
  channelMonitor.forEach((channel) => {
    if (channel.unavailable) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = `channel-toggle${channel.muted ? " is-muted" : ""}`;
    button.textContent = `CH${channel.channel + 1}`;
    button.setAttribute("data-monitor-toggle-kind", "channel");
    button.setAttribute("aria-pressed", String(!channel.muted));
    button.setAttribute("data-channel-index", String(channel.channel));
    append(button);
  });
}

function ensureMonitorToggleHandler() {
  if (monitorToggleHandlerBound) {
    return;
  }
  monitorToggleHandlerBound = true;
  const handleToggle = (event) => {
    const target = event.target instanceof Element
      ? event.target.closest("[data-monitor-toggle-kind]")
      : null;
    if (!target) {
      return;
    }
    event.preventDefault();
    const kind = target.getAttribute("data-monitor-toggle-kind");
    if (currentChipKind === 'mixed' && (kind === 'dual-psg-channel' || kind === 'psg-channel' && inspectedPsg !== null)) {
      const index = kind === 'dual-psg-channel' ? Number(target.dataset.chipIndex) : inspectedPsg;
      const psg = dualPsg[index], ch = Number(target.dataset.channelIndex);
      psg.mutes[ch] = !psg.mutes[ch];
      psg.device?.setPsgChannelMuted(ch,psg.mutes[ch]);
      if (inspectedPsg === index) renderChannelMonitor();
      renderMonitorToggles();
      flushPendingAudio();
      return;
    }
    if (currentChipKind === 'mixed' && kind === 'dual-dmg-channel') {
      const index = Number(target.dataset.chipIndex), ch = Number(target.dataset.channelIndex);
      const dmg = dualDmg[index];
      dmg.mutes[ch] = !dmg.mutes[ch];
      dmg.device?.setChannelMuted(ch,dmg.mutes[ch]);
      if (inspectedDmg === index) renderDmgView(dmg.monitor,dmg.mutes,index);
      renderMonitorToggles();
      flushPendingAudio();
      return;
    }
    if (currentChipKind === 'mixed' && (kind === 'dual-sample-channel' || kind === 'adpcm-a-channel')) {
      const index = kind === 'dual-sample-channel' ? Number(target.dataset.chipIndex) : inspectedFm;
      toggleDualSampleMute(index,Number(target.dataset.channelIndex));
      return;
    }
    if (currentChipKind === 'mixed' && kind === 'ssg-channel' && dualFm[inspectedFm]?.ssgMuted) {
      toggleDualFmChannel(inspectedFm,Number(target.dataset.channelIndex),true);
      return;
    }
    if (kind === 'arcade-channel') {
      const id = target.dataset.partId, ch = Number(target.dataset.channelIndex);
      toggleArcadeChannel(id,ch,event.shiftKey);
      return;
    }
    if (['oki6295-voice','ym3438-channel','rf5c68-channel','rf5c164-channel','segapcm-channel','ssg-channel','psg-channel','adpcm-a-channel'].includes(kind)) {
      const channelControls = {
        'oki6295-voice':[oki6295VoiceMutes,'setOki6295VoiceMuted'],
        'ym3438-channel':[ym3438ChannelMutes,'setYm3438ChannelMuted'],
        'rf5c68-channel':[rf5c68ChannelMutes,'setRf5c68ChannelMuted'],
        'segapcm-channel':[segaPcmChannelMutes,'setSegaPcmChannelMuted'],
        'rf5c164-channel':[rf5c164ChannelMutes, 'setRf5c164ChannelMuted'],
        'ssg-channel':[ssgChannelMutes, 'setSsgChannelMuted'],
        'psg-channel':[psgChannelMutes, 'setPsgChannelMuted'],
        'adpcm-a-channel':[adpcmAChannelMutes[currentChipKind], 'setAdpcmAChannelMuted'],
      };
      const [states, method] = channelControls[kind];
      const index = Number(target.dataset.channelIndex);
      if (!states || !Number.isInteger(index) || index < 0 || index >= states.length) return;
      states[index] = !states[index];
      engine?.[method]?.(index, states[index]);
      renderMonitorToggles();
      requestChannelMonitorRender();
      flushPendingAudio();
      return;
    }
    if (['dual-fm-channel','dual-ssg-channel'].includes(kind) && currentChipKind === 'mixed') {
      toggleDualFmChannel(Number(target.dataset.chipIndex),Number(target.dataset.channelIndex),kind === 'dual-ssg-channel');
      return;
    }
    if(kind==='mixed-source' && currentChipKind==='mixed'){toggleSourceMute(target.getAttribute('data-mixed-source'));return;}
    if (kind === 'msx-control' && ['msx', 'y8950'].includes(currentChipKind)) {
      const control = msxMuteControls(currentChipKind, noteishHeader).find(c => c.key === target.getAttribute('data-msx-control'));
      if (!control) return;
      const muted = !(msxMutes.get(control.key) ?? false);
      applyMsxMute(engine, currentChipKind, control, muted);
      msxMutes.set(control.key, muted);
      renderMonitorToggles();
      flushPendingAudio();
      return;
    }
    if (kind === 'ay-control' && currentChipKind === 'ay8910') {
      ayMonitor.toggle(target.getAttribute('data-ay-control'));
      return;
    }
    if (sourcesForChip(sourceChipKind(), hasOkiSource(), Boolean(noteishHeader?.okim6295Clock), Boolean(noteishHeader?.msm5205Clock)).some((source) => source.key === kind)) {
      toggleSourceMute(kind);
      return;
    }
    if (kind === 'opm-channel' && CHANNEL_MUTE_CHIPS.includes(currentChipKind)) {
      toggleOpmChannelMute(Number(target.getAttribute('data-channel-index')));
      return;
    }
    if ((kind === 'ymf278b-fm-channel' || kind === 'ymf278b-pcm-channel') && currentChipKind === 'ymf278b') {
      toggleYmf278bChannelMute(kind === 'ymf278b-pcm-channel', Number(target.getAttribute('data-channel-index')));
      return;
    }
    if (kind === "channel") {
      const channelIndex = Number(target.getAttribute("data-channel-index"));
      toggleChannelMute(channelIndex);
    }
  };
  monitorToggles.addEventListener("click", event => {
    if (event.detail === 0) handleToggle(event); // Keyboard or assistive activation.
  });
  monitorToggles.addEventListener("pointerdown", handleToggle);
  for (const id of ["psgMonitor","rhythmMonitor","adpcmAMonitor","pcmMonitor","gameboyWaveMonitor"]) document.getElementById(id).addEventListener("click", handleToggle);
}

function createChannelMonitorState() {
  // PSG-only / PWM-only inputs share the Genesis renderer, but have no FM channels.
  if (currentChipKind === 'ym2612' && !(noteishHeader.ym2612Clock & 0x3fffffff)) return [];
  if (["t6w28", "qsound", "pokey", "mixed", "wonderswan", "huc6280", "okim6295", "okim6258", "msx", "y8950", "ymf278b", "ym3526", "ym3812", "ymf262", "segapcm", "nes", "gameboy", "ym2151", "ym2413", "ay8910"].includes(currentChipKind)) return [];
  const channelCount = currentChipKind === "ym2203" ? 3 : 6;
  return Array.from({ length: channelCount }, (_, index) => buildMonitorChannel(index));
}

function buildMonitorChannel(index,kind = currentChipKind) {
  const unavailable = kind === "ym2610" && !(noteishHeader.ym2610Clock & 0x80000000) && [0,3].includes(index);
  return {
    channel: index,
    keyOn: false,
    keyMask: 0,
    lfo: 0,
    csm: false,
    panLeft: false,
    panRight: false,
    algorithm: 7,
    feedback: 0,
    block: 0,
    fnum: 0,
    noteMinMidi: null,
    noteMaxMidi: null,
    noteHistory: [],
    noteSequence: [],
    noteSequenceOpen: false,
    lastSequenceNote: null,
    muted: channelMuteStates[index] || unavailable,
    unavailable,
    b4Value: 0xc0,
    specialMode: false,
    specialFrequencies: {
      1: createFrequencyChangeState(),
      2: createFrequencyChangeState(),
      3: createFrequencyChangeState(),
      4: createFrequencyChangeState(),
    },
    dacEnabled: false,
    dacValue: 0,
    changedAt: {
      keyOn: 0,
      pan: 0,
      algorithm: 0,
      feedback: 0,
      block: 0,
      fnum: 0,
      specialMode: 0,
      dacEnabled: 0,
      dacValue: 0,
    },
    operators: {
      1: { dt: 0, multi: 1, tl: 127, rs: 0, ar: 0, am: 0, d1r: 0, d2r: 0, sl: 0, rr: 15, ssg: 0, changedAt: createOperatorChangeState() },
      2: { dt: 0, multi: 1, tl: 127, rs: 0, ar: 0, am: 0, d1r: 0, d2r: 0, sl: 0, rr: 15, ssg: 0, changedAt: createOperatorChangeState() },
      3: { dt: 0, multi: 1, tl: 127, rs: 0, ar: 0, am: 0, d1r: 0, d2r: 0, sl: 0, rr: 15, ssg: 0, changedAt: createOperatorChangeState() },
      4: { dt: 0, multi: 1, tl: 127, rs: 0, ar: 0, am: 0, d1r: 0, d2r: 0, sl: 0, rr: 15, ssg: 0, changedAt: createOperatorChangeState() },
    },
  };
}

function createFrequencyChangeState() {
  return {
    block: 0,
    fnum: 0,
    changedAt: {
      block: 0,
      fnum: 0,
    },
  };
}

function createOperatorChangeState() {
  return {
    dt: 0,
    multi: 0,
    tl: 0,
    rs: 0,
    ar: 0,
    am: 0,
    d1r: 0,
    d2r: 0,
    sl: 0,
    rr: 0,
    ssg: 0,
  };
}

function recentAdpcmStart(time) {
  return time > 0 && performance.now() - time < 350;
}

function changeAgeOpacity(changedAt) {
  if (!changedAt) {
    return 0;
  }
  const age = performance.now() - changedAt;
  if (age >= 1800) {
    return 0;
  }
  return 1 - (age / 1800);
}

function hasRecentChannelChanges() {
  for (const channel of channelMonitor) {
    if (channel.unavailable) continue;
    for (const value of Object.values(channel.changedAt)) {
      if (changeAgeOpacity(value) > 0) {
        return true;
      }
    }
    for (const frequency of Object.values(channel.specialFrequencies || {})) {
      if (changeAgeOpacity(frequency.changedAt?.block) > 0 || changeAgeOpacity(frequency.changedAt?.fnum) > 0) {
        return true;
      }
    }
    for (const operator of Object.values(channel.operators)) {
      for (const value of Object.values(operator.changedAt)) {
        if (changeAgeOpacity(value) > 0) {
          return true;
        }
      }
    }
  }
  return false;
}

function ensureChannelMonitorRenderTimer() {
  if (channelMonitorRenderTimer) {
    return;
  }
  channelMonitorRenderTimer = window.setInterval(() => {
    if (currentChipKind==='ym2151') opmMonitor.catchUp();
    if (document.hidden || operatorInfoPanel.hidden || !okiMonitorRoot.isConnected || okiMonitorRoot.closest('[hidden]')) {
      okiMonitor.hide();
    } else if (currentBuffer && noteishHeader?.okim6295Clock) {
      const position = timelineSelectionPending && seekSelection !== null ? seekSelection : playbackHeadSample();
      okiMonitor.render(position, !!player?.isPlaying(), loopCheckbox.checked);
    }
    if(!document.hidden && !operatorInfoPanel.hidden && currentChipKind==='qsound' && qsoundMonitorRoot.isConnected && !qsoundMonitorRoot.closest('[hidden]')){
      qsoundMonitor.render(timelineSelectionPending && seekSelection!==null?seekSelection:playbackHeadSample(),loopCheckbox.checked,!!player?.isPlaying());
    } else qsoundMonitor.hide();
    if (!document.hidden && ['pokey','t6w28'].includes(currentChipKind) && !noteishPanel.hidden) {
      songTimeline.cursor(timelineSelectionPending ? (seekSelection ?? songTimeline.selected()) : playbackHeadSample(), !!player?.isPlaying(), loopCheckbox.checked);
    }
    if (!document.hidden && townsMonitor && !townsNotesPanel.hidden) {
      townsMonitor.render(timelineSelectionPending && seekSelection !== null ? seekSelection : playbackHeadSample(), loopCheckbox.checked, true);
    }
    if (document.hidden || operatorInfoPanel.hidden) return;
    if (currentChipKind === 'nes' && nesMonitorRoot.isConnected && !nesMonitorRoot.closest('[hidden]')) {
      nesVoiceView.render(timelineSelectionPending ? (seekSelection ?? songTimeline.selected()) : playbackHeadSample(), loopCheckbox.checked);
    }
    for (const monitor of cursorMonitors) {
      if (!monitor.root.closest('[hidden]')) monitor.render(monitorPlaybackPosition(),loopCheckbox.checked);
    }
    const recentAdpcm = currentChipKind === 'mixed' ? dualFm[inspectedFm]?.adpcm : opnAdpcm;
    const activePsg = dualPsg[inspectedPsg]?.monitor ?? psgMonitor;
    const psgRecent = recentAdpcm?.starts.some(recentAdpcmStart) || (currentChipKind === 'ym2151' && opmMonitor.hasRecentChanges()) || activePsg.changedAt.some((time) => changeAgeOpacity(time) > 0) ||
      changeAgeOpacity(pcmMonitor.changedAt) > 0 || pcmMonitor.channels.some((channel) => changeAgeOpacity(channel.changedAt) > 0);
    if (!channelMonitorDirty && !hasRecentChannelChanges() && !psgRecent && !psgHighlightActive) {
      return;
    }
    renderChannelMonitor();
    psgHighlightActive = psgRecent;
    channelMonitorDirty = false;
  }, 120);
}

// Note-ish/fretboard history timestamps use song time (the VGM's own sample
// position), not wall-clock time: it freezes while paused and jumps correctly
// on seek, so the ghost trail does not keep aging/fading while nothing plays.
function wonderSwanNotePosition(){
  return timelineSelectionPending && seekSelection!==null ? seekSelection : Math.max(0,Math.floor(playbackHeadSample()));
}

function songTimeMs() {
  if(currentChipKind==='wonderswan')return wonderSwanNotePosition()/44.1;
  if(spcView.active)return spcView.state.positionSeconds*1000;
  return (player?.processedWaitSamples ?? 0) / 44.1;
}

function hasRecentFretboardHistory() {
  return noteishInstrument.value === "fretboard" && noteishChannels().some(channel => {
    const last = channel.noteHistory.at(-1);
    return last && songTimeMs() - last.time <= FRET_TRAIL_MS + 200;
  });
}

function ensureNoteishRenderTimer() {
  if (noteishRenderTimer) {
    return;
  }
  noteishRenderTimer = window.setInterval(() => {
    if(wonderSwanNoteCursor && currentChipKind==='wonderswan' && (!noteishPanel.hidden || player?.isPlaying()))
      wonderSwanNoteCursor.read(wonderSwanNotePosition(),loopCheckbox.checked);
    if (noteishPanel.hidden) {
      return;
    }
    if (!noteishDirty && !player?.isPlaying?.() && !(spcView.active&&spcView.state.playing) && !hasRecentChannelChanges() && !hasRecentFretboardHistory()) {
      return;
    }
    renderNoteishGrid();
    noteishDirty = false;
  }, 90);
}

function requestChannelMonitorRender() {
  channelMonitorDirty = true;
}

function requestNoteishRender() {
  noteishDirty = true;
}

function renderRegisterRows(table, rows, muteStates) {
  const body = table.tBodies[0];
  rows.forEach(({name, active, values}, index) => {
    const existing = body.rows[index];
    const row = existing ?? body.insertRow();
    if (!existing) {
      const header = document.createElement("th");
      header.scope = "row";
      if (muteStates) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = name;
        button.className = 'channel-toggle';
        button.dataset.monitorToggleKind = table.dataset.muteKind;
        button.dataset.channelIndex = String(index);
        header.append(button);
      } else header.textContent = name;
      row.append(header);
      for (let i = 0; i < values.length; i++) {
        const cell = row.insertCell();
        if (table.id === 'pcmChannels') cell.dataset.label = table.tHead.rows[0].cells[i + 1].textContent;
      }
    }
    if (muteStates) {
      const button = row.cells[0].firstElementChild;
      button.setAttribute('aria-pressed', String(!muteStates[index]));
      button.classList.toggle('is-muted', muteStates[index]);
    }
    row.classList.toggle("is-active", active);
    row.cells[0].title = table.id === 'pcmChannels' ? (active ? 'Channel enabled' : 'Channel disabled') : table.dataset.pulse ? "Recent start command" : active ? "Volume register active" : "Volume register silent";
    values.forEach((value, i) => {
      const cell = row.cells[i + 1];
      if (cell.textContent === String(value)) return;
      cell.textContent = String(value);
      if (existing && !table.closest("[hidden]")) {
        for (const animation of cell.getAnimations()) animation.cancel();
        cell.animate([{backgroundColor:"#ffcb79"}, {backgroundColor:"transparent"}], 750);
      }
    });
  });
}

function renderPsgMonitor(monitor = psgMonitor, mutes = monitor.kind === 'ssg' ? ssgChannelMutes : psgChannelMutes, label) {
  const ssg = monitor.kind === 'ssg';
  const muted = label ? sourceMutes[(ssg ? dualFm[inspectedFm] : dualPsg[inspectedPsg]).part.id] : ssg ? sourceMutes.ssg : sourceMutes.psg;
  const state = describePsgMonitor(monitor,muted);
  const chip = label ?? (currentChipKind === 'ym2610' && (noteishHeader.ym2610Clock & 0x80000000) ? 'YM2610B' : currentChipKind.toUpperCase());
  document.getElementById('psgMonitorTitle').textContent = (ssg ? chip + ' SSG' : (label ?? 'Sega PSG')) + (muted ? ' · Muted' : '');
  const token = (label, value, ...registers) => renderChannelChip(label, value,
    Math.max(0, ...registers.map((r) => monitor.changedAt[r])), "166 214 148");
  const segaTable = document.getElementById("segaPsgChannels");
  const ssgTable = document.getElementById("ssgChannels");
  segaTable.hidden = ssg;
  ssgTable.hidden = !ssg;
  document.getElementById("psgMonitorGrid").hidden = !ssg;
  if (ssg) {
    renderRegisterRows(ssgTable, state.channels.map(ch => ({
      name: ch.name, active: ch.envelope || ch.volume > 0,
      values: [ch.period, ch.toneEnabled ? "ON" : "OFF", ch.noiseEnabled ? "ON" : "OFF", ch.envelope ? "ENV" : ch.volume],
    })), mutes);
    document.getElementById("ssgShared").innerHTML = token("NOISE PERIOD", state.noisePeriod, 6) +
      token("ENV PERIOD", state.envelope.period, 11, 12) + token("SHAPE", state.envelope.shape, 13) +
      ["continue", "attack", "alternate", "hold"].map(key => token(key.toUpperCase(), state.envelope[key] ? "ON" : "OFF", 13)).join("");
  } else {
    const noise = state.noise;
    const rate = noise.tone3Linked ? `Tone 3 · period ${state.channels[2].period}` : [16, 32, 64][noise.rate];
    const rows = [...state.channels.map(ch => [ch.name, ch.period, "Tone", ch.attenuation]),
      ["Noise", rate, noise.mode, noise.attenuation]];
    renderRegisterRows(segaTable, rows.map(([name, period, mode, attenuation]) => ({
      name, active: attenuation < 15, values: [period, mode, attenuation === 15 ? "15 · MUTE" : attenuation],
    })), mutes);
  }
  document.getElementById("psgMonitorRegisters").innerHTML = state.registers.map((value, r) => token(`R${r.toString(16).toUpperCase().padStart(2, "0")}`, `0x${value.toString(16).toUpperCase().padStart(2, "0")}`, r)).join("");
}

function renderSampleLinks(table, getTrigger) {
  for (const [i, row] of Array.from(table.tBodies[0].rows).entries()) {
    let open = row.querySelector('[data-open-sample]');
    if (!open) {
      open = document.createElement('button');
      open.type = 'button';
      open.dataset.openSample = '';
      open.textContent = 'Open sample';
      open.onclick = () => {
        const trigger = getTrigger(i);
        if (!trigger || sampleTab.disabled) return;
        setOutputTab('samples');
        void sampleExplorer.openSampleTrigger(trigger);
      };
      row.insertCell().append(open);
    }
    open.disabled = !getTrigger(i) || sampleTab.disabled;
  }
}

function renderPcmMonitor() {
  const state = describeRf5c164Monitor(pcmMonitor, currentHasPcm, currentPcmClock, sourceMutes.pcm);
  document.getElementById("pcmMonitorTitle").textContent = `RF5C164 PCM${state.used ? (state.muted ? " · Muted" : " · Used") : " · Not used"}`;
  document.getElementById("pcmMonitorStatus").textContent = !currentBuffer ? "No file loaded." : !state.used
    ? "RF5C164 is not used by this file (VGM header)."
    : `Clock: ${state.clock.toLocaleString()} Hz · Chip: ${state.enabled ? "ON" : "OFF"} · Channels enabled: ${state.channels.filter((c) => c.enabled).length} / 8 · Register writes: ${state.writes} · RAM transfers: ${state.memoryWrites} (${state.transferredBytes.toLocaleString()} bytes)`;
  const grid = document.getElementById("pcmMonitorGrid");
  grid.hidden = !state.used;
  document.getElementById("pcmMonitorHelp").hidden = !state.used;
  if (!state.used) return;
  document.getElementById("pcmShared").textContent = `Selected CH ${state.selectedChannel} · RAM bank ${state.ramBank}`;
  renderRegisterRows(document.getElementById("pcmChannels"), state.channels.map(ch => ({
    name:ch.name, active:ch.enabled, values:[ch.enabled ? 'ON' : 'OFF', ch.volume, ch.panLeft, ch.panRight,
      ch.step, formatHex(ch.startAddress,4), formatHex(ch.loopAddress,4)],
  })), rf5c164ChannelMutes);
  renderSampleLinks(document.getElementById("pcmChannels"), i => pcmMonitor.lastTriggers[i]);
}

function resetOpmNotes(clock) {
  opmNoteChannels = Array.from({length:8},(_,channel)=>({opm:true,channel,label:`YM2151 CH${channel+1}`,keyOn:false,noteMidi:null,noteHistory:[],noteMinMidi:null,noteMaxMidi:null,reason:null,kc:0,kf:0}));
  opmNoteTracker = createOpmNoteTracker(clock,(index,state,sample)=>{
    const ch=opmNoteChannels[index],now=songTimeMs();
    Object.assign(ch,{keyOn:state.keyOn,noteMidi:state.midi,reason:state.reason,kc:state.kc,kf:state.kf});
    ch.noteHistory.push({time:now,sample,midiFloat:state.midi});
    if(state.midi!==null){ch.noteMinMidi=ch.noteMinMidi===null?state.midi:Math.min(ch.noteMinMidi,state.midi);ch.noteMaxMidi=ch.noteMaxMidi===null?state.midi:Math.max(ch.noteMaxMidi,state.midi);}
    pruneChannelNoteHistory(ch,now);requestNoteishRender();
  });
  requestNoteishRender();
}

function noteishChannels() {
  if (currentChipKind === 'pokey') return [];
  if(currentChipKind==='snes'&&spcView.active){
    const state=spcView.state;
    return spcNoteish.channelsAt(state.positionSeconds,{muteMask:state.muteMask,stopped:!state.playing&&!state.paused});
  }
  if (currentChipKind === "ym2151") return opmNoteChannels;
  if (currentChipKind === "ym2413") return ym2413NoteChannels;
  if (["msx","y8950","wonderswan","huc6280","gameboy","nes","ymf278b","ymf262","ym3526","ym3812"].includes(currentChipKind)) return apuNoteChannels;
  const fm = noteishHeader.psgClock && !noteishHeader[`${currentChipKind}Clock`] ? [] : channelMonitor;
  const opllExtra = currentChipKind === "ay8910" && (noteishHeader.ym2413Clock & 0x3fffffff) ? ym2413NoteChannels : [];
  return [...fm.filter(ch=>!ch.unavailable), ...toneChannels, ...opllExtra];
}

function updateToneMonitor() {
  if (currentChipKind === 'pokey') {toneChannels = []; return;}
  if (["mixed", "wonderswan", "huc6280", "okim6295", "okim6258", "msx", "y8950", "ymf278b", "ym3526", "ym3812", "ymf262", "segapcm", "nes", "gameboy", "ym2151", "ym2413"].includes(currentChipKind)) { toneChannels = []; return; }
  const clock = (psgMonitor.kind === 'ssg' ? noteishHeader[`${currentChipKind}Clock`] : noteishHeader.psgClock) & 0x3fffffff;
  if (!clock) { toneChannels = []; return; }
  if (!toneChannels.length) toneChannels = Array.from({length:3}, (_,index)=>({...buildMonitorChannel(index), tone:true, toneMidi:null}));
  const now = songTimeMs();
  describeToneNotes(psgMonitor, clock).forEach((note,i)=>{
    const ch = toneChannels[i];
    ch.unavailable = false;
    const midi = note.keyOn ? note.midi : null;
    if (ch.keyOn !== note.keyOn || ch.toneMidi !== note.midi) {
      ch.noteHistory.push({time:now,midiFloat:midi});
      if (note.keyOn && midi !== null) {
        ch.noteMinMidi = ch.noteMinMidi === null ? midi : Math.min(ch.noteMinMidi,midi);
        ch.noteMaxMidi = ch.noteMaxMidi === null ? midi : Math.max(ch.noteMaxMidi,midi);
      }
    }
    ch.keyOn=note.keyOn; ch.toneMidi=note.midi; ch.label=note.name; ch.period=note.period;
    ch.envelope=note.envelope; ch.noise=note.noise;
    pruneChannelNoteHistory(ch,now);
  });
  requestNoteishRender();
}

function updateYm2413ToneMonitor() {
  if (!ym2413NoteChannels.length) ym2413NoteChannels = Array.from({length:9}, (_,index)=>({...buildMonitorChannel(index), opll:true, toneMidi:null, label:`OPLL CH${index+1}`}));
  const now = songTimeMs();
  ym2413Monitor.describe().channels.forEach((state,i)=>{
    const ch = ym2413NoteChannels[i];
    ch.unavailable = false;
    const midi = state.midi;
    if (ch.keyOn !== state.keyOn || ch.toneMidi !== midi) {
      ch.noteHistory.push({time:now,midiFloat:midi});
      if (state.keyOn) {
        ch.noteMinMidi = ch.noteMinMidi === null ? midi : Math.min(ch.noteMinMidi,midi);
        ch.noteMaxMidi = ch.noteMaxMidi === null ? midi : Math.max(ch.noteMaxMidi,midi);
      }
    }
    ch.keyOn=state.keyOn; ch.toneMidi=midi; ch.fnum=state.fnum; ch.block=state.block;
    ch.instrument=state.instrument; ch.volume=state.volume; ch.isRhythmChannel=state.isRhythmChannel;
    pruneChannelNoteHistory(ch,now);
  });
  requestNoteishRender();
}

function resetYm2413NoteChannels() {
  ym2413NoteChannels = [];
  updateYm2413ToneMonitor();
  requestChannelMonitorRender();
}

function updateApuNoteMonitor(now=songTimeMs()) {
  if (!apuNoteChannels.length) apuNoteChannels = Array.from({length:currentChipKind==='msx'?describeMsxNotes(apuNoteMonitor).length:currentChipKind==='wonderswan'?4:currentChipKind==='huc6280'?6:isOpl(currentChipKind)?9:['ymf262','ymf278b'].includes(currentChipKind)?18:currentChipKind==='nes'&&(noteishHeader.nesApuClock&0x80000000)?4:3}, (_,index)=>({...buildMonitorChannel(index), apu:true, toneMidi:null, label:`${isOpl(currentChipKind)?currentChipKind.toUpperCase():['ymf262','ymf278b'].includes(currentChipKind)?`${currentChipKind.toUpperCase()}${currentChipKind==='ymf278b'?' FM':''}`:currentChipKind==='nes'?'NES':'GB'} CH${index+1}`, apuType: index===2?(currentChipKind==='nes'?'Triangle':'Wave'):(currentChipKind==='nes'?'Pulse':'Square')}));
  (currentChipKind==='msx'?describeMsxNotes(apuNoteMonitor):currentChipKind==='wonderswan'?describeWonderSwanNotes(apuNoteMonitor,noteishHeader.wonderswanClock & 0x3fffffff):currentChipKind==='huc6280'?describeHuc6280Notes(apuNoteMonitor,noteishHeader.huc6280Clock & 0x3fffffff):isOpl(currentChipKind)?describeOplNotes(apuNoteMonitor,noteishHeader[`${currentChipKind}Clock`]&0x3fffffff):['ymf262','ymf278b'].includes(currentChipKind)?describeOpl3Notes(apuNoteMonitor,noteishHeader[`${currentChipKind}Clock`] & 0x3fffffff,currentChipKind):currentChipKind==='nes'?describeNesNotes(apuNoteMonitor,noteishHeader.nesApuClock & 0x3fffffff):describeGameboyNotes(apuNoteMonitor)).forEach((note,i)=>{
    const ch = apuNoteChannels[i];
    ch.steppedPitch = (currentChipKind === "wonderswan" && i === 2) || (currentChipKind === "gameboy" && i === 0) || (currentChipKind === "nes" && i < 2);
    if(currentChipKind==='nes'||currentChipKind==='msx'){ch.label=note.name;ch.apuType=note.type;}
    const modeChanged = ["wonderswan","huc6280"].includes(currentChipKind) && ch.apuType !== note.type;
    if (["wonderswan","huc6280"].includes(currentChipKind)) {
      ch.huc6280=currentChipKind === "huc6280"; ch.wonderswan=currentChipKind === "wonderswan"; ch.label=note.name; ch.apuType=note.type; ch.reason=note.reason; ch.audible=note.audible;
    }
    ch.unavailable = !!(note.slave || note.percussion || note.csm);
    if(isOpl(currentChipKind)||['ymf262','ymf278b'].includes(currentChipKind))ch.apuType=note.csm?'CSM (omitted)':note.slave?'4op partner':note.percussion?'Rhythm (omitted)':note.paired?'4op':'2op';
    const midi = ch.unavailable || !note.keyOn ? null : note.midi;
    if (modeChanged || ch.keyOn !== note.keyOn || ch.toneMidi !== midi || ch.trigger !== note.trigger) {
      ch.noteHistory.push({time:now,midiFloat:midi});
      if (note.keyOn && midi !== null) {
        ch.noteMinMidi = ch.noteMinMidi === null ? midi : Math.min(ch.noteMinMidi,midi);
        ch.noteMaxMidi = ch.noteMaxMidi === null ? midi : Math.max(ch.noteMaxMidi,midi);
      }
    }
    ch.keyOn=note.keyOn; ch.toneMidi=midi; ch.freq=note.freq; ch.trigger=note.trigger;
    pruneChannelNoteHistory(ch,now);
  });
  requestNoteishRender();
}

function resetApuNoteChannels() {
  if(currentChipKind==='nes'){nesChannelMutes.length=(noteishHeader.nesApuClock&0x80000000)?6:5;if(nesChannelMutes.length===6)nesChannelMutes[5]??=false;}
  apuNoteMonitor = currentChipKind==='msx'?createMsxNoteMonitor(noteishHeader):currentChipKind==='wonderswan'?createWonderSwanMonitor(noteishHeader.wonderswanClock&0x3fffffff):currentChipKind==='huc6280'?createHuc6280Monitor():isOpl(currentChipKind)?createOplMonitor():['ymf262','ymf278b'].includes(currentChipKind)?createOpl3Monitor():currentChipKind==='nes'?createNesMonitor(!!(noteishHeader.nesApuClock & 0x80000000),noteishHeader.nesApuClock&0x3fffffff):createGameboyMonitor(noteishHeader.gameBoyDmgClock);
  apuNoteChannels = [];
  updateApuNoteMonitor();
  requestNoteishRender();
}

function resetPsgMonitor() {
  opnAdpcm = ['ym2608','ym2610'].includes(currentChipKind) ? createOpnAdpcmMonitor(currentChipKind) : null;
  pcmMonitor = createRf5c164Monitor();
  psgMonitor = createPsgMonitor(currentChipKind);
  toneChannels = [];
  updateToneMonitor();
  requestChannelMonitorRender();
}

function observePsgPlaybackEngine() {
  observePsgEngine(engine, () => psgMonitor, () => { updateToneMonitor(); requestChannelMonitorRender(); }, resetPsgMonitor);
  observeRf5c164Engine(engine, () => pcmMonitor, requestChannelMonitorRender, undefined, () => player?.parser?.position);
}

function renderGameboySettings(monitor,mutes,chipIndex) {
  const cards = document.getElementById('gameboyChannels');
  gameboyChannelSettings(monitor).forEach((fields, i) => {
    let card = cards.children[i];
    if (!card) {
      card = document.createElement('section');
      card.className = 'channel-card';
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'channel-toggle';
      button.dataset.channelIndex = String(i);
      button.textContent = 'CH' + (i+1) + ' · ' + ['Pulse','Pulse','Wave','Noise'][i];
      const list = document.createElement('dl');
      for (const [label] of fields) {
        const term = document.createElement('dt');
        term.textContent = label;
        list.append(term, document.createElement('dd'));
      }
      const open = document.createElement('button');
      open.type = 'button';
      open.textContent = i === 2 ? 'Open wave' : 'Open voice';
      open.onclick = () => {
        const chipIndex = Number(open.dataset.chipIndex);
        const key = open.dataset.instrumentKey;
        const tab = instrumentTabs.querySelector('[aria-controls="gbInstrument' + chipIndex + '"]');
        if (!key || !tab) return;
        tab.click();
        void gbInstrumentViews[chipIndex].openGameboyInstrument(key);
      };
      const length=document.createElement('div');
      length.dataset.lengthCounter='';length.hidden=true;
      card.append(button, open, list,length);
      if(i===0)card.append(document.getElementById('gameboySweepHistory'));
      cards.append(card);
    }
    const open = card.children[1];
    const command = monitor.lastVoiceCommands[i];
    const key = i === 2 ? (monitor.wave.includes(-1) ? '' : 'wave/' + monitor.wave.join(','))
      : command == null ? '' : 'voice/' + command;
    open.dataset.chipIndex = chipIndex ?? 0;
    open.dataset.instrumentKey = key;
    open.disabled = !key;
    const button = card.firstElementChild;
    button.dataset.monitorToggleKind = chipIndex == null ? 'opm-channel' : 'dual-dmg-channel';
    button.dataset.chipIndex = chipIndex ?? 0;
    button.setAttribute('aria-pressed', String(!mutes[i]));
    button.classList.toggle('is-muted', mutes[i]);
    fields.forEach(([,value], index) => {
      const cell = card.children[2].children[index * 2 + 1];
      if (cell.textContent === value) return;
      if (cell.textContent && !cards.closest('[hidden]')) {
        for (const animation of cell.getAnimations()) animation.cancel();
        cell.animate([{backgroundColor:'#ffcb79'}, {backgroundColor:'transparent'}], 750);
      }
      cell.textContent = value;
    });
  });
}

function renderAdpcmMonitor(monitor,mutes) {
  for (const part of ['A','B']) {
    const rhythm = part === 'A' && monitor.chip === 'ym2608';
    const table = document.getElementById(rhythm ? 'rhythmChannels' : 'adpcm' + part + 'Channels');
    if (table.closest('[hidden]')) continue;
    const rows = opnAdpcmRows(monitor, part);
    rows.forEach((row,i) => { row.active = recentAdpcmStart(monitor.starts[part === 'A' ? i : 6]); });
    renderRegisterRows(table, rows, part === 'A' ? mutes : null);
    if (rhythm) rhythmWaves.render(ym2608AdpcmARomBytes,ym2608AdpcmARomName);
    else renderSampleLinks(table, i => currentChipKind === 'mixed' ? null : opnAdpcm?.lastTriggers[part === 'B' ? 6 : i]);
    if (part === 'A') document.getElementById(rhythm ? 'rhythmTotalLevel' : 'adpcmTotalLevel').textContent = monitor.a[1] & 63;
  }
}

function renderDmgView(monitor,mutes,chipIndex) {
  renderGameboySettings(monitor,mutes,chipIndex);
  const values = Array.from(monitor.wave, value => value < 0 ? '·' : value.toString(16).toUpperCase()).join(' ');
  const readout = document.getElementById('gameboyWaveValues');
  if (readout.textContent !== values) {
    drawGameboyWave(document.getElementById('gameboyWaveCanvas'), monitor.wave);
    readout.textContent = values;
  }
}

function observeDmg(device,getMonitor,onNotes,onReset) {
  const write = device.writeGameboyApu.bind(device), reset = device.reset.bind(device);
  device.writeGameboyApu = (r,v) => {
    write(r,v);
    const monitor = getMonitor();
    if (!monitor) return;
    if (r >= 0x20 && r <= 0x2f) {
      const index = (r - 0x20) * 2;
      monitor.wave[index] = v >> 4;
      monitor.wave[index+1] = v & 15;
    } else if (applyGameboyWrite(monitor,r,v,player?.parser?.position)) onNotes?.();
    requestChannelMonitorRender();
  };
  device.reset = () => {reset(); onReset(); requestChannelMonitorRender();};
}

function renderChannelMonitor() {
  const opn = ['ym2612','ym2203','ym2608','ym2610'].includes(currentChipKind);
  if (currentChipKind === 'mixed' && dualPsg[inspectedPsg]) {
    const psg = dualPsg[inspectedPsg];
    renderPsgMonitor(psg.monitor,psg.mutes,psg.label);
    return;
  }
  if (currentChipKind === 'mixed' && dualDmg[inspectedDmg]) {
    const dmg = dualDmg[inspectedDmg];
    renderDmgView(dmg.monitor,dmg.mutes,inspectedDmg);
    return;
  }
  if (currentChipKind === 'mixed' && dualFm.length) {
    const fm = dualFm[inspectedFm];
    fm2612Voice.update(fm.channels,fm.part.kind);
    if (fm.ssg) renderPsgMonitor(fm.ssg,fm.ssgMuted,fm.label);
    if (fm.adpcm) renderAdpcmMonitor(fm.adpcm,fm.sampleMutes);
    return;
  }
  if (currentChipKind==='ym2151') {
    opmMonitor.render();
    if (noteishHeader?.psgClock && !document.getElementById('psgMonitor').closest('[hidden]')) renderPsgMonitor();
    return;
  }
  fm2612Voice.update(opn ? channelMonitor : [], currentChipKind);
  if (currentChipKind === 'pokey') {renderMonitorToggles(); pokeyMonitor.render(); return;}

  if (currentChipKind === "ay8910") { renderMonitorToggles(); ayMonitor.render(); if (noteishHeader.ym2413Clock & 0x3fffffff) ym2413Monitor.render(); return; }
  if (currentChipKind === "ym2413") { renderMonitorToggles(); ym2413Monitor.render(); return; }
  if (isOpl(currentChipKind)) { renderMonitorToggles(); oplMonitor.render(); return; }
  if (currentChipKind === 'gameboy') {renderDmgView(apuNoteMonitor,gameboyChannelMutes); return;}
  if (["msx","wonderswan","huc6280","nes","ymf278b","ymf262"].includes(currentChipKind)) { renderMonitorToggles(); return; }
  if (opnAdpcm) renderAdpcmMonitor(opnAdpcm,adpcmAChannelMutes[currentChipKind]);
  renderPsgMonitor();
  renderPcmMonitor();
  renderMonitorToggles();
}

function midiToNoteName(midi) {
  const note = NOTE_NAMES[((midi % 12) + 12) % 12];
  const octave = Math.floor(midi / 12) - 1;
  return `${note}${octave}`;
}

function estimateChannelNoteish(channel) {
  if(channel.snes){const midi=channel.toneMidi;return {midiFloat:midi,note:midi===null?(channel.reason||'No pitch'):`~${midiToNoteName(Math.round(midi))}`,cents:midi===null?null:Math.round((midi-Math.round(midi))*100)};}
  if (channel.opm) { const midi = channel.noteMidi;return {midiFloat:midi,note:midi===null ? (channel.reason || "No pitch") : `~${midiToNoteName(Math.round(midi))}`,cents:midi===null ? null : Math.round((midi-Math.round(midi))*100)}; }
  if (channel.opll) {
    const midi = channel.toneMidi;
    return { midiFloat:midi, note:midi === null ? (channel.isRhythmChannel ? 'Rhythm' : 'No pitch') : `~${midiToNoteName(Math.round(midi))}`,
      cents:midi === null ? null : Math.round((midi-Math.round(midi))*100) };
  }
  if (channel.tone || channel.apu) {
    const midi = channel.toneMidi;
    return { midiFloat:midi, note:midi === null ? ((channel.huc6280 || channel.wonderswan) ? channel.reason || 'No pitch' : 'No pitch') : `~${midiToNoteName(Math.round(midi))}`,
      cents:midi === null ? null : Math.round((midi-Math.round(midi))*100) };
  }
  if (channel.fnum <= 0) {
    return {
      note: "No pitch",
      midiFloat: null,
      cents: null,
    };
  }

  if (currentChipKind === 'ym2610') {
    const hz = channel.fnum * (noteishHeader.ym2610Clock & 0x3fffffff) * 2**(channel.block-1) / (144 * 2**20);
    const midi = 69 + 12*Math.log2(hz/440);
    return {midiFloat:midi,note:`~${midiToNoteName(Math.round(midi))}`,cents:Math.round((midi-Math.round(midi))*100)};
  }
  const ratio =
    (channel.fnum / NOTEISH_REFERENCE_FNUM) *
    Math.pow(2, channel.block - NOTEISH_REFERENCE_BLOCK);
  const midiFloat =
    NOTEISH_REFERENCE_MIDI +
    (12 * Math.log2(ratio));
  const roundedMidi = Math.round(midiFloat);
  return {
    note: `~${midiToNoteName(roundedMidi)}`,
    midiFloat,
    cents: Math.round((midiFloat - roundedMidi) * 100),
  };
}

function updateChannelObservedRange(channelIndex) {
  const channel = channelMonitor[channelIndex];
  if (!channel || !channel.keyOn) {
    return;
  }
  const estimated = estimateChannelNoteish(channel);
  if (estimated.midiFloat === null) {
    return;
  }
  if (channel.noteMinMidi === null || estimated.midiFloat < channel.noteMinMidi) {
    channel.noteMinMidi = estimated.midiFloat;
  }
  if (channel.noteMaxMidi === null || estimated.midiFloat > channel.noteMaxMidi) {
    channel.noteMaxMidi = estimated.midiFloat;
  }
}

function pruneChannelNoteHistory(channel, now = songTimeMs()) {
  const cutoff = now - NOTEISH_HISTORY_WINDOW_MS;
  const history = channel.noteHistory;
  // A single splice instead of repeated shift() calls: shifting one at a time
  // is O(n) per call, so dropping k stale entries from a dense history was
  // O(n*k) here specifically (pruning runs on every note/pitch push).
  let dropCount = 0;
  while (dropCount < history.length && history[dropCount].time < cutoff) dropCount++;
  // Keep the pitch held across the left edge of the sweep graph.
  if (channel.steppedPitch && dropCount && history[dropCount-1].midiFloat !== null) dropCount--;
  if (dropCount > 0) history.splice(0, dropCount);
}

// The fretboard tracker's update() does several full passes over whatever
// history it's given, and only ever renders points within FRET_TRAIL_MS
// anyway. Passing the full 8s noteHistory window made it redo that work
// for entries it would discard, so windowing here keeps dense pitch
// modulation (e.g. vibrato) from making the fretboard view slow.
function recentNoteHistory(history, windowMs, now) {
  const cutoff = now - windowMs;
  let start = history.length;
  while (start > 0 && history[start - 1].time >= cutoff) start--;
  return start === 0 ? history : history.slice(start);
}

// Display-only onset cleanup: at most 8 VGM samples (~0.18 ms), and
// only the first low write after a fresh full KEY ON. Audio/MIDI stay exact.
function beginNoteishOnset(channel, wasKeyOn, mask) {
  channel.noteishOnset = null;
  if (wasKeyOn || mask !== 15 || !player) return;
  // Keep the actual points: pruning can shrink the live array while this
  // onset is pending. Restoring an old length would create sparse entries.
  const history = channel.noteHistory.slice();
  if (history.length) history[history.length - 1] = { ...history.at(-1) };
  channel.noteishOnset = {
    sample: player.processedWaitSamples,
    history,
    sequenceLength: channel.noteSequence.length,
    lastSequenceNote: channel.lastSequenceNote,
    min: channel.noteMinMidi, max: channel.noteMaxMidi,
  };
}

function settleNoteishOnset(channel) {
  const onset = channel.noteishOnset;
  channel.noteishOnset = null;
  if (!onset || !player) return;
  const elapsed = player.processedWaitSamples - onset.sample;
  if (elapsed < 0 || elapsed > 8) return;
  // Remove only the provisional KEY ON point; keep every later pitch commit.
  const cutoff = songTimeMs() - NOTEISH_HISTORY_WINDOW_MS;
  channel.noteHistory = onset.history.filter(point => point.time >= cutoff);
  channel.noteSequence.length = onset.sequenceLength;
  channel.lastSequenceNote = onset.lastSequenceNote;
  channel.noteMinMidi = onset.min;
  channel.noteMaxMidi = onset.max;
}

function recordChannelNoteHistory(channelIndex, midiFloat) {
  if (typeof timelineSeekController !== "undefined" && timelineSeekController) return;
  const channel = channelMonitor[channelIndex];
  if (!channel) {
    return;
  }
  const now = songTimeMs();
  const lastPoint = channel.noteHistory[channel.noteHistory.length - 1] ?? null;
  if (
    lastPoint &&
    lastPoint.midiFloat === midiFloat &&
    (now - lastPoint.time) < 45
  ) {
    lastPoint.time = now;
    pruneChannelNoteHistory(channel, now);
    return;
  }
  channel.noteHistory.push({
    time: now,
    midiFloat,
  });
  pruneChannelNoteHistory(channel, now);
}

function noteNameFromMidiFloat(midiFloat) {
  if (midiFloat === null || !Number.isFinite(midiFloat)) {
    return null;
  }
  return midiToNoteName(Math.round(midiFloat));
}

function appendChannelNoteSequence(channelIndex, midiFloat, force = false) {
  if (typeof timelineSeekController !== "undefined" && timelineSeekController) return;
  const channel = channelMonitor[channelIndex];
  if (!channel) {
    return;
  }
  const noteName = noteNameFromMidiFloat(midiFloat);
  if (!noteName) {
    return;
  }
  if (!force && channel.lastSequenceNote === noteName) {
    return;
  }
  channel.noteSequence.push(noteName);
  channel.lastSequenceNote = noteName;
}

function formatChannelCompactNotes(channelIndex) {
  const channel = channelMonitor[channelIndex];
  if (!channel || channel.noteSequence.length === 0) {
    return `CH${channelIndex + 1}\n(no notes yet)`;
  }
  return `CH${channelIndex + 1}\n${channel.noteSequence.join(" ")}`;
}

function showChannelCompactNotes(channelIndex) {
  notesDialogTitle.textContent = `CH${channelIndex + 1} Notes`;
  notesDialogOutput.textContent = formatChannelCompactNotes(channelIndex);
  if (typeof notesDialog.showModal === "function") {
    notesDialog.showModal();
    return;
  }
  notesDialog.setAttribute("open", "open");
}

function buildNoteishSignature() {
  return JSON.stringify(noteishChannels().map((channel) => [
    channel.keyOn,
    channel.toneMidi,
    channel.apuType,
    channel.snes?channel.sampleId:null,
    channel.snes?channel.pitch:null,
    channel.snes?channel.referenceKind:null,
    channel.snes?channel.muted:null,
    channel.reason,
    channel.block,
    channel.fnum,
    channel.algorithm,
    channel.feedback,
    channel.noteMinMidi,
    channel.noteMaxMidi,
    channel.noteHistory.length,
    channel.noteHistory[channel.noteHistory.length - 1]?.time ?? 0,
    channel.noteHistory[channel.noteHistory.length - 1]?.midiFloat ?? null,
    (player?.isPlaying?.() || (spcView.active&&spcView.state.playing) || hasRecentFretboardHistory()) ? Math.floor(performance.now() / 90) : 0,
  ]));
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function noteishGraphX(midiFloat) {
  const normalized =
    (clamp(midiFloat, NOTEISH_GRAPH_MIN_MIDI, NOTEISH_GRAPH_MAX_MIDI) - NOTEISH_GRAPH_MIN_MIDI) /
    (NOTEISH_GRAPH_MAX_MIDI - NOTEISH_GRAPH_MIN_MIDI);
  return 16 + (normalized * 188);
}

const fretboardTrackers = new WeakMap();

function renderNoteishGraph(channel, estimated, dynamicOnly = false) {
  if (noteishInstrument.value === "fretboard") {
    const strings = Number(fretboardStrings.value);
    let entry = fretboardTrackers.get(channel);
    if (!entry || entry.strings !== strings) {
      entry = { strings, tracker: createFretboardTracker(strings) };
      fretboardTrackers.set(channel, entry);
    }
    const now = songTimeMs();
    return renderFretboard([estimated.midiFloat], entry.tracker.update(
      recentNoteHistory(channel.noteHistory, FRET_TRAIL_MS + 200, now), estimated.midiFloat, channel.keyOn, now
    ));
  }
  if (noteishMode.value === "detail") return renderNoteishKeyboard(channel, estimated, dynamicOnly);
  const axisY = 26;
  const ticks = [24, 36, 48, 60, 72, 84, 96];
  const tickLabels = ["C1", "C2", "C3", "C4", "C5", "C6", "C7"];
  const now = songTimeMs();
  pruneChannelNoteHistory(channel, now);
  const tickSvg = dynamicOnly ? "" : ticks.map((tick, index) => {
    const x = noteishGraphX(tick);
    return `
      <line x1="${x}" y1="16" x2="${x}" y2="32" stroke="rgba(91,74,51,0.22)" stroke-width="1" />
      <text x="${x}" y="46" text-anchor="middle" font-size="9" fill="#7a6547">${tickLabels[index]}</text>
    `;
  }).join("");

  let rangeSvg = "";
  if (channel.noteMinMidi !== null && channel.noteMaxMidi !== null) {
    const minX = noteishGraphX(channel.noteMinMidi);
    const maxX = noteishGraphX(channel.noteMaxMidi);
    rangeSvg = `
      <line x1="${minX}" y1="${axisY}" x2="${maxX}" y2="${axisY}" stroke="#ef8f6b" stroke-width="8" stroke-linecap="round" />
      <circle cx="${minX}" cy="${axisY}" r="4" fill="#ef8f6b" />
      <circle cx="${maxX}" cy="${axisY}" r="4" fill="#ef8f6b" />
    `;
  }

  let currentSvg = "";
  if (estimated.midiFloat !== null) {
    const currentX = noteishGraphX(estimated.midiFloat);
    currentSvg = `
      <line x1="${currentX}" y1="10" x2="${currentX}" y2="36" stroke="#62d7dd" stroke-width="3" />
      <circle cx="${currentX}" cy="${axisY}" r="5" fill="#62d7dd" />
    `;
  }

  let historySvg = "";
  let lastPoint = null;
  let lastRenderedColumn = null;
  const historyLength = channel.noteHistory.length;
  for (let index = 0; index < historyLength; index++) {
    const point = channel.noteHistory[index];
    if (point.midiFloat === null) {
      lastPoint = null;
      lastRenderedColumn = null;
      continue;
    }
    const age = now - point.time;
    const x = 16 + (188 * (1 - clamp(age / NOTEISH_HISTORY_WINDOW_MS, 0, 1)));
    // The graph is 188px wide, so points landing on the same half-pixel column
    // are visually identical; a dense pitch-modulation history can otherwise
    // reach thousands of points, and building an SVG element per point every
    // render tick becomes the actual bottleneck. Always keep the newest point.
    const column = Math.round(x * 2);
    if (lastRenderedColumn === column && index !== historyLength - 1) continue;
    lastRenderedColumn = column;
    const y =
      36 - (
        ((clamp(point.midiFloat, NOTEISH_GRAPH_MIN_MIDI, NOTEISH_GRAPH_MAX_MIDI) - NOTEISH_GRAPH_MIN_MIDI) /
          (NOTEISH_GRAPH_MAX_MIDI - NOTEISH_GRAPH_MIN_MIDI)) * 20
      );
    historySvg += `${lastPoint ? 'L' : 'M'}${x.toFixed(2)},${y.toFixed(2)}`;
    if (!lastPoint) historySvg += 'l0,0';
    lastPoint = { x, y };
  }

  if (dynamicOnly) return {range:rangeSvg, current:currentSvg, history:historySvg};
  return `
    <svg viewBox="0 0 220 54" aria-hidden="true">
      <line x1="16" y1="${axisY}" x2="204" y2="${axisY}" stroke="rgba(91,74,51,0.24)" stroke-width="2" />
      ${tickSvg}
      <g data-noteish-range>${rangeSvg}</g>
      <path data-noteish-history d="${historySvg}" fill="none" stroke="#62d7dd" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
      <g data-noteish-current>${currentSvg}</g>
    </svg>
  `;
}

function renderNoteishKeyboard(channel, estimated, dynamicOnly = false) {
  const minMidi = 0;
  const maxMidi = 127;
  const blackPitch = pitch => [1, 3, 6, 8, 10].includes(pitch % 12);
  const keyX = midi => {
    const offset = midi - minMidi;
    const octave = Math.floor(offset / 12);
    const pitch = offset % 12;
    const whiteBefore = [0, 1, 1, 2, 2, 3, 4, 4, 5, 5, 6, 6][pitch];
    return (octave * 7 + whiteBefore) * 20 + (blackPitch(midi) ? 0 : 10);
  };
  const x = midi => {
    const lower = Math.floor(midi);
    return lower >= maxMidi ? keyX(maxMidi)
      : keyX(lower) + (keyX(lower + 1) - keyX(lower)) * (midi - lower);
  };
  const keys = dynamicOnly ? "" : Array.from({ length: maxMidi - minMidi + 1 }, (_, index) => {
    const midi = minMidi + index;
    const black = blackPitch(midi);
    const name = midiToNoteName(midi);
    return { black, svg: `<rect x="${x(midi) - (black ? 6 : 10)}" y="1" width="${black ? 12 : 20}" height="${black ? 24 : 42}" fill="${black ? '#383838' : '#fffdf7'}" stroke="#b9a38e" stroke-width="0.7"><title>${name}</title></rect>
      ${midi % 12 === 0 || midi === maxMidi ? `<text x="${x(midi)}" y="38" text-anchor="middle" font-size="9" fill="#42382e">${name}</text>` : ''}` };
  }).sort((a, b) => Number(a.black) - Number(b.black)).map(key => key.svg).join("");
  let range = "";
  if (channel.noteMinMidi !== null && channel.noteMaxMidi !== null &&
      channel.noteMaxMidi >= minMidi && channel.noteMinMidi <= maxMidi) {
    range = `<line x1="${x(clamp(channel.noteMinMidi, minMidi, maxMidi))}" x2="${x(clamp(channel.noteMaxMidi, minMidi, maxMidi))}" y1="29" y2="29" stroke="#ef8f6b" stroke-width="4" stroke-linecap="round" />`;
  }
  let marker = "";
  const midi = estimated.midiFloat;
  if (midi !== null && midi >= minMidi && midi <= maxMidi) {
    const color = channel.keyOn ? '#007c91' : '#777';
    marker = `<line x1="${x(midi)}" x2="${x(midi)}" y1="3" y2="31" stroke="${color}" stroke-width="2" />
      <circle cx="${x(midi)}" cy="29" r="4" fill="${color}" />`;
  }
  if (dynamicOnly) return {range, current:marker};
  return `<svg viewBox="0 0 1500 44" preserveAspectRatio="none" aria-hidden="true">${keys}<g data-noteish-range>${range}</g><g data-noteish-current>${marker}</g></svg>`;
}

function noteishOverviewY(midiFloat) {
  const normalized =
    (clamp(midiFloat, NOTEISH_GRAPH_MIN_MIDI, NOTEISH_GRAPH_MAX_MIDI) - NOTEISH_GRAPH_MIN_MIDI) /
    (NOTEISH_GRAPH_MAX_MIDI - NOTEISH_GRAPH_MIN_MIDI);
  return noteishMode.value === "detail"
    ? 36 + (NOTEISH_GRAPH_MAX_MIDI - clamp(midiFloat, NOTEISH_GRAPH_MIN_MIDI, NOTEISH_GRAPH_MAX_MIDI)) * 24
    : 176 - normalized * 144;
}

function renderNoteishOverviewGraph() {
  if (typeof songTimeline !== 'undefined' && document.getElementById('noteTimelineMode').value === 'score') {
    songTimeline.mode(noteishMode.value);
    if(spcView.active){if(!timelineSelectionPending)songTimeline.cursor(spcView.state.positionSeconds*44100,spcView.state.playing);return;}
    if (player?.isPlaying() && !timelineSelectionPending && !timelineSeekController) {
      const queued = player.queuedFrames + (activeStream?.workletQueuedFrames ?? 0);
      songTimeline.cursor(Math.max(0, player.processedWaitSamples - queued * 44100 / player.sampleRate()), true, loopCheckbox.checked);
    }
    return;
  }
  const detailed = noteishMode.value === "detail";
  const bottom = detailed ? 1776 : 176;
  const height = detailed ? 1810 : 210;
  const now = songTimeMs();
  const ticks = [24, 36, 48, 60, 72, 84, 96];
  const tickLabels = ["C1", "C2", "C3", "C4", "C5", "C6", "C7"];
  const channelColors = [
    "#e77f67",
    "#f2b15c",
    "#7fdc86",
    "#72a8ff",
    "#bd86ff",
    "#62d7dd", "#25794b", "#a85520", "#506fbd",
  ];

  const pitchTicks = detailed ? Array.from({ length: 73 }, (_, i) => 24 + i) : ticks;
  const horizontalTicks = pitchTicks.map((tick, index) => {
    const y = noteishOverviewY(tick);
    const black = [1, 3, 6, 8, 10].includes(tick % 12);
    const band = detailed ? `<rect x="0" y="${y - 12}" width="736" height="24" fill="${black ? "#e4dcd1" : "#fffdf7"}" />` : "";
    return `
      ${band}
      <line x1="42" y1="${y}" x2="736" y2="${y}" stroke="rgba(91,74,51,0.12)" stroke-width="1" />
      <text x="36" y="${y + 4}" text-anchor="end" font-size="11" fill="#7a6547">${detailed ? midiToNoteName(tick) : tickLabels[index]}</text>
    `;
  }).join("");

  const verticalTicks = [0, 2, 4, 6, 8].map((seconds) => {
    const x = 42 + ((seconds / 8) * 694);
    const label = seconds === 8 ? "now" : `-${8 - seconds}s`;
    return `
      <line x1="${x}" y1="24" x2="${x}" y2="${bottom}" stroke="rgba(91,74,51,0.12)" stroke-width="1" />
      <text x="${x}" y="${bottom + 20}" text-anchor="middle" font-size="11" fill="#7a6547">${label}</text>
    `;
  }).join("");

  let channelSvg = "";
  noteishChannels().forEach((channel, index) => {
    pruneChannelNoteHistory(channel, now);
    let lastPoint = null;
    let path = "";

    const stepped = channel.steppedPitch;
    for (const point of channel.noteHistory) {
      const age = now - point.time;
      const x = 42 + (694 * (1 - clamp(age / NOTEISH_HISTORY_WINDOW_MS, 0, 1)));
      if (stepped && lastPoint) path += 'H' + x.toFixed(2);
      if (point.midiFloat === null) {
        lastPoint = null;
        continue;
      }
      const y = noteishOverviewY(point.midiFloat);
      // One SVG path per channel, rather than two DOM nodes per history point.
      // Keep every pitch and key-off break; only the drawing representation changes.
      path += `${lastPoint ? 'L' : 'M'}${x.toFixed(2)},${y.toFixed(2)}`;
      if (!lastPoint) path += 'l0,0';
      lastPoint = { x, y };
    }

    if (stepped && lastPoint) path += 'H736';
    const latest = channel.noteHistory[channel.noteHistory.length - 1];
    let marker = "";
    if (latest && latest.midiFloat !== null) {
      const age = now - latest.time;
      const x = 42 + (694 * (1 - clamp(age / NOTEISH_HISTORY_WINDOW_MS, 0, 1)));
      const y = noteishOverviewY(latest.midiFloat);
      marker = `<circle cx="${stepped ? 736 : x}" cy="${y}" r="4.5" fill="${channelColors[index % channelColors.length]}" />`;
    }

    channelSvg += `
      <path d="${path}" fill="none" stroke="${channelColors[index % channelColors.length]}" stroke-width="${detailed ? 4 : 2.5}" stroke-opacity="0.65" stroke-linecap="round" stroke-linejoin="round" />
      ${marker}
      <text x="${675 + (index % 2) * 45}" y="${34 + Math.floor(index / 2) * 18}" font-size="11" fill="${channelColors[index % channelColors.length]}">${channel.label ?? `CH${channel.channel + 1}`}</text>
    `;
  });

  noteishOverview.innerHTML = `
    <svg viewBox="0 0 760 ${height}" ${detailed ? 'preserveAspectRatio="none"' : ""} aria-hidden="true">
      <rect x="42" y="24" width="694" height="${bottom - 24}" rx="10" fill="rgba(255,255,255,0.35)" stroke="rgba(91,74,51,0.18)" />
      ${horizontalTicks}
      ${verticalTicks}
      ${channelSvg}
    </svg>
  `;
}

function renderAllChannelFretboard() {
  const strings = Number(fretboardStrings.value), now = songTimeMs();
  const layers = noteishChannels().map(channel => {
    pruneChannelNoteHistory(channel, now);
    const note = estimateChannelNoteish(channel).midiFloat;
    let entry = fretboardTrackers.get(channel);
    if (!entry || entry.strings !== strings) {
      entry = { strings, tracker: createFretboardTracker(strings) };
      fretboardTrackers.set(channel, entry);
    }
    return { ...entry.tracker.update(recentNoteHistory(channel.noteHistory, FRET_TRAIL_MS + 200, now), note, channel.keyOn, now),
      note, label: channel.label ?? `CH${channel.channel + 1}` };
  });
  document.getElementById('allFretboardGraph').innerHTML = renderAllFretboard(layers, strings);
}

function renderNoteishGrid() {
  if (typeof noteishViewMode !== 'undefined') {
    if (noteishPanel.hidden) return;
    if (noteishViewMode === 'fretboard-all') { renderAllChannelFretboard(); return; }
    if (noteishViewMode === 'live' || noteishViewMode === 'song') {
      renderNoteishOverviewGraph();
      return;
    }
  }
  const signature = buildNoteishSignature();
  if (signature === lastNoteishSignature && !noteishDirty) {
    return;
  }
  lastNoteishSignature = signature;
  if (typeof noteishViewMode === 'undefined') renderNoteishOverviewGraph();
  // Retain scroll containers across live updates, including their keyboard focus.
  const existingCards = Array.from(noteishGrid.children);

  for (const [cardIndex, channel] of noteishChannels().entries()) {
    const estimated = estimateChannelNoteish(channel);
    const rangeText =
      channel.noteMinMidi === null || channel.noteMaxMidi === null
        ? "no observed range yet"
        : `${midiToNoteName(Math.round(channel.noteMinMidi))} .. ${midiToNoteName(Math.round(channel.noteMaxMidi))}`;
    const centsText =
      estimated.cents === null
        ? "no base note"
        : `${estimated.cents >= 0 ? "+" : ""}${estimated.cents} cents`;
    const card = existingCards[cardIndex] ?? document.createElement("section");
    if (!card.querySelector('.noteish-graph')) {
      card.innerHTML = `<div class="noteish-head"><span class="noteish-title"></span><span class="noteish-state"></span></div>
        <div class="noteish-row"><span class="noteish-note"></span><span class="noteish-cents"></span></div>
        <div class="noteish-graph"></div><div class="noteish-meta"></div>
        <div class="noteish-actions"><button class="noteish-button" type="button">Show Notes</button></div>`;
    }
    const className = `noteish-card${channel.keyOn ? " is-key-on" : ""}`;
    if (card.className !== className) card.className = className;
    const text = (selector, value) => {
      const node = card.querySelector(selector);
      if (node.textContent !== value) node.textContent = value;
    };
    text('.noteish-title', channel.label ?? `CH${channel.channel + 1}`);
    text('.noteish-state', channel.snes ? (channel.muted?'muted':channel.keyOn?'key on':channel.reason||'key off') : (channel.huc6280 || channel.wonderswan) ? (channel.audible ? channel.apuType : channel.reason) : channel.keyOn ? 'key on' : 'key off');
    text('.noteish-note', estimated.note);
    text('.noteish-cents', centsText);
    updateNoteishHtml(card.querySelector('.noteish-meta'), `
        RANGE ${rangeText}<br>
        ${channel.snes ? `SRCN ${channel.sourceNumber??'—'} / BRR ${channel.sampleId??'—'} · PITCH ${channel.pitch??0}<br>${channel.referenceKind??'provisional'} reference${Number.isFinite(channel.referenceHz)?` · ${channel.referenceHz.toFixed(2)} Hz at PITCH 4096`:''}${channel.pitchModulation?' · before pitch modulation':''}${channel.inferred?' · inferred initial note':''}<br>Key requests; audible envelope/release and echo are not transcribed.` : channel.opm ? `KC ${channel.kc} / KF ${channel.kf}<br>Base pitch; LFO/DT/MUL and audible release are not reconstructed.` : channel.opll ? `FNUM ${channel.fnum} / BLOCK ${channel.block}<br>Instrument ${channel.instrument === 0 ? "Custom" : channel.instrument} / Volume ${channel.volume}${channel.isRhythmChannel ? "<br>Repurposed for rhythm; base pitch not shown." : ""}` : channel.tone ? `PERIOD ${channel.period}<br>Envelope ${channel.envelope ? "on (estimated)" : "off"} / Noise ${channel.noise ? "mixed" : "off"}` : channel.apu ? `${channel.apuType} · FREQ ${channel.freq}<br>${channel.wonderswan ? "Wavetable base pitch only; CH3 follows sweep pitch. Voice PCM and noise intervals have no note. Waveform harmonics are not inferred." : channel.huc6280 ? "Base pitch only; PCM/DDA, noise and LFO intervals have no note." : (currentChipKind === "msx" || isOpl(currentChipKind) || ["ymf262","ymf278b"].includes(currentChipKind)) ? "Base pitch only; rhythm, timbre, modulation and release omitted." : currentChipKind==="gameboy" ? "Length expiry or CH1 sweep cutoff ends the note. CH1 pitch follows the sweep." : "Pulse length expiry ends the note. Triangle notes follow the length and linear counters."}` : `BLOCK ${channel.block}<br>
        FNUM ${channel.fnum}<br>
        ALG ${channel.algorithm} / FB ${channel.feedback}`}
    `);
    card.querySelector('.noteish-actions').hidden = !!(channel.snes || channel.tone || channel.opm || channel.opll || channel.apu);
    const button = card.querySelector('.noteish-button');
    if (button.getAttribute('data-show-notes') !== String(channel.channel)) button.setAttribute('data-show-notes', String(channel.channel));
    const viewport = card.querySelector('.noteish-graph');
    const mode = noteishInstrument.value === 'fretboard' ? 'fretboard' : noteishMode.value === 'detail' ? 'keyboard' : 'pitch';
    updateNoteishGraph(viewport, mode, dynamicOnly => renderNoteishGraph(channel, estimated, dynamicOnly));
    viewport.tabIndex = noteishMode.value === "detail" && noteishInstrument.value !== "fretboard" ? 0 : -1;
    viewport.setAttribute("role", "region");
    viewport.setAttribute("aria-label", `CH${channel.channel + 1} pitch display: ${channel.keyOn ? estimated.note : 'key off'}`);
    if (!card.isConnected) noteishGrid.append(card);
  }
  existingCards.slice(noteishChannels().length).forEach(card => card.remove());
}

function renderChannelChip(label, value, changedAt, hue) {
  const opacity = changeAgeOpacity(changedAt);
  const background = opacity > 0
    ? `background: color-mix(in srgb, rgba(${hue} / ${Math.max(0.18, opacity * 0.72)}) 78%, rgba(43, 36, 29, 0.08) 22%);`
    : "";
  return `<span class="channel-chip" style="${background}">${label} ${value}</span>`;
}

function effectivePanValue(channel) {
  return channel.muted ? (channel.b4Value & 0x3f) : channel.b4Value;
}

function toggleOpmChannelMute(index) {
  const states = channelMutesForChip(currentChipKind);
  if (!Number.isInteger(index) || index < 0 || index >= states.length) return;
  const muted = !states[index];
  engine?.setChannelMuted(index, muted);
  states[index] = muted;
  if (['pokey','gameboy'].includes(currentChipKind)) requestChannelMonitorRender();
  renderMonitorToggles();
  flushPendingAudio();
}

function toggleYmf278bChannelMute(isPcm, index) {
  const states = isPcm ? ymf278bPcmChannelMutes : ymf278bFmChannelMutes;
  if (!Number.isInteger(index) || index < 0 || index >= states.length) return;
  const muted = !states[index];
  if (isPcm) engine?.setPcmChannelMuted(index, muted);
  else engine?.setChannelMuted(index, muted);
  states[index] = muted;
  renderMonitorToggles();
  flushPendingAudio();
}

function toggleChannelMute(channelIndex) {
  const channel = channelMonitor[channelIndex];
  if (!channel) {
    return;
  }

  channel.muted = !channel.muted;
  channelMuteStates[channelIndex] = channel.muted;
  channel.changedAt.pan = performance.now();
  requestChannelMonitorRender();
  // Playback buttons remain visible when the SoundChip render timer is paused.
  renderMonitorToggles();

  if (!engine) {
    return;
  }

  if ((["ym2612", "ym2608", "ym2610"].includes(currentChipKind))) {
    const port = channelIndex < 3 ? 0 : 1;
    const register = 0xb4 + (channelIndex % 3);
    const writePort = currentChipKind === "ym2612"
      ? baseEngineWriteYm2612
      : currentChipKind === "ym2610" ? baseEngineWriteYm2610 : baseEngineWriteYm2608;
    if (typeof writePort === "function") {
      writePort(port, register, effectivePanValue(channel));
    }

    if (
      currentChipKind === "ym2612" &&
      channelIndex === 5 &&
      channel.muted &&
      (lastYm2612DacEnable & 0x80) !== 0
    ) {
      baseEngineWriteYm2612(0, 0x2a, 0x80);
    }
  } else if (currentChipKind === "ym2203") {
    engine.setChannelMuted(channelIndex, channel.muted);
  }

  flushPendingAudio();
}

function flushPendingAudio() {
  if (player) {
    player.clearQueuedAudio();
  }
  if (activeStream && activeStream.mode === "worklet") {
    activeStream.queueRevision = (activeStream.queueRevision ?? 0) + 1;
    activeStream.workletQueuedFrames = 0;
    activeStream.endSent = false;
    activeStream.node.port.postMessage({ type: "flush", queueRevision: activeStream.queueRevision, paused: Boolean(player?.isPaused()), startupFrames: currentWorkletTargetFrames(), smoothFrames: Math.round(activeStream.node.context.sampleRate * 0.005) });
    scheduleWorkletPump();
  }
}

function toggleSourceMute(kind) {
  sourceMutes[kind] = !sourceMutes[kind];
  try {
    if(engine && currentChipKind==='mixed'){for(const part of mixedPlaybackParts)engine.setChipMuted(part.id,0,Boolean(sourceMutes[part.id]));}
    else if (engine) applySourceMutes(engine, sourceChipKind(), effectiveSourceMutes(), hasOkiSource(), Boolean(noteishHeader?.okim6295Clock), Boolean(noteishHeader?.msm5205Clock));
  } catch (error) {
    sourceMutes[kind] = !sourceMutes[kind];
    setStatus(`Error: ${error.message}`);
  }
  requestChannelMonitorRender();
  renderMonitorToggles();
  flushPendingAudio();
}

function allAudibleSourcesMuted() {
  if(currentChipKind==='t6w28')return sourceMutes.t6w28 || psgChannelMutes.every(Boolean);
  if(currentChipKind==='mixed')return mixedPlaybackParts.length>0 && mixedPlaybackParts.every(p=>sourceMutes[p.id]);
  // ym2151/ym2413/ymf262/ym3526/ym3812 track channel mutes in their own arrays,
  // not channelMonitor (which is empty for these chip kinds); okim6258 standalone
  // has no channels at all; ymf278b has two independent arrays (FM + PCM).
  if (['okim6258','okim6295'].includes(currentChipKind)) return sourcesForChip(currentChipKind, hasOkiSource(), Boolean(noteishHeader?.okim6295Clock), Boolean(noteishHeader?.msm5205Clock)).every((source) => sourceMutes[source.key]);
  if (currentChipKind === 'ymf278b') {
    return ymf278bFmChannelMutes.every(Boolean) && ymf278bPcmChannelMutes.every(Boolean) &&
      sourcesForChip(sourceChipKind(), hasOkiSource(), Boolean(noteishHeader?.okim6295Clock), Boolean(noteishHeader?.msm5205Clock)).every((source) => sourceMutes[source.key]);
  }
  const perChannelMutes = channelMutesForChip(currentChipKind);
  const channels = perChannelMutes === null ? channelMonitor : perChannelMutes.map((muted) => ({ muted }));
  return allSourcesMuted(sourceChipKind(), channels, effectiveSourceMutes(), hasOkiSource(), Boolean(noteishHeader?.okim6295Clock), Boolean(noteishHeader?.msm5205Clock));
}

function applyAnalyzerMuteToBuffer(left, right, frames) {
  if (!allAudibleSourcesMuted()) {
    return;
  }
  left.fill(0, 0, frames);
  right.fill(0, 0, frames);
}

function formatHex(value, width = 2) {
  return `0x${value.toString(16).padStart(width, "0")}`;
}

function renderHeader(header) {
  return [
    `ident: ${header.ident}`,
    `version: ${formatHex(header.version, 8)}`,
    `rf5c164Clock: ${header.rf5c164Clock}`,
    `pwmClock: ${header.pwmClock} (MAME-derived PWM FIFO/timer; cycle-normalized output)`,
    `ym2612Clock: ${header.ym2612Clock}`,
    `ym2203Clock: ${header.ym2203Clock}`,
    `y8950Clock: ${header.y8950Clock}`,
    `ymf278bClock: ${header.ymf278bClock}`,
    `ym3526Clock: ${header.ym3526Clock}`,
    `ym3812Clock: ${header.ym3812Clock}`,
    `ymf262Clock: ${header.ymf262Clock}`,
    `ym2151Clock: ${header.ym2151Clock}`,
    `segaPcmClock: ${header.segaPcmClock}, bankShift: ${header.segaPcmBankShift}, bankMask: ${formatHex(header.segaPcmBankMask)}`,
    `gameBoyDmgClock: ${header.gameBoyDmgClock}`,
    `wonderswanClock: ${header.wonderswanClock}`,
    `pokeyClock: ${header.pokeyClock}`,
    `huc6280Clock: ${header.huc6280Clock}`,
    `msm5205Clock: ${header.msm5205Clock}`,
    `msm5205Flags: ${header.msm5205Flags}`,
    `nesApuClock: ${header.nesApuClock}`,
    `okim6295Clock: ${header.okim6295Clock}`,
    `okim6258Clock: ${header.okim6258Clock}`,
    `okim6258Flags: ${header.okim6258Flags}`,
    `ym2413Clock: ${header.ym2413Clock}`,
    `ay8910Clock: ${header.ay8910Clock}, type: ${header.ay8910Type}, flags: ${header.ay8910Flags}`,
    `k051649Clock: ${header.k051649Clock}`,
    `ym2608Clock: ${header.ym2608Clock}`,
    `ym2610Clock: ${header.ym2610Clock}`,
    `totalSamples: ${header.totalSamples}`,
    `loopOffset: ${formatHex(header.loopOffset, 8)}`,
    `loopSamples: ${header.loopSamples}`,
    `dataOffset: ${formatHex(header.dataOffset, 8)}`,
  ].join("\n");
}

function formatClockHz(hz) {
  if (hz >= 1000000) return `${(Math.round(hz / 10000) / 100).toString()} MHz`;
  return `${Math.round(hz / 1000)} kHz`;
}

// Lists every chip the VGM header declares a clock for, independent of
// whether this analyzer can currently play or mix that combination — this
// is what a track *asks for*, not a guarantee of support (see the "Sound
// chip support" dialog for that).
const HEADER_CHIP_FIELDS = [
  ['ym2612Clock', 'YM2612'],
  ['ym2203Clock', 'YM2203'],
  ['ym2608Clock', 'YM2608'],
  ['ym2610Clock', 'YM2610 / YM2610B'],
  ['ym2151Clock', 'YM2151'],
  ['psgClock', 'Sega PSG'],
  ['c352Clock','C352'],
  ['c140Clock','C140'],
  ['k054539Clock','K054539'],
  ['x1010Clock','X1-010'],
  ['ymz280bClock','YMZ280B'],
  ['upd7759Clock','NEC µPD7759'],
  ['mikeyClock','Atari Lynx Mikey'],
  ['k007232Clock','Konami K007232'],
  ['ga20Clock','Irem GA20'],
  ['multipcmClock','MultiPCM'],
  ['k053260Clock','K053260'],
  ['rf5c68Clock','RF5C68'],
  ['rf5c164Clock', 'RF5C164'],
  ['pwmClock', '32X PWM'],
  ['ym2413Clock', 'YM2413'],
  ['ay8910Clock', 'AY-3-8910 / YM2149'],
  ['y8950Clock', 'Y8950'],
  ['ymf278bClock', 'YMF278B'],
  ['ym3526Clock', 'YM3526'],
  ['ym3812Clock', 'YM3812'],
  ['ymf262Clock', 'YMF262'],
  ['qsoundClock','QSound (PCM + ADPCM preview)'],
  ['okim6295Clock', 'OKIM6295'],
  ['okim6258Clock', 'OKIM6258'],
  ['k051649Clock', 'K051649 (SCC)'],
  ['segaPcmClock', 'Sega PCM'],
  ['gameBoyDmgClock', 'Game Boy DMG'],
  ['wonderswanClock', 'WonderSwan'],
  ['pokeyClock', 'POKEY'],
  ['huc6280Clock', 'HuC6280'],
  ['msm5205Clock', 'MSM5205 ADPCM'],
  ['nesApuClock', 'NES APU'],
];
function detectHeaderChips(header) {
  return HEADER_CHIP_FIELDS
    .map(([key,label]) => [key, key==='c140Clock' && header.c140Banking===2 ? 'C219' : label])
    .map(([key, label]) => [key==='psgClock' && isPocketClock(header[key]) ? 'T6W28' : ['mikeyClock','upd7759Clock','k007232Clock','ga20Clock','multipcmClock','psgClock','pokeyClock','ym2612Clock','ym2608Clock','ym2610Clock','gameBoyDmgClock'].includes(key) && (header[key] & 0x40000000) ? (key === 'ym2610Clock' ? (header[key] & 0x80000000 ? 'YM2610B' : 'YM2610') : label) + ' × 2' : key === 'ym2151Clock' && (header[key] & 0x80000000) ? 'YM2164 (OPP)' : key === 'nesApuClock' && (header[key] & 0x80000000) ? 'NES APU + FDS' : key === 'k051649Clock' && (header[key] & 0x80000000) ? 'K052539 (SCC+)' : label, header[key] & 0x3fffffff])
    .filter(([, hz]) => hz > 0)
    .map(([label, hz]) => `${label} (${formatClockHz(hz)})`);
}
function renderDetectedChips(header) {
  const chips = detectHeaderChips(header);
  detectedChipsOutput.textContent = chips.length ? `Uses: ${chips.join(", ")}` : "";
  detectedChipsOutput.hidden = chips.length === 0;
}

function applyYm2203WriteToMonitor(register, value) {
  if (register === 0x28 && (value & 7) > 2) return;
  applyYm2612WriteToMonitor(0, register, value);

}

async function loadYm2203ModuleFactory() {
  if (!activeYm2203ModuleFactoryPromise) {
    activeYm2203ModuleFactoryPromise = import("../generated/ym2203_wasm.js")
      .then((module) => module.default);
  }
  return await activeYm2203ModuleFactoryPromise;
}

async function loadYm2608ModuleFactory() {
  if (!activeYm2608ModuleFactoryPromise) {
    activeYm2608ModuleFactoryPromise = import("../generated/ym2608_wasm.js?v=opna-source-mixer-1")
      .then(async (module) => {
        const response = await fetch(new URL('../generated/ym2608_wasm.wasm?v=opna-source-mixer-1',import.meta.url));
        if (!response.ok) throw new Error(`YM2608 audio processor could not be loaded (${response.status})`);
        const wasmBinary = new Uint8Array(await response.arrayBuffer());
        return options => module.default({...options,wasmBinary});
      }).catch(error => {activeYm2608ModuleFactoryPromise = null; throw error;});
  }
  return await activeYm2608ModuleFactoryPromise;
}

function renderCommandUsage(counts) {
  return Array.from(counts.entries())
    .sort((left, right) => left[0].localeCompare(right[0]))
    .map(([command, count]) => `${command}: ${count}`)
    .join("\n");
}

function renderDataBlocks(blocks) {
  if (blocks.length === 0) {
    return "No stored data blocks were found.";
  }
  return blocks.map((block) => {
    const preview = block.preview === "" ? "(empty)" : block.preview;
    return `block ${block.index}: offset=0x${block.offset.toString(16).padStart(8, "0")} type=${formatHex(block.type)} size=${block.size} preview=${preview}`;
  }).join("\n");
}

function renderPcmRamWrites(entries) {
  if (entries.length === 0) {
    return "No 0x68 PCM RAM write commands were found.";
  }
  return entries.map((entry, index) => {
    return [
      `entry ${index}:`,
      `  commandOffset=${formatHex(entry.commandOffset, 8)}`,
      `  type=${formatHex(entry.type)}`,
      `  readOffset=${formatHex(entry.readOffset, 6)}`,
      `  writeOffset=${formatHex(entry.writeOffset, 6)}`,
      `  size=${entry.size}`,
    ].join("\n");
  }).join("\n");
}

function applyYm2612WriteToMonitor(port, register, value, channels = channelMonitor, high = monitorFrequencyHigh, kind = currentChipKind) {
  // OPN high writes only latch; low writes commit the pitch. Both ports
  // share the normal latch, with a separate latch for CH3 special mode.
  if ((register & 0xf0) === 0xa0 && (register & 3) < 3 && (register & 4)) {
    high[(register & 8) ? 1 : 0] = value & 0x3f;
    return;
  }

  if (kind === 'ym2610') {
    if (port === 0 && register < 0x20 || port === 1 && register < 0x30) return;
    if (!(noteishHeader.ym2610Clock & 0x80000000)) {
      const index = register === 0x28 && port === 0 ? decodeKeyOnChannel(value) : port*3 + (register&3);
      if ((register === 0x28 || register >= 0x30) && !(port === 0 && register >= 0xa8 && register <= 0xaa) && [0,3].includes(index)) return;
    }
  }
  let changed = false;
  const now = performance.now();
  const channelBase = port === 0 ? 0 : 3;

  if (port === 0 && register === 0x22 && kind !== 'ym2203') {
    for (const ch of channels) ch.lfo = value & 15;
    requestChannelMonitorRender();
    return;
  }
  if (port === 0 && register === 0x27) {
    const ch3 = channels[2];
    ch3.csm = Boolean(value & 0x80);
    ch3.specialMode = (value & 0x40) !== 0;
    ch3.changedAt.specialMode = now;
    requestChannelMonitorRender();
    return;
  }

  if (port === 0 && register === 0x28) {
    const channel = decodeKeyOnChannel(value);
    if (channel !== null) {
      const wasKeyOn = channels[channel].keyOn;
      if (channels === channelMonitor) beginNoteishOnset(channels[channel], wasKeyOn, (value >> 4) & 15);
      channels[channel].keyMask = (value >> 4) & 15;
      channels[channel].keyOn = ((value >> 4) & 0x0f) !== 0;
      channels[channel].changedAt.keyOn = now;
      if (channels !== channelMonitor) {
        requestChannelMonitorRender();
        return;
      }
      if (channels[channel].keyOn) {
        updateChannelObservedRange(channel);
        const estimated = estimateChannelNoteish(channels[channel]);
        recordChannelNoteHistory(channel, estimated.midiFloat);
        channels[channel].noteSequenceOpen = true;
        appendChannelNoteSequence(channel, estimated.midiFloat, !wasKeyOn);
      } else {
        recordChannelNoteHistory(channel, null);
        channels[channel].noteSequenceOpen = false;
        channels[channel].lastSequenceNote = null;
      }
      changed = true;
    }
    if (changed) {
      requestChannelMonitorRender();
      requestNoteishRender();
    }
    return;
  }

  if (register >= 0xa0 && register <= 0xa2) {
    const channel = channelBase + (register - 0xa0);
    const state = channels[channel];
    if (channels === channelMonitor) settleNoteishOnset(state);
    state.block = high[0] >> 3;
    state.fnum = ((high[0] & 7) << 8) | value;
    state.changedAt.block = now;
    channels[channel].changedAt.fnum = now;
    if (channels !== channelMonitor) {
      requestChannelMonitorRender();
      return;
    }
    updateChannelObservedRange(channel);
    if (state.keyOn) {
      const estimated = estimateChannelNoteish(state);
      recordChannelNoteHistory(channel, estimated.midiFloat);
      appendChannelNoteSequence(channel, estimated.midiFloat, false);
    }
    changed = true;
    requestChannelMonitorRender();
    requestNoteishRender();
    return;
  }

  if (port === 0 && register >= 0xa8 && register <= 0xaa) {
    const operator = register === 0xa8 ? 3 : register === 0xa9 ? 1 : 2;
    const state = channels[2].specialFrequencies[operator];
    state.block = high[1] >> 3;
    state.fnum = ((high[1] & 7) << 8) | value;
    state.changedAt.block = now;
    state.changedAt.fnum = now;
    requestChannelMonitorRender();
    return;
  }

  if (register >= 0xb0 && register <= 0xb2) {
    const channel = channelBase + (register - 0xb0);
    const state = channels[channel];
    state.feedback = (value >> 3) & 0x07;
    state.algorithm = value & 0x07;
    channels[channel].changedAt.feedback = now;
    channels[channel].changedAt.algorithm = now;
    changed = true;
    requestChannelMonitorRender();
    requestNoteishRender();
    return;
  }

  if (kind !== 'ym2203' && register >= 0xb4 && register <= 0xb6) {
    const channel = channelBase + (register - 0xb4);
    const state = channels[channel];
    state.b4Value = value;
    state.panLeft = (value & 0x80) !== 0;
    state.panRight = (value & 0x40) !== 0;
    channels[channel].changedAt.pan = now;
    changed = true;
    requestChannelMonitorRender();
    return;
  }

  if ((kind === 'ym2612' || kind === 'ym3438') && port === 0 && register === 0x2b && channels[5]) {
    channels[5].dacEnabled = (value & 0x80) !== 0;
    channels[5].changedAt.dacEnabled = now;
    requestChannelMonitorRender();
    return;
  }

  if (kind === 'ym2612' && port === 0 && register === 0x2a && channels[5]) {
    channels[5].dacValue = value;
    channels[5].changedAt.dacValue = now;
    requestChannelMonitorRender();
    return;
  }

  const lowNibble = register & 0x0f;
  const channelOffset = lowNibble & 0x03;
  if (channelOffset > 2) {
    return;
  }

  const slotOffset = lowNibble - channelOffset;
  const operator = findOperatorFromSlotOffset(slotOffset);
  if (!operator) {
    return;
  }

  const channel = channelBase + channelOffset;
  const state = channels[channel].operators[operator];
  const registerBase = register & 0xf0;

  if (registerBase === 0x30) {
    state.dt = (value >> 4) & 0x07;
    state.multi = value & 0x0f;
    state.changedAt.dt = now;
    state.changedAt.multi = now;
    changed = true;
  } else if (registerBase === 0x40) {
    state.tl = value & 0x7f;
    state.changedAt.tl = now;
    changed = true;
  } else if (registerBase === 0x50) {
    state.rs = (value >> 6) & 0x03;
    state.ar = value & 0x1f;
    state.changedAt.rs = now;
    state.changedAt.ar = now;
    changed = true;
  } else if (registerBase === 0x60) {
    state.am = (value >> 7) & 0x01;
    state.d1r = value & 0x1f;
    state.changedAt.am = now;
    state.changedAt.d1r = now;
    changed = true;
  } else if (registerBase === 0x70) {
    state.d2r = value & 0x1f;
    state.changedAt.d2r = now;
    changed = true;
  } else if (registerBase === 0x80) {
    state.sl = (value >> 4) & 0x0f;
    state.rr = value & 0x0f;
    state.changedAt.sl = now;
    state.changedAt.rr = now;
    changed = true;
  } else if (registerBase === 0x90) {
    state.ssg = value & 0x0f;
    state.changedAt.ssg = now;
    changed = true;
  }

  if (changed) {
    requestChannelMonitorRender();
  }
}

function createStoredZip(files) { return new Blob([createStoredZipBytes(files, new Date())], {type:"application/zip"}); }

function downloadOpmTfiZip(snapshot) {
  if (!currentBuffer) return;
  try {
    const result = createOpmTfiFiles({buffer:currentBuffer,
      snapshot:snapshot ? opmMonitor.snapshot() : undefined,
      clock:noteishHeader.ym2151Clock & 0x3fffffff,fileName:lastLoadedFileName,
      sample:player ? Math.round(playbackHeadSample()) : null});
    if (!result.count) {setStatus('No keyed YM2151 tones found to export.');return;}
    const url=URL.createObjectURL(createStoredZip(result.files));
    const anchor=document.createElement('a');anchor.href=url;
    const stem=(lastLoadedFileName || 'YM2151').replace(/\.[^.]+$/, '').replace(/[\/\\:*?"<>|\x00-\x1f]/g,'_');
    anchor.download=snapshot ? `${stem}_snapshot_tfi.zip` : 'all_tfi_patches.zip';
    anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    setStatus(`Exported ${result.count} converted YM2151 tones. ${OPM_TFI_NOTICE}`);
  } catch(error) {setStatus(`YM2151 TFI export failed: ${error.message}`);}
}

function downloadAllTfiZip() {
  if (currentChipKind === 'pokey') return;
  if (currentChipKind === "ym2151") { downloadOpmTfiZip(false); return; }
  if (extractedTfiPatches.length === 0) {
    return;
  }

  const files = extractedTfiPatches.map((patch) => ({
    name: `${patch.label}.tfi`,
    data: createTfiFromPreset(patch.preset),
  }));
  const blob = createStoredZip(files);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "all_tfi_patches.zip";
  anchor.click();
  URL.revokeObjectURL(url);
  setStatus(`Exported ${extractedTfiPatches.length} TFI patches as ZIP.`);
}

function downloadAllVgiZip() {
  if (currentChipKind === 'pokey') return;
  if (extractedTfiPatches.length === 0) return;
  const files = extractedTfiPatches.map((patch) => ({
    name: `${patch.label}.vgi`,
    data: createVgiFromPreset(patch.preset),
  }));
  const blob = createStoredZip(files);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "all_vgi_patches.zip";
  anchor.click();
  URL.revokeObjectURL(url);
  setStatus(`Exported ${extractedTfiPatches.length} VGI patches as ZIP.`);
}

function buildSnapshotData(reason = "manual") {
  const stats = player ? player.stats() : null;
  if (['ym2151','ymf262','ymf278b'].includes(currentChipKind)) {
    return {...exportFmRegisterSnapshot(currentBuffer,{chip:currentChipKind,atSample:stats?.processedWaitSamples ?? 0}),
      reason,sourceFile:lastLoadedFileName,createdAt:new Date().toISOString()};
  }
  return {
    type: "ym2612-vgm-snapshot",
    reason,
    createdAt: new Date().toISOString(),
    sourceFile: lastLoadedFileName,
    playback: stats ? {
      playing: stats.playing,
      paused: stats.paused,
      queuedFrames: stats.queuedFrames,
      processedEvents: stats.processedEvents,
      processedWaitSamples: stats.processedWaitSamples,
      totalSamples: stats.totalSamples,
      audioProgress: stats.audioProgress,
    } : null,
    rf5c164: describeRf5c164Monitor(pcmMonitor, currentHasPcm, currentPcmClock, sourceMutes.pcm),
    chip: sourceChipKind(),
    sourceMutes: { ...sourceMutes },
    psgSsg: describePsgMonitor(psgMonitor, psgMonitor.kind === "ssg" ? sourceMutes.ssg : sourceMutes.psg),
    channels: channelMonitor.map((channel) => ({
      channel: channel.channel,
      keyOn: channel.keyOn,
      panLeft: channel.panLeft,
      panRight: channel.panRight,
      algorithm: channel.algorithm,
      feedback: channel.feedback,
      block: channel.block,
      fnum: channel.fnum,
      operators: {
        1: { ...channel.operators[1], changedAt: undefined },
        2: { ...channel.operators[2], changedAt: undefined },
        3: { ...channel.operators[3], changedAt: undefined },
        4: { ...channel.operators[4], changedAt: undefined },
      },
    })),
  };
}

function downloadSnapshot(reason = "manual") {
  if (currentChipKind === 'pokey') return;
  const snapshot = buildSnapshotData(reason);
  const json = JSON.stringify(snapshot, null, 2);
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  const stem = lastLoadedFileName.replace(/\.[^.]+$/, "") || "snapshot";
  anchor.download = `${stem}_${reason}_snapshot.json`;
  anchor.click();
  URL.revokeObjectURL(url);
  setStatus(`Exported ${reason} snapshot.`);
}

function createTfiPresetFromChannelSnapshot(channel) {
  return {
    algorithm: channel.algorithm & 0x07,
    feedback: channel.feedback & 0x07,
    b4: channel.b4Value & 0xff,
    operators: {
      1: {
        multi: channel.operators[1].multi & 0x0f,
        dt: channel.operators[1].dt & 0x07,
        tl: channel.operators[1].tl & 0x7f,
        rs: channel.operators[1].rs & 0x03,
        ar: channel.operators[1].ar & 0x1f,
        d1r: channel.operators[1].d1r & 0x1f,
        d2r: channel.operators[1].d2r & 0x1f,
        rr: channel.operators[1].rr & 0x0f,
        sl: channel.operators[1].sl & 0x0f,
        ssg: channel.operators[1].ssg & 0x0f,
      },
      2: {
        multi: channel.operators[2].multi & 0x0f,
        dt: channel.operators[2].dt & 0x07,
        tl: channel.operators[2].tl & 0x7f,
        rs: channel.operators[2].rs & 0x03,
        ar: channel.operators[2].ar & 0x1f,
        d1r: channel.operators[2].d1r & 0x1f,
        d2r: channel.operators[2].d2r & 0x1f,
        rr: channel.operators[2].rr & 0x0f,
        sl: channel.operators[2].sl & 0x0f,
        ssg: channel.operators[2].ssg & 0x0f,
      },
      3: {
        multi: channel.operators[3].multi & 0x0f,
        dt: channel.operators[3].dt & 0x07,
        tl: channel.operators[3].tl & 0x7f,
        rs: channel.operators[3].rs & 0x03,
        ar: channel.operators[3].ar & 0x1f,
        d1r: channel.operators[3].d1r & 0x1f,
        d2r: channel.operators[3].d2r & 0x1f,
        rr: channel.operators[3].rr & 0x0f,
        sl: channel.operators[3].sl & 0x0f,
        ssg: channel.operators[3].ssg & 0x0f,
      },
      4: {
        multi: channel.operators[4].multi & 0x0f,
        dt: channel.operators[4].dt & 0x07,
        tl: channel.operators[4].tl & 0x7f,
        rs: channel.operators[4].rs & 0x03,
        ar: channel.operators[4].ar & 0x1f,
        d1r: channel.operators[4].d1r & 0x1f,
        d2r: channel.operators[4].d2r & 0x1f,
        rr: channel.operators[4].rr & 0x0f,
        sl: channel.operators[4].sl & 0x0f,
        ssg: channel.operators[4].ssg & 0x0f,
      },
    },
  };
}

function downloadSnapshotTfiZip() {
  if (currentChipKind === 'pokey') return;
  if (currentChipKind === "ym2151") { downloadOpmTfiZip(true); return; }
  if (!currentBuffer) {
    return;
  }

  const files = channelMonitor.map((channel) => ({
    name: `snapshot_ch${channel.channel + 1}.tfi`,
    data: createTfiFromPreset(createTfiPresetFromChannelSnapshot(channel)),
  }));
  const blob = createStoredZip(files);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  const stem = lastLoadedFileName.replace(/\.[^.]+$/, "") || "snapshot";
  anchor.download = `${stem}_snapshot_tfi.zip`;
  anchor.click();
  URL.revokeObjectURL(url);
  setStatus("Exported snapshot TFI ZIP.");
}

function downloadSnapshotVgiZip() {
  if (currentChipKind === 'pokey') return;
  if (!currentBuffer) return;
  const files = channelMonitor.map((channel) => ({
    name: `snapshot_ch${channel.channel + 1}.vgi`,
    data: createVgiFromPreset(createTfiPresetFromChannelSnapshot(channel)),
  }));
  const blob = createStoredZip(files);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  const stem = lastLoadedFileName.replace(/\.[^.]+$/, "") || "snapshot";
  anchor.download = `${stem}_snapshot_vgi.zip`;
  anchor.click();
  URL.revokeObjectURL(url);
  setStatus("Exported snapshot VGI ZIP.");
}

function usesSelectableYm2612(header) {
  const clock = header?.ym2612Clock;
  return Boolean(clock & 0x3fffffff) && !(clock & 0x80000000);
}

async function ensurePlaybackReady(vgm) {
  const nextChipKind = selectPlaybackConfiguration(vgm).kind;
  const nextClockKey = JSON.stringify([nextChipKind, usesSelectableYm2612(vgm.header) ? selectedYm2612Engine : null, vgm.header.x1010Clock, vgm.header.ymz280bClock, vgm.header.c352Clock, vgm.header.c352Divider, vgm.header.c140Clock, vgm.header.c140Banking, vgm.header.k054539Clock, vgm.header.k054539Flags, vgm.header.mikeyClock, vgm.header.upd7759Clock, vgm.header.k007232Clock, vgm.header.ga20Clock, vgm.header.multipcmClock, vgm.header.k053260Clock, vgm.header.rf5c68Clock, vgm.header.qsoundClock, vgm.header.pokeyClock, vgm.header.okim6295Clock, vgm.header.wonderswanClock, vgm.header.huc6280Clock, vgm.header.msm5205Clock, vgm.header.msm5205Flags, vgm.header.okim6258Clock, vgm.header.okim6258Flags, vgm.header.ym2612Clock, vgm.header.psgClock,
    vgm.header.ymf278bClock, vgm.header.ym3526Clock, vgm.header.ym3812Clock, vgm.header.ymf262Clock, vgm.header.segaPcmClock, vgm.header.segaPcmBankShift, vgm.header.segaPcmBankMask, vgm.header.nesApuClock, vgm.header.gameBoyDmgClock, vgm.header.ym2151Clock, vgm.header.ay8910Clock, vgm.header.ay8910Type, vgm.header.ay8910Flags, vgm.header.y8950Clock, vgm.header.k051649Clock, vgm.header.ym2413Clock, vgm.header.rf5c164Clock, vgm.header.ym2203Clock, vgm.header.ym2608Clock, vgm.header.ym2610Clock]);

  if (engine && (currentChipKind !== nextChipKind || engineClockKey !== nextClockKey)) {
    stopActiveStream();
    if (typeof engine.dispose === "function") {
      engine.dispose();
    }
    engine = null;
    player = null;
    baseEngineWriteYm2612 = null;
    baseEngineWriteYm2203 = null;
    baseEngineWriteYm2608 = null;
    baseEngineWriteYm2610 = null;
    workletModuleReady = false;
  }

  currentChipKind = nextChipKind;
  noteishHeader = vgm.header;

  currentHasPcm = Boolean(vgm.header.rf5c164Clock);
  if (['gameboy','qsound'].includes(currentChipKind)) renderMonitorToggles();
  currentPcmClock = vgm.header.rf5c164Clock & 0x3fffffff;

  if (!engine) {
    engine = await createPlaybackEngine(vgm, {getFactory: getBrowserPlaybackFactory, masterVolume:Math.min(masterVolume,3.8), allowMissingYm2608RhythmRom: true,
      roms: {ym2608AdpcmA:ym2608AdpcmARomBytes, ymf278bWave:ymf278bWaveRomBytes}});
    if (currentChipKind === 'nes') {
      const nes = engine;
      const process = nes.process.bind(nes);
      nes.process = (left, right, frames) => {
        process(left, right, frames);
        // Keep the chip clock running but silence the mixer filter tail on full mute.
        const allChannels = nes.fdsEnabled ? 0x3f : 0x1f;
        if ((nes.mask & allChannels) === allChannels) {
          left.fill(0, 0, frames);
          right.fill(0, 0, frames);
        }
      };
    }
    installOpnChannelMutes(engine, currentChipKind);
    for (const [index,psg] of dualPsg.entries()) {
      const part = engine.entries.get(psg.part.id+':0').engine;
      observePsgEngine(part.mixerEngine ?? part,() => dualPsg[index].monitor,requestChannelMonitorRender,
        () => {dualPsg[index].monitor = createPsgMonitor('psg');});
    }
    if (currentChipKind === 'mixed') for (const [index,dmg] of dualDmg.entries()) {
      const part = engine.entries.get(dmg.part.id+':0').engine;
      const device = part.mixerEngine ?? part;
      observeDmg(device,() => dualDmg[index]?.monitor,null,() => {
        const active = dualDmg[index];
        if (active) active.monitor = createGameboyMonitor();
      });
    }
    if (engine.fmInstances?.length) {
      engine.onFmWrite = (index,port,register,value) => {
        const fm = dualFm[index];
        if (!fm) return;
        if (fm.adpcm && writeOpnAdpcm(fm.adpcm,port,register,value,timelineSeekController ? 0 : performance.now(),player?.parser?.position)) requestChannelMonitorRender();
        else if (fm.ssg && applySsgWrite(fm.ssg,port,register,value,performance.now())) requestChannelMonitorRender();
        else applyYm2612WriteToMonitor(port,register,value,fm.channels,fm.high,fm.part.kind);
      };
      engine.onFmReset = resetDualFmRegisters;
    }
    if (currentChipKind === 'pokey') {
      engine.onWrite = (register, value, chipIndex) => {
        if (pokeyMonitor.write(register, value, chipIndex)) requestChannelMonitorRender();
      };
      const reset = engine.reset.bind(engine);
      engine.reset = () => {reset(); pokeyMonitor.reset(); requestChannelMonitorRender();};
    } else if (["msx", "wonderswan", "huc6280", "y8950", "ymf278b", "ym3526", "ym3812", "ymf262", "segapcm", "nes", "gameboy"].includes(currentChipKind)) {
      const chip = currentChipKind;

      if (chip === 'msx') observeMsxNotes(engine, () => apuNoteMonitor, updateApuNoteMonitor, resetApuNoteChannels);
      if (isOpl(chip)) {
        const method=chip==='y8950'?'writeY8950':chip==='ym3526'?'writeYm3526':'writeYm3812';
        const write=engine[method].bind(engine), reset=engine.reset.bind(engine);
        engine[method]=(r,v)=>{write(r,v);applyOplWrite(apuNoteMonitor,r,v);updateApuNoteMonitor();requestChannelMonitorRender();};
        engine.reset=()=>{reset();resetApuNoteChannels();requestChannelMonitorRender();};
      }
      if (chip === 'ymf262' || chip === 'ymf278b') {
        const method=chip === 'ymf278b' ? 'writeYmf278b' : 'writeYmf262';
        const write=engine[method].bind(engine), reset=engine.reset.bind(engine);
        engine[method]=(p,r,v)=>{write(p,r,v);if(p===0||p===1){applyOpl3Write(apuNoteMonitor,r,v,p);updateApuNoteMonitor();}};
        engine.reset=()=>{reset();resetApuNoteChannels();};
      }
      if (chip === 'huc6280') {
        const write=engine.writeHuc6280.bind(engine), reset=engine.reset.bind(engine);
        // Stream writes call this method too, including select/restore writes.
        engine.writeHuc6280=(r,v)=>{write(r,v);if(applyHuc6280Write(apuNoteMonitor,r,v))updateApuNoteMonitor();};
        engine.reset=()=>{reset();resetApuNoteChannels();};
      }
      if (chip === 'gameboy' || chip === 'nes') {
        const advanceNotes = chip === 'nes' ? advanceNesNotes : advanceGameboyNotes;
        const advanceToPlayer = () => {
          const end = player?.processedWaitSamples ?? 0;
          const start = apuNoteMonitor.lengthPosition ?? 0;
          if (end > start) advanceNotes(apuNoteMonitor,end-start,
            (_ch,offset)=>updateApuNoteMonitor((start+offset)/44.1));
          apuNoteMonitor.lengthPosition=end;
        };
        const process = engine.processFrames.bind(engine);
        engine.processFrames = frames => {advanceToPlayer();return process(frames);};
        if(chip==='nes'){
          const write=engine.writeNesApu.bind(engine), reset=engine.reset.bind(engine);
          engine.writeNesApu=(r,v)=>{advanceToPlayer();write(r,v);if(applyNesWrite(apuNoteMonitor,r,v))updateApuNoteMonitor();};
          engine.reset=()=>{reset();resetApuNoteChannels();};
        }else observeDmg(engine,() => {advanceToPlayer();return apuNoteMonitor;},updateApuNoteMonitor,resetApuNoteChannels);
      }
      observePsgPlaybackEngine();
    } else if (currentChipKind === "ym2151") {
      observeOpmEngine(engine, opmMonitor, requestChannelMonitorRender);
      const opmWrite = engine.writeYm2151.bind(engine), opmReset = engine.reset.bind(engine);
      engine.writeYm2151 = (r,v) => {opmWrite(r,v);opmNoteTracker?.write(r,v,player?.processedWaitSamples ?? 0);};
      engine.reset = () => {opmReset();resetOpmNotes(vgm.header.ym2151Clock & 0x3fffffff);};
      observePsgPlaybackEngine();
    } else if (currentChipKind === "ay8910") {
      const reset = engine.reset.bind(engine);
      const ayTarget = engine.getVgmTarget?.('ay8910', 0);
      const onAyWrite = (r,v) => {
        ayMonitor.write(r,v);
        if (applySsgWrite(psgMonitor, 0, r, v, performance.now())) updateToneMonitor();
        requestChannelMonitorRender();
      };
      if (ayTarget) {
        const write = ayTarget.writeRegister;
        ayTarget.writeRegister = (r,v) => {write(r,v);onAyWrite(r,v);};
      } else {
        const write = engine.writeAy8910.bind(engine);
        engine.writeAy8910 = (r,v) => {write(r,v);onAyWrite(r,v);};
      }
      if (vgm.header.ym2413Clock & 0x3fffffff) {
        const onOpllWrite = (r,v) => { ym2413Monitor.write(r,v); updateYm2413ToneMonitor(); requestChannelMonitorRender(); };
        const opllTarget = engine.getVgmTarget?.('ym2413', 0);
        if (opllTarget) {
          const write = opllTarget.writeRegister;
          opllTarget.writeRegister = (r,v) => {write(r,v);onOpllWrite(r,v);};
        } else {
          const write = engine.writeYm2413.bind(engine);
          engine.writeYm2413 = (r,v) => {write(r,v);onOpllWrite(r,v);};
        }
        ym2413Monitor.load(vgm.header);
        resetYm2413NoteChannels();
      }
      engine.reset = () => {reset();ayMonitor.reset();if (vgm.header.ym2413Clock & 0x3fffffff) {ym2413Monitor.reset();resetYm2413NoteChannels();}resetPsgMonitor();};
    } else if (currentChipKind === "ym2413") {
      const opllReset = engine.reset.bind(engine);
      const opllWrite = engine.writeYm2413.bind(engine);
      engine.writeYm2413 = (r,v) => {opllWrite(r,v);ym2413Monitor.write(r,v);updateYm2413ToneMonitor();requestChannelMonitorRender();};
      engine.reset = () => {opllReset();ym2413Monitor.reset();resetYm2413NoteChannels();};
      observePsgPlaybackEngine();
    } else if (['ym2608','ym2610'].includes(currentChipKind)) {
      observePsgPlaybackEngine();
      const method = currentChipKind === "ym2608" ? "writeYm2608" : "writeYm2610B";
      const write = engine[method].bind(engine);
      engine[method] = (port, reg, value) => {
        if (opnAdpcm && writeOpnAdpcm(opnAdpcm, port, reg, value, timelineSeekController ? 0 : performance.now(), player?.parser?.position)) requestChannelMonitorRender();
        return write(port, reg, value);
      };
      if (currentChipKind === 'ym2608') baseEngineWriteYm2608 = engine[method];
      else baseEngineWriteYm2610 = engine[method];
    } else if (currentChipKind === "ym2203") {
      observePsgPlaybackEngine();
      baseEngineWriteYm2203 = engine.writeYm2203.bind(engine);
    } else if (currentChipKind === "ym2612") {
      observePsgPlaybackEngine();
      baseEngineWriteYm2612 = engine.writeYm2612.bind(engine);
    }
  }
  mixerUi.attach(engine.playbackMixer);
  if (mixedPlaybackParts.some(part => part.kind === 'ym3438')) {
    ym3438ChannelMutes.forEach((muted,ch) => engine.setYm3438ChannelMuted(ch,muted));
  }
  for (const [id,mutes] of arcadeChannelMutes) mutes.forEach((muted,ch) => engine.setPartChannelMuted(id,ch,muted));
  if (noteishHeader?.okim6295Clock) oki6295VoiceMutes.forEach((muted,ch) => engine.setOki6295VoiceMuted(ch,muted));
  if (noteishHeader?.rf5c68Clock)rf5c68ChannelMutes.forEach((muted,ch)=>engine.setRf5c68ChannelMuted(ch,muted));
  if (hasSegaPcmVoices && engine.setSegaPcmChannelMuted) segaPcmChannelMutes.forEach((muted,ch) => engine.setSegaPcmChannelMuted(ch,muted));
  if (currentChipKind === 'ym2612' && currentHasPcm) rf5c164ChannelMutes.forEach((muted,index) => engine.setRf5c164ChannelMuted(index,muted));
  if (engine.setAdpcmAChannelMuted) adpcmAChannelMutes[currentChipKind].forEach((muted,index) => engine.setAdpcmAChannelMuted(index,muted));
  if (engine.setSsgChannelMuted) ssgChannelMutes.forEach((muted,index) => engine.setSsgChannelMuted(index,muted));
  if (noteishHeader?.psgClock & 0x3fffffff) psgChannelMutes.forEach((muted, index) => engine.setPsgChannelMuted?.(index, muted));
  engineClockKey = nextClockKey;
  if (currentChipKind === "ym2203") channelMonitor.forEach((channel, index) => engine.setChannelMuted(index, channel.muted));
  if (CHANNEL_MUTE_CHIPS.includes(currentChipKind)) channelMutesForChip(currentChipKind).forEach((muted, index) => engine.setChannelMuted(index, muted));
  if (currentChipKind === 'ymf278b') {
    ymf278bFmChannelMutes.forEach((muted, index) => engine.setChannelMuted(index, muted));
    ymf278bPcmChannelMutes.forEach((muted, index) => engine.setPcmChannelMuted(index, muted));
  }
  if (currentChipKind === "ay8910") ayMonitor.applyMutes(engine);
  else if (['msx', 'y8950'].includes(currentChipKind)) {
    for (const control of msxMuteControls(currentChipKind, noteishHeader)) applyMsxMute(engine, currentChipKind, control, msxMutes.get(control.key) ?? false);
  }
  else if(currentChipKind==='mixed'){
    for(const part of mixedPlaybackParts)engine.setChipMuted(part.id,0,Boolean(sourceMutes[part.id]));
    dualPsg.forEach(psg => {
      const part = engine.entries.get(psg.part.id+':0').engine;
      psg.device = part.mixerEngine ?? part;
      psg.mutes.forEach((muted,ch) => psg.device.setPsgChannelMuted(ch,muted));
    });
    dualDmg.forEach(dmg => {
      const part = engine.entries.get(dmg.part.id+':0').engine;
      dmg.device = part.mixerEngine ?? part;
      dmg.mutes.forEach((muted,ch) => dmg.device.setChannelMuted(ch,muted));
    });
    dualFm.forEach((fm,i) => {
      fm.engine = engine;
      fm.muted.forEach((muted,ch) => engine.setFmChannelMuted(i,ch,muted));
      fm.sampleMutes?.forEach((muted,ch) => applyDualSampleMute(i,ch,muted));
      fm.ssgMuted?.forEach((muted,ch) => engine.setInstanceSsgChannelMuted(i,ch,muted));
    });
  }
  else applySourceMutes(engine, sourceChipKind(), effectiveSourceMutes(), hasOkiSource(), Boolean(noteishHeader?.okim6295Clock), Boolean(noteishHeader?.msm5205Clock));
  if (!player) {
    player = new VgmPlayer(engine);
    if (['ym2612', 'ym2203', 'ym2608', 'ym2610', 'ym2151', 'gameboy', 'nes'].includes(currentChipKind)) {
      player.checkpointIntervalSeconds = lastParseInfo?.sourceHeader?.untimed ? 0 : 5;
      player.captureSeekState = () => structuredClone({channelMonitor, monitorFrequencyHigh, psgMonitor, pcmMonitor, opnAdpcm, lastYm2612DacEnable,
        ...(currentChipKind === 'ym2151' ? {opm:opmMonitor.saveState(),opmTracker:opmNoteTracker.saveState(),opmNoteChannels} : {}),
        ...(['gameboy','nes'].includes(currentChipKind) ? {apuNoteMonitor,apuNoteChannels} : {})});
      player.restoreSeekState = state => {
        ({channelMonitor, monitorFrequencyHigh, psgMonitor, pcmMonitor, opnAdpcm, lastYm2612DacEnable} = state);
        opnAdpcm?.starts.fill(0);
        if (state.opm) { opmMonitor.loadState(state.opm);opmNoteTracker.loadState(state.opmTracker);opmNoteChannels=state.opmNoteChannels; }
        if (state.apuNoteMonitor) {
          apuNoteMonitor=state.apuNoteMonitor;apuNoteChannels=state.apuNoteChannels;
          if(apuNoteMonitor.lengths)DmgLengths.restore(apuNoteMonitor.lengths);
          // structuredClone preserves FDS data but not its class methods.
          if (apuNoteMonitor.fds) apuNoteMonitor.fds=Object.assign(createNesMonitor(true).fds,apuNoteMonitor.fds);
          requestNoteishRender();
        }
        requestChannelMonitorRender();
      };
      player.seekSettingsKey = () => JSON.stringify(['gameboy','nes'].includes(currentChipKind)
        ? channelMutesForChip(currentChipKind) : channelMonitor.map(ch => ch.muted));
    }
  }
  applyMasterVolume();
  if (typeof player.setPrefetchFactor === "function") {
    player.setPrefetchFactor(Number(prefetchFactorSelect.value));
  }

  const sampleRate = engine.sampleRate();

  if (!audioContext || audioContext.sampleRate !== sampleRate) {
    if (audioContext) {
      await audioContext.close();
    }
    audioContext = new AudioContext({ sampleRate });
  }
  if (audioContext.state !== "running") {
    await audioContext.resume();
  }

  player.setLoopEnabled(loopCheckbox.checked);
  if (currentChipKind === 'ymf278b' && ymf278bWaveRomBytes) engine.loadWaveRom(ymf278bWaveRomBytes);
  // Keep same-track checkpoints across Play/seek. A new player or buffer starts fresh.
  if (!['ym2612', 'ym2203', 'ym2608', 'ym2610', 'ym2151', 'gameboy', 'nes'].includes(currentChipKind) || player.loadedSource !== currentBuffer) {
    player.load(currentBuffer, {logger:{warn:reportPlaybackWarning}});
    useContinuousHes(player.parser, currentBuffer);
    useContinuousDriver(player.parser, currentBuffer);
    player.loadedSource = currentBuffer;
  }
  return { sampleRate };
}

function isPlaybackReady() {
  return Boolean(
    currentBuffer &&
    engine &&
    engineClockKey !== null &&
    player &&
    audioContext &&
    audioContext.state === "running"
  );
}

function beginPreparePlayback(vgm) {
  if (playbackPreparePromise || isPlaybackReady()) {
    return playbackPreparePromise;
  }

  setStatus(
    "Preparing audio..."
  );
  playbackPreparePromise =
    ensurePlaybackReady(vgm)
      .then(() => {
        setPlaybackError();
        setStatus(`Audio ready.${currentStatusSuffix()}`);
      })
      .catch((error) => {
        reportPlaybackError(error);
      })
      .finally(() => {
        playbackPreparePromise = null;
      });

  return playbackPreparePromise;
}

function stopActiveStream() {
  releaseEffectsChain();
  if (!activeStream) return;
  const stream = activeStream;
  activeStream = null;
  if (stream.mode === "worklet" && playbackFade.checked && audioContext?.state === "running") {
    // Let this node finish independently; it must not advance a new playlist.
    const cleanup = () => {stream.node.port.onmessage = null; stream.node.disconnect();};
    stream.node.port.onmessage = event => {if (event.data?.ended) {clearTimeout(timer); cleanup();}};
    const timer = setTimeout(cleanup, 100);
    stream.node.port.postMessage({type: "stop"});
    return;
  }
  if (stream.mode === "script" && playbackFade.checked && audioContext?.state === "running") {
    let remaining = Math.round(audioContext.sampleRate * 0.01);
    const total = remaining;
    stream.node.onaudioprocess = event => {
      const left = event.outputBuffer.getChannelData(0), right = event.outputBuffer.getChannelData(1);
      for (let i = 0; i < left.length; i++) {
        const gain = Math.max(0, --remaining) / total;
        left[i] = (stream.lastLeft || 0) * gain; right[i] = (stream.lastRight || 0) * gain;
      }
    };
    setTimeout(() => {stream.node.onaudioprocess = null; stream.node.disconnect();}, 100);
    return;
  }
  if (stream.mode === "script") stream.node.onaudioprocess = null;
  else stream.node.port.onmessage = null;
  stream.node.disconnect();
}

function updatePlaybackButtons(state = {}) {
  ym2612EngineSelect.disabled = preparingVgmPlay || Boolean(timelineSeekController) || wavExportBusy;
  const exportTab = document.getElementById('exportTab');
  exportTab.disabled = !(currentBuffer || songPlayer?.exportWav || spcView.active);
  const scoreSource=notationSource();
  musicSheet?.updateTrack();
  if(midiPreparedSource&&midiPreparedSource!==notationSource()){midiPreparedSource=null;if(midiExportDialog.open)midiExportDialog.close();}
  if(lilyPondSource&&lilyPondSource!==scoreSource){lilyPondSource=null;lilyPondPrepared=null;if(lilyPondExportDialog.open)lilyPondExportDialog.close();}
  for(const button of document.querySelectorAll('[data-score-groups]'))button.disabled=!!songPlayer?.timelinePlan || (spcView.active&&!spcScore);
  if (spcView.active) {
    const info = spcView.state;
    playButton.disabled = info.playing || info.busy;
    playButton.textContent = info.busy ? 'Preparing...' : 'Play';
    pauseButton.disabled = !info.playing || info.busy;
    stopButton.disabled = !(info.playing || info.paused || info.positionSeconds || info.busy);
    replayButton.disabled = info.busy;
    playbackSeek.disabled = info.busy;
    updateSeekPosition();
    exportWavButton.disabled = wavExportBusy;
    for (const button of [exportMmlButton, exportMidiButton, exportSnapshotTfiButton,
      exportSnapshotVgiButton, exportSnapshotButton, exportAllTfiButton, exportAllVgiButton,
      exportAllOpmButton, exportOpmButton, exportLilyPondButton, document.getElementById('exportMusicSheetButton')]) button.disabled = true;
    exportParseInfoButton.disabled = !lastParseInfo;
    tfiInfoTab.disabled = true;
    operatorInfoTab.disabled = false;
    noteishTab.disabled=sheetMusicTab.disabled=false;
    const ready=!!spcScore;
    exportMidiButton.disabled=exportLilyPondButton.disabled=document.getElementById('exportMusicSheetButton').disabled=document.getElementById('showSheetMusicButton').disabled=!ready;
    exportMidiButton.title='SNES base pitches and Pitch Bend from the analyzed interval; original BRR timbres are not reproduced.';
    exportLilyPondButton.title='SPC reference transcription: semitone pitches, 1/16 grid, assumed 4/4.';
    sampleTab.disabled = false; sampleTab.textContent = 'SPC / BRR'; sampleTab.setAttribute('aria-controls', 'spcInfoPanel');
    updatePlaylistNavigation();
    return;
  }
  sampleTab.setAttribute('aria-controls', 'sampleExplorerPanel');
  const hasBuffer = Boolean(currentBuffer);
  const opmExport = Boolean(noteishHeader.ym2151Clock & 0x3fffffff) && !(noteishHeader.ym2151Clock & 0x40000000);
  exportMmlButton.textContent = opmExport ? 'MML / MDX' : 'MML';
  playbackSeek.disabled = !hasBuffer || Number(playbackSeek.max) <= 0 || Boolean(timelineSeekController);
  updateSeekPosition();
  exportMmlButton.disabled = !hasBuffer || (!opmExport && (currentChipKind==='mixed' || !(currentChipKind === "ay8910" || currentChipKind === "ym2413" || ["ym2612", "ym2203", "ym2608", "ym2610"].includes(midiChipKind(noteishHeader)))));
  exportMidiButton.disabled = songPlayer?.timelinePlan ? !!vsuMidiJob : !hasBuffer || !midiExportAvailable;
  exportMidiButton.title='Base-pitch notes with Pitch Bend and original timing; original timbres are not reproduced.';
  exportLilyPondButton.title='Editable reference transcription: semitone pitches, 1/16 grid, assumed 4/4.';
  const playing = Boolean(state.playing);
  const paused = Boolean(state.paused);
  playButton.disabled = !hasBuffer || playing || Boolean(timelineSeekController) || wavExportBusy;
  playButton.textContent = "Play";
  replayButton.disabled = !hasBuffer || wavExportBusy;
  pauseButton.disabled = !playing || wavExportBusy;
  stopButton.disabled = !hasBuffer || (!playing && !paused) || wavExportBusy;
  exportWavButton.disabled = (!hasBuffer && !songPlayer?.exportWav) || wavExportBusy;
  exportParseInfoButton.disabled = !hasBuffer || !lastParseInfo;
  exportSnapshotTfiButton.disabled = !hasBuffer;
  exportSnapshotVgiButton.disabled = !hasBuffer;
  exportSnapshotButton.disabled = !hasBuffer;
  updatePlaylistNavigation();
  if (hasBuffer) {
    updateChipSupport();
  } else {
    // Console song players provide parsed metadata without a VGM analysis source.
    for (const tab of [operatorInfoTab, noteishTab, sheetMusicTab, tfiInfoTab, sampleTab]) {
      tab.disabled = true;
      tab.title = '';
    }
    operatorInfoTab.disabled = !hasConsoleSoundChipView();
    noteishTab.disabled = !songPlayer?.watchNotes;
    tfiInfoTab.disabled = !songPlayer?.timelinePlan;
    sampleTab.textContent = 'Sample Explorer';
    for (const button of [exportAllTfiButton, exportAllVgiButton]) button.disabled = true;
    exportLilyPondButton.disabled = !songPlayer?.timelinePlan || !!vsuLilyJob;
    sheetMusicTab.disabled = !songPlayer?.timelinePlan;
    for (const id of ['showSheetMusicButton','exportMusicSheetButton']) document.getElementById(id).disabled = sheetMusicTab.disabled;
    if (!(songPlayer?.timelinePlan && (tfiInfoTab.ariaSelected === 'true' || sheetMusicTab.ariaSelected === 'true')) && !(songPlayer?.watchNotes && noteishTab.ariaSelected === 'true') && !(hasConsoleSoundChipView() && operatorInfoTab.ariaSelected === 'true') && !isLibraryOrSettingTab() && parsedOutputTab.ariaSelected !== 'true' && (exportTab.disabled || exportTab.ariaSelected !== 'true')) setOutputTab('parsed-output');
  }
  if (songPlayer) refreshSong();
}

function chipSupportMessage(currentChipKind, noteishHeader, mixedPlaybackParts) {
  if (currentChipKind === 'pokey') return 'POKEY: one or two independent chips, four physical outputs each. SoundChip shows written AUDF/AUDC/AUDCTL/SKCTL state and nominal plain-square pitch. Noise, volume-only DAC, joined helpers, high-pass and two-tone modes are labelled without inferred notes. Physical channel mute preserves timer/filter dependencies. Normal seeking and WAV export are available; Note-ish shows the song by physical output. No seek checkpoints, Sheet Music, MIDI/MML or FM instrument exports.';
  let message = currentChipKind === 'wonderswan' ? 'WonderSwan Note-ish: four-channel wavetable base pitches, Live / Song, Sheet Music, MIDI / MusicXML / LilyPond and WAV. CH3 sweep steps are included as MIDI pitch bends. CH2 Voice PCM and CH4 noise intervals are omitted from notes. Waveform harmonics and RAM rewriting are not inferred. Sample Explorer exports Wave RAM and timed Voice PCM as JSON / WAV. Instrument editing is unavailable; normal seeking only. Hyper Voice / DMA and dual-chip / variant files are unsupported.' : currentChipKind === 'msx' ? 'MSX AY / OPLL / Y8950 / SCC / SCC+ / OPM / OPP: Live and Song Note-ish, Sheet Music, MIDI / MusicXML / LilyPond use base pitches. ADPCM, noise, partial OPM keys, CSM, timbre and modulation are omitted. SCC waveform harmonics and rewriting are not transcribed. More than 15 channels require multi-port MIDI playback.' : currentChipKind === 'ymf278b' ? 'YMF278B FM Note-ish: 18-channel 2op/4op base pitches; pairs use the leading CH. PCM voices, rhythm, timbre, modulation and release are omitted. FM Sheet Music / MIDI / MusicXML / LilyPond export available. PCM Sample Explorer provides key-on snapshots, waveform, raw preview and WAV; load Wave ROM when required.' : currentChipKind === 'huc6280' ? 'HuC6280 Note-ish: 6-channel wavetable base pitches. PCM/DDA, noise and LFO CH1/CH2 intervals are omitted from notes. MIDI / MusicXML / LilyPond and WAV export available. Original timbres and PCM pitch are not reconstructed; instrument editing: Support coming soon.' : isOpl(currentChipKind) ? 'OPL / OPL2 / Y8950: 9-channel base-pitch Note-ish, MIDI, MusicXML and LilyPond. Rhythm CH7–9, CSM and Y8950 ADPCM are omitted. SoundChip includes a register-state JSON snapshot export; no TFI/VGI conversion or instrument editing.' : currentChipKind === 'ymf262' ? 'YMF262 Note-ish / Sheet Music / MIDI / MusicXML / LilyPond: 2op and 4op base pitches; pairs use the leading CH. Rhythm, timbre, modulation and release are omitted. MIDI playback requires multi-port support.' : currentChipKind === 'ym2151' ? 'YM2151 register monitor available. Base-pitch Note-ish available; noise/partial keys/CSM are omitted. MIDI base-pitch export available. OPM snapshots are available in the Export group. MXDRV MML / MDX file export available. Instrument editing: Support coming soon.' : currentChipKind === 'ay8910' ? 'AY / YM2149 register monitor and base-pitch Note-ish available; noise/envelope shape are omitted. MIDI and LilyPond/Music Sheet base-pitch export available. Instrument editing and MML export: Support coming soon.' : currentChipKind === 'ym2413' ? 'YM2413 register monitor and base-pitch Note-ish available: FNUM/BLOCK base pitch, instrument number, volume and rhythm mode state; rhythm channels other than Bass Drum have no single pitch. MIDI and LilyPond/Music Sheet base-pitch export available. Instrument editing and MML export: Support coming soon.' : ['gameboy','nes','ymf278b','ymf262'].includes(currentChipKind) ? (currentChipKind==='nes'?'NES APU / FDS: pulse, triangle and optional FDS base-pitch notes, MIDI and Music Sheet. FDS modulation and envelope timing are not transcribed. Noise/DMC are omitted from scores; time-based modulation is approximate.': 'Game Boy DMG base-pitch Note-ish available for CH1/CH2 (square) and CH3 (wave); CH4 (noise) has no pitch, and note durations include length-counter expiry and CH1 sweep cutoff. CH1 sweep steps are exported as pitch bends. MIDI and LilyPond/Music Sheet base-pitch export available. SoundChip shows all four channels. Instrument lists written pulse, wave and noise settings per APU. Dual DMG playback and independent instrument analysis are available.') : ['okim6258','segapcm'].includes(currentChipKind) ? `${currentChipKind.toUpperCase()} analysis and instrument editing: Support coming soon.` : '';
  if(currentChipKind==='mixed')message='Multi-chip playback: '+mixedPlaybackParts.map(p=>p.chips.join(' + ')).join(' + ')+'. Source mute and WAV export are available. Per-chip Instrument tabs are available for supported chips. Combined scores and seek checkpoints are unavailable.';
  if (noteishHeader.okim6295Clock) message += ' MSM6295: four-voice sample monitor, banked ROM waveforms and paused sample audition.';
  if (currentChipKind!=='mixed' && noteishHeader.okim6258Clock) message += ' OKIM6258 Sample Explorer: timed ADPCM captures, JSON and stereo preview / WAV (up to 10 s); preview restarts divider phase.';
  if (currentChipKind!=='mixed' && noteishHeader.segaPcmClock) message += ' Sega PCM Sample Explorer: enable-time ROM snapshots, waveform, raw PCM and one-pass stereo preview / WAV; loops and live changes are not replayed.';
  return message.trim();
}

// Keep the first playback-only chip boundary local until more features are implemented.
function updateChipSupport() {
  const keepMainTab = ['playlistTab', 'settingTab'].some(id => document.getElementById(id).ariaSelected === 'true');
  for (const id of ['exportAllSbiButton', 'exportSbiButton', 'exportSnapshotSbiButton']) {
    const button = document.getElementById(id);
    button.hidden = !['ym3526','ym3812','y8950','ymf262','ymf278b'].includes(currentChipKind);
    button.disabled = button.hidden || !currentBuffer || !!(noteishHeader[currentChipKind+'Clock'] & 0xc0000000);
  }
  sheetMusicTab.disabled = !currentBuffer || !(midiExportAvailable || (currentChipKind === 'ymf262' && !(noteishHeader.ymf262Clock & 0xc0000000)));
  document.getElementById('showSheetMusicButton').disabled = sheetMusicTab.disabled;
  musicSheet?.updateTrack();
  document.getElementById("exportMusicSheetButton").disabled = !currentBuffer || !(midiExportAvailable || (currentChipKind === 'ymf262' && !(noteishHeader.ymf262Clock & 0xc0000000)));
  exportLilyPondButton.disabled = !currentBuffer || !(midiExportAvailable || (currentChipKind === 'ymf262' && !(noteishHeader.ymf262Clock & 0xc0000000)));
  exportAllOpmButton.hidden = exportOpmButton.hidden = currentChipKind !== 'ym2151';
  exportAllOpmButton.disabled = exportOpmButton.disabled = currentChipKind !== 'ym2151' || !currentBuffer;
  const sbi = ['ym3526','ym3812','y8950','ymf262','ymf278b'].includes(currentChipKind);
  sampleTab.textContent = 'Sample Explorer';

  const ay = currentChipKind === 'ay8910';
  const opll = currentChipKind === 'ym2413';
  const opl = isOpl(currentChipKind);
  const ayWithOpll = ay && Boolean(noteishHeader.ym2413Clock & 0x3fffffff);
  document.getElementById('pokeyMonitor').hidden = currentChipKind !== 'pokey';
  if (currentChipKind === 'pokey') {
    // The POKEY song timeline describes physical outputs. Do not
    // inherit enabled exports or a selected tab from the preceding file.
    noteishTab.disabled = !currentBuffer;
    noteishTab.title = 'Song timeline of POKEY output channels';
    for (const tab of [tfiInfoTab, sampleTab, sheetMusicTab]) {
      tab.disabled = true;
      tab.title = 'POKEY score and instrument analysis are unavailable.';
    }
    operatorInfoTab.disabled = false; operatorInfoTab.title = 'Live POKEY register state';
    for (const button of [exportMidiButton, exportMmlButton, exportSnapshotTfiButton,
      exportSnapshotVgiButton, exportSnapshotButton, exportAllTfiButton,
      exportAllVgiButton, exportLilyPondButton,
      document.getElementById('showSheetMusicButton'), document.getElementById('exportMusicSheetButton')]) {
      button.disabled = true; button.title = 'POKEY note, score and instrument exports are unavailable.';
    }
    for (const root of [opnMonitorRoot, opmMonitorRoot, ayMonitorRoot, ym2413MonitorRoot, oplMonitorRoot]) root.hidden = true;
    if (keepMainTab || noteishTab.getAttribute('aria-selected') === 'true' || document.getElementById('exportTab').ariaSelected === 'true') return;
    if (operatorInfoTab.getAttribute('aria-selected') !== 'true' && parsedOutputTab.getAttribute('aria-selected') !== 'true') setOutputTab('operator-info');
    return;
  }
  const playbackOnly = ['t6w28', 'qsound', 'mixed', 'wonderswan', 'huc6280', 'okim6295', 'okim6258', 'msx', 'y8950', 'ymf278b', 'ym3526', 'ym3812', 'ymf262', 'segapcm', 'ym2151', 'ym2413', 'nes', 'gameboy'].includes(currentChipKind) || ay;
  for (const tab of [operatorInfoTab, noteishTab, tfiInfoTab, sampleTab]) {
    tab.disabled = !((['ymf278b','wonderswan'].includes(currentChipKind) || (['segapcm', 'ym2151', 'okim6258'].includes(currentChipKind) && (noteishHeader.segaPcmClock || noteishHeader.okim6258Clock))) && tab === sampleTab) && playbackOnly && !((ay || opll || opl || ['ym2151','gameboy','nes'].includes(currentChipKind)) && tab === operatorInfoTab) && !((currentChipKind === 'ym2151' && (tab === noteishTab || tab === tfiInfoTab)) || ((ay || opll || opl || ['msx','wonderswan','huc6280','gameboy','nes','ymf278b','ymf262'].includes(currentChipKind)) && tab === noteishTab));
    if (tab === noteishTab && currentChipKind === 't6w28') tab.disabled = !currentBuffer;
    if (tab === noteishTab && currentChipKind === 'mixed' && (noteishHeader.ym2612Clock & 0x80000000)) tab.disabled = false;
    if (tab === operatorInfoTab && ['t6w28','mixed','ymf262','ymf278b','okim6258','okim6295','qsound','msx','segapcm','huc6280','wonderswan'].includes(currentChipKind) && tab.dataset?.noMonitor === 'false') tab.disabled = false;
    if (tab === operatorInfoTab && tab.dataset?.noMonitor === 'true') tab.disabled = true;
    if (sbi && tab === tfiInfoTab) tab.disabled = !currentBuffer || !!(noteishHeader[currentChipKind+'Clock'] & 0xc0000000);
    if (tab === tfiInfoTab && tfiInfoTab.dataset?.instrumentKind !== undefined) {
      tab.disabled = !currentBuffer || !tfiInfoTab.dataset.instrumentKind;
    } else if (tab === tfiInfoTab && currentChipKind === 'gameboy') tab.disabled = !currentBuffer;
    tab.title = tab.disabled ? 'Support coming soon.' : '';
  }
  for (const button of [exportMidiButton, exportMmlButton, exportSnapshotTfiButton,
    exportSnapshotVgiButton, exportSnapshotButton, exportAllTfiButton, exportAllVgiButton]) {
    if (['ym2151','ymf262','ymf278b'].includes(currentChipKind) && button === exportSnapshotButton) {
      button.disabled = !currentBuffer || !!(noteishHeader[`${currentChipKind}Clock`]&0xc0000000);
      button.title = 'Export programmed register state at the current processed VGM time (JSON).';
      continue;
    }
    if (currentChipKind === 'ym2151' && (button === exportAllTfiButton || button === exportSnapshotTfiButton)) {
      button.disabled = !currentBuffer;
      button.title = OPM_TFI_NOTICE;
      continue;
    }
    if ((currentChipKind === 'ym2151' || (button === exportMmlButton && (noteishHeader.ym2151Clock & 0x3fffffff))) && (button === exportMidiButton || button === exportMmlButton)) {
      button.disabled = !currentBuffer || (button === exportMidiButton && !midiExportAvailable);
      button.title = button === exportMidiButton ? 'Export base-pitch notes; original YM2151 timbres are not reproduced.' : 'MXDRV MML / MDX file: FM 8CH and sampled voices on a sixteenth-note grid.';
      continue;
    }
    if (ay && (button === exportMidiButton || button === exportMmlButton)) {
      button.disabled = !currentBuffer || (button === exportMidiButton && !midiExportAvailable);
      button.title = button === exportMidiButton ? 'Export base-pitch tone notes; SSG envelope/noise are not reproduced.' : 'MGSDRV MML: PSG tone on a sixteenth-note grid.';
      continue;
    }
    if (opll && (button === exportMidiButton || button === exportMmlButton)) {
      button.disabled = !currentBuffer || (button === exportMidiButton && !midiExportAvailable);
      button.title = button === exportMidiButton ? 'Export base-pitch FM notes; rhythm channels other than Bass Drum are omitted.' : 'MGSDRV MML: FM base pitch on a sixteenth-note grid; rhythm channels other than Bass Drum are omitted.';
      continue;
    }
    if ((opl || ['ymf262','ymf278b'].includes(currentChipKind) || currentChipKind === 'msx') && button === exportMidiButton) {
      button.disabled = !currentBuffer || !midiExportAvailable;
      button.title = currentChipKind === 'msx' ? 'MSX base pitches; ADPCM, noise and original timbres omitted. More than 15 channels require multi-port MIDI support.' : ['ymf262','ymf278b'].includes(currentChipKind) ? 'FM base pitches; PCM and rhythm omitted. MIDI playback requires multi-port support.' : 'OPL base pitches; rhythm, CSM and original timbres are omitted.';
      continue;
    }
    if (['wonderswan','huc6280','gameboy','nes'].includes(currentChipKind) && button === exportMidiButton) {
      button.disabled = !currentBuffer || !midiExportAvailable;
      button.title = currentChipKind === 'wonderswan' ? 'Export four-channel wavetable base pitches; CH3 sweep steps are included as MIDI pitch bends. CH2 Voice PCM and CH4 noise intervals are omitted.' : currentChipKind === 'huc6280' ? 'Export six-channel wavetable base pitches; PCM/DDA, noise and LFO intervals are omitted.' : 'Export base-pitch CH1/CH2 (square) and CH3 (wave) notes; note durations include length-counter expiry and CH1 sweep cutoff. CH1 sweep steps are exported as pitch bends. CH4 noise is omitted.';
      continue;
    }
    if (playbackOnly) button.disabled = true;
    button.title = playbackOnly ? 'Support coming soon.' : '';
  }
  oplMonitorRoot.hidden = !opl;
  opnMonitorRoot.hidden = currentChipKind==='mixed' || opl || ay || opll || currentChipKind === 'ym2151';
  opmMonitorRoot.hidden = currentChipKind !== 'ym2151';
  ayMonitorRoot.hidden = !ay;
  ym2413MonitorRoot.hidden = !(opll || ayWithOpll);
  if (keepMainTab || document.getElementById('exportTab').ariaSelected === 'true') return;
  if (sheetMusicTab.getAttribute('aria-selected') === 'true' && !sheetMusicTab.disabled) return;
  if (!tfiInfoTab.disabled && tfiInfoTab.getAttribute('aria-selected') === 'true') return;
  if (!sampleTab.disabled && sampleTab.getAttribute('aria-selected') === 'true') return;
  if (['t6w28','mixed','ymf262','ymf278b','okim6258','okim6295','qsound','msx','segapcm','huc6280','wonderswan'].includes(currentChipKind) && !operatorInfoTab.disabled && operatorInfoTab.getAttribute('aria-selected') === 'true') return;
  if (currentChipKind === 'mixed' && !noteishTab.disabled && noteishTab.ariaSelected === 'true') return;
  if (['qsound', 'mixed', 'okim6295', 'okim6258', 'segapcm'].includes(currentChipKind)) setOutputTab('parsed-output');
  else if (['msx','wonderswan','huc6280','gameboy','nes','ymf278b','ymf262'].includes(currentChipKind) && noteishTab.getAttribute('aria-selected') !== 'true' && parsedOutputTab.getAttribute('aria-selected') !== 'true' && !(['gameboy','nes'].includes(currentChipKind) && operatorInfoTab.getAttribute('aria-selected') === 'true') && !(currentChipKind === 'ymf278b' && sampleTab.getAttribute('aria-selected') === 'true')) setOutputTab('noteish');
  else if (((ay || opll || opl || currentChipKind === 'ym2151') && noteishTab.getAttribute('aria-selected') !== 'true' && (tfiInfoTab.disabled || tfiInfoTab.getAttribute('aria-selected') !== 'true')) && operatorInfoTab.getAttribute('aria-selected') !== 'true' && parsedOutputTab.getAttribute('aria-selected') !== 'true') setOutputTab('operator-info');
}

function buildParseInfo(buffer, fileName, vgm) {
  const commandUsage = Array.from(vgm.analyzeCommandUsage().entries()).map(([command, count]) => ({
    command,
    count,
  }));
  const dataBlocks = vgm.dataBlockSummary();
  const specialCommands = vgm.analyzeSpecialCommands();
  const pcmRamWrites = vgm.pcmRamWriteSummary();
  const command92Context = vgm.analyzeCommandContext(0x92);
  const previewParser = new Ym2612VGM(buffer, { logger: null });
  const allCommands = [];
  let timeSamples = 0;
  try {
    for (let index = 0; ; index += 1) {
      const event = previewParser.step();
      allCommands.push({
        index,
        timeSamples,
        timeSeconds: timeSamples / 44100,
        ...event,
      });
      if (event.type === "wait") {
        timeSamples += event.samples;
      }
      if (event.type === "end") {
        break;
      }
    }
  } catch (error) {
    allCommands.push({
      index: allCommands.length,
      timeSamples,
      timeSeconds: timeSamples / 44100,
      type: "error",
      message: error.message,
    });
  }

  return {
    type: "tetorica-fm2612-parse-info",
    createdAt: new Date().toISOString(),
    sourceFile: fileName,
    metadata: parseVgmMetadata(buffer),
    header: { ...vgm.header },
    allCommands,
    commandUsage,
    dataBlocks,
    specialCommands,
    pcmRamWrites,
    command92Context,
  };
}

function downloadParseInfo() {
  if (!lastParseInfo) {
    return;
  }
  const json = JSON.stringify(lastParseInfo, null, 2);
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  const stem = lastLoadedFileName.replace(/\.[^.]+$/, "") || "parse_info";
  anchor.download = `${stem}_parse_info.json`;
  anchor.click();
  URL.revokeObjectURL(url);
  setStatus("Exported parse info JSON.");
}

async function playCurrentVgm(startSample = 0) {
  if (songPlayer) {
    const track = songPlayer;
    try {await (track.read().paused ? track.resume() : track.play());}
    catch (error) {if (songPlayer === track) reportPlaybackError(error);}
    return;
  }
  if (spcView.active) {await spcAction(() => spcView.play()); return;}
  const revision = playlistRevision;
  if (timelineSeekController) return;
  if (!currentBuffer) {
    return;
  }

  const parser = new Ym2612VGM(currentBuffer);
  const wasReady = isPlaybackReady();
  preparingVgmPlay = true;
  ym2612EngineSelect.disabled = true;
  // Give instant feedback before the (possibly slow, first-time WASM) prep
  // await below, so the button doesn't look frozen while nothing is playing yet.
  playButton.disabled = true;
  if (!wasReady) playButton.textContent = "Preparing...";
  try {
    if (!wasReady) {
      await beginPreparePlayback(parser);
      if (revision !== playlistRevision) return;
      if (!isPlaybackReady()) {
        return;
      }
    }

    stopActiveStream();

    const { sampleRate } = await ensurePlaybackReady(parser);
    setPlaybackError();
    if (revision !== playlistRevision) return;
    channelMonitor = createChannelMonitorState();
    monitorFrequencyHigh = [0, 0];
    resetPsgMonitor();
    renderChannelMonitor();
    requestNoteishRender();
    renderNoteishGrid();
    engine.reset();
    lastYm2612DacEnable = 0x00;
    if ((["ym2612", "ym2608", "ym2610"].includes(currentChipKind))) {
      const baseWriteFm = currentChipKind === "ym2612"
        ? baseEngineWriteYm2612
        : currentChipKind === "ym2610" ? baseEngineWriteYm2610 : baseEngineWriteYm2608;
      if (typeof baseWriteFm === "function") {
        if (currentChipKind === "ym2612") {
          engine.writeYm2612 = (port, register, value) => {
            applyYm2612WriteToMonitor(port, register, value);
            if (port === 0 && register === 0x2b) {
              lastYm2612DacEnable = value;
            }
            if (port === 0 && register === 0x2a && channelMonitor[5].muted) {
              // CH6 mute should suppress DAC sample writes too.
              baseEngineWriteYm2612(port, register, 0x80);
              return;
            }
            if (register >= 0xb4 && register <= 0xb6) {
              const channelIndex = (port === 0 ? 0 : 3) + (register - 0xb4);
              baseEngineWriteYm2612(port, register, effectivePanValue(channelMonitor[channelIndex]));
              return;
            }
            baseEngineWriteYm2612(port, register, value);
          };
        } else {
          engine[currentChipKind === "ym2610" ? "writeYm2610B" : "writeYm2608"] = (port, register, value) => {
            applyYm2612WriteToMonitor(port, register, value);
            if (register >= 0xb4 && register <= 0xb6) {
              const channelIndex = (port === 0 ? 0 : 3) + (register - 0xb4);
              baseWriteFm(port, register, effectivePanValue(channelMonitor[channelIndex]));
              return;
            }
            baseWriteFm(port, register, value);
          };
        }
      }
    } else if (currentChipKind === "ym2203" && baseEngineWriteYm2203) {
      engine.writeYm2203 = (register, value) => {
        applyYm2203WriteToMonitor(register, value);
        baseEngineWriteYm2203(register, value);
      };
    }
    player.reset();
    player.setLoopEnabled(loopCheckbox.checked);
    if (startSample > 0) {
      timelineSeekController = new AbortController();
      playbackSeek.disabled = true;
      songTimeline.busy(true, 'Moving to cursor…');
      try {
        await seekPlayback(player, startSample, {
          signal: timelineSeekController.signal,
          onProgress: p => songTimeline.busy(true, `Moving to cursor… ${Math.round(p * 100)}%`),
        });
      } finally {
        timelineSeekController = null;
        songTimeline.busy(false);
      }
    }
    timelineSelectionPending = false;
    seekSelection = null;
    player.play();
    const started = await startWorkletStream(sampleRate) || startScriptProcessorStream();
    if (revision !== playlistRevision) {
      stopActiveStream();
      player?.stop();
      return;
    }
    if (!started) {
      throw new Error("Failed to create an audio output stream");
    }

    updatePlaybackButtons(player.stats());
    setStatus("");
  } catch (error) {
    stopActiveStream();
    player?.stop();
    timelineSelectionPending = true;
    if (error.name === 'AbortError') setStatus('Seek cancelled. Cursor retained.');
    else { reportPlaybackError(error); }
  } finally {
    preparingVgmPlay = false;
    updatePlaybackButtons(player ? player.stats() : {});
  }
}

function currentWorkletTargetFrames() {
  if (!activeStream || activeStream.mode !== "worklet") {
    return 4096;
  }
  return Math.max(
    activeStream.chunkFrames,
    Math.floor(activeStream.chunkFrames * workletQueueMultiplier),
  );
}

function scheduleWorkletPump() {
  if (!activeStream || activeStream.mode !== "worklet" || workletPumpScheduled) {
    return;
  }
  workletPumpScheduled = true;
  window.setTimeout(() => {
    workletPumpScheduled = false;
    pumpWorkletChunks();
  }, 0);
}

function pumpWorkletChunks(targetFrames = currentWorkletTargetFrames()) {
  if (player?.isPaused()) return;
  if (!activeStream || activeStream.mode !== "worklet") {
    return;
  }

  let chunksQueued = 0;
  while (activeStream.workletQueuedFrames < targetFrames && chunksQueued < 1) {
    const statsBefore = player.stats();
    if (!statsBefore.playing && !statsBefore.paused && statsBefore.queuedFrames === 0) {
      if (!activeStream.endSent) {
        activeStream.node.port.postMessage({ type: "end" });
        activeStream.endSent = true;
      }
      break;
    }

    const frames = activeStream.chunkFrames;
    const left = new Float32Array(frames);
    const right = new Float32Array(frames);
    const renderStarted = performance.now();
    const copied = processWithHesFade(player, left, right, frames, {budgetMs: 8}, lastParseInfo?.sourceHeader) ?? frames;
    activeStream.renderMs = performance.now() - renderStarted;
    activeStream.maxRenderMs = Math.max(activeStream.maxRenderMs, activeStream.renderMs);
    applyAnalyzerMuteToBuffer(left, right, frames);
    const outputLeft = copied === frames ? left : left.slice(0, copied);
    const outputRight = copied === frames ? right : right.slice(0, copied);
    activeStream.workletQueuedFrames += copied;
    if (copied > 0) activeStream.node.port.postMessage(
      { type: "enqueue", left: outputLeft.buffer, right: outputRight.buffer },
      [outputLeft.buffer, outputRight.buffer],
    );
    chunksQueued += 1;
  }

  // Send the end marker immediately: the startup buffer of a short track
  // may never reach the target, so waiting for consumption would deadlock.
  const completed = player.stats();
  if (!completed.playing && !completed.paused && completed.queuedFrames === 0 && !activeStream.endSent) {
    activeStream.node.port.postMessage({ type: "end" });
    activeStream.endSent = true;
  }
  requestPlaybackUiRender();

  if (activeStream.workletQueuedFrames < targetFrames) {
    const statsAfter = player.stats();
    if (statsAfter.playing || statsAfter.paused || statsAfter.queuedFrames > 0) {
      scheduleWorkletPump();
    }
  }
}

async function startWorkletStream(sampleRate) {
  if (!audioContext.audioWorklet) {
    return false;
  }
  if (!workletModuleReady) {
    try {
      await audioContext.audioWorklet.addModule("../js/vgm-output-worklet.js?v=mute-refill-2");
      workletModuleReady = true;
    } catch (error) {
      console.warn("AudioWorklet module load failed; falling back to ScriptProcessorNode.", error);
      return false;
    }
  }

  const chunkFrames = 2048;
  const node = new AudioWorkletNode(audioContext, "vgm-output-processor", {
    numberOfInputs: 0,
    numberOfOutputs: 1,
    outputChannelCount: [2],
    processorOptions: {recoveryFrames: Math.round(sampleRate * 0.005), fadeFrames: playbackFade.checked ? Math.round(sampleRate * 0.01) : 0, startupFrames: Math.max(chunkFrames, Math.floor(chunkFrames * workletQueueMultiplier))},
  });
  const stream = {
    mode: "worklet",
    node,
    chunkFrames,
    workletQueuedFrames: 0,
    queueRevision: 0,
    underruns: 0, renderMs: 0, maxRenderMs: 0,
    endSent: false,
  };
  activeStream = stream;
  node.port.onmessage = (event) => {
    if (activeStream !== stream) {
      return;
    }
    const data = event.data || {};
    // Notifications sent before the latest mute flush describe discarded PCM.
    if (data.queueRevision !== stream.queueRevision) return;
    if (typeof data.queuedFrames === "number") {
      stream.workletQueuedFrames = data.queuedFrames;
    }
    if (Number.isFinite(data.underruns)) stream.underruns = data.underruns;
    if (data.ended) {
      if (activeStream === stream) {
        stopActiveStream();
      }
      resetTimelineToStart();
      requestPlaybackUiRender();
      setStatus(`Ready.${currentStatusSuffix()}`);
      advancePlaylist();
      return;
    }
    scheduleWorkletPump();
  };
  rewireAudioGraph();
  pumpWorkletChunks();
  return true;
}

function startScriptProcessorStream() {
  const bufferSize = 2048;
  const node = audioContext.createScriptProcessor(bufferSize, 0, 2);
  const stream = { mode: "script", node, fadePosition: 0 };
  activeStream = stream;
  node.onaudioprocess = (event) => {
    const left = event.outputBuffer.getChannelData(0);
    const right = event.outputBuffer.getChannelData(1);
    if (player.isPaused()) { left.fill(0); right.fill(0); return; }
    const copied = processWithHesFade(player, left, right, bufferSize, undefined, lastParseInfo?.sourceHeader) ?? bufferSize;
    applyAnalyzerMuteToBuffer(left, right, bufferSize);
    const stats = player.stats();
    const ended = !stats.playing && !stats.paused && stats.queuedFrames === 0;
    const fadeFrames = playbackFade.checked ? Math.round(audioContext.sampleRate * 0.01) : 0;
    for (let i = 0; i < copied; i++) {
      if (fadeFrames > 0) {
        const gain = Math.min(1, stream.fadePosition / fadeFrames, ended ? (copied - i - 1) / Math.min(copied, fadeFrames) : 1);
        left[i] *= gain; right[i] *= gain;
      }
      stream.fadePosition++;
    }
    stream.lastLeft = left[left.length - 1]; stream.lastRight = right[right.length - 1];
    requestPlaybackUiRender();

    if (ended) {
      // The callback's final buffer still needs to reach the output device.
      node.onaudioprocess = event => {
        event.outputBuffer.getChannelData(0).fill(0); event.outputBuffer.getChannelData(1).fill(0);
      };
      setTimeout(() => {
        node.disconnect(); node.onaudioprocess = null;
        if (activeStream !== stream) return;
        activeStream = null;
        resetTimelineToStart();
        requestPlaybackUiRender();
        setStatus(`Ready.${currentStatusSuffix()}`);
        advancePlaylist();
      }, 1000 * bufferSize / audioContext.sampleRate + 20);
    }
  };
  rewireAudioGraph();
  return true;
}

async function handleFile(file, preserveEditor = false, requestedAt = performance.now()) {
  const owner = Symbol();
  const progress = stage => setLoadProgress(owner, stage + ' ' + file.name + '…');
  progress('Opening');
  try {
    await loadTrackFile(file, preserveEditor, requestedAt, progress);
  } catch (error) {
    renderMonitorToggles(); updatePlaybackButtons(); reportPlaybackError(error); throw error;
  } finally {
    setLoadProgress(owner);
  }
}

async function loadTrackFile(file, preserveEditor, requestedAt, progress) {
  const previousSpcTab = spcView.active ? selectedOutputTab() : null;
  const enteredAt = performance.now();
  parsedOutputTab.disabled = true;
  if (parsedOutputTab.ariaSelected === 'true') setOutputTab('playlist');
  clearSong();
  loopCheckbox.disabled = false;
  spcNoteish.clear();
  spcScoreSource=null;spcScore=null;
  await spcView.clear();
  spcPanel.hidden = true;
  playbackSeek.step = '4410';
  sbiInfo.loadVgm(null);
  if (!preserveEditor) commandEditor.load(null);
  msxMutes.clear();
  exportAllOpmButton.disabled = exportOpmButton.disabled = true;
  for (const id of ['exportAllSbiButton', 'exportSbiButton', 'exportSnapshotSbiButton']) document.getElementById(id).disabled = true;
  for (const monitor of cursorMonitors) monitor.dispose?.();
  cursorMonitors = [];
  townsVoice.update([], 'ym3438');
  okiMonitor.load(null);
  qsoundMonitor.load(null);
  nesVoiceView.load(null);
  opmMonitor.reset();
  opmMonitor.render();
  setPlaybackError();
  clearPlaybackWarnings();
  currentBuffer = null;
  wonderSwanNoteCursor=null;
  playButton.disabled = true;
  seekSelection = null;
  seekDragging = false;
  playbackSeek.max = "0";
  playbackSeek.disabled = true;
  renderSeekPosition(0);
  metadataOutput.textContent = "Loading metadata…";
  sampleExplorer.reset();
  resetInstrumentTabs();
  timelineSeekController?.abort();
  songTimeline.clear();
  timelineSelectionPending = true;
  stopActiveStream();
  player?.pause();
  setStatus(`Loading ${file.name}...`);
  lastLoadedFileName = file.name;
  mixerUi.load(null);
  const isSid = /\.sid$/i.test(file.name);
  const setupAt = performance.now();
  const sidModule = isSid ? await loadSidModule() : null;
  const moduleAt = performance.now();
  if (isSid && file.size > sidModule.PSID_MAX_FILE_BYTES) throw new Error('SID exceeds the maximum C64 program size.');
  progress('Reading');
  const isNsfe = /\.nsfe$/i.test(file.name);
  const rawBuffer = file.consoleEntry || isNsfe ? null : await file.arrayBuffer();
  const fileAt = performance.now();
  progress('Analyzing');
  // Give the indicator a paint opportunity before synchronous parsing of large tracks.
  if (!document.hidden && !isSid) {
    if (globalThis.scheduler?.yield) await scheduler.yield();
    else await new Promise(resolve => setTimeout(resolve, 0));
  }
  currentBuffer = null;
  wonderSwanNoteCursor=null;
  exportMmlButton.disabled = true;
  exportMidiButton.disabled = true;
  document.getElementById("exportMusicSheetButton").disabled = true;
  exportLilyPondButton.disabled = true;
  midiExportAvailable = false;
  lastParseInfo = null;
  playButton.disabled = true;
  channelMonitor = createChannelMonitorState();
  monitorFrequencyHigh = [0, 0];
  resetPsgMonitor();
  renderChannelMonitor();
  requestNoteishRender();
  renderNoteishGrid();

  if (file.consoleEntry) {
    progress('Loading');
    const song = await file.consoleEntry();
    engine?.dispose?.();
    engine = player = engineClockKey = null;
    workletModuleReady = false;
    currentHasPcm = false;
    noteishHeader = {};
    tfiInfo.loadVgm(null); opmInfo.loadVgm(null);
    for (const out of [commandUsageOutput,dataBlocksOutput,specialCommandsOutput,pcmRamWriteOutput,command92ContextOutput]) out.textContent = '—';
    parsedOutputTab.disabled = false;
    headerOutput.textContent = song.format+' · '+song.path;
    metadataOutput.textContent = song.title || '';
    await prepareConsoleTrack(song);
    return;
  }

  if (isSid) {
    progress('Checking');
    engine?.dispose?.();
    engine = player = engineClockKey = null;
    workletModuleReady = false;
    currentChipKind = 'sid';
    loopCheckbox.disabled = true;
    currentHasPcm = false;
    noteishHeader = {};
    tfiInfo.loadVgm(null); opmInfo.loadVgm(null);
    for (const output of [commandUsageOutput,dataBlocksOutput,specialCommandsOutput,pcmRamWriteOutput,command92ContextOutput]) output.textContent = '—';
    detectedChipsOutput.hidden = false;
    detectedChipsOutput.textContent = 'C64 SID';
    headerOutput.textContent = metadataOutput.textContent = '';
    const bytes = new Uint8Array(rawBuffer);
    const {format,metadata,songs,startSong,model,clock} = sidModule.parsePlayerStructure(bytes);
    headerOutput.textContent = JSON.stringify({format,model,clock,songs,startSong},null,2);
    metadataOutput.textContent = [metadata.name,metadata.author,metadata.released].filter(Boolean).join(' · ');
    parsedOutputTab.disabled = false;
    if (!isLibraryOrSettingTab()) setOutputTab('parsed-output');
    updatePlaybackButtons();
    sidSubtune.replaceChildren(...Array.from({length:songs},(_,i) => new Option(String(i+1),String(i+1))));
    sidSubtune.value = String(startSong);
    sidSubtune.parentElement.hidden = songs < 2;
    const selectSubtune = () => {
      const previous = songPlayer;
      songPlayer = null;
      previous?.dispose();
      clearInterval(songClock); songClock = null;
      try {
        songPlayer = sidModule.createSidSong(bytes,Number(sidSubtune.value),() => masterVolume,refreshSong,{
          connectOutput:rewireAudioGraph,
          releaseOutput:releaseSongOutput,
        });
        mixerUi.load({chips:[{id:songPlayer.mixerId}]});
        songPlayer.setChipMix(audioPreferences.getChip(songPlayer.mixerId));
        renderMonitorToggles();
        operatorInfoTab.disabled = false;
        detectedChipsOutput.textContent = songPlayer.description;
        setPlaybackError();
        refreshSong();
      } catch (error) {setLoadProgress('song'); renderMonitorToggles(); updatePlaybackButtons(); reportPlaybackError(error); setStatus(error.message);}
    };
    sidSubtune.onchange = selectSubtune;
    selectSubtune();
    if (songPlayer) {
      const readyAt = performance.now();
      const ms = value => Math.round(value);
      headerOutput.textContent = JSON.stringify({format,model,clock,songs,startSong,loadTimingMs:{
        selectionToPlayEnabled:ms(readyAt-requestedAt),
        playlistAndQueue:ms(enteredAt-requestedAt), resetPreviousTrack:ms(setupAt-enteredAt),
        waitForSidModule:ms(moduleAt-setupAt), readLocalFile:ms(fileAt-moduleAt),
        prepareControlsAndValidate:ms(readyAt-fileAt)
      }},null,2);
    }
    return;
  }

  if (/\.spc$/i.test(file.name) || new TextDecoder().decode(new Uint8Array(rawBuffer).subarray(0, 26)) === 'SNES-SPC700 Sound File Data') {
    engine?.dispose?.(); engine = null; player = null; engineClockKey = null; workletModuleReady = false;
    currentChipKind = 'snes'; noteishHeader = {}; currentHasPcm = false;
    try {
      const parsed = await spcView.load(new Uint8Array(rawBuffer), file.name);
      mixerUi.load({chips:[{id:'spc'}]});
      spcView.setChipMix(audioPreferences.getChip('spc'));
      const info = spcView.state;
      spcScoreSource=new Uint8Array(rawBuffer);
      spcNoteish.load(new Uint8Array(rawBuffer),{durationSeconds:Math.min(120,info.durationSeconds)});
      timelineSelectionPending=false;
      playbackSeek.max = String(info.durationSeconds * 1000);
      playbackSeek.step = '100';
      renderSeekPosition(0);
      headerOutput.textContent = JSON.stringify({format:'SPC', cpu:parsed.cpu, internalSampleRate:32000,
        durationSeconds:info.durationSeconds, durationSource:parsed.metadata.durationSeconds ? 'SPC tags' : '180-second default', warnings:parsed.warnings}, null, 2);
      metadataOutput.replaceChildren();
      for (const [key, value] of Object.entries(parsed.metadata)) {
        const term = document.createElement('dt'), item = document.createElement('dd'); term.textContent = key; item.textContent = String(value); metadataOutput.append(term, item);
      }
      if (!metadataOutput.childElementCount) metadataOutput.textContent = 'No SPC metadata available.';
      detectedChipsOutput.hidden = false; detectedChipsOutput.textContent = 'SNES SPC700 + S-DSP · 8 voices · 32,000 Hz';
      for (const output of [commandUsageOutput, dataBlocksOutput, specialCommandsOutput, pcmRamWriteOutput, command92ContextOutput]) output.textContent = 'SPC CPU playback; VGM command analysis is not applicable.';
      parsedOutputTab.disabled = false;
      lastParseInfo = {type:'tetorica-spc-info', sourceFile:file.name, metadata:parsed.metadata, cpu:parsed.cpu, warnings:parsed.warnings};
      tfiInfo.loadVgm(null); opmInfo.loadVgm(null);
      renderMonitorToggles();
      updatePlaybackButtons(); setOutputTab(previousSpcTab ?? selectedOutputTab());
      setStatus(`Loaded ${file.name} (SPC). Open SoundChip for voice settings or SPC / BRR for samples.`);
    } catch (error) {await spcView.clear(); updatePlaybackButtons(); reportPlaybackError(error); setStatus(`SPC: ${error.message}`);}
    return;
  }

  let buffer;
  let sourceHeader = null;
  try {
    if (/\.gbs$/i.test(file.name)) {
      progress('Tracing Game Boy APU writes for');
      const bytes = new Uint8Array(rawBuffer);
      const track = file.entry?.id ?? readGbsHeader(bytes).first;
      const seconds = file.entry?.seconds;
      ({buffer,sourceHeader} = await prepareDriverTrace(new URL('./gbs/worker.js',import.meta.url),
        'GBS',rawBuffer,track,seconds ?? 5,seconds ? file.entry.fadeSeconds : 0));
      if (seconds == null) {
        registerContinuousDriver(buffer, () => createGbsDriver(bytes,track));
        sourceHeader = {format:'GBS',track,untimed:true,analysisPreviewSeconds:5};
      }
    } else if (/\.nsfe?$/i.test(file.name)) {
      progress('Tracing NES APU writes for');
      const nsfe = isNsfe ? await loadNsfe(file.source ?? file) : null;
      const data = nsfe?.nsf ?? rawBuffer;
      const entry = file.entry ?? nsfe?.entries[0];
      const track = entry?.id ?? readNsfHeader(new Uint8Array(data)).first;
      ({buffer,sourceHeader} = await prepareNsf(data,track,entry?.seconds,entry?.fadeSeconds,nsfe?.banked));
      if (nsfe) sourceHeader.format = 'NSFe';
    } else if (/\.hes$/i.test(file.name)) {
      progress('Tracing HuC6280 PSG writes for');
      const source = file.source ?? file;
      const listed = file.listed;
      const track = file.entry?.id ?? new Uint8Array(rawBuffer)[5] ?? 0;
      const selectTrack = id => {
        let index = playlistFiles.findIndex(row => row.source === source && row.entry.id === id);
        if (index < 0) {
          index = playlistIndex + 1;
          playlistFiles.splice(index, 0, hesPlaylistRow(source, {id}, listed));
          matchingTracks = null;
          playlistSearch.value = '';
        }
        void selectPlaylistTrack(index, false);
      };
      function showSubtunes(current) {
        const options = listed && !hesShowAll.has(source) ? listed :
          Array.from({length:256}, (_, id) => ({id, title:listed?.find(entry => entry.id === id)?.title}));
        sidSubtune.replaceChildren(...options.map(({id,title}) =>
          new Option(title ? id+' · '+title : String(id), String(id))));
        sidSubtune.value = String(current);
      }
      showSubtunes(track);
      sidSubtune.parentElement.hidden = false;
      sidSubtune.onchange = () => selectTrack(Number(sidSubtune.value));
      hesAllNumbers.parentElement.hidden = !listed;
      hesAllNumbers.checked = hesShowAll.has(source);
      hesAllNumbers.onchange = () => {
        if (hesAllNumbers.checked) hesShowAll.add(source);
        else hesShowAll.delete(source);
        if (!hesAllNumbers.checked && !listed.some(entry => entry.id === track)) selectTrack(listed[0].id);
        else showSubtunes(track);
      };
      const {prepareHes} = await import('./hes/import.js');
      const entry = file.entry;
      ({buffer, sourceHeader} = await prepareHes(rawBuffer, track, entry?.seconds ?? 5, entry?.seconds ? entry.fadeSeconds : 0));
      if (!entry?.seconds) {
        registerContinuousHes(buffer, rawBuffer, track);
        sourceHeader = {format:'HES', track, untimed:true, analysisPreviewSeconds:5};
      }
    } else if (/\.mdx$/i.test(file.name)) {
      ({buffer,sourceHeader}=await importMdx(file,rawBuffer));
    } else {
      buffer = await maybeDecodeVgmFile(rawBuffer);
      if (isGymFile(buffer, file.name)) {
        ({ buffer, sourceHeader } = await convertGymToVgm(buffer));
      } else if (looksLikeS98(buffer)) {
        ({ buffer, sourceHeader } = convertS98ToVgm(buffer));
      }
    }
  } catch (error) {
    console.error(error);
    headerOutput.textContent = "Failed to decode music file.";
    metadataOutput.textContent = "Metadata unavailable: file could not be decoded.";
    pauseButton.disabled = true;
    replayButton.disabled = true;
    stopButton.disabled = true;
    setStatus(`Error: ${error.message}`);
    detectedChipsOutput.hidden = true;
    updatePlaybackButtons();
    return;
  }

  let vgm;
  try {
    vgm = new Ym2612VGM(buffer, {logger:{warn:reportPlaybackWarning}});
  } catch (error) {
    console.error(error);
    headerOutput.textContent = "Failed to parse VGM header.";
    metadataOutput.textContent = "Metadata unavailable: file could not be parsed.";
    pauseButton.disabled = true;
    replayButton.disabled = true;
    stopButton.disabled = true;
    setStatus(`Error: ${error.message}`);
    detectedChipsOutput.hidden = true;
    updatePlaybackButtons();
    return;
  }
  parsedOutputTab.disabled = false;
  const consoleChip = consoleVgmChip(buffer);
  if (consoleChip) {
    engine?.dispose?.();
    engine = player = engineClockKey = null;
    workletModuleReady = false;
    currentChipKind = consoleChip.toLowerCase();
    noteishHeader = vgm.header;
    currentHasPcm = false;
    detectedChipsOutput.hidden = false;
    detectedChipsOutput.textContent = consoleChip;
    headerOutput.textContent = renderHeader(vgm.header);
    renderMetadata(parseVgmMetadata(buffer));
    commandUsageOutput.textContent = renderCommandUsage(vgm.analyzeCommandUsage());
    dataBlocksOutput.textContent = renderDataBlocks(vgm.dataBlockSummary());
    specialCommandsOutput.textContent = vgm.analyzeSpecialCommands().join("\n");
    pcmRamWriteOutput.textContent = renderPcmRamWrites(vgm.pcmRamWriteSummary());
    command92ContextOutput.textContent = vgm.analyzeCommandContext(0x92).join("\n");
    tfiInfo.loadVgm(null); opmInfo.loadVgm(null);
    if (!isLibraryOrSettingTab()) setOutputTab('parsed-output');
    setStatus(file.name + ' · ' + consoleChip + ' VGM');
    await prepareConsoleTrack({format:consoleChip,path:file.name,bytes:buffer});
    return;
  }

  let playbackConfiguration;
  try { playbackConfiguration=selectPlaybackConfiguration(vgm); } catch { /* Playback reports unsupported chips; parsing remains available. */ }
  const nextChipKind = playbackConfiguration?.kind ?? detectPlaybackChipKindFromVgm(vgm);
  renderDetectedChips(playbackConfiguration?.header ?? vgm.header);
  mixerUi.load(playbackConfiguration);
  hasSegaPcmVoices = Boolean(vgm.header.segaPcmClock & 0x3fffffff) && !(vgm.header.segaPcmClock & 0xc0000000) && vgm.analyzeCommandUsage().has('0xc0');
  segaPcmChannelMutes.fill(false);
  ym3438ChannelMutes.fill(false);
  rf5c68ChannelMutes.fill(false);
  mixedPlaybackParts = playbackConfiguration?.parts ?? [];
  arcadeChannelMutes.clear();
  pcmSolos.clear();
  for (const part of mixedPlaybackParts) {
    const count = arcadePartChannels(part, playbackConfiguration.header);
    if (count) arcadeChannelMutes.set(part.id,Array(count).fill(false));
  }
  if (engine && currentChipKind !== nextChipKind) {
    stopActiveStream();
    if (typeof engine.dispose === "function") {
      engine.dispose();
    }
    engine = null;
    player = null;
    baseEngineWriteYm2612 = null;
    baseEngineWriteYm2203 = null;
    baseEngineWriteYm2608 = null;
    baseEngineWriteYm2610 = null;
    workletModuleReady = false;
  }
  currentChipKind = nextChipKind;
  noteishHeader = vgm.header;
  inspectedPsg = null;
  dualPsg = (vgm.header.psgClock & 0x40000000) ? mixedPlaybackParts.filter(p => p.chips.includes('psg'))
    .map((part,i) => ({part,label:'Sega PSG '+(i+1),monitor:createPsgMonitor('psg'),mutes:Array(4).fill(false)})) : [];
  dualDmg = (vgm.header.gameBoyDmgClock & 0x40000000) ? mixedPlaybackParts.filter(p => p.kind === 'gameboy')
    .map(part => ({part,monitor:createGameboyMonitor(),mutes:Array(4).fill(false)})) : [];
  inspectedDmg = null;
  dualFm = dualOpnParts(mixedPlaybackParts).map(part => ({
    part, label:(part.kind === 'ym2610' && (part.header.ym2610Clock & 0x80000000) ? 'YM2610B' : part.kind.toUpperCase()) + ' ' + ((part.chipIndex ?? 0)+1),
    muted:Array(6).fill(false), ssgMuted:part.kind !== 'ym2612' ? Array(3).fill(false) : null,
    sampleMutes:part.kind !== 'ym2612' ? Array(7).fill(false) : null,
  }));
  inspectedFm = 0;
  resetDualFmRegisters();
  if (dualFm.length || dualDmg.length || dualPsg.length) renderMonitorToggles();
  if (currentChipKind === 'qsound') qsoundChannelMutes.fill(false);
  if (currentChipKind === 'pokey') {
    pokeyChannelMutes.length = vgm.header.pokeyClock & 0x40000000 ? 8 : 4;
    pokeyChannelMutes.fill(false);
    pokeyMonitor.load(vgm.header);
  }
  if (currentChipKind === "ym2151") resetOpmNotes(vgm.header.ym2151Clock & 0x3fffffff);
  if (currentChipKind === 'ay8910') ayMonitor.load(vgm.header);
  if (currentChipKind === 'ym2413' || (currentChipKind === 'ay8910' && (vgm.header.ym2413Clock & 0x3fffffff))) {
    ym2413Monitor.load(vgm.header);
    resetYm2413NoteChannels();
  }
  if (["msx","y8950","wonderswan","huc6280","gameboy","nes","ymf278b","ymf262","ym3526","ym3812"].includes(currentChipKind)) resetApuNoteChannels();
  currentHasPcm = Boolean(vgm.header.rf5c164Clock);
  currentPcmClock = vgm.header.rf5c164Clock & 0x3fffffff;
  channelMonitor = createChannelMonitorState();
  if (['gameboy','qsound','ym2151'].includes(currentChipKind)) renderMonitorToggles();
  monitorFrequencyHigh = [0, 0];
  resetPsgMonitor();
  renderChannelMonitor();
  requestNoteishRender();
  renderNoteishGrid();
  headerOutput.textContent = sourceHeader
    ? `${JSON.stringify(sourceHeader, null, 2)}\n\nNormalized VGM header (command offsets below refer to VGM):\n${renderHeader(vgm.header)}`
    : renderHeader(vgm.header);
  renderMetadata(parseVgmMetadata(buffer));
  commandUsageOutput.textContent = renderCommandUsage(vgm.analyzeCommandUsage());
  commandUsageOutput.textContent += "\n";
  dataBlocksOutput.textContent = renderDataBlocks(vgm.dataBlockSummary());
  specialCommandsOutput.textContent = vgm.analyzeSpecialCommands().join("\n");
  pcmRamWriteOutput.textContent = renderPcmRamWrites(vgm.pcmRamWriteSummary());
  command92ContextOutput.textContent = vgm.analyzeCommandContext(0x92).join("\n");

  ymf278bNeedsWaveRom = vgm.requiresYmf278bWaveRom();
  ym2608NeedsRhythmRom = vgm.requiresYm2608RhythmRom();
  if (ym2608NeedsRhythmRom && !ym2608AdpcmARomBytes) {
    playbackWarnings.add(YM2608_RHYTHM_ROM_WARNING);
    renderPlaybackWarnings();
  }
  if (ymf278bNeedsWaveRom && !ymf278bWaveRomBytes) {
    playbackWarnings.add(YMF278B_ROM_WARNING);
    renderPlaybackWarnings();
  }
  currentBuffer = buffer;
  wonderSwanNoteCursor=null;
  if (!["qsound", "mixed", "okim6295", "okim6258", "segapcm"].includes(currentChipKind)) songTimeline.load(buffer);
  playbackSeek.max = String(Math.max(0, vgm.header.totalSamples));
  if(currentChipKind==='wonderswan'){
    wonderSwanNoteCursor=createWonderSwanNoteCursor(buffer,(state,time,rewound)=>{
      apuNoteMonitor=state;
      if(rewound)apuNoteChannels=[];
      updateApuNoteMonitor(time/44.1);
    });
  }
  renderSeekPosition(0);
  midiExportAvailable = !['pokey','mixed','t6w28'].includes(currentChipKind) && Boolean(midiChipKind(vgm.header) || ((vgm.header.ym2151Clock & 0x3fffffff) && !(vgm.header.ym2151Clock & 0x40000000)));
  if ((isOpl(currentChipKind) || ['wonderswan','ymf262','ymf278b'].includes(currentChipKind)) && (vgm.header[`${currentChipKind}Clock`]&0xc0000000)) midiExportAvailable = false;
  lastParseInfo = buildParseInfo(buffer, file.name, vgm);
  if (sourceHeader) {
    lastParseInfo.sourceHeader = sourceHeader;
    lastParseInfo.commandFormat = `VGM (normalized from ${sourceHeader.format})`;
  }
  extractedTfiPatches = ["qsound", "pokey", "mixed", "wonderswan", "huc6280", "okim6295", "okim6258", "msx", "y8950", "ymf278b", "ym3526", "ym3812", "ymf262", "segapcm", "nes", "gameboy", "ym2151", "ym2413", "ay8910"].includes(currentChipKind) ? [] : extractTfiPatchesFromVgm(buffer);
  tfiInfo.loadVgm(null,file.name);
  opmInfo.loadVgm(null);
  sbiInfo.loadVgm(null);
  configureInstrumentTabs(vgm,buffer,file.name);
  if (tfiInfoTab.getAttribute('aria-selected') === 'true') setOutputTab('tfi-info');
  exportAllTfiButton.disabled = extractedTfiPatches.length === 0;
  exportAllVgiButton.disabled = extractedTfiPatches.length === 0;
  configureChipMonitorTabs(vgm);
  const supportMessage = chipSupportMessage(currentChipKind, noteishHeader, mixedPlaybackParts);
  if (supportMessage) console.info(supportMessage);
  updatePlaybackButtons({});
  if (!preserveEditor) commandEditor.load(buffer, file.name);
  // Refresh track-dependent views without moving away from the selected tab.
  setOutputTab(selectedOutputTab());
  setStatus(`Parsed ${file.name} (${currentHasPcm ? "MEGA-CD" : (currentChipKind === "ym2610" && (noteishHeader.ym2610Clock & 0x80000000) ? "YM2610B" : currentChipKind.toUpperCase())}).${currentStatusSuffix()}`);
}

async function loadRomFile(file, load) {
  const owner = Symbol();
  setLoadProgress(owner, 'Reading '+file.name+'…');
  try {await load(file);} finally {setLoadProgress(owner);}
}

async function handleYmf278bRomFile(file) {
  const data = new Uint8Array(await file.arrayBuffer());
  if (data.length !== 0x200000) throw new Error('yrw801.rom must be exactly 2097152 bytes (2 MiB).');
  stopActiveStream();
  player?.stop();
  sampleExplorer.reset();
  ymf278bWaveRomBytes = data;
  ymf278bWaveRomName = file.name;
  if ((currentChipKind === 'ymf278b' || currentChipKind==='mixed') && engine) engine.loadWaveRom(data);
  playbackWarnings.delete(YMF278B_ROM_WARNING);
  renderPlaybackWarnings();
  setPlaybackError();
  romFileStatus.textContent = `YMF278B wave ROM: ${file.name} (2 MiB)`;
  updatePlaybackButtons({});
  setStatus(`Loaded YMF278B wave ROM: ${file.name}. Press Play to start from the beginning.`);
}

async function handleYm2608RomFile(file) {
  setStatus(`Loading ${file.name}...`);
  const buffer = await file.arrayBuffer();
  const data = new Uint8Array(buffer);
  if (data.length !== 8192) throw new Error('YM2608 rhythm ROM must be exactly 8192 bytes (8 KiB).');
  stopActiveStream();
  player?.stop();
  player?.clearCheckpoints?.();
  sampleExplorer.reset();
  ym2608AdpcmARomBytes = data;
  ym2608AdpcmARomName = file.name;
  requestChannelMonitorRender();

  if ((currentChipKind === "ym2608" || currentChipKind==="mixed") && engine && typeof engine.loadAdpcmARom === "function") {
    engine.loadAdpcmARom(ym2608AdpcmARomBytes);
    // The rhythm source was force-muted while the ROM was missing; now that
    // it's loaded, reapply mutes so rhythm follows the user's actual toggle.
    if(currentChipKind==='mixed')engine.setRhythmMuted(false);
    else applySourceMutes(engine, sourceChipKind(), effectiveSourceMutes(), hasOkiSource(), Boolean(noteishHeader?.okim6295Clock), Boolean(noteishHeader?.msm5205Clock));
  }
  playbackWarnings.delete(YM2608_RHYTHM_ROM_WARNING);
  renderPlaybackWarnings();

  romFileStatus.textContent = `YM2608 ADPCM-A ROM: ${file.name} (${ym2608AdpcmARomBytes.length} bytes)`;
  setPlaybackError();
  updatePlaybackButtons({});
  setStatus(`Loaded YM2608 ADPCM-A ROM: ${file.name} (${ym2608AdpcmARomBytes.length} bytes). ${currentBuffer
    ? 'Press Play to start the loaded track from the beginning.'
    : 'Next, select a VGM / VGZ / S98 / GYM music file. A ROM contains instrument sounds, not a song.'}`);
}

// Playlist operations share a queue so imports and track changes finish in order.
const playlistFiles = [];
const playlistNameOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
let playlistIndex = -1;
let playlistRevision = 0;
let fileLoadQueue = Promise.resolve();
function queuePlaylistTask(task) {
  fileLoadQueue = fileLoadQueue.then(task).catch((error) => {
    console.error(error);
    setStatus(`Error: ${error.message}`);
  });
  return fileLoadQueue;
}

const pageSize = 100;
let playlistPage = 0;
const pagePicker = document.getElementById('playlistPage');
const playlistSearch = document.getElementById('playlistSearch');
let matchingTracks = null;
playlistSearch.oninput = () => {
  const query = playlistSearch.value.trim().toLowerCase();
  matchingTracks = null;
  if (query) {
    matchingTracks = [];
    playlistFiles.forEach((file,index) => {
      if ([file.webkitRelativePath || file.name, file.playlistLabel || ''].some(text => text.toLowerCase().includes(query))) matchingTracks.push(index);
    });
  }
  playlistPage = 0;
  renderPlaylist();
};
pagePicker.onchange = () => {
  playlistPage = Math.max(0,Math.min(Number(pagePicker.max)-1,Math.trunc(Number(pagePicker.value) || 1)-1));
  renderPlaylist();
};
function renderPlaylist() {
  updatePlaylistNavigation();
  playlistLoopControl.hidden = playlistFiles.length < 2;
  playlistSummary.textContent = playlistFiles.length
    ? `Playlist — ${playlistFiles.length} tracks · ${playlistIndex + 1} selected`
    : "Playlist — no tracks imported";
  playlistList.replaceChildren();
  playlistSearch.parentElement.hidden = playlistFiles.length <= pageSize;
  if (matchingTracks) playlistSummary.textContent += ' · ' + matchingTracks.length + ' matches';
  const visibleCount = matchingTracks?.length ?? playlistFiles.length;
  const pages = Math.ceil(visibleCount / pageSize);
  pagePicker.parentElement.hidden = pages < 2;
  pagePicker.max = pages;
  pagePicker.value = playlistPage + 1;
  const start = playlistPage * pageSize;
  playlistList.start = start + 1;
  for (let offset=start; offset<Math.min(start+pageSize,visibleCount); offset++) {
    const index = matchingTracks?.[offset] ?? offset;
    const file = playlistFiles[index];
    const row = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = file.playlistLabel ?? file.name;
    button.title = `Play ${file.webkitRelativePath || file.name}`;
    if (file.playlistSeconds !== undefined) {
      const seconds = Math.ceil(file.playlistSeconds);
      const untimed = seconds === Infinity;
      const duration = document.createElement("small");
      duration.className = "playlist-duration";
      duration.textContent = untimed ? "∞" : Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2,"0");
      duration.title = untimed ? "Plays until stopped" : "Total duration including fade";
      button.className = "playlist-timed-row";
      button.setAttribute("aria-label", file.playlistLabel + ", " + (untimed ? duration.title : duration.textContent));
      button.appendChild(duration);
    }
    button.setAttribute("aria-current", index === playlistIndex ? "true" : "false");
    button.addEventListener("click", () => selectPlaylistTrack(index, true));
    row.appendChild(button);
    playlistList.appendChild(row);
  }
}

async function loadPlaylistTrack(index, autoplay, revision, requestedAt) {
  if (revision !== playlistRevision || !playlistFiles[index]) return;
  playlistIndex = index;
  let position = matchingTracks ? matchingTracks.indexOf(index) : index;
  if (position < 0) {matchingTracks = null; playlistSearch.value = ''; position = index;}
  playlistPage = Math.floor(position/pageSize);
  renderPlaylist();
  await handleFile(playlistFiles[index],false,requestedAt);
  if (autoplay && (currentBuffer || spcView.active || songPlayer) && revision === playlistRevision) await playCurrentVgm();
}

function selectPlaylistTrack(index, autoplay) {
  const requestedAt = performance.now();
  const file = playlistFiles[index];
  if (!file) return;
  const revision = ++playlistRevision;
  songPlayer?.stop();
  stopActiveStream();
  player?.pause();
  timelineSeekController?.abort();
  return queuePlaylistTask(() => loadPlaylistTrack(playlistFiles.indexOf(file), autoplay, revision, requestedAt));
}

function advancePlaylist() {
  if (playlistIndex < 0) return;
  const nextIndex = playlistIndex + 1;
  if (nextIndex < playlistFiles.length) return selectPlaylistTrack(nextIndex, true);
  if (playlistLoopCheckbox.checked && playlistFiles.length > 1) {
    return selectPlaylistTrack(0, true);
  }
}

function playlistNeighbor(direction) {
  if (playlistIndex < 0 || playlistFiles.length < 2) return -1;
  const index = playlistIndex + direction;
  if (index >= 0 && index < playlistFiles.length) return index;
  return playlistLoopCheckbox.checked
    ? (index + playlistFiles.length) % playlistFiles.length
    : -1;
}

function updatePlaylistNavigation() {
  playlistPrevButton.disabled = wavExportBusy || playlistNeighbor(-1) < 0;
  playlistNextButton.disabled = wavExportBusy || playlistNeighbor(1) < 0;
}

for (const [button, direction] of [[playlistPrevButton, -1], [playlistNextButton, 1]]) {
  button.addEventListener('click', () => {
    if (wavExportBusy) return;
    const index = playlistNeighbor(direction);
    if (index >= 0) void selectPlaylistTrack(index, true);
  });
}
playlistLoopCheckbox.addEventListener('change', updatePlaylistNavigation);

function releaseSongOutput(context) {
  if (effectsChain?.context === context) releaseEffectsChain();
  if (masterBoost?.context === context) {masterBoost.disconnect(); masterBoost = null;}
}
function hasConsoleSoundChipView() {
  return Boolean(songPlayer?.watchVoice || ['SCSP','SPU','SID','NDS','GBA'].includes(songPlayer?.chip));
}
function loadConsoleModule() {return import('./console_songs.js?v=slots-1');}

async function prepareConsoleTrack(song) {
  const module = await loadConsoleModule();
  const track = await module.createConsoleSong(song,{
    getMaster:() => masterVolume, update:refreshSong,
    connectOutput:rewireAudioGraph, releaseOutput:releaseSongOutput,
    onEnded:() => {if (songPlayer === track) void advancePlaylist();},
  });
  songPlayer = track;
  if (track.mixerId) {
    mixerUi.load({chips:[{id:track.mixerId}]});
    track.setChipMix(audioPreferences.getChip(track.mixerId));
  }
  vsuInstruments.setExportTrack(track.timelinePlan ? track : null, song.path);
  currentChipKind = track.chip.toLowerCase();
  loopCheckbox.disabled = true;
  detectedChipsOutput.hidden = false;
  detectedChipsOutput.textContent = track.chip+' · '+song.format+(track.channelCount ? ' · '+track.channelCount+' CH' : '') + (track.chip === 'SCSP' ? ' · ● Key On' : '');
  if (track.loadedFiles?.length) metadataOutput.textContent = [song.title,...track.loadedFiles].filter(Boolean).join(' · ');
  renderMonitorToggles();
  if (!isLibraryOrSettingTab()) setOutputTab('parsed-output');
  updatePlaybackButtons();
}

document.getElementById('consoleFolder').onchange = event => {
  const files = Array.from(event.target.files).filter(file => /\.(sid|gsf|minigsf|gsflib|2sf|mini2sf|2sflib|ssf|minissf|ssflib|psf|minipsf|psf1?lib|zip|vgm|vgz|s98|gym|mdx|pdx|gbs|nsfe?|hes|m3u|spc)$/i.test(file.name));
  event.target.value = '';
  if (files.length) void importPlaylistFiles(files);
};

let importRequest = 0;

async function importPlaylistFiles(selection) {
  const request = ++importRequest;
  const requestedAt = performance.now();
  const files = [];
  const errors = [];
  for (const [index, file] of Array.from(selection).entries()) {
    if (!/\.zip$/i.test(file.name)) {
      files.push(file);
      continue;
    }
    setStatus('Opening ' + file.name + '…');
    try {
      const {openMusicArchive} = await import('./archive_import.js');
      const members = await openMusicArchive(file, index);
      for (const member of members) files.push(member);
    } catch (error) {
      errors.push(file.name + ' · ' + error.message);
    }
    if (request !== importRequest) return;
  }
  if (files.length) await importExpandedPlaylist(files, requestedAt);
  if (errors.length && request === importRequest) setStatus(errors.join(' / '));
}

function importExpandedPlaylist(files, requestedAt) {
  const tracks = files.filter(file => /\.(vgm|vgz|s98|gym|mdx|gbs|nsfe?|hes|spc|sid)$/i.test(file.name));
  for (const [members, playable] of [[/\.(gsf|minigsf|gsflib)$/i,/\.(gsf|minigsf)$/i],
      [/\.(2sf|mini2sf|2sflib)$/i,/\.(2sf|mini2sf)$/i],
      [/\.(ssf|minissf|ssflib)$/i,/\.(ssf|minissf)$/i],
      [/\.(psf|minipsf|psf1?lib)$/i,/\.(psf|minipsf)$/i]]) {
    const set = files.filter(file => members.test(file.name));
    let entries;
    for (const file of set.filter(file => playable.test(file.name))) {
      const path = file.webkitRelativePath || file.name;
      tracks.push({name:file.name,webkitRelativePath:path,async consoleEntry() {
        entries ??= loadConsoleModule().then(module => module.consoleSongEntries(set))
          .then(songs => new Map(songs.map(song => [song.path,song])))
          .catch(error => {entries = null; throw error;});
        const entry = (await entries).get(path.replaceAll('\\','/'));
        if (!entry) throw new Error('Missing song entry: '+path);
        return entry;
      }});
    }
  }
  const bankImport=!tracks.length && files.some(file=>/\.pdx$/i.test(file.name));
  associateMdxBanks(tracks.length?tracks:playlistFiles,files,bankImport?playlistFiles[playlistIndex]:null);
  const revision = tracks.length ? ++playlistRevision : playlistRevision;
  if (tracks.length) {
    songPlayer?.stop();
    stopActiveStream();
    player?.pause();
    timelineSeekController?.abort();
    // A selection is a new playlist. Stable sorting preserves equal-name order.
    tracks.sort((a, b) => playlistNameOrder.compare(a.name, b.name));
    playlistFiles.length = 0;
    for (const track of tracks) playlistFiles.push(track);
    playlistPage = 0;
    matchingTracks = null;
    playlistSearch.value = '';
    playlistIndex = -1;
    renderPlaylist();
  }
  return queuePlaylistTask(async () => {
    const rejected = [];
    if (tracks.some(file => /\.(hes|gbs|nsfe?)$/i.test(file.name))) {
      const lists = await readHesPlaylists(files, tracks);
      if (revision !== playlistRevision) return;
      const rows = [];
      for (const file of expandHesPlaylist(tracks, lists)) {
        if (/\.nsfe$/i.test(file.name)) {
          try {
            const nsfe = await loadNsfe(file);
            for (const entry of nsfe.entries) {
              rows.push(hesPlaylistRow(file, entry, nsfe.entries));
            }
          } catch {rows.push(file);} // Selecting the original file reports the parser error.
          continue;
        }
        if (!/\.(nsf|gbs)$/i.test(file.name)) {rows.push(file);continue;}
        try {
          const headerBytes = await (file.slice?.(0,128) ?? file).arrayBuffer();
          const readHeader = /\.gbs$/i.test(file.name) ? readGbsHeader : readNsfHeader;
          const {count,first} = readHeader(new Uint8Array(headerBytes));
          const entries = lists.get(file)?.filter(e=>e.id<=count);
          const order = entries?.length ? entries : Array.from({length:count},(_,i)=>({id:(first-1+i)%count+1}));
          for (const entry of order) rows.push(hesPlaylistRow(file,entry,entries));
        } catch {rows.push(file);} // Selecting an unsupported file reports its header error.
      }
      if (revision !== playlistRevision) return;
      playlistFiles.length = 0;
      for (const row of rows) playlistFiles.push(row);
      renderPlaylist();
    } else if (!tracks.length && files.some(file => /\.m3u$/i.test(file.name))) {
      setStatus('Select the HES, NSF or GBS file and its M3U track list together.');
    }
    for (const file of files) {
      if (/^yrw801\.(rom|bin)$/i.test(file.name)) {
        await loadRomFile(file, handleYmf278bRomFile);
      } else if (/\.bin$/i.test(file.name)) {
        await loadRomFile(file, handleYm2608RomFile);
      } else if (!/\.(vgm|vgz|s98|gym|mdx|pdx|gbs|nsfe?|hes|m3u|spc|sid|gsf|minigsf|gsflib|2sf|mini2sf|2sflib|ssf|minissf|ssflib|psf|minipsf|psf1?lib)$/i.test(file.name)) {
        rejected.push(file.name);
      }
    }
    if (tracks.length) await loadPlaylistTrack(0, false, revision, requestedAt);
    if (!tracks.length && files.some(file => /\.(gsflib|2sflib|ssflib|psf1?lib)$/i.test(file.name))) setStatus('Choose a song together with its library files.');
    if (bankImport && revision===playlistRevision) {
      if (/\.mdx$/i.test(playlistFiles[playlistIndex]?.name)) await loadPlaylistTrack(playlistIndex,false,revision,requestedAt);
      else setStatus('Select the MDX song for this PDX bank.');
    }
    if (rejected.length) setStatus(`Unsupported files: ${rejected.join(", ")}. Import VGM, VGZ, S98, GYM, MDX (+ PDX), HES, NSF/NSFe, GBS, SPC, SID, SSF/miniSSF, PSF1/miniPSF, GSF/miniGSF, 2SF/mini2SF, yrw801.rom or a YM2608 ROM .bin file.`);
  });
}

fileInput.addEventListener("change", (event) => {
  const files = Array.from(event.target.files || []);
  event.target.value = "";
  void importPlaylistFiles(files);
});
renderPlaylist();
connectDesktop({openFiles: importPlaylistFiles});

let fileDragDepth = 0;
const isFileDrag = (event) => Array.from(event.dataTransfer?.types || []).includes("Files");
function clearFileDrag() {
  fileDragDepth = 0;
  document.body.classList.remove("file-drag-active");
}
document.addEventListener("dragenter", (event) => {
  if (!isFileDrag(event)) return;
  event.preventDefault();
  fileDragDepth += 1;
  document.body.classList.add("file-drag-active");
});
document.addEventListener("dragover", (event) => {
  if (!isFileDrag(event)) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = "copy";
});
document.addEventListener("dragleave", () => {
  if (fileDragDepth > 0 && --fileDragDepth === 0) clearFileDrag();
});
document.addEventListener("dragend", clearFileDrag);
window.addEventListener("blur", clearFileDrag);
document.addEventListener("drop", (event) => {
  clearFileDrag();
  const files = Array.from(event.dataTransfer?.files || []);
  if (!isFileDrag(event) && !files.length) return;
  // Prevent the browser from navigating to the dropped local file.
  event.preventDefault();
  void importPlaylistFiles(files);
});

let timelineSelectionPending = false;
let timelineSeekController = null;
ym2612EngineSelect.addEventListener("change", async () => {
  selectedYm2612Engine = ym2612EngineSelect.value;
  try { window.localStorage.setItem(engineStorageKey, selectedYm2612Engine); } catch {}
  const url = new URL(window.location.href);
  if (url.searchParams.has("engine")) {
    url.searchParams.set("engine", selectedYm2612Engine);
    try { history.replaceState(history.state, "", url); } catch {}
  }
  showEngineSelection();
  if (!currentBuffer || !usesSelectableYm2612(noteishHeader) || !engine) return;
  engineClockKey = null; // Also rebuild on a subsequent WAV export or paused Play.
  if (!player?.isPlaying() && !player?.isPaused()) return;
  const playing = player.isPlaying();
  const position = timelineSelectionPending ? (seekSelection ?? songTimeline.selected()) :
    timelinePlaybackPosition(Math.floor(playbackHeadSample()), Number(playbackSeek.max),
      noteishHeader.loopSamples || 0, loopCheckbox.checked);
  seekSelection = position;
  timelineSelectionPending = true;
  stopActiveStream();
  if (playing) await playCurrentVgm(position);
  else updateSeekPosition();
});

function resetTimelineToStart() {
  seekSelection = null;
  seekDragging = false;
  renderSeekPosition(0);
  // Un-stick the timeline's busy flag first: it may still be true from an
  // in-flight cursor seek whose own cleanup hasn't run yet, which would
  // otherwise make the cursor(0) reset below a silent no-op.
  songTimeline.busy(false);
  songTimeline.cursor(0, false);
  timelineSelectionPending = false;
}
async function resumeTimelinePlayback() {
  if (!player || timelineSeekController) return;
  if (timelineSelectionPending) { await playCurrentVgm(seekSelection ?? songTimeline.selected()); return; }
  player.resume();
  if (activeStream?.mode === 'worklet') activeStream.node.port.postMessage({type: 'resume'});
  await audioContext?.resume();
  scheduleWorkletPump();
  updatePlaybackButtons(player.stats());
  setStatus("Resumed.");
}
var songTimeline = createNoteTimeline(document.getElementById('noteTimeline'), {
  laneChip: () => ['pokey','t6w28'].includes(currentChipKind) ? currentChipKind : null,
  isMuted: channel => (currentChipKind === 't6w28' ? psgChannelMutes : pokeyChannelMutes)[channel],
  onSelect() {
    seekSelection = null;
    timelineSelectionPending = true;
    updateSeekPosition();
    if(spcView.active){seekSelection=songTimeline.selected();if(spcView.state.playing)void spcAction(()=>spcView.pause());requestNoteishRender();return;}
    if (player?.isPlaying()) pauseButton.click();
  },
  onPlay: async sample => {
    if(spcView.active){await spcAction(async()=>{if(timelineSelectionPending)await spcView.seek((seekSelection??sample)/44100);timelineSelectionPending=false;seekSelection=null;await spcView.play();});return;}
    if (player?.isPaused() && !timelineSelectionPending) await resumeTimelinePlayback();
    else await playCurrentVgm(sample);
  },
  onPause: () => pauseButton.click(),
  onCancel: () => timelineSeekController?.abort(),
});


playbackSeek.addEventListener("input", () => {
  seekDragging = true;
  renderSeekPosition(Number(playbackSeek.value),songPlayer?.read().showSeekLimit);
});
playbackSeek.addEventListener("change", async () => {
  if (songPlayer) {
    const track = songPlayer;
    const seconds = Number(playbackSeek.value)/44100;
    seekDragging = false;
    if (!track.read().canSeek) return;
    try {await track.seek(seconds);}
    catch (error) {if (songPlayer === track) reportPlaybackError(error);}
    if (songPlayer === track) updateSeekPosition();
    return;
  }
  if (spcView.active) {seekDragging = false;timelineSelectionPending=false;seekSelection=null;await spcAction(() => spcView.seek(Number(playbackSeek.value) / 1000));return;}
  const sample = Number(playbackSeek.value);
  const wasPlaying = player?.isPlaying();
  seekDragging = false;
  seekSelection = sample;
  timelineSelectionPending = true;
  songTimeline.cursor(sample, false);
  if (wasPlaying) await playCurrentVgm(sample);
  else if (player?.isPaused() && ((currentChipKind === 'mixed' && (dualFm.length || dualDmg.length || dualPsg.length)) || ['ym2612', 'ym2203', 'ym2608', 'ym2610', 'ym2151', 'gameboy', 'nes'].includes(currentChipKind))) {
    // The suspended output stream still contains audio from the old position.
    // Keep the cursor pending so Resume builds a fresh stream at this sample.
    stopActiveStream();
    const controller = new AbortController();
    timelineSeekController = controller;
    updatePlaybackButtons(player.stats());
    try {
      await seekPlayback(player, sample, {signal:controller.signal});
      if(currentChipKind==='ym2151')opmMonitor.render();
      requestChannelMonitorRender();
      requestNoteishRender();
    } catch (error) {
      if (error.name !== 'AbortError') reportPlaybackError(error);
    } finally {
      if (timelineSeekController === controller) timelineSeekController = null;
      updatePlaybackButtons(player?.stats() || {});
    }
  } else updatePlaybackButtons(player?.stats() || {});
});

playButton.addEventListener("click", async () => {
  if(spcView.active){await spcAction(async()=>{if(timelineSelectionPending)await spcView.seek((seekSelection??songTimeline.selected())/44100);timelineSelectionPending=false;seekSelection=null;await spcView.play();});return;}
  if (player?.isPaused() && !timelineSelectionPending) {
    await resumeTimelinePlayback();
    return;
  }
  await playCurrentVgm(seekSelection ?? songTimeline.selected());
});

pauseButton.addEventListener("click", async () => {
  if (songPlayer) {await songPlayer.pause(); return;}
  if (spcView.active) {await spcAction(() => spcView.pause()); setStatus('SPC paused.'); return;}
  if (!player) {
    return;
  }
  player.pause();
  if (activeStream?.mode === 'worklet') activeStream.node.port.postMessage({type: 'pause'});
  await audioContext?.suspend();
  updatePlaybackButtons(player.stats());
  if(currentChipKind==='ym2151')opmMonitor.render();
  setStatus("Paused.");
});


replayButton.addEventListener("click", async () => {
  if (songPlayer) {const track = songPlayer; await track.stop(); if (songPlayer === track) await track.play(); return;}
  if (spcView.active) {timelineSelectionPending=false;seekSelection=null;await spcAction(async () => {await spcView.stop(); await spcView.play();});return;}
  if (!currentBuffer) {
    return;
  }
  await playCurrentVgm();
});

stopButton.addEventListener("click", () => {
  playlistRevision += 1;
  if (songPlayer) {songPlayer.stop(); return;}
  if (spcView.active) {timelineSelectionPending=false;seekSelection=null;songTimeline.cursor(0,false);void spcAction(() => spcView.stop());setStatus('SPC stopped.');return;}
  timelineSeekController?.abort();
  resetTimelineToStart();
  stopActiveStream();
  if (player) {
    player.stop();
    updatePlaybackButtons(player.stats());
  }
  setStatus("Stopped.");
});

loopCheckbox.addEventListener("change", () => {
  if (player) {
    player.setLoopEnabled(loopCheckbox.checked);
  }
});

prefetchFactorSelect.addEventListener("change", () => {
  if (player && typeof player.setPrefetchFactor === "function") {
    player.setPrefetchFactor(Number(prefetchFactorSelect.value));
  }
  flushPendingAudio();
});

workletQueueSelect.addEventListener("change", () => {
  workletQueueMultiplier = Number(workletQueueSelect.value) || 2;
  flushPendingAudio();
});

updateMasterVolumeUi();
dockVolumeRange.addEventListener("input", () => {
  masterVolume = Number(dockVolumeRange.value) / 100;
  updateMasterVolumeUi();
  applyMasterVolume();
});

exportAllTfiButton.addEventListener("click", () => {
  downloadAllTfiZip();
});

exportAllVgiButton.addEventListener("click", () => {
  downloadAllVgiZip();
});

exportParseInfoButton.addEventListener("click", () => {
  downloadParseInfo();
});

exportSnapshotTfiButton.addEventListener("click", () => {
  downloadSnapshotTfiZip();
});

exportSnapshotVgiButton.addEventListener("click", () => {
  downloadSnapshotVgiZip();
});

exportSnapshotButton.addEventListener("click", () => {
  try { downloadSnapshot("manual"); } catch (error) { setStatus(`Snapshot export failed: ${error.message}`); }
});

mountSbiExports({getTrack: () => ({buffer:currentBuffer, atSample:player?.stats()?.processedWaitSamples ?? 0}), setStatus});

const chipMonitorStorage = document.getElementById('chipMonitorStorage');
const chipMonitorTabs = document.getElementById('chipMonitorTabs');
const chipMonitorPanels = document.getElementById('chipMonitorPanels');
const opnMonitorRoot = document.getElementById('opnMonitor');
const townsVoiceRoot = document.getElementById('fm2612Voice').cloneNode(true);
townsVoiceRoot.id = 'ym3438Voice';
townsVoiceRoot.querySelector('.noteish-help').textContent = 'FM register settings at the playback position.';
townsVoiceRoot.querySelector('[data-fm-open]').hidden = true;
const townsVoice = mountFm2612VoiceView(townsVoiceRoot);
const townsNotesPanel = document.getElementById('townsNotesPanel');
let townsMonitor;
function createTownsMonitor(buffer) {
  const clock = noteishHeader.ym2612Clock & 0x3fffffff;
  const body = townsNotesPanel.querySelector('tbody');
  body.replaceChildren();
  const rows = Array.from({length:6}, (_,i) => {
    const row = body.insertRow();
    row.insertCell().textContent = 'CH' + (i+1);
    return [row.insertCell(), row.insertCell()];
  });
  const pitch = ({fnum,block}) => {
    if (!fnum) return '—';
    const hz = opnBaseFrequency(fnum,block,clock);
    return midiToNoteName(Math.round(69 + 12*Math.log2(hz/440)));
  };
  function renderNotes() {
    channels.forEach((ch,i) => {
      const split = i === 2 && (ch.specialMode || ch.csm);
      const mode = ch.csm ? 'CSM' : split ? '3-slot' : '';
      const gate = ch.keyMask ? 'On' : 'Off';
      const state = mode ? gate + ' · ' + mode : gate;
      let value = ch.keyMask ? pitch(ch) : '—';
      if (i === 5 && ch.dacEnabled) value = 'DAC';
      if (split) value = [1,2,3,4].map(op => 'OP' + op + ' ' +
        (ch.keyMask & (1 << (op-1)) ? pitch(op===4 ? ch : ch.specialFrequencies[op]) : '—')).join(' · ');
      const [gateCell,noteCell] = rows[i];
      if (gateCell.textContent !== state) gateCell.textContent = state;
      if (noteCell.textContent !== value) noteCell.textContent = value;
    });
  }
  const root = document.createElement('div');
  root.append(townsVoiceRoot);
  let channels, high, voiceDirty, notesDirty;
  const cursor = createPcmMonitorCursor(buffer, () => {
    channels = Array.from({length:6}, (_,index) => buildMonitorChannel(index, 'ym3438'));
    high = [0,0];
    voiceDirty = notesDirty = true;
  }, event => {
    if (event.type !== 'ym2612-write' || event.chipIndex) return;
    applyYm2612WriteToMonitor(event.port, event.register, event.value, channels, high, 'ym3438');
    voiceDirty = notesDirty = true;
  });
  return {root, dispose() { townsMonitor = null; body.replaceChildren(); }, render(position, looping, notes = false) {
    if (!cursor.seek(position, looping)) return;
    if (notes && notesDirty) { renderNotes(); notesDirty = false; }
    if (!notes && voiceDirty) {
      townsVoice.update(channels, 'ym3438');
      voiceDirty = false;
    }
  }};
}
const fm2612Voice = mountFm2612VoiceView(document.getElementById('fm2612Voice'), channel => {
  const name = lastLoadedFileName.replace(/\.[^.]+$/, '') + '_ch' + (channel.channel + 1) + '.tfi';
  const bytes = createTfiFromPreset(createTfiPresetFromChannelSnapshot(channel));
  setOutputTab('tfi-info');
  if (currentChipKind === 'mixed' && dualFm.length) {
    [...instrumentTabs.children].find(tab => tab.textContent === dualFm[inspectedFm].label)?.click();
  }
  tfiInfo.openSnapshot(name, bytes);
});
const qsoundMonitorRoot=document.createElement('section');
qsoundMonitorRoot.id='qsoundMonitor';
const qsoundMonitor=mountQSoundMonitor(qsoundMonitorRoot);
const okiMonitorRoot = document.createElement('section');
okiMonitorRoot.id = 'oki6295Monitor';
const okiMonitor = mountOki6295Monitor(okiMonitorRoot);
const nesMonitorRoot = document.createElement('section');
nesMonitorRoot.id = 'nesVoiceMonitor';
const nesVoiceView = mountNesVoiceView(nesMonitorRoot);
const opmMonitorRoot = document.createElement('section');
chipMonitorStorage.append(opmMonitorRoot);
opmMonitorRoot.hidden = true;
const opmDisplaySample = () => timelineSeekController && seekSelection !== null ? seekSelection : playbackHeadSample();
const opmMonitor = mountOpmMonitor(opmMonitorRoot, undefined, mountOpmEnvelope, {
  writeSample:()=>player?.processedWaitSamples??0,
  displaySample:opmDisplaySample,
}, (channel, snapshot) => {
  const tab = instrumentTabs.querySelector('[aria-controls="opmInfoPanel"]');
  if (!tab || !currentBuffer) return;
  const sample = Math.round(opmDisplaySample());
  const clock = noteishHeader.ym2151Clock & 0x3fffffff;
  const title = `CH${channel + 1}_sample_${sample}`;
  tab.click();
  opmInfo.showCapture({snapshot, channel, sample, clock, name:title + '.opm', text:exportOpm(snapshot, channel, title, {clock})});
  document.querySelector('#opmInfoPanel select').focus();
});
exportAllOpmButton.addEventListener('click', () => {
  if (currentChipKind !== 'ym2151' || !currentBuffer) return;
  try {
    const patches = extractOpmPatches(currentBuffer);
    if (!patches.length) { setStatus('No keyed YM2151 tones found to export.'); return; }
    const files = patches.map(p => ({name:p.name, data:new TextEncoder().encode(p.text)}));
    const url = URL.createObjectURL(createStoredZip(files));
    const anchor = document.createElement('a');anchor.href = url;anchor.download = 'all_opm_patches.zip';
    document.body.append(anchor);anchor.click();anchor.remove();setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatus(`Exported All OPM ZIP: ${patches.length} distinct tones across the track, including changes while keys are on.`);
  } catch (error) { setStatus(`OPM export failed: ${error.message}`); }
});
exportOpmButton.addEventListener('click', () => {
  if (currentChipKind !== 'ym2151' || !currentBuffer) return;
  const snapshot = opmMonitor.snapshot();
  const stem = (lastLoadedFileName || 'YM2151').replace(/\.[^.]+$/, '').replace(/[\/\\:*?"<>|\x00-\x1f]/g, '_');
  const files = Array.from({length:8}, (_, channel) => ({
    name: `CH${channel+1}.opm`,
    data: new TextEncoder().encode(exportOpm(snapshot, channel, `${stem} CH${channel+1}`, {clock:noteishHeader.ym2151Clock & 0x3fffffff})),
  }));
  const url = URL.createObjectURL(createStoredZip(files));
  const anchor = document.createElement('a');anchor.href = url;anchor.download = `${stem}_snapshot_opm.zip`;
  document.body.append(anchor);anchor.click();anchor.remove();setTimeout(() => URL.revokeObjectURL(url), 1000);
  setStatus('Exported Snapshot OPM: current tones from all 8 channels. Importer support for LFO/noise varies.');
});
let cursorMonitors = [];
const pokeyMonitorRoot = document.createElement('section');
pokeyMonitorRoot.id = 'pokeyMonitor';
chipMonitorStorage.append(pokeyMonitorRoot);
pokeyMonitorRoot.hidden = true;
const pokeyMonitor = mountPokeyMonitor(pokeyMonitorRoot, {isMuted: channel => (currentChipKind === 't6w28' ? psgChannelMutes : pokeyChannelMutes)[channel] ?? false});
const ayMonitorRoot = document.createElement('section');
chipMonitorStorage.append(ayMonitorRoot);
ayMonitorRoot.hidden = true;
const ayMonitor = mountAy8910Monitor(ayMonitorRoot, (channel, muted) => {
  if (currentChipKind !== 'ay8910') return;
  if (channel === 'ay') engine?.setAyMuted(muted);
  else if (channel === 'opll') engine?.setOpllMuted?.(muted);
  else engine?.setAyChannelMuted(channel, muted);
  renderMonitorToggles();
  flushPendingAudio();
});
const tfiInfoTab = document.getElementById('tfiInfoTab');
const oplMonitorRoot = document.createElement('section');
chipMonitorStorage.append(oplMonitorRoot);
oplMonitorRoot.hidden = true;
const oplMonitor = mountOplMonitor(oplMonitorRoot, () => ({registers:apuNoteMonitor, kind:currentChipKind,
  clock:noteishHeader[`${currentChipKind}Clock`]&0x3fffffff, rawClock:noteishHeader[`${currentChipKind}Clock`]}));
const ym2413MonitorRoot = document.createElement('section');
chipMonitorStorage.append(ym2413MonitorRoot);
ym2413MonitorRoot.hidden = true;
const ym2413Monitor = mountYm2413Monitor(ym2413MonitorRoot);
// Keep the mounted monitors (and their register state) when changing tabs.
// Each chip has six rhythm or ADPCM-A outputs and one Delta-T output.
function applyDualSampleMute(index,ch,muted) {
  const device = engine.fmInstances[index].engine;
  if (ch === 6) device.setAdpcmBMuted(muted);
  else device.setAdpcmAChannelMuted(ch,muted);
}

function toggleDualSampleMute(index,ch) {
  const fm = dualFm[index];
  const muted = !fm.sampleMutes[ch];
  if (engine && fm.engine === engine) applyDualSampleMute(index,ch,muted);
  fm.sampleMutes[ch] = muted;
  if (ch === 6) {
    fm.deltaButton.setAttribute('aria-pressed',String(muted));
    fm.deltaButton.classList.toggle('is-muted',muted);
  } else if (index === inspectedFm) renderAdpcmMonitor(fm.adpcm,fm.sampleMutes);
  renderMonitorToggles();
  flushPendingAudio();
}

function toggleDualFmChannel(index,ch,ssg = false) {
  const fm = dualFm[index];
  const states = ssg ? fm.ssgMuted : fm.muted;
  const muted = !states[ch];
  if (engine && fm.engine === engine) {
    if (ssg) engine.setInstanceSsgChannelMuted(index,ch,muted);
    else engine.setFmChannelMuted(index,ch,muted);
  }
  states[ch] = muted;
  if (ssg && index === inspectedFm) renderPsgMonitor(fm.ssg,states,fm.label);
  const button = chipMonitorPanels.querySelector('[data-dual-fm-control="' + index + '-' + ch + '"]');
  if (!ssg && button) {
    button.setAttribute('aria-pressed',String(muted));
    button.classList.toggle('is-muted',muted);
  }
  renderMonitorToggles();
  flushPendingAudio();
}

function configureChipMonitorTabs(vgm) {
  const previous = chipMonitorTabs.querySelector('[aria-selected="true"]')?.textContent;
  const psg = document.getElementById('psgMonitor');
  const pcm = document.getElementById('pcmMonitor');
  const pcmChannels = pcm.querySelector('#pcmChannels');
  pcmChannels.classList.remove('sample-cards');
  pcmChannels.querySelectorAll('canvas').forEach(plot => plot.remove());
  const rhythm = document.getElementById('rhythmMonitor');
  rhythmWaves.reset();
  const adpcmA = document.getElementById('adpcmAMonitor');
  const adpcmB = document.getElementById('adpcmBMonitor');
  const deltaWave = adpcmB.querySelector('[data-delta-wave]');
  deltaWave.hidden=true;deltaWave.open=false;
  const gameboy = document.getElementById('gameboyWaveMonitor');
  const voice = document.getElementById('fm2612Voice');
  opnMonitorRoot.append(voice);
  chipMonitorStorage.append(gameboy, opnMonitorRoot, psg, pcm, rhythm, adpcmA, adpcmB, opmMonitorRoot, ayMonitorRoot, ym2413MonitorRoot, oplMonitorRoot);
  chipMonitorTabs.replaceChildren();
  chipMonitorPanels.replaceChildren();
  function addMonitorTab(tabList, panels, prefix, label, ...monitors) {
    const index = tabList.childElementCount;
    const panel = document.createElement('div');
    panel.id = prefix + 'Panel' + index;
    panel.setAttribute('role','tabpanel');
    panel.hidden = true;
    panel.append(...monitors);
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.className = 'tab-button';
    tab.id = prefix + 'Tab' + index;
    tab.textContent = label;
    tab.setAttribute('role','tab');
    tab.setAttribute('aria-controls',panel.id);
    panel.setAttribute('aria-labelledby',tab.id);
    tab.onclick = () => {
      requestChannelMonitorRender();
      for (const button of tabList.children) {
        const selected = button === tab;
        button.ariaSelected = String(selected);
        button.tabIndex = selected ? 0 : -1;
        document.getElementById(button.getAttribute('aria-controls')).hidden = !selected;
      }
    };
    tabList.append(tab);
    panels.append(panel);
    return tab;
  }
  const add = (label, ...monitors) => addMonitorTab(chipMonitorTabs, chipMonitorPanels, 'chipMonitor', label, ...monitors);
  for (const monitor of cursorMonitors) monitor.dispose?.();
  cursorMonitors = [];
  if(currentChipKind==='gameboy' || dualDmg.length){
    const chipIndex=()=>inspectedDmg??0;
    cursorMonitors.push(mountDmgSweep(document.getElementById('gameboySweepHistory'),currentBuffer,chipIndex));
    cursorMonitors.push(mountDmgLengths(document.getElementById('gameboyChannels'),currentBuffer,chipIndex));
  }
  function dmgHistory(chipIndex=0) {
    const root=document.createElement('section');
    cursorMonitors.push(mountDmgEnvelopeHistory(root,currentBuffer,chipIndex));
    return root;
  }
  function psgHistory(chipIndex=0) {
    const root=document.createElement('section');
    cursorMonitors.push(mountPsgVolumeHistory(root,currentBuffer,chipIndex));
    return root;
  }
  function ssgEnvelope(chip,chipIndex=0) {
    const root=document.createElement('section');
    cursorMonitors.push(mountAyEnvelope(root,currentBuffer,buffer=>createOpnEnvelopeCursor(buffer,chip,chipIndex)));
    return root;
  }
  const kind = currentChipKind;
  const has = key => Boolean(noteishHeader[key+'Clock'] & 0x3fffffff);
  if (['ym2203','ym2608','ym2610'].includes(kind)) {
    const opna = kind === 'ym2608';
    const label = kind === 'ym2610' && (noteishHeader.ym2610Clock & 0x80000000) ? 'YM2610B' : kind.toUpperCase();
    const sections = document.createElement('div');
    sections.className = 'tabbar';
    sections.setAttribute('role', 'tablist');
    sections.setAttribute('aria-label', label + ' sections');
    sections.addEventListener('keydown', navigateTabList);
    const panels = document.createElement('div');
    add(label, sections, panels);
    const fmTab = addMonitorTab(sections, panels, 'opnSection', 'FM', opnMonitorRoot);
    addMonitorTab(sections, panels, 'opnSection', 'SSG', psg,ssgEnvelope(kind));
    if (kind !== 'ym2203') {
      addMonitorTab(sections, panels, 'opnSection', opna ? 'Rhythm' : 'ADPCM-A', opna ? rhythm : adpcmA);
      addMonitorTab(sections, panels, 'opnSection', 'ADPCM-B', adpcmB);
    }
    fmTab.click();
  } else if (kind === 'ym2612' && has('ym2612')) add('YM2612', opnMonitorRoot);
  if (kind === 'mixed') dualFm.forEach((fm,index) => {
    const section = document.createElement('section');
    const controls = document.createElement('div');
    controls.className = 'channel-row';
    fm.muted.forEach((_,ch) => {
      if (fm.channels[ch].unavailable) return;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'channel-toggle';
      button.textContent = 'Mute CH' + (ch + 1);
      button.setAttribute('aria-pressed',String(fm.muted[ch]));
      button.dataset.dualFmControl = index + '-' + ch;
      button.onclick = () => toggleDualFmChannel(index,ch);
      controls.append(button);
    });
    section.append(controls);
    const ssgPanel = document.createElement('div');
    const samplePanel = document.createElement('div'), deltaPanel = document.createElement('div');
    let tab;
    if (fm.ssgMuted) {
      const sections = document.createElement('div'), panels = document.createElement('div');
      sections.className = 'tabbar';
      sections.setAttribute('role','tablist');
      sections.setAttribute('aria-label',fm.label + ' sections');
      sections.addEventListener('keydown',navigateTabList);
      tab = add(fm.label,sections,panels);
      const prefix = 'dualOpn' + index;
      const fmTab = addMonitorTab(sections,panels,prefix,'FM',section);
      addMonitorTab(sections,panels,prefix,'SSG',ssgPanel,ssgEnvelope(fm.part.kind,fm.part.chipIndex));
      addMonitorTab(sections,panels,prefix,fm.part.kind === 'ym2608' ? 'Rhythm' : 'ADPCM-A',samplePanel);
      addMonitorTab(sections,panels,prefix,'ADPCM-B',deltaPanel);
      const delta = document.createElement('button');
      delta.type = 'button';
      delta.className = 'channel-toggle';
      delta.textContent = 'Mute ADPCM-B';
      delta.setAttribute('aria-pressed',String(fm.sampleMutes[6]));
      delta.onclick = () => toggleDualSampleMute(index,6);
      fm.deltaButton = delta;
      deltaPanel.append(delta);
      fmTab.click();
    } else tab = add(fm.label,section);
    tab.addEventListener('click',() => {
      inspectedPsg = null;
      inspectedDmg = null;
      inspectedFm = index;
      section.append(voice);
      if (fm.ssg) {
        ssgPanel.append(psg);
        samplePanel.append(fm.part.kind === 'ym2608' ? rhythm : adpcmA);
        deltaPanel.append(adpcmB);
        deltaWave.hidden=!['ym2608','ym2610'].includes(fm.part.kind);
        renderAdpcmMonitor(fm.adpcm,fm.sampleMutes);
        renderPsgMonitor(fm.ssg,fm.ssgMuted,fm.label);
      }
      fm2612Voice.update(fm.channels,fm.part.kind);
    });
  });
  if (kind === 'mixed') dualPsg.forEach((chip,index) => {
    const panel = document.createElement('div');
    add(chip.label,panel,psgHistory(chip.part.chipIndex ?? index)).addEventListener('click',() => {
      inspectedDmg = null;
      inspectedPsg = index;
      panel.append(psg);
      renderPsgMonitor(chip.monitor,chip.mutes,chip.label);
    });
  });
  if (kind === 'mixed') dualDmg.forEach((dmg,index) => {
    const panel = document.createElement('div');
    const tab = add('Game Boy DMG ' + (index+1),panel,dmgHistory(index));
    tab.addEventListener('click',() => {
      inspectedPsg = null;
      inspectedDmg = index;
      panel.append(gameboy);
      renderDmgView(dmg.monitor,dmg.mutes,index);
    });
  });
  nesVoiceView.load(kind === 'nes' ? currentBuffer : null);
  if (kind === 'nes') add('NES APU', nesMonitorRoot);
  if(kind==='qsound'){
    qsoundMonitor.load(currentBuffer);
    add('QSound',qsoundMonitorRoot);
  }
  if (kind === 'gameboy') add('Game Boy DMG', gameboy,dmgHistory());
  if (kind === 'ym2151') add(noteishHeader.ym2151Clock & 0x80000000 ? 'YM2164' : 'YM2151', opmMonitorRoot);
  if (has('okim6295') && !(noteishHeader.okim6295Clock & 0x40000000)) {
    okiMonitor.load(currentBuffer);
    add('MSM6295', okiMonitorRoot);
  }
  if (['ym2612','ym2151'].includes(kind) && has('psg')) add('Sega PSG', psg,psgHistory());
  if (kind === 'ym2612' || dualFm.some(fm => fm.part.kind === 'ym2612')) {
    cursorMonitors.push(mountYm2612DacMonitor(voice,currentBuffer,()=>dualFm[inspectedFm]?.part.chipIndex ?? 0));
  }
  if (['ym2608','ym2610'].includes(kind) || dualFm.some(fm => ['ym2608','ym2610'].includes(fm.part.kind))) {
    const chipIndex=()=>dualFm[inspectedFm]?.part.chipIndex ?? 0;
    const chipKind=()=>dualFm[inspectedFm]?.part.kind ?? kind;
    cursorMonitors.push(mountAdpcmBWave(adpcmB,currentBuffer,chipIndex,chipKind));
    if(kind==='ym2610' || dualFm.some(fm=>fm.part.kind==='ym2610'))
      cursorMonitors.push(mountAdpcmAHitWaves(adpcmA,currentBuffer,chipIndex));
  }
  if (['segapcm','ym2151','mixed'].includes(kind) && hasSegaPcmVoices) {
    const root = document.createElement('section');
    cursorMonitors.push(mountSegaPcmMonitor(root, currentBuffer));
    add('Sega PCM', root);
  }
  if (kind === 't6w28') {
    const root = document.createElement('section');
    cursorMonitors.push(mountPocketMonitor(root,currentBuffer));
    add('T6W28',root);
    const dac=document.createElement('section');
    let dacTab;
    const monitor = mountPocketDac(dac, vgm.header, root, () => {
      if (!root.isConnected) return;
      if (!dacTab) {
        cursorMonitors.push(monitor);
        dacTab = add('DAC', dac);
      }
      dacTab.click();
    });
  }
  if (kind === 'wonderswan' && has('wonderswan') && !(noteishHeader.wonderswanClock & 0xc0000000)) {
    const root = document.createElement('section');
    cursorMonitors.push(mountWonderSwanMonitor(root,currentBuffer));
    add('WonderSwan',root);
  }
  if (kind === 'huc6280' && has('huc6280') && !(noteishHeader.huc6280Clock & 0xc0000000)) {
    const root = document.createElement('section');
    cursorMonitors.push(mountHuc6280Monitor(root, currentBuffer));
    add('HuC6280',root);
  }
  if (has('pwm') && !(noteishHeader.pwmClock & 0xc0000000)) {
    const root = document.createElement('section');
    cursorMonitors.push(mountPwmMonitor(root, currentBuffer));
    add('32X PWM', root);
  }
  if (has('okim6258') && !(noteishHeader.okim6258Clock & 0x80000000) && (noteishHeader.okim6258Flags & 4)) {
    const count=noteishHeader.okim6258Clock & 0x40000000 ? 2 : 1;
    for(let i=0;i<count;i++){
      const root=document.createElement('section');
      cursorMonitors.push(mountOki6258Monitor(root,currentBuffer,i,() => ({
        position: monitorPlaybackPosition(),
        looping: loopCheckbox.checked,
      })));
      add(count===1?'OKIM6258':'OKIM6258 '+(i+1),root);
    }
  }
  if (has('msm5205') && !(noteishHeader.msm5205Clock & 0xc0000000) && vgm.analyzeCommandUsage().has('0x32')) {
    const root = document.createElement('section');
    cursorMonitors.push(mountMsm5205Monitor(root,currentBuffer));
    add('MSM5205',root);
  }
  if (kind === 'msx' && has('k051649') && !(noteishHeader.k051649Clock & 0x40000000)) {
    const root = document.createElement('section');
    cursorMonitors.push(mountSccMonitor(root, currentBuffer));
    add(noteishHeader.k051649Clock & 0x80000000 ? 'SCC+' : 'SCC', root);
  }
  if (kind === 'mixed' && has('c140') && [0,1,2].includes(noteishHeader.c140Banking)) {
    const count = noteishHeader.c140Clock & 0x40000000 ? 2 : 1;
    for (let i=0;i<count;i++) {
      const root = document.createElement('section');
      cursorMonitors.push(mountC140Monitor(root,currentBuffer,i));
      const chip = noteishHeader.c140Banking === 2 ? 'C219' : 'C140';
      add(count === 1 ? chip : chip+' '+(i+1),root);
    }
  }
  for (const part of mixedPlaybackParts.filter(part=>part.kind==='x1010')) {
    const root=document.createElement('section'),index=part.chipIndex ?? 0;
    cursorMonitors.push(mountX1010Monitor(root,currentBuffer,index,arcadeChannelMutes.get(part.id),ch=>toggleArcadeChannel(part.id,ch),match=>{
      const tab=instrumentTabs.querySelector('[aria-controls="x1010Instrument'+index+'"]');
      if(!tab)return;
      tab.click();x1010Instruments[index].selectMatching(match);tab.focus();
    },x1010InstrumentMatch,mountX1010PcmList));
    add(noteishHeader.x1010Clock & 0x40000000 ? 'X1-010 '+(index+1) : 'X1-010',root);
  }
  for (const part of mixedPlaybackParts.filter(part=>part.kind==='ymz280b')) {
    const root = document.createElement('section');
    const index=part.chipIndex ?? 0;
    const monitor=mountYmz280bMonitor(root,currentBuffer,index,
      arcadeChannelMutes.get(part.id),ch=>toggleArcadeChannel(part.id,ch),sample=>{
        const tab=instrumentTabs.querySelector('[aria-controls="ymz280bInstrument'+index+'"]');
        if (!tab) return;
        tab.click();
        ymz280bInstruments[index].selectMatching(item=>item.mode===sample.mode &&
          item.start===sample.start && item.end===sample.end &&
          item.bytes?.every((value,i)=>value===sample.bytes[i]));
        tab.focus();
      },mountYmz280bPcmList);
    cursorMonitors.push(monitor);
    add(noteishHeader.ymz280bClock & 0x40000000 ? 'YMZ280B '+((part.chipIndex ?? 0)+1) : 'YMZ280B',root);
  }
  for (const [key,mount] of [['c352',mountC352Monitor],['upd7759',mountUpd7759Monitor],['mikey',mountMikeyMonitor],['k007232',mountK007232Monitor],['ga20',mountGa20Monitor],['multipcm',mountMultipcmMonitor],['k053260',mountK053260Monitor],['k054539',mountK054539Monitor]]) {
    if (kind !== 'mixed' || !has(key) || !mixedPlaybackParts.some(part=>part.kind===key)) continue;
    const count = noteishHeader[key+'Clock'] & 0x40000000 ? 2 : 1;
    for (let i=0;i<count;i++) {
      const root = document.createElement('section');
      if(key==='k054539'){
        const part=mixedPlaybackParts.find(p=>p.kind===key && (p.chipIndex??0)===i);
        cursorMonitors.push(mount(root,currentBuffer,i,mountK054539PcmList,arcadeChannelMutes.get(part?.id)));
      }else cursorMonitors.push(mount(root,currentBuffer,i));
      add((key==='upd7759'?'µPD7759':key==='mikey'?'Mikey':key==='multipcm'?'MultiPCM':key.toUpperCase())+(count === 1 ? '' : ' '+(i+1)),root);
    }
  }
  if (kind === 'mixed' && mixedPlaybackParts.some(part => part.kind === 'ym3438')) {
    townsMonitor = createTownsMonitor(currentBuffer);
    cursorMonitors.push(townsMonitor);
    add('YM3438', townsMonitor.root);
  }
  if (kind === 'mixed' && has('rf5c68')) {
    const wave = mountRf5cWaveMonitor(document.createElement('section'),currentBuffer,'rf5c68');
    cursorMonitors.push(wave);
    add('RF5C68',wave.root);
  }
  if (kind === 'ym2612' && currentHasPcm) {
    const wave = mountRf5cWaveMonitor(document.createElement('section'),currentBuffer,'rf5c164',pcmChannels);
    cursorMonitors.push(wave);
    add('RF5C164',wave.root,pcm);
  }
  if (kind === 'ay8910') {
    const envelope=document.createElement('section');
    cursorMonitors.push(mountAyEnvelope(envelope,currentBuffer));
    add(noteishHeader.ay8910Type === 0x10 ? 'YM2149' : 'AY-3-8910', ayMonitorRoot,envelope);
  }
  if (kind === 'ym2413' || (kind === 'ay8910' && has('ym2413'))) add('YM2413', ym2413MonitorRoot);
  if (isOpl(kind)) add(kind.toUpperCase(), oplMonitorRoot);
  if (['ymf262','ymf278b'].includes(kind) && has(kind) && !(noteishHeader[kind+'Clock'] & 0xc0000000)) {
    const root = document.createElement('section');
    cursorMonitors.push(mountOpl3FmMonitor(root, currentBuffer, kind));
    add(kind.toUpperCase()+' FM', root);
  }
  if (kind === 'ymf278b' && has('ymf278b') && !(noteishHeader.ymf278bClock & 0xc0000000)) {
    const root = document.createElement('section');
    cursorMonitors.push(mountOpl4PcmMonitor(root, currentBuffer, ymf278bPcmChannelMutes, () => ymf278bWaveRomBytes));
    add('YMF278B PCM', root);
  }
  if (has('y8950') && !(noteishHeader.y8950Clock & 0xc0000000)) {
    const root = document.createElement('section');
    cursorMonitors.push(mountY8950AdpcmMonitor(root, currentBuffer));
    add('Y8950 ADPCM', root);
  }
  if (kind === 'pokey') {
    const sections = [...pokeyMonitorRoot.querySelectorAll(':scope > section')];
    const notice = pokeyMonitorRoot.querySelector(':scope > p');
    sections.forEach((section,i) => {
      cursorMonitors.push(pokeyMonitor.mountDacWaves(section,currentBuffer,i));
      add(sections.length === 1 ? 'POKEY' : 'POKEY ' + (i+1), section, notice.cloneNode(true));
    });
  }
  operatorInfoTab.dataset.noMonitor = String(!chipMonitorTabs.childElementCount);
  const selected = [...chipMonitorTabs.children].find(tab => tab.textContent === previous);
  (selected ?? chipMonitorTabs.firstElementChild)?.click();
}

const instrumentTabs = document.getElementById('instrumentChipTabs');
instrumentTabs.addEventListener('keydown', navigateTabList);
function jumpToSampleUse(sample){
  if(player?.isPlaying())pauseButton.click();
  seekSelection=sample;timelineSelectionPending=true;
  songTimeline.cursor(sample,false);updateSeekPosition();requestChannelMonitorRender();
}
const qsoundInstruments=mountQSoundInstruments(document.getElementById('qsoundInstrumentPanel'),jumpToSampleUse);
const okiInstruments=mountOkiInstruments(document.getElementById('okiInstrumentPanel'),jumpToSampleUse);
const c140Instruments=[0,1].map(i=>mountNamcoPcmInstruments(document.getElementById('c140Instrument'+i),jumpToSampleUse,i));
const c352Instruments=[0,1].map(i=>mountNamcoPcmInstruments(document.getElementById('c352Instrument'+i),jumpToSampleUse,i,scanC352Instruments));
const x1010Instruments=[0,1].map(i=>mountX1010Instruments(document.getElementById('x1010Instrument'+i),jumpToSampleUse,i));
const ymz280bInstruments=[0,1].map(i=>mountYmz280bInstruments(document.getElementById('ymz280bInstrument'+i),jumpToSampleUse,i));
const k007232Instruments=[0,1].map(i=>mountK007232Instruments(document.getElementById('k007232Instrument'+i),jumpToSampleUse,i));
const ga20Instruments=[0,1].map(i=>mountGa20Instruments(document.getElementById('ga20Instrument'+i),jumpToSampleUse,i));

const multipcmInstruments=[0,1].map(i=>mountMultipcmInstruments(document.getElementById('multipcmInstrument'+i),jumpToSampleUse,i));
const k053260Instruments=[0,1].map(i=>mountK053260Instruments(document.getElementById('k053260Instrument'+i),jumpToSampleUse,i));
const k054539Instruments=[0,1].map(i=>mountK054539Instruments(document.getElementById('k054539Instrument'+i),jumpToSampleUse,i));
const hucInstruments=mountHuc6280Instruments(document.getElementById('hucInstrumentPanel'),jumpToSampleUse);
const gbInstrumentViews = [];
function resetInstrumentTabs() {
  for(const view of [...c140Instruments,...c352Instruments,...x1010Instruments,...ymz280bInstruments,...k007232Instruments,...ga20Instruments,...multipcmInstruments,...k053260Instruments,...k054539Instruments])view.reset();
  hucInstruments.reset();qsoundInstruments.reset();okiInstruments.reset();
  for (const view of gbInstrumentViews) view.reset();
  gbInstrumentViews.length = 0;
  instrumentTabs.replaceChildren();
  document.getElementById('gameboyInstruments').replaceChildren();
  delete tfiInfoTab.dataset.instrumentKind;
}

function configureInstrumentTabs(vgm, buffer, filename) {
  resetInstrumentTabs();
  const header = vgm.header;
  const opns = ['ym2612','ym2203','ym2608','ym2610'];
  const oplKinds = ['ym3526','ym3812','y8950','ymf262','ymf278b'];
  const kinds = [...opns,'ym2151',...oplKinds].filter(kind => {
    const clock = header[kind+'Clock'];
    if (!(clock & 0x3fffffff) || ((clock & 0x40000000) && !['ym2612','ym2608','ym2610'].includes(kind))) return false;
    if (oplKinds.includes(kind)) return !(clock & 0x80000000) &&
      [...opns,'ym2151','ym2413',...oplKinds].every(k => k === kind || !header[k+'Clock']);
    return true;
  });
  const entries = kinds.map(kind => ({
    kind, label:kind === 'ym2151' && (header.ym2151Clock & 0x80000000) ? 'YM2164' :
      kind === 'ym2610' && (header.ym2610Clock & 0x80000000) ? 'YM2610B' : kind.toUpperCase(),
    panel:kind === 'ym2151' ? 'opmInfoPanel' : oplKinds.includes(kind) ? 'sbiInfoPanel' : 'tfiInfoPanel'
  }));
  if((header.c140Clock & 0x3fffffff) && [0,1,2].includes(header.c140Banking)){
    const count=header.c140Clock & 0x40000000 ? 2 : 1;
    const name=header.c140Banking===2 ? 'C219' : 'C140';
    for(let i=0;i<count;i++)entries.push({kind:'c140-'+i,label:count===1?name:name+' '+(i+1),panel:'c140Instrument'+i});
  }
  if(header.c352Clock & 0x3fffffff){
    const count=header.c352Clock & 0x40000000 ? 2 : 1;
    for(let i=0;i<count;i++)entries.push({kind:'c352-'+i,label:count===1?'C352':'C352 '+(i+1),panel:'c352Instrument'+i});
  }
  if(header.x1010Clock & 0x3fffffff){
    const count=header.x1010Clock & 0x40000000 ? 2 : 1;
    for(let i=0;i<count;i++)entries.push({kind:'x1010-'+i,label:count===1?'X1-010':'X1-010 '+(i+1),panel:'x1010Instrument'+i});
  }
  if(header.ymz280bClock & 0x3fffffff){
    const count=header.ymz280bClock & 0x40000000 ? 2 : 1;
    for(let i=0;i<count;i++)entries.push({kind:'ymz280b-'+i,label:count===1?'YMZ280B':'YMZ280B '+(i+1),panel:'ymz280bInstrument'+i});
  }
  if(mixedPlaybackParts.some(p=>p.kind==='k007232')){
    const count=header.k007232Clock & 0x40000000 ? 2 : 1;
    for(let i=0;i<count;i++)entries.push({kind:'k007232-'+i,label:count===1?'K007232':'K007232 '+(i+1),panel:'k007232Instrument'+i});
  }
  if(mixedPlaybackParts.some(p=>p.kind==='ga20')){
    const count=header.ga20Clock & 0x40000000 ? 2 : 1;
    for(let i=0;i<count;i++)entries.push({kind:'ga20-'+i,label:count===1?'GA20':'GA20 '+(i+1),panel:'ga20Instrument'+i});
  }
  if(header.multipcmClock & 0x3fffffff){
    const count=header.multipcmClock & 0x40000000 ? 2 : 1;
    for(let i=0;i<count;i++)entries.push({kind:'multipcm-'+i,label:count===1?'MultiPCM':'MultiPCM '+(i+1),panel:'multipcmInstrument'+i});
  }
  if(header.k053260Clock & 0x3fffffff){
    const count=header.k053260Clock & 0x40000000 ? 2 : 1;
    for(let i=0;i<count;i++)entries.push({kind:'k053260-'+i,label:count===1?'K053260':'K053260 '+(i+1),panel:'k053260Instrument'+i});
  }
  if(header.k054539Clock & 0x3fffffff){
    const count=header.k054539Clock & 0x40000000 ? 2 : 1;
    for(let i=0;i<count;i++)entries.push({kind:'k054539-'+i,label:count===1?'K054539':'K054539 '+(i+1),panel:'k054539Instrument'+i});
  }
  if((header.okim6295Clock & 0x3fffffff) && !(header.okim6295Clock & 0x40000000))
    entries.push({kind:'okim6295',label:'MSM6295',panel:'okiInstrumentPanel'});
  if(currentChipKind==='huc6280' && header.huc6280Clock && !(header.huc6280Clock & 0xc0000000))
    entries.push({kind:'huc6280',label:'HuC6280',panel:'hucInstrumentPanel'});
  if(currentChipKind==='qsound' && header.qsoundClock)
    entries.push({kind:'qsound',label:'QSound',panel:'qsoundInstrumentPanel'});
  for (const entry of [...entries]) {
    if (opns.includes(entry.kind) && (header[entry.kind+'Clock'] & 0x40000000)) {
      entries.splice(entries.indexOf(entry)+1,0,{...entry,label:entry.label+' 2',instance:entry.kind+'-2'});
      entry.label += ' 1';
    }
  }
  if ((header.gameBoyDmgClock & 0x3fffffff) && vgm.analyzeCommandUsage().has('0xb3')) {
    const count = header.gameBoyDmgClock & 0x40000000 ? 2 : 1;
    for (let i=0;i<count;i++) {
      const panel = document.createElement('section');
      panel.id = 'gbInstrument' + i;
      panel.setAttribute('role','tabpanel');
      document.getElementById('gameboyInstruments').append(panel);
      const view = mountSampleExplorer(panel, () => buffer, () => ({chipIndex:i}));
      view.setChip('gameboy');
      gbInstrumentViews.push(view);
      entries.push({kind:'gameboy',label:count===1?'Game Boy DMG':'Game Boy DMG '+(i+1),panel:panel.id});
    }
  }
  if (kinds.some(k=>opns.includes(k))) tfiInfo.loadVgm(buffer,filename);
  if (kinds.includes('ym2151')) opmInfo.loadVgm(buffer);
  if (kinds.some(k=>oplKinds.includes(k))) sbiInfo.loadVgm(buffer);
  function select(entry) {
    tfiInfoTab.dataset.instrumentKind = entry.kind;
    for (const button of instrumentTabs.children) {
      const selected = button.textContent === entry.label;
      button.ariaSelected = String(selected);
      button.tabIndex = selected ? 0 : -1;
      if (selected) document.getElementById(entry.panel).setAttribute('aria-labelledby',button.id);
    }
    for (const panel of document.getElementById('gameboyInstruments').children) panel.hidden = panel.id !== entry.panel;
    if (opns.includes(entry.kind)) tfiInfo.selectChip(entry.instance ?? entry.kind);
  }
  for (const entry of entries) {
    const tab = document.createElement('button');
    tab.id = 'instrumentChip' + instrumentTabs.childElementCount;
    tab.type = 'button';
    tab.className = 'tab-button';
    tab.setAttribute('role','tab');
    tab.setAttribute('aria-controls',entry.panel);
    tab.textContent = entry.label;
    tab.onclick = () => {select(entry);setOutputTab('tfi-info');};
    instrumentTabs.append(tab);
  }
  instrumentTabs.hidden = !entries.length;
  if (entries.length) select(entries[0]);
  else tfiInfoTab.dataset.instrumentKind = '';
}

const opmInfo = mountOpmInfo({root:document.getElementById('opmInfoPanel'),onStatus:setStatus});
const sbiInfo = mountSbiInfo({root:document.getElementById('sbiInfoPanel'),onStatus:setStatus});
const tfiInfo = mountTfiInfo({ root: document.getElementById('tfiInfoPanel'), onStatus: setStatus,
});
tfiInfoTab.addEventListener('click', () => setOutputTab('tfi-info'));
window.addEventListener('pagehide', event => { if (!event.persisted) {fm2612Voice.dispose();townsVoice.dispose();opmMonitor.dispose();clearSong();spcNoteish.clear();void tfiInfo.dispose(); void opmInfo.dispose(); void sbiInfo.dispose(); void spcView.dispose(); } });

function isLibraryOrSettingTab() {
  return document.getElementById('playlistTab').ariaSelected === 'true' || document.getElementById('settingTab').ariaSelected === 'true';
}

function selectedOutputTab() {
  for (const [tab, name] of [
    [document.getElementById('settingTab'), 'setting'], [document.getElementById('playlistTab'), 'playlist'], [operatorInfoTab, 'operator-info'], [parsedOutputTab, 'parsed-output'],
    [noteishTab, 'noteish'], [tfiInfoTab, 'tfi-info'],
    [sampleTab, 'samples'], [sheetMusicTab, 'sheet-music'], [document.getElementById('exportTab'), 'export'],
  ]) {
    if (!tab.disabled && tab.getAttribute('aria-selected') === 'true') return name;
  }
  return 'parsed-output';
}

function setOutputTab(tabName) {
  const townsLive = tabName === 'noteish' && currentChipKind === 'mixed' && !!(noteishHeader.ym2612Clock & 0x80000000);
  const sbi = ['ym3526','ym3812','y8950','ymf262','ymf278b'].includes(currentChipKind);
  const exportTab = document.getElementById('exportTab');
  if (tabName === 'export') {
    if (exportTab.disabled) tabName = 'parsed-output';
  } else if (tabName !== 'playlist' && tabName !== 'setting') {
    if (spcView.active && !['operator-info', 'parsed-output', 'samples', 'noteish', 'sheet-music'].includes(tabName)) tabName = 'parsed-output';
    if (!currentBuffer && !spcView.active && !(songPlayer?.timelinePlan && ['tfi-info','sheet-music'].includes(tabName)) && !(songPlayer?.watchNotes && tabName === 'noteish') && !(hasConsoleSoundChipView() && tabName === 'operator-info')) tabName = 'parsed-output';
    if (currentChipKind === 'pokey' && !['operator-info', 'parsed-output', 'noteish'].includes(tabName)) tabName = 'operator-info';
    if (!townsLive && !(['t6w28','mixed','ymf262','ymf278b','okim6258','okim6295','qsound','msx','segapcm','huc6280','wonderswan'].includes(currentChipKind) && tabName === 'operator-info' && operatorInfoTab.dataset?.noMonitor === 'false') && !(tabName === 'tfi-info' && currentBuffer && (tfiInfoTab.dataset?.instrumentKind || currentChipKind === 'gameboy')) && !(sbi && tabName === 'tfi-info' && currentBuffer && !(noteishHeader[currentChipKind+'Clock'] & 0xc0000000)) && !((["ymf278b","wonderswan"].includes(currentChipKind) || (["segapcm", "ym2151", "okim6258"].includes(currentChipKind) && (noteishHeader.segaPcmClock || noteishHeader.okim6258Clock))) && tabName === "samples") && !(tabName === "sheet-music" && currentBuffer && (midiExportAvailable || (currentChipKind === 'ymf262' && !(noteishHeader.ymf262Clock & 0xc0000000)))) && ((["qsound", "mixed", "okim6295", "okim6258", "segapcm"].includes(currentChipKind) && tabName !== "parsed-output") || (["msx","wonderswan","huc6280","gameboy","nes","ymf278b","ymf262"].includes(currentChipKind) && !(['gameboy','nes'].includes(currentChipKind) && tabName === 'operator-info') && !["parsed-output", "noteish"].includes(tabName)) || (currentChipKind === "ay8910" && !["operator-info", "parsed-output", "noteish"].includes(tabName)) || ((currentChipKind === "ym2413" || isOpl(currentChipKind)) && !["operator-info", "parsed-output", "noteish"].includes(tabName)) || (currentChipKind === "ym2151" && !["operator-info", "parsed-output", "noteish", "tfi-info"].includes(tabName)))) {
      setStatus('Analysis and instrument editing: Support coming soon.');
      tabName = "parsed-output";
    }
  }
  if (tabName === 'parsed-output' && parsedOutputTab.disabled) tabName = 'playlist';
  const settingTab = document.getElementById('settingTab');
  document.getElementById('settingPanel').hidden = tabName !== 'setting';
  settingTab.ariaSelected = String(tabName === 'setting');
  settingTab.tabIndex = tabName === 'setting' ? 0 : -1;
  const playlistTab = document.getElementById('playlistTab');
  document.getElementById('playlistPanel').hidden = tabName !== 'playlist';
  playlistTab.ariaSelected = String(tabName === 'playlist');
  playlistTab.tabIndex = tabName === 'playlist' ? 0 : -1;
  document.getElementById('exportPanel').hidden = tabName !== 'export';
  exportTab.ariaSelected = String(tabName === 'export');
  exportTab.tabIndex = tabName === 'export' ? 0 : -1;
  sheetMusicPanel.hidden = tabName !== 'sheet-music';
  musicSheet?.setVisible(tabName === 'sheet-music');
  sheetMusicTab.setAttribute('aria-selected', String(tabName === 'sheet-music'));
  sheetMusicTab.tabIndex = tabName === 'sheet-music' ? 0 : -1;
  const vsuInstrument = tabName === 'tfi-info' && Boolean(songPlayer?.timelinePlan);
  vsuInstruments.show(vsuInstrument ? songPlayer : null);
  const instrument = tabName === 'tfi-info' && !vsuInstrument;
  const kind = tfiInfoTab.dataset?.instrumentKind ?? currentChipKind;
  const gb = kind === 'gameboy';
  const oplInstrument = ['ym3526','ym3812','y8950','ymf262','ymf278b'].includes(kind);
  if(currentChipKind==='huc6280')hucInstruments.show(instrument && kind==='huc6280',currentBuffer);
  if(currentChipKind==='qsound')qsoundInstruments.show(instrument && kind==='qsound',currentBuffer);
  if(noteishHeader.okim6295Clock && tfiInfoTab.dataset?.instrumentKind)
    okiInstruments.show(instrument && kind==='okim6295',currentBuffer);
  if(noteishHeader.c140Clock)
    c140Instruments.forEach((view,i)=>view.show(instrument && kind==='c140-'+i,currentBuffer));
  if(noteishHeader.c352Clock)
    c352Instruments.forEach((view,i)=>view.show(instrument && kind==='c352-'+i,currentBuffer));
  if(noteishHeader.x1010Clock)
    x1010Instruments.forEach((view,i)=>view.show(instrument && kind==='x1010-'+i,currentBuffer));
  if(noteishHeader.ymz280bClock)
    ymz280bInstruments.forEach((view,i)=>view.show(instrument && kind==='ymz280b-'+i,currentBuffer));
  if(noteishHeader.k007232Clock)
    k007232Instruments.forEach((view,i)=>view.show(instrument && kind==='k007232-'+i,currentBuffer));
  if(noteishHeader.ga20Clock)
    ga20Instruments.forEach((view,i)=>view.show(instrument && kind==='ga20-'+i,currentBuffer));
  if(noteishHeader.multipcmClock)
    multipcmInstruments.forEach((view,i)=>view.show(instrument && kind==='multipcm-'+i,currentBuffer));
  if(noteishHeader.k053260Clock)
    k053260Instruments.forEach((view,i)=>view.show(instrument && kind==='k053260-'+i,currentBuffer));
  if(noteishHeader.k054539Clock)
    k054539Instruments.forEach((view,i)=>view.show(instrument && kind==='k054539-'+i,currentBuffer));
  tfiInfo.setVisible(instrument && !kind?.startsWith('x1010-') && !kind?.startsWith('ymz280b-') && kind!=='huc6280' && kind!=='k054539-0' && kind!=='k054539-1' && !kind?.startsWith('k007232-') && !kind?.startsWith('ga20-') && !kind?.startsWith('multipcm-') && kind!=='k053260-0' && kind!=='k053260-1' && kind!=='c352-0' && kind!=='c352-1' && kind!=='c140-0' && kind!=='c140-1' && kind!=='okim6295' && kind!=='qsound' && !gb && kind !== 'ym2151' && !oplInstrument);
  opmInfo.setVisible(instrument && kind === 'ym2151');
  sbiInfo.setVisible(instrument && oplInstrument);
  document.getElementById('instrumentPanel').hidden = !instrument;
  document.getElementById('gameboyInstruments').hidden = !instrument || !gb;
  tfiInfoTab.setAttribute('aria-controls',vsuInstrument ? 'vsuInstrumentPanel' : 'instrumentPanel');
  tfiInfoTab.setAttribute("aria-selected", String(tabName === "tfi-info"));
  tfiInfoTab.tabIndex = tabName === "tfi-info" ? 0 : -1;
  samplePanel.hidden = tabName !== 'samples' || spcView.active;
  spcPanel.hidden = tabName !== 'samples' || !spcView.active;
  spcView.setVisible(tabName === 'samples' && spcView.active);
  sampleTab.setAttribute('aria-selected', String(tabName === 'samples'));
  sampleTab.tabIndex = tabName === 'samples' ? 0 : -1;
  if (tabName !== 'samples') sampleExplorer.stop();
  const isOperatorInfo = tabName === "operator-info";

  operatorInfoTab.setAttribute(
    "aria-selected",
    String(isOperatorInfo)
  );
  operatorInfoTab.tabIndex = isOperatorInfo ? 0 : -1;
  parsedOutputTab.setAttribute(
    "aria-selected",
    String(tabName === "parsed-output")
  );
  parsedOutputTab.tabIndex = tabName === "parsed-output" ? 0 : -1;
  noteishTab.setAttribute(
    "aria-selected",
    String(tabName === "noteish")
  );
  noteishTab.tabIndex = tabName === "noteish" ? 0 : -1;
  scspSlotPanel.hidden = !(isOperatorInfo && songPlayer?.chip === 'SCSP');
  if (songPlayer?.chip === 'SCSP') syncScspWaveforms();
  if (!scspSlotPanel.hidden) {
    const state = songPlayer.read();
    scspSlotView.update(state.slotRegisters,state.keyOnMask,state.slotWaves);
  }
  gbaVoicePanel.hidden = !(isOperatorInfo && songPlayer?.chip === 'GBA');
  refreshGbaVoices();
  dsVoicePanel.hidden = !(isOperatorInfo && songPlayer?.chip === 'NDS');
  refreshDsVoices();
  sidVoicePanel.hidden = !(isOperatorInfo && songPlayer?.chip === 'SID');
  refreshSidVoice();
  spuVoicePanel.hidden = !(isOperatorInfo && songPlayer?.chip === 'SPU');
  if (spuVoicePanel.hidden) spuVoiceView.stopAudition();
  if (songPlayer?.chip === 'SPU') syncSpuWaveforms();
  if (!spuVoicePanel.hidden) {
    const state = songPlayer.read().liveState;
    spuVoiceView.update(state);
  }
  vsuVoicePanel.hidden = !(isOperatorInfo && songPlayer?.watchVoice);
  vsuVoiceView.show(songPlayer?.watchVoice ? songPlayer : null);
  operatorInfoPanel.hidden = !isOperatorInfo || spcView.active || !vsuVoicePanel.hidden || !scspSlotPanel.hidden || !spuVoicePanel.hidden || !sidVoicePanel.hidden || !dsVoicePanel.hidden || !gbaVoicePanel.hidden;
  const spcVoiceVisible = isOperatorInfo && spcView.active;
  document.getElementById('spcVoicePanel').hidden = !spcVoiceVisible;
  operatorInfoTab.setAttribute('aria-controls', spcView.active ? 'spcVoicePanel' : songPlayer?.watchVoice ? 'vsuVoicePanel' : songPlayer?.chip === 'SCSP' ? 'scspSlotPanel' : songPlayer?.chip === 'SPU' ? 'spuVoicePanel' : songPlayer?.chip === 'NDS' ? 'dsVoicePanel' : songPlayer?.chip === 'GBA' ? 'gbaVoicePanel' : songPlayer?.chip === 'SID' ? 'sidVoicePanel' : 'operatorInfoPanel');
  spcView.setVoiceVisible(spcVoiceVisible);
  if (isOperatorInfo) requestChannelMonitorRender();
  parsedOutputPanel.hidden = tabName !== "parsed-output";
  const vsuLive = tabName === 'noteish' && Boolean(songPlayer?.watchNotes);
  vsuNotes.show(vsuLive ? songPlayer : null);
  document.getElementById('townsNotesPanel').hidden = !townsLive;
  if (townsLive) ensureChannelMonitorRenderTimer();
  noteishTab.setAttribute('aria-controls', townsLive ? 'townsNotesPanel' : vsuLive ? 'vsuNotesPanel' : 'noteishPanel');
  noteishPanel.hidden = tabName !== "noteish" || vsuLive || townsLive;
  document.getElementById('noteishViewTabs').hidden = ['pokey','t6w28'].includes(currentChipKind);
  if (!noteishPanel.hidden && ['pokey','t6w28'].includes(currentChipKind)) {
    if (noteishViewMode !== 'song') setNoteishView('song');
    ensureChannelMonitorRenderTimer();
  }
  if(spcView.active){
    const host=document.getElementById(tabName==='sheet-music'?'spcSheetControls':'spcNoteishHome');
    host.append(document.getElementById('spcNoteishControls'));
  }
  document.getElementById('spcSheetControls').hidden=!spcView.active;
  spcNoteish.setVisible(['noteish','sheet-music'].includes(tabName)&&spcView.active);
  songTimeline.active(!noteishPanel.hidden && noteishViewMode === "song");
  if (!noteishPanel.hidden) {
    requestNoteishRender();
    renderNoteishGrid();
  }
}

sheetMusicTab.addEventListener('click', () => setOutputTab('sheet-music'));
document.getElementById('settingTab').addEventListener('click', () => setOutputTab('setting'));
document.getElementById('playlistTab').addEventListener('click', () => setOutputTab('playlist'));
document.getElementById('exportTab').addEventListener('click', () => setOutputTab('export'));
function navigateTabList(event) {
  const tabs = [...event.currentTarget.querySelectorAll('button:enabled')];
  const index = tabs.indexOf(event.target);
  if (index < 0) return;
  const next = {ArrowRight: (index + 1) % tabs.length, ArrowLeft: (index + tabs.length - 1) % tabs.length,
    Home: 0, End: tabs.length - 1}[event.key];
  if (next === undefined) return;
  event.preventDefault();
  tabs[next].focus();
  tabs[next].click();
}
document.getElementById('outputTabs').addEventListener('keydown', navigateTabList);
chipMonitorTabs.addEventListener('keydown', navigateTabList);

operatorInfoTab.addEventListener("click", () => {
  setOutputTab("operator-info");
});

parsedOutputTab.addEventListener("click", () => {
  setOutputTab("parsed-output");
});

noteishTab.addEventListener("click", () => {
  setOutputTab("noteish");
});

function setNoteishView(mode) {
  if (!['live', 'pitch', 'song', 'fretboard', 'fretboard-all', 'keyboard'].includes(mode)) return;
  noteishViewMode = mode;
  const paneIds = { live: 'noteLivePane', pitch: 'notePitchPane', song: 'noteSongPane', fretboard: 'noteFretPane', 'fretboard-all': 'noteAllFretPane', keyboard: 'noteKeyboardPane' };
  for (const button of document.querySelectorAll('[data-noteish-view]')) {
    const selected = button.dataset.noteishView === mode;
    button.setAttribute('aria-selected', String(selected));
    button.tabIndex = selected ? 0 : -1;
  }
  for (const [key,id] of Object.entries(paneIds)) document.getElementById(id).hidden = key !== mode;
  const fretboard = mode === 'fretboard' || mode === 'fretboard-all';
  noteishMode.value = mode === 'live' || mode === 'pitch' || fretboard ? 'normal' : 'detail';
  noteishInstrument.value = fretboard ? 'fretboard' : 'keyboard';
  document.getElementById('noteTimelineMode').value = mode === 'song' ? 'score' : 'live';
  noteishPanel.classList.toggle('is-detailed', mode === 'song' || mode === 'keyboard');
  noteishPanel.classList.toggle('is-fretboard', fretboard);
  noteishPanel.classList.toggle('is-keyboard', mode === 'keyboard');
  const fretOptions = document.getElementById('fretboardOptions');
  fretOptions.hidden = !fretboard;
  if (fretboard) document.getElementById(paneIds[mode]).prepend(fretOptions);
  noteishGrid.hidden = mode === 'live' || mode === 'song' || mode === 'fretboard-all';
  if (!noteishGrid.hidden) document.getElementById(paneIds[mode]).append(noteishGrid);
  songTimeline.mode('detail');
  songTimeline.active(!noteishPanel.hidden && mode === 'song');
  lastNoteishSignature = null;
  requestNoteishRender();
  renderNoteishGrid();
}
const viewTabs = Array.from(document.querySelectorAll('[data-noteish-view]'));
for (const button of viewTabs) {
  button.addEventListener('click', () => setNoteishView(button.dataset.noteishView));
  button.addEventListener('keydown', event => {
    const index = viewTabs.indexOf(button);
    const next = event.key === 'ArrowRight' ? (index + 1) % viewTabs.length
      : event.key === 'ArrowLeft' ? (index + viewTabs.length - 1) % viewTabs.length
      : event.key === 'Home' ? 0 : event.key === 'End' ? viewTabs.length - 1 : -1;
    if (next < 0) return;
    event.preventDefault();
    setNoteishView(viewTabs[next].dataset.noteishView);
    viewTabs[next].focus();
  });
}
function updateNoteishInstrument() {
  requestNoteishRender();
  renderNoteishGrid();
}
fretboardStrings.addEventListener("change", updateNoteishInstrument);

noteishGrid.addEventListener("pointerdown", (event) => {
  const target = event.target instanceof Element
    ? event.target.closest("[data-show-notes]")
    : null;
  if (!target) {
    return;
  }
  event.preventDefault();
  const channelIndex = Number(target.getAttribute("data-show-notes"));
  if (!Number.isInteger(channelIndex)) {
    return;
  }
  showChannelCompactNotes(channelIndex);
});

notesDialogCloseButton.addEventListener("click", () => {
  notesDialog.close();
});

exportAllTfiButton.disabled = extractedTfiPatches.length === 0;
exportAllVgiButton.disabled = extractedTfiPatches.length === 0;
ensureChannelMonitorRenderTimer();
ensureNoteishRenderTimer();
renderChannelMonitor();
renderNoteishGrid();

const exportTempo = createExportTempoSettings(source=>source?.chipKind==='snes'?source:analyzeScoreSource(source));
const analyzeLilyPondSource = buffer => exportTempo.getAnalysis(buffer);
const commandEditor = mountCommandEditor(document.getElementById('commandEditor'), {
  setStatus,
  async onApply(bytes, name) {
    await handleFile({name, arrayBuffer:async()=>bytes.buffer}, true);
    if (!currentBuffer) throw new Error('Edited VGM could not be loaded');
    setOutputTab('parsed-output');
  },
});

mountScoreGroups({getTrack:()=>({buffer:scoreExportBuffer()}), getAnalysis:buffer=>{
  if(spcView.active){if(!spcScore)throw new Error('Analyze this SPC in Note-ish or Sheet Music first.');return spcScore;}
  return currentChipKind === 'wonderswan' ? extractWonderSwanNotes(buffer) : currentChipKind === 'huc6280' ? extractHuc6280Notes(buffer) : exportTempo.getAnalysis(buffer);
},
  onChange:()=>{if(currentBuffer)songTimeline.load(currentBuffer);setStatus('Groups updated. Regenerate the sheet to apply changes.');},setStatus});
musicSheet = mountMusicSheet({getTrack: () => {
  const plan = songPlayer?.timelinePlan;
  if (plan) return {buffer:plan, available:true, fileName:lastLoadedFileName,
    prepareSheet:signal => prepareVsuSheet(plan, signal)};
  return {buffer:scoreExportBuffer(), source:scoreExportSource(), available:scoreExportAvailable(), fileName:lastLoadedFileName};
}, tempoSettings:exportTempo, setStatus});

function downloadMml(format) {
  if (!currentBuffer || !mmlBpmInput.reportValidity()) return;
  const mgsdrv = currentChipKind === 'ay8910' || currentChipKind === 'ym2413';
  const opm = currentChipKind === 'ym2151' || Boolean(noteishHeader.ym2151Clock & 0x3fffffff);
  if (opm ? !['mxdrv','mdx'].includes(format) : mgsdrv ? format !== 'mgsdrv' : !['mucom88','opnavoid'].includes(format)) return;
  try {
    const options = { bpm: Number(mmlBpmInput.value), fileName: lastLoadedFileName };
    if (format === 'mdx') {
      const result = exportMdx(currentBuffer, options);
      const url = URL.createObjectURL(new Blob([result.bytes], {type: result.mimeType}));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `${lastLoadedFileName.replace(/\.[^.]+$/, '') || 'analysis'}.mdx`;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus(`Exported MDX (${result.voiceCount} voices). ${result.warnings.join(' ')}`);
      return;
    }
    const text = format === "mxdrv" ? exportMxdrvMml(currentBuffer, options) : format === "mucom88" ? exportMucomMml(currentBuffer, options) : format === "mgsdrv" ? exportMgsdrvMml(currentBuffer, options) : exportOpnavoidMml(currentBuffer, options);
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${lastLoadedFileName.replace(/\.[^.]+$/, "") || "analysis"}.mml`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatus(`Exported ${format === "mxdrv" ? "MXDRV" : format === "mucom88" ? "MUCOM88" : format === "mgsdrv" ? "MGSDRV" : "OPNAVOID"} FM MML on a sixteenth-note grid.`);
  } catch (error) {
    setStatus(`${format === 'mdx' ? 'MDX' : 'MML'} export failed: ${error.message}`);
  }
}

exportMmlButton.addEventListener("click", () => {
  if (!currentBuffer) return;
  const mgsdrv = currentChipKind === 'ay8910' || currentChipKind === 'ym2413';
  const opm = currentChipKind === 'ym2151' || Boolean(noteishHeader.ym2151Clock & 0x3fffffff);
  document.getElementById('mdxExportHelp').hidden = !opm;
  for (const button of mmlFormatDialog.querySelectorAll('button[value]')) {
    if (button.value === 'cancel') continue;
    button.hidden = button.disabled = opm ? !['mxdrv','mdx'].includes(button.value)
      : mgsdrv ? button.value !== 'mgsdrv' : ['mxdrv','mdx','mgsdrv'].includes(button.value);
  }
  try {
    exportTempo.prepare(currentBuffer, mmlBpmInput, document.getElementById('mmlBpmHelp'), '34–999 BPM; used for sixteenth-note quantization.');
    mmlFormatDialog.showModal();
  } catch (error) { setStatus(`Tempo analysis failed: ${error.message}`); }
});
mmlFormatDialog.querySelector("form").addEventListener("submit", (event) => {
  const format = event.submitter?.value;
  if (["mucom88", "opnavoid", "mxdrv", "mdx", "mgsdrv"].includes(format)) downloadMml(format);
});

exportMidiButton.addEventListener("click", () => {
  if (songPlayer?.timelinePlan) {
    if (vsuMidiJob) return;
    if (midiPreparedSource !== notationSource()) midiBpmInput.value = '120';
    midiPreparedSource = notationSource();
    document.getElementById('midiBpmHelp').textContent = 'VSU CH1–5 with pitch bends. BPM sets the beat grid. CH6 noise is omitted.';
    midiExportDialog.showModal();
    return;
  }
  if (!scoreExportAvailable()) return;
  try {
    midiPreparedSource=scoreExportSource();
    exportTempo.prepare(midiPreparedSource, midiBpmInput, document.getElementById('midiBpmHelp'), 'Original note timing is preserved; BPM sets the beat grid.');
    midiExportDialog.showModal();
  } catch (error) { setStatus(`Tempo analysis failed: ${error.message}`); }
});

const vsuSheetCache = new WeakMap();
async function prepareVsuSheet(plan, signal) {
  if (vsuSheetCache.has(plan)) return vsuSheetCache.get(plan);
  const analysis = await analyzeVsuInWorker(plan, {sheet:true}, signal);
  if (!signal.aborted) vsuSheetCache.set(plan, analysis);
  return analysis;
}

function analyzeVsuInWorker(plan, request, signal) {
  const worker = new Worker(new URL('./vsu_song_worker.js', import.meta.url), {type:'module'});
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, {once:true});
    worker.onerror = event => reject(new Error(event.message || 'VSU analysis worker failed.'));
    worker.onmessage = ({data}) => {
      if (data.error) reject(new Error(data.error));
      else if (data.result) resolve(data.result);
      else if (request.midi) setLoadProgress('vsu-midi', 'Preparing VSU MIDI… ' + Math.floor(data.progress * 100) + '%');
    };
    worker.postMessage({plan, ...request});
  }).finally(() => worker.terminate());
}

midiExportDialog.querySelector("form").addEventListener("submit", async (event) => {
  if (event.submitter?.value !== "export") return;
  const vsu = songPlayer?.timelinePlan;
  if ((!vsu && !scoreExportAvailable()) || vsuMidiJob || !midiBpmInput.reportValidity()) {event.preventDefault();return;}
  let job;
  try {
    if(!midiPreparedSource||midiPreparedSource!==notationSource())throw new Error('Reopen MIDI export for the current analysis');
    const options={bpm:Number(midiBpmInput.value),fileName:lastLoadedFileName};
    if (vsu) {
      vsuMidiJob = job = new AbortController();
      exportMidiButton.disabled = true;
      setLoadProgress('vsu-midi', 'Preparing VSU MIDI…');
    }
    const result = vsu ? await analyzeVsuInWorker(vsu, {midi:options}, job.signal) :
      spcView.active ? exportNoteAnalysisMidi(midiPreparedSource,options) : exportAnalysisMidi(currentBuffer,options);
    if (job?.signal.aborted) return;
    const url = URL.createObjectURL(new Blob([result.bytes], { type: "audio/midi" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${lastLoadedFileName.replace(/\.[^.]+$/, "") || "analysis"}.mid`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatus(`Exported MIDI: ${result.noteCount} notes, ${result.bendCount} pitch bends, ${result.skippedNotes} omitted intervals. ${result.chipName} base-pitch notes; no grid quantization. ${spcView.active?'Analyzed SPC interval only; original BRR timbres and audible release are not reproduced.':'Noise, PCM and original timbres are omitted.'} Details are in MIDI text events.`);
  } catch (error) {
    if (!job?.signal.aborted) setStatus(`MIDI export failed: ${error.message}`);
  } finally {
    if (job && vsuMidiJob === job) {
      vsuMidiJob = null;
      setLoadProgress('vsu-midi');
      updatePlaybackButtons();
    }
  }
});

let wavSong, wavFilename;
wavExportDialog.addEventListener('cancel',event => {if (wavExportBusy) event.preventDefault();});
wavExportDialog.addEventListener('close',() => {if (!wavExportDialog.open) wavSong = null;});
async function renderCurrentVgmWav(maxSeconds,onProgress) {
  playlistRevision += 1;
  timelineSeekController?.abort();
  resetTimelineToStart();
  stopActiveStream();
  if (!isPlaybackReady()) {
    await beginPreparePlayback(new Ym2612VGM(currentBuffer));
    if (!isPlaybackReady()) {
      throw new Error("Playback could not be prepared for this track.");
    }
  }
  if (player.loadedSource !== currentBuffer) await ensurePlaybackReady(new Ym2612VGM(currentBuffer));
  player.stop();
  player.setLoopEnabled(loopCheckbox.checked);
  player.play();
  const hesDuration = ['HES','NSF','NSFe','GBS'].includes(lastParseInfo?.sourceHeader?.format) ? lastParseInfo.sourceHeader.captureSeconds : null;
  if (hesDuration && !loopCheckbox.checked) maxSeconds = Math.min(maxSeconds, hesDuration);
  const result = await renderVgmToWav(player,{sourceHeader:lastParseInfo?.sourceHeader,outputGain:Math.max(1,masterVolume/3.8),maxSeconds,onProgress});
  player.stop();
  return {...result,sampleRate:player.sampleRate()};
}

exportWavButton.addEventListener("click", () => {
  wavSong = spcView.active ? spcView : songPlayer?.exportWav ? songPlayer : null;
  if (!currentBuffer && !wavSong) return;
  wavFilename = lastLoadedFileName;
  const help = document.getElementById('wavMaxSecondsHelp');
  help.hidden = Boolean(wavSong);
  document.getElementById('consoleWavHelp').hidden = !wavSong;
  wavExportStatus.textContent = "";
  const untimed = Boolean(lastParseInfo?.sourceHeader?.untimed && !wavSong);
  document.getElementById('hesUntimedWavHelp').hidden = !untimed;
  if (untimed) {
    wavMaxSecondsInput.max = '600';
    wavMaxSecondsInput.value = '120';
    help.hidden = true;
  } else if (wavSong) {
    wavMaxSecondsInput.max = '600';
    const seconds = wavSong.wavDuration;
    wavMaxSecondsInput.value = String(seconds == null ? 120 : Math.min(600,Math.max(1,Math.ceil(seconds))));
  } else try {
    const totalSamples = new Ym2612VGM(currentBuffer).header.totalSamples;
    if (totalSamples > 0) {
      // VGM sample counts are always in 44100Hz-reference units regardless of
      // the engine's actual output rate. Add slack for release tails / a
      // margin beyond one loop pass rather than guessing a fixed number.
      const hes = ['HES','NSF','NSFe','GBS'].includes(lastParseInfo?.sourceHeader?.format);
      const seconds = hes ? Math.min(600, Math.ceil(totalSamples / 44100)) : Math.ceil(totalSamples / 44100) + 30;
      wavMaxSecondsInput.max = String(Math.max(600, seconds));
      wavMaxSecondsInput.value = String(seconds);
    }
  } catch { /* keep the field's previous value */ }
  wavExportDialog.showModal();
});

wavExportDialog.querySelector("form").addEventListener("submit", async (event) => {
  if (event.submitter?.value !== "export") return;
  event.preventDefault();
  if (wavExportBusy || (!currentBuffer && !wavSong) || !wavMaxSecondsInput.reportValidity()) return;
  const maxSeconds = Number(wavMaxSecondsInput.value);
  wavExportBusy = true;
  const dialogButtons = wavExportDialog.querySelectorAll("button");
  dialogButtons.forEach(b => b.disabled = true);
  wavMaxSecondsInput.disabled = true;
  wavExportStatus.textContent = "Preparing...";
  updatePlaybackButtons(player ? player.stats() : {});
  try {
    const onProgress = fraction => {
      const message = `Rendering... ${Math.round(fraction*100)}%`;
      if (wavExportStatus.textContent !== message) wavExportStatus.textContent = message;
    };
    const result = wavSong ? await wavSong.exportWav({maxSeconds,onProgress}) : await renderCurrentVgmWav(maxSeconds,onProgress);
    if (result.seconds <= 0) throw new Error("Nothing to render for this track.");
    const summary = `Exported ${result.seconds.toFixed(1)}s at ${result.sampleRate} Hz.${result.truncated ? ` Stopped at the ${maxSeconds}s limit.` : ''}`;
    wavExportStatus.textContent = summary;
    const url = URL.createObjectURL(new Blob([result.bytes], { type: "audio/wav" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${wavFilename.replace(/\.[^.]+$/, "") || "analysis"}.wav`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatus(`Exported WAV: ${summary}`);
    wavExportDialog.close();
  } catch (error) {
    if (!wavSong) player?.stop();
    wavExportStatus.textContent = `WAV export failed: ${error.message}`;
    setStatus(`WAV export failed: ${error.message}`);
  } finally {
    wavExportBusy = false;
    dialogButtons.forEach(b => b.disabled = false);
    wavMaxSecondsInput.disabled = false;
    updatePlaybackButtons(player ? player.stats() : {});
  }
});

// A native dialog keeps keyboard focus inside the support table and supports Escape.
const analyzerMenu = document.getElementById('analyzerMenu');
function closeAnalyzerMenu() {
  analyzerMenu.open = false;
  analyzerMenu.querySelector('summary').focus();
}
document.addEventListener('click', event => {
  if (analyzerMenu.open && !analyzerMenu.contains(event.target)) analyzerMenu.open = false;
});
analyzerMenu.addEventListener('keydown', event => {
  if (event.key === 'Escape' && analyzerMenu.open) {
    event.preventDefault();
    closeAnalyzerMenu();
  }
});
for (const button of document.querySelectorAll('[data-import-input]')) {
  button.addEventListener('click', () => {
    if (analyzerMenu.contains(button)) closeAnalyzerMenu();
    document.getElementById(button.dataset.importInput).click();
  });
}
document.getElementById('chipSupportButton').addEventListener('click', () => {
  closeAnalyzerMenu();
  document.getElementById('chipSupportDialog').showModal();
});

let lilyPondPrepared = null;
let lilyPondSource = null;
exportLilyPondButton.addEventListener("click", async () => {
  const plan = songPlayer?.timelinePlan;
  if (vsuLilyJob || (!plan && !scoreExportAvailable())) return;
  let job;
  try {
    const source = notationSource();
    if (lilyPondSource !== source) {
      const help = document.getElementById('lilyPondTempoHelp');
      if (plan) {
        vsuLilyJob = job = new AbortController();
        exportLilyPondButton.disabled = true;
        setLoadProgress('vsu-lily', 'Preparing VSU score…');
        const analysis = await prepareVsuSheet(plan, job.signal);
        if (job.signal.aborted || source !== notationSource()) return;
        lilyPondPrepared = analysis;
        lilyPondBpmInput.value = '120';
        help.textContent = 'CH1–5 use the pitch at key-on. BPM sets the 1/16 grid.';
      } else {
        lilyPondPrepared = analyzeLilyPondSource(source);
        exportTempo.prepare(source,lilyPondBpmInput,help);
      }
      lilyPondSource = source;
      const list = document.getElementById('lilyPondChannels');
      list.replaceChildren();
      lilyPondPrepared.channels.forEach((channel, index) => {
        const count = channel.notes.filter(n => n.midi !== null && Number.isFinite(n.midi) && n.end > n.start).length;
        const label = document.createElement('label');
        label.style.display = 'block';
        const input = document.createElement('input');
        input.type = 'checkbox'; input.value = String(index); input.checked = count > 0;
        label.append(input, document.createTextNode(` ${channel.name} (${count} pitch intervals)`));
        list.append(label);
      });
    }
    lilyPondExportDialog.showModal();
  } catch (error) {
    if (!job?.signal.aborted) { lilyPondSource = null; setStatus(`LilyPond analysis failed: ${error.message}`); }
  } finally {
    if (job && vsuLilyJob === job) {
      vsuLilyJob = null;
      setLoadProgress('vsu-lily');
      updatePlaybackButtons();
    }
  }
});
lilyPondExportDialog.querySelector("form").addEventListener("submit", event => {
  if (event.submitter?.value !== "export") return;
  if ((!songPlayer?.timelinePlan && !scoreExportAvailable()) || !lilyPondBpmInput.reportValidity()) {event.preventDefault();return;}
  try {
    if (lilyPondSource !== notationSource() || !lilyPondPrepared) throw new Error('Reopen LilyPond export for the current analysis');
    const channelIndices = Array.from(document.getElementById('lilyPondChannels').querySelectorAll('input:checked'), input => Number(input.value));
    if (!channelIndices.length) { event.preventDefault(); setStatus('Select at least one channel for LilyPond export.'); return; }
    const result = exportLilyPondAnalysis(lilyPondPrepared, { bpm: Number(lilyPondBpmInput.value), fileName: lastLoadedFileName, channelIndices, groups:getScoreGroups(scoreExportBuffer()) });
    const url = URL.createObjectURL(new Blob([result.text], { type: "text/plain;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${lastLoadedFileName.replace(/\.[^.]+$/, "") || "analysis"}.ly`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatus(`Exported LilyPond: ${result.noteCount} notes, ${result.skippedNotes} omitted intervals. 1/16 grid, assumed 4/4. ${spcView.active?'Analyzed SPC interval only; base-pitch reference transcription.':'PCM/noise/modulation omitted;'} see comments in the .ly file.`);
  } catch (error) { setStatus(`LilyPond export failed: ${error.message}`); }
});

// Version both assets together: older cached glue lacks the channel mute export.
async function createAnalyzerSegaPsgModule(options = {}) {
  if (options.wasmBinary) return segaPsgModuleFactory(options);
  const response = await fetch(segaPsgWasmUrl);
  if (!response.ok) throw new Error(`Failed to load Sega PSG WASM: HTTP ${response.status}`);
  return segaPsgModuleFactory({...options, wasmBinary: new Uint8Array(await response.arrayBuffer())});
}

async function getBrowserPlaybackFactory(name) {
  const loaders = {
    pokey: async () => (await import('../generated/pokey_wasm.js')).default,
    wonderswan: async () => (await import('../generated/wonderswan_wasm.js')).default,
    huc6280: async () => (await import('../generated/huc6280_wasm.js')).default,
    okim6258: async () => (await import('../generated/okim6258_wasm.js')).default,
    ay8910: async () => (await import('../generated/ay8910_wasm.js')).default,
    ym2413: async () => (await import('../generated/ym2413_wasm.js')).default,
    y8950: async () => (await import('../generated/y8950_wasm.js')).default,
    k051649: async () => (await import('../generated/k051649_wasm.js')).default,
    ymf278b: async () => (await import('../generated/ymf278b_wasm.js')).default,
    ym3526: async () => (await import('../generated/ym3526_wasm.js')).default,
    ym3812: async () => (await import('../generated/ym3812_wasm.js')).default,
    ymf262: async () => (await import('../generated/ymf262_wasm.js')).default,
    segapcm: async () => (await import('../generated/segapcm_wasm.js')).default,
    gameboy_apu: async () => async (options = {}) => {
      const factory=(await import('../generated/gameboy_apu_wasm.js?v=seek-state-1')).default;
      if (options.wasmBinary) return factory(options);
      const response=await fetch(gameboyApuWasmUrl);
      if (!response.ok) throw new Error(`Failed to load Game Boy WASM: HTTP ${response.status}`);
      return factory({...options,wasmBinary:new Uint8Array(await response.arrayBuffer())});
    },
    ym2151: async () => (await import('../generated/ym2151_wasm.js')).default,
    ym2610b: async () => (await import('../generated/ym2610b_wasm.js')).default,
    ym3438: async () => (await import('../generated/ym3438_wasm.js')).default,
    rf5c164: async () => (await import('../generated/rf5c164_wasm.js')).default,
    ym2612: async () => selectedYm2612Engine === "nuked" ? nukedOpn2ModuleFactory : ym2612ModuleFactory,
    segapsg: async () => createAnalyzerSegaPsgModule,
    ym2203: loadYm2203ModuleFactory,
    ym2608: loadYm2608ModuleFactory,
  };
  return loaders[name]?.();
}

// Warm the SID JavaScript after the main UI is installed. Audio/WASM startup
// still belongs to Play. A failed background fetch can retry on selection.
void loadSidModule().catch(() => {});
