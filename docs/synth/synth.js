import {createSynthProject, parseJsonTone, isPsgTonePath, isPcmTonePath} from './synth_project.js?v=preset-target-1';
import {createSynthSongMix} from './synth_song_mix.js?v=megacd-cdda-1';
import {setupSynthFiles,channelPresetPath} from './synth_files.js?v=slot-2';
import {setupFmCodeTools} from './synth_code_reference.js';
import {setupSynthCodeControls} from './synth_code_controls.js?v=preset-target-1';
import {setupSynthExpandedTabs} from './synth_expanded_tabs.js?v=megacd-cdda-1';
import {setupSynthCdda,resolveCddaInputPath} from './synth_cdda.js?v=working-saved-1';
import {createCddaInputReader} from '../synth-huc6280/cdda_inputs.js';
import {createSynthCodeProject} from './synth_code_project.js?v=working-saved-2';
import {createSynthCodeAudio} from './synth_code_audio.js?v=megacd-cdda-1';
import {createSynthFmEdits} from './synth_fm_edits.js?v=preset-target-1';
import {createSynthCodeOutput} from './synth_code_output.js?v=synth-code-stop-1';
import {createPlaygroundCodeRuntime} from '../js/playground_code_runtime.js?v=ps1-vab-api-1';
import {createSynthPcmVoice,planPcmChannel,PCM_MAX_SAMPLE_RATE,createPcmBuiltinPreset,isPcmPreset,normalizePcmPreset,normalizePcmSampleEdit,serializePcmPreset,pcmPresetFromAudio,PCM_NATIVE_RATE} from './synth_pcm.js?v=slot-2';
import {SynthPcmRecordingManager,PCM_RECORDING_MAX_JSON_BYTES} from './synth_pcm_recording.js?v=pcm-live-draw-1';
import {createSynthPcmRecordingAudio} from './synth_pcm_recording_audio.js?v=pcm-live-draw-1';
import {SynthPcmLooper} from './synth_pcm_looper.js?v=pcm-live-draw-1';
import {renderSynthPcmLoop} from './synth_pcm_loop_render.js?v=pcm-live-draw-1';
import {createSynthPcmLoopAudio} from './synth_pcm_loop_audio.js?v=channel-mixer-1';
import {createSynthPcmAudio} from './synth_pcm_audio.js?v=channel-view-1';
import {setupSynthPcmControls} from './synth_pcm_controls.js?v=loop-handles-1';
import {createSynthPcmSongDisplay} from './synth_song_pcm_voice.js?v=pcm-disjoint-1';
import {createPsgPreset, isPsgPreset, normalizePsgPreset, serializePsgPreset} from './synth_psg_preset.js?v=psg-envelope-1';
import {createChannelOverview} from './synth_channel_overview.js?v=grid-1';
import {setupSynthSongControls} from './synth_song_controls.js?v=pcm-status-2';
import {createSynthPsgSongVoice,describeSynthPsgSongVoice} from './synth_song_psg_voice.js?v=psg-live-1';
import {createSynthLiveHighlighter} from './synth_live_highlight.js';
import {createSynthSongVoice, describeSynthSongVoice} from './synth_song_voice.js?v=vgm-mix-copy-1';
import {createSynthPerformanceTarget} from './synth_performance.js?v=op-gates-1';
import {SynthRecordingManager} from './synth_recording.js?v=op-gates-1';
import {SynthPsgRecordingManager} from './synth_psg_recording.js?v=psg-event-rec-1';
import {SynthLooper,applySynthLooperPatch} from './synth_looper.js?v=op-gates-1';
import {SynthPsgLooper} from './synth_psg_looper.js?v=pcm-looper-1';
import {renderSynthPsgLoop} from './synth_psg_loop_render.js?v=psg-looper-1';
import {createSynthPsgVoice} from './synth_psg.js?v=synth-code-keyboard-1';
import {createSynthPsgAudio} from './synth_psg_audio.js?v=slot-2';
import {setupSynthPsgControls} from './synth_psg_controls.js?v=pcm-frames-1';
import { setupSynthMenu } from './synth_menu.js';
import { createSynthOutputVisualizer } from "./synth_output_visualizer.js";
import { modulationSettings } from "./synth_modulation.js";
import {applyPitchBend} from './synth_pitch_bend.js';
import {
  FM_PRESETS,
  FM_PRESET_ORDER,
  MegaDriveSynth,
} from "../js/megasynth.js";
import { YM2612_CLOCK } from "../js/ym2612.js";
import {
  createTfiFromPreset,
} from "../js/tfi.js";
import {zipSync} from "../playground/vendor/fflate.js";
import { createVgiFromPreset } from "../js/vgi.js";
import {
  buildKeyboard as buildKeyboardView,
  createFretboardLayout,
  createFretboardState,
  findLayoutEntry,
  hasLayoutKey,
  renderFretboardControls,
  setFretPosition,
  setInstrument,
  shiftStringWindowIndex,
  setStringWindowIndex,
  shiftFretPosition,
} from "./synth_keyboard.js?v=synth-octave-1";
import {createOperatorEnvelopeView} from './synth_operator_envelope.js?v=synth-adsr-2';
import {
  buildCommonControls as buildCommonControlsView,
  buildHeader,
  createParamControl,
  buildOperatorControls as buildOperatorControlsView,
  displayOperatorToApiOperator,
} from "./synth_controls.js?v=pcm-frames-1";
import {
  attachOutputEnvelopeTap,
  chooseVoice,
  clearInputState as clearRuntimeInputState,
  createVoices,
  initializeDirectAudio as initializeDirectAudioRuntime,
  stopAllNotes as stopAllRuntimeNotes,
} from "./synth_runtime.js?v=channel-mixer-1";
import {
  createSynthInputController,
} from "./synth_input.js?v=fm-keyboard-tremolo-3";

const status = document.getElementById("status");

const enginePreferenceKey = 'tetorica.fm2612-synth.engine';
const engineUrl = new URL(window.location.href);
let engine = engineUrl.searchParams.get('engine');
if (engine !== 'ymfm' && engine !== 'nuked') {
  try { engine = localStorage.getItem(enginePreferenceKey); } catch {}
}
const useNukedEngine = engine === 'nuked';
const engineSelect = document.getElementById('synthEngine');
const restartEngine = document.getElementById('synthRestartEngine');
const currentEngine = useNukedEngine ? 'nuked' : 'ymfm';
engineSelect.value = currentEngine;
engineSelect.addEventListener('change', () => {
  restartEngine.disabled = engineSelect.value === currentEngine;
});
restartEngine.addEventListener('click', () => {
  const nextEngine = engineSelect.value;
  try { localStorage.setItem(enginePreferenceKey, nextEngine); } catch {}
  const url = new URL(window.location.href);
  url.searchParams.set('engine', nextEngine);
  window.location.replace(url.href);
});
const activeWorkletUrl = useNukedEngine
  ? "./synth_fm_worklet_nuked.js?v=channel-switch-1"
  : "./synth_fm_worklet.js?v=channel-switch-1";
const activeYm2612WasmUrl = useNukedEngine
  ? "../generated/nuked_opn2_wasm.wasm"
  : "../generated/ym2612_wasm.wasm";
// Keep the chip in its native clock domain; Web Audio resamples for output.
const YM2612_NATIVE_SAMPLE_RATE =
  Math.floor(YM2612_CLOCK / 144);

if (useNukedEngine) {
  const pageTitle =
    document.getElementById(
      "pageTitle"
    );
  const badge =
    document.createElement("span");
  badge.className = "engine-badge";
  badge.textContent =
    "Nuked-OPN2 engine";
  pageTitle?.appendChild(badge);
}
const keyboard = document.getElementById("keyboard");
const instrumentControlsRoot =
  document.getElementById(
    "instrumentControls"
  );
const positionControlsRoot =
  document.getElementById(
    "positionControls"
  );
const fretDisplayRoot =
  document.getElementById(
    "fretDisplay"
  );
const stringDisplayRoot =
  document.getElementById(
    "stringDisplay"
  );
const stringWindowControlsRoot =
  document.getElementById(
    "stringWindowControls"
  );
const prepareOverlay =
  document.getElementById(
    "prepareOverlay"
  );
const commonControlsRoot =
  document.getElementById("commonControls");
const commonHeaderRoot =
  document.getElementById("commonHeader");
const operatorControlsRoot =
  document.getElementById("operatorControls");
const operatorHeaderRoot =
  document.getElementById("operatorHeader");
const synthProject = createSynthProject();
let synthFiles = null;
let songControls = null;

const presetSelect =
  document.getElementById("presetSelect");
const psgPresetSelect = document.getElementById('synthPsgPresetSelect');
const exportPsgButton = document.getElementById('exportPsgButton');
const pcmPresetSelect=document.getElementById('synthPcmPresetSelect');
const exportPcmButton=document.getElementById('exportPcmButton');
const tfiFileInput =
  document.getElementById("tfiFile");
const exportFmBankButton = document.getElementById('exportFmBankButton');
const masterVolumeRange =
  document.getElementById(
    "masterVolumeRange"
  );
const masterVolumeValue =
  document.getElementById(
    "masterVolumeValue"
  );
const tfiSummary =
  document.getElementById("tfiSummary");
const paramHelp =
  document.getElementById("paramHelp");
const paramHelpTitle =
  document.getElementById("paramHelpTitle");
const paramHelpText =
  document.getElementById("paramHelpText");
const channel3SpecialMonitor =
  document.getElementById(
    "channel3SpecialMonitor"
  );
const channel3SpecialModePill =
  document.getElementById(
    "channel3SpecialModePill"
  );
const channel3SpecialControlsRoot =
  document.getElementById(
    "channel3SpecialControls"
  );
const envelopeCanvas =
  document.getElementById("envelopeCanvas");
const envelopeContext =
  envelopeCanvas.getContext("2d");
const outputVisualizer = createSynthOutputVisualizer();
let visualMode = 'envelope';
let editorChip = 'ym2612';
let expandedTabs = null;
let cddaHost = null;
let savedFmPlayback = null;

function isDeferredAuthorEdit() {
  return synthFiles?.isAutoApply?.()===false&&!isSongChannelTarget()&&!isLocalChannelTarget();
}

function appliedFmPreset() {
  return isDeferredAuthorEdit()&&savedFmPlayback?savedFmPlayback:buildCurrentPresetState();
}

function appliedFmModulation() {
  const preset=appliedFmPreset();
  return modulationSettings({...commonState,lfoEnabled:preset.lfo?.enabled??false,lfoFrequency:preset.lfo?.frequency??0,pms:preset.pms??0},modulationWheelValue);
}

function applyPsgAuthorPreset(preset) {
  const next=normalizePsgPreset(preset).settings,previous=psgPlaybackVoice.getSettings();
  psgPlaybackVoice.setSettings({tone3Period:undefined,...next});codeAudio?.syncPsgSettings(previous,next);
}

function applyPcmAuthorPreset(preset,{sampleEdit=false,force=false}={}) {
  const next=normalizePcmPreset(preset),previous=pcmPlaybackVoice.getPreset();
  const sampleChanged=JSON.stringify(next.sample)!==JSON.stringify(previous.sample);
  if(sampleChanged||force) {
    if(sampleEdit){codeAudio?.beforePcmSampleEdit();pcmPlaybackVoice.editSample(next);}
    else {pcmPlaybackVoice.setPreset(next);codeAudio?.pcmSourceChanged?.();}
  }
  pcmPlaybackVoice.setSettings(next.settings,{applyHardware:!codeActive});
  codeAudio?.syncPcmSettings(previous.settings,next.settings);
  const pcm=pcmAudio.getPcm();
  if(pcm&&!pcmPlaybackVoice.isReady())void pcmPlaybackVoice.install(pcm).catch(error=>setStatus(`PCM audio: ${error.message}`));
}

function applySavedFmEdits(previous,next) {
  // Saving a knob edit must not reset the frequencies or other registers a
  // running Code loop owns. The same sparse editor route resolves each group.
  const changes={},operatorAt=(preset,operator)=>({...DEFAULT_OPERATOR_STATE,...preset.operators[preset.operators[0]===undefined?operator:operator-1]});
  for(const operator of OPERATOR_NUMBERS) {
    const before=operatorAt(previous,operator),after=operatorAt(next,operator);
    for(const key of Object.keys(after))if(after[key]!==before[key])changes[`operators.${operator}.${key}`]=after[key];
  }
  for(const key of ['algorithm','feedback','ams'])if(next[key]!==previous[key])changes[key]=next[key];
  for(const key of ['left','right'])if((next.pan?.[key]??true)!==(previous.pan?.[key]??true))changes[`pan.${key}`]=next.pan?.[key]??true;
  const modulationFor=preset=>modulationSettings({lfoEnabled:preset.lfo?.enabled??false,lfoFrequency:preset.lfo?.frequency??0,pms:preset.pms??0},modulationWheelValue);
  const before=modulationFor(previous),after=modulationFor(next);
  for(const [field,key]of [['lfo.enabled','lfoEnabled'],['lfo.frequency','lfoFrequency'],['pms','pms']])if(after[key]!==before[key])changes[field]=after[key];
  if(Object.keys(changes).length) {
    for(let channel=0;channel<VOICE_COUNT;channel++)fmEdits.apply(channel,changes);
    forwardAuthorFmEdit(changes);
  }
  const oldVoice=previous.capturedVoice,newVoice=next.capturedVoice;
  if(Boolean(oldVoice?.specialMode)!==Boolean(newVoice?.specialMode))synth.setChannel3SpecialMode(Boolean(newVoice?.specialMode));
  if(newVoice?.specialMode&&JSON.stringify(oldVoice?.specialFrequencies)!==JSON.stringify(newVoice.specialFrequencies)) {
    newVoice.specialFrequencies.forEach((pitch,operator)=>synth.setChannel3SpecialFrequency(operator,pitch.block,pitch.fnum));
    const pitch=newVoice.specialFrequencies[3];synth.setFrequency(2,pitch.block,pitch.fnum);
  }
  if((oldVoice?.keyMask??15)!==(newVoice?.keyMask??15)) {
    codeAudio?.syncFmVoice?.();
    for(const voice of voices)if(voice.held)editorPerformanceTarget?.setKeyMask(voice.channel);
  }
}

function applyWrittenFm(channel,preset){
  fmEdits.applyPreset(channel,{...preset,keyMask:preset.capturedVoice?.keyMask??15});
  refreshLocalChannels();
}
function presetTarget(kind){
  if(editorChip!==(kind==='fm'?'ym2612':kind))return null;
  return isLocalChannelTarget()||isSongChannelTarget()?localChannel():'synth';
}
function validateChannelPreset(kind,channel,preset){
  if(kind==='psg'&&(preset.settings.source==='noise')!==(channel===3))
    throw Error(channel===3?'Choose a Noise preset for Noise.':'Choose a Tone preset for Tone 1–3.');
  if(kind==='pcm'){
    if(codeActive||isSongChannelTarget())throw Error('Stop Code and return to a local PCM channel before replacing sample RAM.');
    const api=pcmAudio.getPcm();
    if(api&&pcmPlaybackVoice.isReady())planPcmChannel(api.readWrittenState(),channel,preset,pcmPlaybackVoice.getSettings().loopEnd);
  }
}
async function applyLocalPreset(kind,channel,preset){
  await ensureAudioReady({announce:false});
  if(presetTarget(kind)!==channel||!isLocalChannelTarget())return;
  if(kind==='fm')return applyWrittenFm(channel,preset);
  if(kind==='psg'){
    psgAudio.getPsg().applyChannelPreset(channel,psgChannelSettings(preset));
  }else{
    if(codeActive)return;
    const api=pcmAudio.getPcm();
    const {upload,registers}=planPcmChannel(api.readWrittenState(),channel,preset,pcmPlaybackVoice.getSettings().loopEnd);
    api.keyOff(channel);
    if(upload)await api.loadMemory(upload,registers.start);
    if(codeActive||api!==pcmAudio.getPcm()||!isLocalChannelTarget()||presetTarget(kind)!==channel)return;
    api.setChannel(channel,registers);
  }
  refreshLocalChannels();
}
function psgChannelSettings(preset){
  const s=preset.settings;
  if(s.source==='tone')return {attenuation:s.attenuation};
  const {attenuation,noiseRate,noiseType,tone3Period}=s;
  return {attenuation,noiseRate,noiseType,...(noiseRate==='tone3'&&tone3Period!==undefined?{period:tone3Period}:{})};
}
function restoreLocalPreset(){
  if(codeActive||!isLocalChannelTarget())return;
  const kind=editorChip==='ym2612'?'fm':editorChip;
  if(!['psg','pcm','fm'].includes(kind))return;
  const channel=localChannel(),path=channelPresetPath(kind,channel);
  if(!synthProject.savedFs.has(path))return;
  const preset=synthProject.readTone(path,{version:'saved'}).preset;
  if(kind==='fm'){
    if(fmEdits)applyWrittenFm(channel,preset);
    return;
  }
  validateChannelPreset(kind,channel,preset);
  return applyLocalPreset(kind,channel,preset);
}
async function applySavedAuthors({kind,paths=[],all=false,auto=false,selection=false,initial=false}={}) {
  const slots=selection?[]:paths.filter(path=>/^\/presets\/(?:(?:tone[1-3]|noise)\.psg|ch[1-8]\.pcm)\.json$/.test(path));
  paths=paths.filter(path=>!slots.includes(path));
  if(!selection&&!initial){
    const channelPaths=paths.filter(path=>/^\/presets\/ch[1-6]\.fm\.json$/.test(path));
    paths=paths.filter(path=>!channelPaths.includes(path));
    for(const path of channelPaths){
      const channel=Number(path.match(/ch(\d)/)[1])-1;
      if(!synthProject.savedFs.has(path))continue;
      if(!fmEdits&&isLocalChannelTarget()&&localChannel()===channel)await ensureAudioReady({announce:false});
      if(fmEdits)applyWrittenFm(channel,synthProject.readTone(path,{version:'saved'}).preset);
    }
  }
  const kinds=kind?[kind]:initial?['fm','psg','pcm']:[...new Set(paths.filter(path=>/\.(?:tfi|vgi|fm\.json|psg\.json|pcm\.json|tfi\.synth\.json|vgi\.synth\.json)$/i.test(path)).map(path=>/\.psg\.json$/i.test(path)?'psg':/\.pcm\.json$/i.test(path)?'pcm':'fm'))];
  const alreadyApplied=selection&&synthFiles.isAutoApply();
  for(const current of kinds) {
    const preset=synthFiles?.getSavedEditorPreset?.(current);if(!preset)continue;
    if(current==='fm') {
      const previous=savedFmPlayback;
      savedFmPlayback=structuredClone(preset);
      if(!alreadyApplied&&(!auto||selection||all||initial)&&synth) {
        if(selection||initial||!previous)applyPatchToVoices(preset);
        else applySavedFmEdits(previous,preset);
      }
    } else if(!alreadyApplied&&(!auto||selection||all||initial)) {
      if(current==='psg')applyPsgAuthorPreset(preset);else applyPcmAuthorPreset(preset,{force:selection});
    }
  }
  if(isLocalChannelTarget()&&slots.includes(channelPresetPath(editorChip,localChannel())))await restoreLocalPreset();
  updateKeyboardAvailability();
}
// The displayed reference/placeholder tab need not own the editable document.
let activeInstrumentKind = 'fm';
let editorSwitchPending = false;
const editorChipTabs = [...document.querySelectorAll('[data-synth-chip]')];
const editorChipPanels = document.querySelectorAll('.synth-chip-panel');
const visualModeButtons = document.querySelectorAll('[data-visual-mode]');
const visualizerDescription = document.getElementById('visualizerDescription');
const visualDescriptions = {
  envelope: 'Drag OP1–OP4 points · Cyan: live chip-output RMS.',
  waveform: 'Final output waveform · live + looper + VGM · after volume.',
  spectrum: 'Final output spectrum · live + looper + VGM · after volume · dB.',
};
for (const button of visualModeButtons) {
  button.addEventListener('keydown', event => {
    if (event.key === ' ' || event.key === 'Enter') event.stopPropagation();
  });
  button.addEventListener('click', () => {
    visualMode = button.dataset.visualMode;
    for (const item of visualModeButtons) {
      const selected = item === button;
      item.classList.toggle('is-selected', selected);
      item.setAttribute('aria-pressed', String(selected));
    }
    refreshVisualizerDescription();
    const editing = visualMode === 'envelope';
    operatorEnvelopeRoot.hidden = !editing;
    operatorEnvelopeRoot.parentElement.classList.toggle('is-editing-envelope', editing);
    envelopeCanvas.hidden = editing;
    operatorEnvelopeView.setVisible(editorChip === 'ym2612' && editing);
    if (editing) operatorEnvelopeView.invalidateOutput();
    megaSynth?.setOutputEnvelopeOptions({enabled: visualMode === 'envelope'});
    drawEnvelopeGuide();
  });
}
const heldKeys = new Set();
const modulationWheels = document.querySelectorAll('[data-modulation-wheel]');
const modulationValues = document.querySelectorAll('[data-modulation-value]');
let modulationWheelValue = 0;
for (const modulationWheel of modulationWheels) {
  let pointerInteraction = false;
  let pointerId = null;
  modulationWheel.addEventListener('pointerdown', event => {
    pointerInteraction = true;
    pointerId = event.pointerId;
    modulationWheel.blur();
  });
  modulationWheel.addEventListener('focus', () => {
    if (pointerInteraction) modulationWheel.blur();
  });
  const releaseWheelPointer = event => {
    if (!pointerInteraction || event.pointerId !== pointerId) return;
    pointerInteraction = false;
    pointerId = null;
    modulationWheel.blur();
  };
  window.addEventListener('pointerup', releaseWheelPointer);
  window.addEventListener('pointercancel', releaseWheelPointer);
  modulationWheel.addEventListener('input', () => {
    modulationWheelValue = Number(modulationWheel.value);
    for (const wheel of modulationWheels) wheel.value = String(modulationWheelValue);
    for (const readout of modulationValues) readout.textContent = `${Math.round(modulationWheelValue / 127 * 100)}%`;
    if (synth && editorChip === 'ym2612' && !songLiveView) {
      const settings=appliedFmModulation();
      const changes={'lfo.enabled':settings.lfoEnabled,'lfo.frequency':settings.lfoFrequency,pms:settings.pms};
      for(let channel=0;channel<VOICE_COUNT;channel++)fmEdits.apply(channel,changes);
      forwardAuthorFmEdit(changes);
    }
  });
  // Keep range-keyboard controls separate from the fretboard's arrow shortcuts.
  modulationWheel.addEventListener('keydown', event => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
      event.stopPropagation();
    }
    // WebKit's native range does not consistently implement Home/End.
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      modulationWheel.value = event.key === 'Home' ? '0' : '127';
      modulationWheel.dispatchEvent(new Event('input', {bubbles: true}));
    }
  });
  modulationWheel.addEventListener('keyup', event => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
      event.stopPropagation();
    }
  });
}
const activePointers = new Map();
const pitchBendWheels = document.querySelectorAll('[data-pitch-bend-wheel]');
const pitchBendValues = document.querySelectorAll('[data-pitch-bend-value]');
let pitchBendSemitones = 0;
function updatePitchBend(value) {
  pitchBendSemitones = value / 1000 * 2;
  for (const wheel of pitchBendWheels) wheel.value = String(value);
  for (const readout of pitchBendValues) readout.textContent = `${pitchBendSemitones > 0 ? '+' : ''}${pitchBendSemitones.toFixed(2)}`;
  if(isPcmReferenceKeyboard()) {
    songControls.setPcmPitch(pitchBendSemitones);
  } else if(isPsgSongPlaying()&&editorChip==='psg') {
    songControls.setPsgPitch(pitchBendSemitones);
  } else if (isFmSongPlaying()&&editorChip==='ym2612') {
    songControls.setFmPitch(pitchBendSemitones);
  } else if (synth) {
    const target=getPlayableSynth();
    const count=editorChip==='pcm'?voices.length:editorChip==='psg'?4:VOICE_COUNT;
    if(target)applyPitchBend(target,voices.slice(0,count),pitchBendSemitones);
  }
}
// Both wheels share a pitch. Restore it only once when leaving the frame.
window.addEventListener('blur', () => {
  if (pitchBendSemitones !== 0) updatePitchBend(0);
});
for (const wheel of pitchBendWheels) {
  let pointerInteraction = false;
  let pointerId = null;
  wheel.addEventListener('pointerdown', event => {pointerInteraction = true; pointerId = event.pointerId; wheel.blur();});
  wheel.addEventListener('focus', () => {if (pointerInteraction) wheel.blur();});
  const release = event => {
    if (!pointerInteraction || event.pointerId !== pointerId) return;
    pointerInteraction = false;
    pointerId = null;
    wheel.blur();
    updatePitchBend(0);
  };
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);
  window.addEventListener('blur', () => {pointerInteraction = false; pointerId = null;});
  wheel.addEventListener('input', () => updatePitchBend(Number(wheel.value)));
  wheel.addEventListener('keydown', event => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'Escape'].includes(event.key)) {
      event.stopPropagation();
      if (['Home', 'End', 'Escape'].includes(event.key)) {
        event.preventDefault();
        updatePitchBend(event.key === 'Home' ? -1000 : event.key === 'End' ? 1000 : 0);
      }
    }
  });
  wheel.addEventListener('keyup', event => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'Escape'].includes(event.key)) {
      event.stopPropagation();
      updatePitchBend(0);
    }
  });
  wheel.addEventListener('blur', () => {if (!pointerInteraction) updatePitchBend(0);});
}

const OPERATOR_NUMBERS = [
  1,
  2,
  3,
  4,
];

const OPERATOR_PARAM_DEFS = [
  { id: "dt", label: "DT", min: 0, max: 7, step: 1, category: "pitch", help: "Small pitch offset." },
  { id: "multi", label: "MULTI", min: 0, max: 15, step: 1, category: "pitch", help: "Frequency multiplier." },
  { id: "tl", label: "TL", min: 0, max: 127, step: 1, category: "level", help: "Output level. Lower is louder." },
  { id: "rs", label: "RS", min: 0, max: 3, step: 1, category: "envelope", help: "Higher notes use faster envelope rates." },
  { id: "ar", label: "AR", min: 0, max: 31, step: 1, category: "envelope", help: "Attack speed after key on." },
  { id: "am", label: "AM", min: 0, max: 1, step: 1, booleanMode: true, category: "modulation", help: "Enable LFO volume wobble." },
  { id: "d1r", label: "D1R", min: 0, max: 31, step: 1, category: "envelope", help: "First decay speed." },
  { id: "d2r", label: "D2R", min: 0, max: 31, step: 1, category: "envelope", help: "Later decay speed while held." },
  { id: "sl", label: "SL", min: 0, max: 15, step: 1, category: "envelope", help: "Later sustain target level." },
  { id: "rr", label: "RR", min: 0, max: 15, step: 1, category: "envelope", help: "Fade speed after key off." },
  { id: "ssg", label: "SSG", min: 0, max: 15, step: 1, category: "modulation", help: "Special envelope mode." },
];

const COMMON_PARAM_DEFS = [
  { id: "algorithm", label: "ALGO", min: 0, max: 7, step: 1, category: "routing", help: "Operator routing pattern." },
  { id: "feedback", label: "FB", min: 0, max: 7, step: 1, category: "routing", help: "OP1 self-feedback amount." },
  { id: "ams", label: "AMS", min: 0, max: 3, step: 1, category: "modulation", help: "LFO volume depth for AM-enabled operators." },
  { id: "pms", label: "PMS", min: 0, max: 7, step: 1, category: "modulation", help: "LFO pitch depth for the channel." },
  { id: "lfoEnabled", label: "LFO", min: 0, max: 1, step: 1, booleanMode: true, category: "modulation", help: "Enable chip LFO." },
  { id: "lfoFrequency", label: "LFOF", min: 0, max: 7, step: 1, category: "modulation", help: "Chip LFO speed." },
  { id: "dacEnabled", label: "DAC", min: 0, max: 1, step: 1, booleanMode: true, category: "modulation", help: "Enable YM2612 channel 6 DAC / PCM path." },
];

const VOICE_COUNT = 6;

const fretboardState =
  createFretboardState();
let keyboardOctave = 0;
let fretboardLayout =
  createFretboardLayout({
    state: fretboardState,
    getClock: () => synth?.clock ?? YM2612_CLOCK,
  });

const commonState = {
  algorithm: 7,
  feedback: 0,
  ams: 0,
  pms: 0,
  lfoEnabled: false,
  lfoFrequency: 0,
  dacEnabled: false,
};

const channel3SpecialState = {
  enabled: false,
  frequencies: [
    { block: 4, fnum: 553 },
    { block: 4, fnum: 553 },
    { block: 4, fnum: 553 },
    { block: 4, fnum: 553 },
  ],
};

let currentPresetName =
  "one-op-basic";
let currentPsgPresetName = 'psg-default';
const PCM_BUILTIN_SHAPES=Object.freeze({'pcm-sine':'sine','pcm-triangle':'triangle','pcm-saw':'saw','pcm-square':'square'});
let currentPcmPresetName = 'pcm-sine', pcmLoadGeneration=0;
let importedTfiName = "";
let currentPresetPan = {left:true, right:true};
let currentPresetB4 = 0xc0;
let currentPerformanceVoice = null;
let activeHelpId = "";
let masterVolume = 1;
const commonMix=createSynthSongMix();
let songLiveView = null;
let songPsgLiveView = null;
let songPcmLiveView=null,songPcmLiveSignature='';
let songPsgLiveSignature = '', songObservationMode = 'editor';
let psgControlHardwarePlayback = false;
let songLiveSignature = '';
let liveHighlighter=null,psgLiveHighlighter=null,pcmLiveHighlighter=null;
const songHighlightToggle=document.getElementById('synthSongHighlightToggle');
const LIVE_HIGHLIGHT_PREFERENCE='tetorica-fm2612-synth-live-highlight';
try {songHighlightToggle.checked=localStorage.getItem(LIVE_HIGHLIGHT_PREFERENCE)!=='off';} catch {}
songHighlightToggle.addEventListener('change',()=>{
  const enabled=songHighlightToggle.checked;
  try {localStorage.setItem(LIVE_HIGHLIGHT_PREFERENCE,enabled?'on':'off');} catch {}
  liveHighlighter?.setEnabled(enabled);
  liveHighlighter?.update(songLiveView);
  psgLiveHighlighter?.setEnabled(enabled);
  psgLiveHighlighter?.update(songPsgLiveView);
  pcmLiveHighlighter?.setEnabled(enabled);
  pcmLiveHighlighter?.update(songPcmLiveView);
  songHighlightToggle.blur();
});
let songTargetState = {target:'synth', playback:'stopped', view:null};
let songAuditionVoice = null, songAuditionMegaSynth = null, songAuditionReady = null;
let songAuditionBus = null, songAuditionSignature = '', songAuditionGeneration = 0,songAuditionPreparing=false;
let recordingEpoch=0, referenceRecordingStop=null;
let eventImportGeneration=0;
const editorPerformanceTarget=createSynthPerformanceTarget({
  getSynth:()=>synth,
  getVoice:getCurrentPerformanceVoice,
  onCapturedCommand:(command,perform)=>megaSynth?.recordingManager?.perform
    ?megaSynth.recordingManager.perform(command,perform):perform(),
});
const loopPerformanceTarget=createSynthPerformanceTarget({getSynth:()=>loopSynth});

const DEFAULT_OPERATOR_STATE = Object.freeze({
  dt: 0,
  multi: 1,
  tl: 127,
  rs: 0,
  ar: 31,
  am: false,
  d1r: 0,
  d2r: 0,
  sl: 0,
  rr: 15,
  ssg: 0,
});
const operatorStates = Object.fromEntries(
  OPERATOR_NUMBERS.map(operator => [operator, {...DEFAULT_OPERATOR_STATE}])
);

const commonControls = new Map();
const operatorControls = new Map();
const operatorGateControls = new Map();
let envelopeSelectionRevision = 0;
const operatorEnvelopeRoot = document.getElementById('synthEnvelopeEditor');
const operatorEnvelopeView = createOperatorEnvelopeView({
  root: operatorEnvelopeRoot,
  getOperators: () => songLiveView?.snapshot.channels[songLiveView.channel].preset.operators ?? operatorStates,
  getSelectionKey: () => envelopeSelectionRevision,
  onEdit: applyOperatorParams,
  getOutputEnvelope: () => songLiveView ? null : ({
    history: outputEnvelopeHistory,
    heldVoicePeak: outputEnvelopeHeldVoicePeak,
    silenceFloor: OUTPUT_ENVELOPE_SILENCE_FLOOR,
    baseScale: OUTPUT_ENVELOPE_SLOW_SCALE,
  }),
});
operatorEnvelopeView.setVisible(true);
operatorEnvelopeRoot.addEventListener('keydown', event => {
  if (event.key === ' ' || event.key === 'Enter') event.stopPropagation();
});
window.addEventListener('pagehide', event => {if (!event.persisted) operatorEnvelopeView.dispose();});

// This updates the view only. Files owns durable FM/PSG document transitions.
function showEditorTab(button) {
  if(button.dataset.synthChip!=='pcm')pcmControls?.cancelEdit();
  for(const tab of editorChipTabs){const selected=tab===button;tab.classList.toggle('is-selected',selected);tab.setAttribute('aria-selected',String(selected));tab.tabIndex=selected?0:-1;}
  for(const panel of editorChipPanels)panel.hidden=panel.id!==button.getAttribute('aria-controls');
  expandedTabs?.showChip(button);
  if(button.dataset.synthChip==='cdda'||button.dataset.synthChip==='pwm')refreshStereoOverview();
  lastScopeKey = null;
  if (lastScopeState) updateSongScope(lastScopeView, lastScopeState);
}
function selectEditorChip(button) {
  if(['mixer','setting'].includes(button.dataset.synthChip)){
    showEditorTab(button);songControls?.setVisible(false);operatorEnvelopeView.setVisible(false);return;
  }
  const changed = editorChip !== button.dataset.synthChip;
  if (changed) {
    ++pcmLoadGeneration;
    releaseTabInput();
    // Key-up retains the original pitch for release tails on this chip only.
    // The next chip reuses the keyboard slots, including PCM CH7 and CH8.
    for (const voice of voices) voice.basePitch = null;
    if(hasActiveRecordingPerformance())void stopRecordingForReference({keepCode:codeActive});
  }
  editorChip = button.dataset.synthChip;
  document.getElementById("fmKeyboardTremolo").hidden = editorChip !== "ym2612";
  songControls?.setVisible(['ym2612','psg','pcm'].includes(editorChip));
  showEditorTab(button);
  psgAudio.setEnabled(codeActive||editorChip === 'psg');
  psgEventAudio.setEnabled(editorChip === 'psg');
  psgLoopAudio.setEnabled(editorChip === 'psg');
  pcmAudio.setEnabled(codeActive||editorChip === 'pcm'&&!isSongChannelTarget());
  pcmEventAudio.setEnabled(editorChip === 'pcm'&&!isSongChannelTarget());
  pcmLoopAudio.setEnabled(editorChip === 'pcm'&&!isSongChannelTarget());
  operatorEnvelopeView.setVisible(editorChip === 'ym2612' && visualMode === 'envelope');
  operatorEnvelopeView.invalidateOutput();
  if (changed) {buildKeyboard(); updateKeyboardVisuals();}
  refreshChipAvailability();
  drawEnvelopeGuide();
  if (!isSongChannelTarget()&&(editorChip === 'psg' && !psgAudio.getPsg() || editorChip === 'pcm' && !pcmPlaybackVoice.isReady()) && synth) {
    void ensureAudioReady().catch(error => setStatus(`${editorChip==='pcm'?'PCM':'PSG'} audio: ${error.message}`));
  }
}
async function switchEditorChip(button) {
  if (editorSwitchPending||button.disabled) return false;
  const chip = button.dataset.synthChip;
  if(['mixer','setting'].includes(chip)){selectEditorChip(button);return true;}
  const kind = chip === 'ym2612' ? 'fm' : chip === 'psg' ? 'psg' : chip === 'pcm' ? 'pcm' : null;
  if (kind && (isSongChannelTarget()||isLocalChannelTarget())) {
    selectEditorChip(button);
    songControls.selectChip(chip);
    return true;
  }
  if (!kind || kind === activeInstrumentKind) {
    selectEditorChip(button);
    if (kind) songControls?.selectChip(chip);
    return true;
  }
  editorSwitchPending = true;
  updateKeyboardAvailability();
  try {
    songControls?.selectTarget('synth');
    return await synthFiles.switchEditor(kind);
  } catch (error) {
    setStatus(`Could not switch instrument: ${error.message}`);
    return false;
  } finally {
    editorSwitchPending = false;
    refreshChipAvailability();
  }
}
for (const button of editorChipTabs) {
  button.addEventListener('pointerdown', event => event.preventDefault());
  button.addEventListener('click', async () => {
    const focusWasInTabs = editorChipTabs.includes(document.activeElement);
    if (await switchEditorChip(button) && focusWasInTabs) button.focus();
  });
  button.addEventListener('keydown', event => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const offsets = {ArrowLeft:-1, ArrowUp:-1, ArrowRight:1, ArrowDown:1};
    if (Object.hasOwn(offsets, event.key) || event.key === 'Home' || event.key === 'End') {
      event.preventDefault(); event.stopPropagation();
      const available=editorChipTabs.filter(tab=>!tab.disabled),index=available.indexOf(button);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? available.length - 1
        : (index + offsets[event.key] + available.length) % available.length;
      void switchEditorChip(available[next]).then(changed => {if (changed) available[next].focus();});
    } else if (event.key === ' ' || event.key === 'Enter') event.stopPropagation();
  });
  button.addEventListener('keyup', event => {
    if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End',' ','Enter'].includes(event.key)) event.stopPropagation();
  });
}
const channel3SpecialControls =
  new Map();
const envelopeDescription =
  document.getElementById(
    "envelopeDescription"
  );
const looperStartButton =
  document.getElementById(
    "looperStartButton"
  );
const looperRecordButton =
  document.getElementById(
    "looperRecordButton"
  );
const looperStopButton =
  document.getElementById(
    "looperStopButton"
  );
const looperClearButton =
  document.getElementById(
    "looperClearButton"
  );
const looperStateRoot =
  document.getElementById(
    "looperState"
  );
const eventRecordStartButton =
  document.getElementById(
    "eventRecordStartButton"
  );
const eventRecordStopButton =
  document.getElementById(
    "eventRecordStopButton"
  );
const eventRecordPlayButton =
  document.getElementById(
    "eventRecordPlayButton"
  );
const eventRecordExportButton =
  document.getElementById(
    "eventRecordExportButton"
  );
const eventRecordImportInput =
  document.getElementById(
    "eventRecordImportInput"
  );
const eventRecordIgnoreOperators =
  document.getElementById(
    "eventRecordIgnoreOperators"
  );
const eventIgnorePatchByChip = {ym2612:true,psg:false,pcm:false};
eventRecordIgnoreOperators.addEventListener('change',()=>{
  eventIgnorePatchByChip[editorChip==='pcm'?'pcm':editorChip==='psg'?'psg':'ym2612']=eventRecordIgnoreOperators.checked;
  eventRecordIgnoreOperators.blur();
});
const eventRecordStateRoot =
  document.getElementById(
    "eventRecordState"
  );

const ALGORITHM_DESCRIPTIONS = [
  'ALGO 0 <span class="op-color-1">OP1</span> -> <span class="op-color-2">OP2</span> -> <span class="op-color-3">OP3</span> -> <span class="op-color-4">OP4</span> -> OUT',
  'ALGO 1 (<span class="op-color-1">OP1</span> + <span class="op-color-2">OP2</span>) -> <span class="op-color-3">OP3</span> -> <span class="op-color-4">OP4</span> -> OUT',
  'ALGO 2 (<span class="op-color-1">OP1</span> + (<span class="op-color-2">OP2</span> -> <span class="op-color-3">OP3</span>)) -> <span class="op-color-4">OP4</span> -> OUT',
  'ALGO 3 ((<span class="op-color-1">OP1</span> -> <span class="op-color-2">OP2</span>) + <span class="op-color-3">OP3</span>) -> <span class="op-color-4">OP4</span> -> OUT',
  'ALGO 4 (<span class="op-color-1">OP1</span> -> <span class="op-color-2">OP2</span>) + (<span class="op-color-3">OP3</span> -> <span class="op-color-4">OP4</span>) -> OUT',
  'ALGO 5 (<span class="op-color-1">OP1</span> -> <span class="op-color-2">OP2</span>) + (<span class="op-color-1">OP1</span> -> <span class="op-color-3">OP3</span>) + (<span class="op-color-1">OP1</span> -> <span class="op-color-4">OP4</span>) -> OUT',
  'ALGO 6 (<span class="op-color-1">OP1</span> -> <span class="op-color-2">OP2</span>) + <span class="op-color-3">OP3</span> + <span class="op-color-4">OP4</span> -> OUT',
  'ALGO 7 <span class="op-color-1">OP1</span> + <span class="op-color-2">OP2</span> + <span class="op-color-3">OP3</span> + <span class="op-color-4">OP4</span> -> OUT',
];

let audioContext = null;
let audioReadyPromise = null;
let megaSynth = null;
let synth = null;
let fmEdits = null;
let loopMegaSynth = null;
let loopSynth = null;
let liveOutputBus = null;
let loopOutputBus = null;
let finalOutputBus = null;
let switchingAudioOutput = false;
let looperCaptureTapNode = null;
let looperCaptureSilentGain = null;
let currentLooperCapture = null;
let nextLooperCaptureId = 1;
const activeLoopAudioSources =
  new Map();
let visualFrame = 0;
let outputEnvelopeHistory = [];
let outputEnvelopeHeldVoicePeak = 1;
const OUTPUT_ENVELOPE_HISTORY_SIZE =
  640;
const OUTPUT_ENVELOPE_SILENCE_FLOOR =
  0.002;
const OUTPUT_ENVELOPE_SLOW_SCALE =
  0.12;
let audioInitStarted = false;
let looper = null;
let psgLooper = null, psgLoopSession = null;
const psgPreparedLoopUnits=new WeakMap();
let pcmLooper=null,pcmLoopSession=null;
let performanceOutputBus=null,performanceMasterBus=null,performanceFadeBus=null,codeAudio=null,codeRuntime=null,codeControls=null,codeActive=false;
let fmSourceBus=null,fmLoopSourceBus=null,fmAuditionSourceBus=null;
let codeStopTask=null,codeGeneration=0;
const codeOutput=createSynthCodeOutput({getContext:()=>audioContext,getGain:()=>performanceFadeBus});
const pcmPreparedLoopUnits=new WeakMap();
let eventRecordSessionActive =
  false;

const voices =
  createVoices(8);

const activeKeys = new Map();
let inputController = null;
let psgControls = null;
let pcmControls=null;
let psgEventRecorder = null;
let pcmEventRecorder=null;
const psgAudio = createSynthPsgAudio({onError:error => {
  void stopSynthCode();
  stopAllNotes();psgEventRecorder?.stopRecord();eventRecordSessionActive=false;
  updateKeyboardAvailability();updateEventRecordUi();setStatus(`PSG audio: ${error.message}`);
}});
const psgEventAudio=createSynthPsgAudio({onError:error=>{
  psgEventRecorder?.stopRecordingPlayback();
  setStatus(`PSG event playback: ${error.message}`);updateEventRecordUi();
}});
const psgLoopAudio=createSynthPsgAudio({onError:error=>{
  void psgLooper?.stop();setStatus(`PSG loop playback: ${error.message}`);updateLooperUi();
}});
const pcmAudio=createSynthPcmAudio({onError:error=>{
  void stopSynthCode();
  stopAllNotes();void pcmLooper?.stop();if(pcmEventRecorder?.isRecording())pcmEventRecorder.stopRecord();eventRecordSessionActive=false;
  updateKeyboardAvailability();updateEventRecordUi();setStatus(`PCM audio: ${error.message}`);
}});
const pcmEventAudio=createSynthPcmRecordingAudio({onError:error=>{
  pcmEventRecorder?.stopRecordingPlayback();setStatus(`PCM event playback: ${error.message}`);updateEventRecordUi();
}});
const pcmLoopAudio=createSynthPcmLoopAudio({onError:error=>{
  void pcmLooper?.stop();setStatus(`PCM loop playback: ${error.message}`);updateLooperUi();
}});
const pcmSongAudio=createSynthPcmAudio({onError:error=>{
  ++songAuditionGeneration;songAuditionPreparing=false;stopAllNotes();songAuditionVoice=null;
  updateKeyboardAvailability();setStatus(`PCM audition: ${error.message}`);
}});
const pcmPlaybackVoice=createSynthPcmVoice({getPcm:()=>pcmAudio.getPcm(),getPitchClock:()=>synth?.clock??YM2612_CLOCK,
  onState:()=>{pcmControls?.update();updateKeyboardAvailability();},onCommand:command=>{
    try {pcmEventRecorder?.recordCommand(command);}
    catch(error) {pcmEventRecorder?.stopRecord();setStatus(`PCM event recording stopped: ${error.message}`);}
    try {pcmLooper?.captureCommand(command);}
    catch(error) {void pcmLooper?.undo();setStatus(`PCM loop recording stopped: ${error.message}`);}
  }});
const pcmVoice=createSynthPcmVoice({getPcm:()=>null,getPitchClock:()=>synth?.clock??YM2612_CLOCK,onState:()=>pcmControls?.update()});
const psgPlaybackVoice = createSynthPsgVoice({
  getPsg:() => psgAudio.getPsg(),
  getPitchClock:() => synth?.clock ?? YM2612_CLOCK,
  onState:() => psgControls?.update(songPsgLiveView?.snapshot.channels[songPsgLiveView.channel].preset),
  onCommand:command=>{
    try {psgEventRecorder?.recordCommand(command);}
    catch(error) {psgEventRecorder?.stopRecord();setStatus(`PSG event recording stopped: ${error.message}`);}
    try {psgLooper?.captureCommand(command);}
    catch(error) {void psgLooper?.undo();setStatus(`PSG loop recording stopped: ${error.message}`);}
  },
});
const psgVoice=createSynthPsgVoice({getPsg:()=>null,getPitchClock:()=>synth?.clock??YM2612_CLOCK,onState:()=>psgControls?.update()});
psgEventRecorder=new SynthPsgRecordingManager({
  now:()=>audioContext?.currentTime??0,
  getSettings:()=>psgPlaybackVoice.getSettings(),
  getPitchClock:()=>synth?.clock??YM2612_CLOCK,
  onChange:()=>updateEventRecordUi(),
  onPlaybackStopped:()=>updateEventRecordUi(),
  async startPlayback(recording,options) {
    psgPlaybackVoice.stop();clearInputState();
    const psg=await psgEventAudio.prepare(audioContext,finalOutputBus);
    options.signal.throwIfAborted();
    psgEventAudio.setEnabled(editorChip==='psg');
    psg.playRecording(recording,options);
  },
  stopPlayback:()=>psgEventAudio.getPsg()?.stopRecordingPlayback(),
});
pcmEventRecorder=new SynthPcmRecordingManager({
  now:()=>audioContext?.currentTime??0,
  getPreset:()=>pcmPlaybackVoice.getPreset(),getPitchClock:()=>synth?.clock??YM2612_CLOCK,
  onChange:()=>updateEventRecordUi(),
  async startPlayback(recording,options) {
    pcmPlaybackVoice.stop();clearInputState();
    const api=await pcmEventAudio.prepare(audioContext,finalOutputBus);
    options.signal.throwIfAborted();pcmEventAudio.setEnabled(editorChip==='pcm'&&!isSongChannelTarget());
    await api.playRecording(recording,options);
  },
  stopPlayback:()=>pcmEventAudio.getPcm()?.stopRecordingPlayback(),
});
commonMix.onDidChange((_state,change)=>{
  if(change.type==='volume'||change.type==='reset'||change.type==='mute')applySourceMix();
});
psgControls = setupSynthPsgControls({
  voice:psgVoice,
  getObservation:()=>songPsgLiveView,
  onObservationEdit:editObservedPsg,
  isHardwarePlayback:isPsgSongPlaying,
  onBeforeSourceChange:() => {if(!isDeferredAuthorEdit()){if(codeActive)psgPlaybackVoice.stop();else stopAllNotes();}},
  onBeforeEnvelopeToggle:() => {if(!isDeferredAuthorEdit()){if(codeActive)psgPlaybackVoice.stop();else stopAllNotes();}},
  onVisualModeChange:() => drawEnvelopeGuide(),
  onSettingsChange:(_next,previous,patch) => {
    if(!isDeferredAuthorEdit()){
      const before=psgPlaybackVoice.getSettings();psgPlaybackVoice.setSettings(patch);
      codeAudio?.syncPsgSettings(before,patch);
      if(isPsgSongPlaying())forwardAuthorPsgSettings(patch);
    }
    if (activeInstrumentKind === 'psg') synthFiles?.markDirty();
    updateKeyboardAvailability(); drawEnvelopeGuide();
  },
});
function pcmDraftVoice(){
  return songTargetState.view?.pcmDraft&&songAuditionVoice?.getState?songAuditionVoice:null;
}
function editPcmDraft(method,value){
  const voice=pcmDraftVoice();
  if(!voice)return false;
  voice[method](value);
  songTargetState.view.pcmDraft.preset=voice.getPreset();
  pcmControls.update(null);
  void voice.install().catch(error=>setStatus(`PCM audition: ${error.message}`));
  return true;
}
pcmControls=setupSynthPcmControls({voice:{getState:()=>(pcmDraftVoice()??pcmVoice).getState()},
  onObservationEdit:editObservedPcm,
  onBuiltin:shape=>{
    const id=`pcm-${shape}`;
    if(!Object.hasOwn(PCM_BUILTIN_SHAPES,id))return;
    // Choosing a builtin starts its own author instrument. Replacing the
    // active sample in place would autosave 256 frames over an imported file.
    if(pcmDraftVoice()){editPcmDraft('setPreset',createPcmBuiltinPreset(shape));return;}
    void synthFiles.selectPreset(id).then(selected=>{if(selected)setStatus(`PCM ${shape} selected. Previous preset kept.`);});
  },
  onSampleEdit:preset=>{
    try {
      const applied=applyPcmSampleEdit(preset);
      if(applied)setStatus('PCM waveform drawn. Held notes keep playing.');
      return applied;
    } catch(error) {setStatus(`PCM drawing: ${error.message} Current sound kept.`);return false;}
  },
  onSampleReplace:preset=>applyPcmEditPreset(preset),
  onLoad:loadPcmWav,onVisualModeChange:()=>drawEnvelopeGuide(),onSettingsChange:patch=>{
    if(editPcmDraft('setSettings',patch))return;
    if(activeInstrumentKind!=='pcm'||isSongChannelTarget()||document.querySelector('.synth-editor').getAttribute('aria-busy')==='true')return;
    const previous=pcmPlaybackVoice.getSettings();
    pcmVoice.setSettings(patch,{applyHardware:false});
    if(!isDeferredAuthorEdit()){pcmPlaybackVoice.setSettings(patch,{applyHardware:!codeActive});codeAudio?.syncPcmSettings(previous,patch);}
    synthFiles?.markDirty();pcmControls.update();
    if(audioContext&&!pcmPlaybackVoice.isReady())void ensureAudioReady({announce:false}).catch(error=>setStatus(`PCM audio: ${error.message}`));
  }});

function editorButtonForKind(kind) {
  return document.getElementById(kind==='pcm'?'synthChipTabPcm':kind==='psg'?'synthChipTabPsg':'synthChipTabYm2612');
}

function applyPcmEditPreset(preset,notice='') {
  if(editPcmDraft('setPreset',preset))return true;
  if(activeInstrumentKind!=='pcm'||isSongChannelTarget()||document.querySelector('.synth-editor').getAttribute('aria-busy')==='true')return false;
  ++pcmLoadGeneration;if(!isDeferredAuthorEdit()&&!codeActive)stopAllNotes();
  pcmVoice.setPreset(preset);if(!isDeferredAuthorEdit())applyPcmAuthorPreset(preset,{force:true});pcmControls.update();synthFiles?.markDirty();
  const label=document.getElementById('synthPcmLoadStatus');label.textContent=notice;label.hidden=!notice;
  if(audioContext&&editorChip==='pcm')void ensureAudioReady({announce:false}).catch(error=>setStatus(`PCM audio: ${error.message}`));
  return true;
}

function applyPcmSampleEdit(preset) {
  if(editPcmDraft('editSample',preset))return true;
  if(activeInstrumentKind!=='pcm'||isSongChannelTarget()||document.querySelector('.synth-editor').getAttribute('aria-busy')==='true')return false;
  const previous=pcmVoice.getPreset(),next=normalizePcmSampleEdit(previous,preset);
  if(next.sample.data===previous.sample.data)return false;
  ++pcmLoadGeneration;
  pcmVoice.editSample(next);pcmControls.update();synthFiles?.markDirty();
  if(isDeferredAuthorEdit())return true;
  applyPcmAuthorPreset(next,{sampleEdit:true});
  // Queue the same-endpoint RAM update now. Do not leave a later audio-ready
  // await able to overwrite a newer Code loadMemory request out of FIFO order.
  const pcm=pcmAudio.getPcm();
  if(pcm)void pcmPlaybackVoice.install(pcm).catch(error=>setStatus(`PCM audio: ${error.message}`));
  else if(audioContext&&editorChip==='pcm')void ensureAudioReady({announce:false}).catch(error=>setStatus(`PCM audio: ${error.message}`));
  return true;
}

async function loadPcmWav(file) {
  if(!file||editorChip!=='pcm')return;
  const generation=++pcmLoadGeneration;
  try {
    if(file.size>64*1024*1024)throw Error('WAV input exceeds 64 MiB. Current sample kept.');
    setStatus(`Loading ${file.name}…`);
    const bytes=await file.arrayBuffer();
    if(generation!==pcmLoadGeneration||editorChip!=='pcm')return;
    const signature=new TextDecoder('ascii').decode(new Uint8Array(bytes,0,Math.min(12,bytes.byteLength)));
    if(!signature.startsWith('RIFF')||signature.slice(8,12)!=='WAVE')throw Error('Choose a RIFF WAV file.');
    const Decoder=window.OfflineAudioContext??window.webkitOfflineAudioContext;
    const decoded=await new Decoder(2,1,44100).decodeAudioData(bytes);
    if(generation!==pcmLoadGeneration||editorChip!=='pcm')return;
    const result=pcmPresetFromAudio({sampleRate:decoded.sampleRate,channels:Array.from({length:decoded.numberOfChannels},(_,ch)=>decoded.getChannelData(ch))},{name:file.name});
    if(!applyPcmEditPreset(result.preset,result.notice||'Software conversion · mono 8-bit PCM.'))return;
    setStatus(`Loaded ${file.name}. ${result.notice||'Software conversion to mono 8-bit PCM.'}`);
  } catch(error) {
    if(generation===pcmLoadGeneration&&editorChip==='pcm')setStatus(`WAV load failed: ${error.message} Current sample kept.`);
  }
}

function refreshChipAvailability() {
  const observing = isSongChannelTarget()||isLocalChannelTarget();
  const pcmObserving=observing&&songTargetState.chip==='pcm';
  const fm = observing?songTargetState.chip==='ym2612':activeInstrumentKind==='fm';
  const pcm=pcmObserving||!observing&&activeInstrumentKind==='pcm';
  document.querySelector('.synth-file-editor-heading').hidden = editorChip==='cdda';
  const note = document.querySelector('.synth-file-format-note');
  note.textContent = editorChip==='cdda'?'CD-DA · stereo audio tracks / Files / Cassette':fm ? 'TFI / VGI + Synth settings · Format info ⓘ' : pcm?'RF5C164 PCM · JSON / Files / Cassette':'PSG instrument · JSON / Files / Cassette';
  note.title = editorChip==='cdda'?'Load CD audio separately from VGM. Session WAVs are not included in Cassette export.':fm ? fmFormatTitle : pcm?'Self-contained PCM sample and settings. WAV conversion is software.':'Tone / Noise, attenuation and noise clock. Save in Files or export PSG JSON.';
  exportFmBankButton.hidden = !fm;
  exportPsgButton.hidden = fm||pcm;
  exportPcmButton.hidden=!pcm;exportPcmButton.disabled=!pcm||observing||editorSwitchPending;
  exportPsgButton.disabled = fm || pcm || observing || editorSwitchPending;
  for (const wheel of modulationWheels) wheel.disabled = editorChip === 'psg' || editorChip==='pcm' || editorChip==='cdda' || observing;
  document.getElementById('synthChipTabPcm').disabled=false;
  document.getElementById('synthChipTabPcm').title='Edit Mega CD PCM samples or view reference PCM channels';
  const sampleEvent=editorChip==='psg'||editorChip==='pcm';
  eventRecordIgnoreOperators.disabled=false;
  eventRecordIgnoreOperators.checked=eventIgnorePatchByChip[editorChip==='pcm'?'pcm':editorChip==='psg'?'psg':'ym2612'];
  document.getElementById('eventRecordPatchLabel').textContent=sampleEvent?'Use current sound':'Ignore Op';
  eventRecordIgnoreOperators.parentElement.title=sampleEvent
    ?`Use the current ${editorChip==='pcm'?'PCM sample and settings':'PSG sound'} instead of recorded settings. The sound is captured when Play starts.`
    :'Ignore recorded operator settings and use the current FM sound.';
  synthFiles?.refresh();
  updateLooperUi(); updateEventRecordUi(); updateKeyboardAvailability();
}
const fmFormatTitle = document.querySelector('.synth-file-format-note').title;

function setStatus(message) {
  status.textContent = message;
  status.hidden = /^Code (running|stopped|applied)\.$/.test(message);
}

function updateMasterVolumeUi() {
  if (masterVolumeRange) {
    masterVolumeRange.dataset.boosted = String(masterVolume > 1);
    masterVolumeRange.value =
      String(
        Math.round(masterVolume * 100)
      );
  }

  if (masterVolumeValue) {
    masterVolumeValue.textContent =
      `${Math.round(masterVolume * 100)}%`;
  }
}

const fmMuteStates=new WeakMap();
function applyChannelMix() {
  const muted=new Set(commonMix.getLiveMutedChannels());
  for(const owner of [megaSynth,loopMegaSynth,songAuditionMegaSynth])if(owner?.node){
    const previous=fmMuteStates.get(owner.node)??[];
    const next=Array.from({length:6},(_,ch)=>muted.has('ym2612:'+ch));
    next.forEach((value,ch)=>{if(previous[ch]!==value)owner.node.port.postMessage({type:'synth-channel-mute',channel:ch,muted:value});});
    fmMuteStates.set(owner.node,next);
  }
  for(const endpoint of [psgAudio,psgEventAudio,psgLoopAudio])for(let ch=0;ch<4;ch++)endpoint.setChannelMuted(ch,muted.has('psg:'+ch));
  for(const endpoint of [pcmAudio,pcmSongAudio])for(let ch=0;ch<8;ch++)endpoint.setChannelMuted(ch,muted.has('pcm:'+ch));
  for(let ch=0;ch<2;ch++)codeAudio?.setPwmChannelMuted(ch,muted.has('pwm:'+ch));
  return muted;
}
function applySourceMix() {
  const levels=commonMix.getGroupVolumes();
  const muted=applyChannelMix(),allFmOff=Array.from({length:6},(_,ch)=>muted.has('ym2612:'+ch)).every(Boolean);
  // FM-only MegaSynth strips are unity. Keep source gain outside the raw
  // looper capture so recorded buffers never bake in the current Mixer level.
  for(const bus of [fmSourceBus,fmLoopSourceBus,fmAuditionSourceBus])if(bus)bus.gain.value=allFmOff?0:levels.ym2612;
  for(const endpoint of [psgAudio,psgEventAudio,psgLoopAudio])endpoint.setSourceVolume(levels.psg);
  for(const endpoint of [pcmAudio,pcmSongAudio,pcmEventAudio,pcmLoopAudio])endpoint.setSourceVolume(levels.pcm);
  codeAudio?.setPwmSourceVolume(levels.pwm);
  cddaHost?.refreshMix();
}

function applyMasterVolume() {
  megaSynth?.setMasterVolume(
    codeActive?1:masterVolume
  );
  loopMegaSynth?.setMasterVolume(
    masterVolume
  );
  songControls?.setVolume(masterVolume);
  songAuditionMegaSynth?.setMasterVolume(masterVolume);
  psgAudio.setVolume(codeActive?1:masterVolume);
  psgEventAudio.setVolume(masterVolume);
  psgLoopAudio.setVolume(masterVolume);
  pcmAudio.setVolume(codeActive?1:masterVolume);
  pcmSongAudio.setVolume(masterVolume);
  pcmEventAudio.setVolume(masterVolume);
  pcmLoopAudio.setVolume(masterVolume);
  codeAudio?.setMaster(codeActive?1:masterVolume);
  if(performanceMasterBus)performanceMasterBus.gain.value=codeActive?masterVolume:1;
  applySourceMix();
}

function updateCodeAudioRouting() {
  applyMasterVolume();
  psgAudio.setEnabled(codeActive||editorChip==='psg');
  pcmAudio.setEnabled(codeActive||editorChip==='pcm'&&!isSongChannelTarget());
  updateKeyboardAvailability();updateLooperUi();updateEventRecordUi();
}

async function stopCodeSoundChips() {
  ++codeGeneration;codeActive=false;
  delete globalThis.__tetoricaVirtualFiles;
  try {await codeAudio?.stop();}
  finally {
    synth?.reset();applyPatchToVoices();clearInputState();updateCodeAudioRouting();
    if(!codeControls?.isCodeMode())codeOutput.open();
  }
}

function stopSynthCode() {
  ++codeGeneration;
  if(codeStopTask)return codeStopTask;
  if(!codeActive&&!codeRuntime?.getState().running&&!codeRuntime?.getState().busy)return Promise.resolve();
  const pending=Promise.resolve().then(()=>codeRuntime?codeRuntime.stop():stopCodeSoundChips()).finally(()=>{
    if(codeStopTask===pending)codeStopTask=null;
    updateCodeAudioRouting();
  });
  codeStopTask=pending;return pending;
}

async function ensureCodeChip(name) {
  if(name==='ym2612')return synth;
  if(name==='segapsg')return psgAudio.prepare(audioContext,performanceOutputBus);
  if(name==='rf5c164') {
    const pcm=await pcmAudio.prepare(audioContext,performanceOutputBus);
    while(pcmAudio.getPcm()===pcm&&!pcmPlaybackVoice.isReady())await pcmPlaybackVoice.install(pcm);
    if(pcmAudio.getPcm()!==pcm)throw new DOMException('PCM changed while preparing Code','AbortError');
    return pcm;
  }
}

function ensureCodeReady() {
  return withLoading('Loading Code audio modules…', prepareCodeAudio);
}

async function prepareCodeAudio() {
  const generation=codeGeneration;
  const check=()=>{if(generation!==codeGeneration||switchingAudioOutput)throw new DOMException('Code preparation cancelled','AbortError');};
  await ensureAudioReady({announce:false});check();
  if(!codeAudio)codeAudio=createSynthCodeAudio({
    ensureChip:ensureCodeChip,getContext:()=>audioContext,getFm:()=>synth,getFmVoice:getCurrentPerformanceVoice,
    getPsg:()=>psgAudio.getPsg(),getPsgVoice:()=>psgPlaybackVoice,
    getPcm:()=>pcmAudio.getPcm(),getPcmVoice:()=>pcmPlaybackVoice,
    getCddaSource:()=>cddaHost?.source,
    readCddaFile:(...args)=>createCddaInputReader({project:createSynthCodeProject(synthProject,{version:'saved'}),session:cddaHost.session})(...args),
    resolveCddaPath:path=>resolveCddaInputPath(path,codeControls?.executionPath??'/index.js'),
    getInput:()=>performanceOutputBus,getOutput:()=>performanceMasterBus,getMaster:()=>codeActive?1:masterVolume,
    onLog:line=>codeControls?.appendLog(line),
    onCodeGate(chip,channel){
      if(chip==='segapsg')psgPlaybackVoice.forgetNote(channel);
      if(chip==='rf5c164')pcmPlaybackVoice.forgetNote(channel);
      const kind=chip==='segapsg'?'psg':chip==='rf5c164'?'pcm':'ym2612';
      if(editorChip!==kind)return;
      for(const [key,ch]of activeKeys)if(ch===channel){activeKeys.delete(key);heldKeys.delete(key);}
      if(voices[channel]){voices[channel].held=false;voices[channel].key=null;voices[channel].startedAt=0;}
      updateKeyboardVisuals();
    },
  });
  await codeAudio.prepare();check();
  // Trusted assets finish loading before user-code execution installs the
  // shared Playground network/navigation guard. No other chip is imported.
  await Promise.all(['ym2612','segapsg','rf5c164','pwm'].map(name=>codeAudio.useSoundChip(name)));check();
  codeActive=true;updateCodeAudioRouting();codeOutput.open();
}

function getCodeRuntime() {
  if(!codeRuntime) {
    const files=createSynthCodeProject(synthProject,{version:'saved'});
    codeRuntime=createPlaygroundCodeRuntime({
      supportedSoundChips:['ym2612','segapsg','rf5c164','cdda','pwm'],
      ensureReady:ensureCodeReady,now:()=>audioContext?.currentTime??0,
      useSoundChip:name=>codeAudio.useSoundChip(name),getFm:()=>codeAudio?.getFm(),
      fx:new Proxy({}, {get(_target,key){
        if(key==='then')return undefined;
        const value=codeAudio?.fx[key];
        return typeof value==='function'?(...args)=>codeAudio.fx[key](...args):value;
      }}),
      prepareSource:files.prepareSource,readFile:files.readFile,
      beforeStopSoundChips:()=>codeOutput.fadeOut(),stopSoundChips:stopCodeSoundChips,
      onLog:line=>codeControls?.appendLog(line),
      onState:state=>{
        if(typeof state.running==='boolean')codeActive=state.running||state.stopping;
        codeControls?.updateRuntimeState(state);updateCodeAudioRouting();refreshLocalChannels();
      },
    });
  }
  return codeRuntime;
}

async function beforeCodeRun({apply=false}={}) {
  if(switchingAudioOutput)throw Error('Wait for the audio output change before running Code.');
  songControls?.stop();
  await stopRecordingForReference({keepCode:true});
  if(!codeActive)stopAllNotes();
}

function isSongChannelTarget() {
  return editorChip!=='cdda'&&songTargetState.source!=='local'&&songTargetState.target !== 'synth' && (songTargetState.view?.retained||['loading','playing','paused','seeking'].includes(songTargetState.playback));
}

function isLocalChannelTarget() {return songTargetState.source==='local'&&songTargetState.target!=='synth'&&songTargetState.chip===editorChip;}
function localChannel() {return Number(String(songTargetState.target).split(':').at(-1));}
function localChannelKeyboard() {
  const target=editorChip==='psg'?psgAudio.getPsg()?.channelKeyboard:editorChip==='pcm'?localPcmKeyboard:fmEdits?.channelKeyboard;
  if(!target)return null;
  return {
    noteOn(channel,block,fnum){
      const value=target.noteOn(channel,block,fnum);
      if(codeActive&&value!==false&&value!==null)codeAudio?.claimKeyboard(editorChip==='psg'?'segapsg':editorChip==='pcm'?'rf5c164':'ym2612',channel);
      return value;
    },
    noteOff:(...args)=>target.noteOff(...args),setFrequency:(...args)=>target.setFrequency(...args),describe:(...args)=>target.describe(...args),
  };
}
function refreshLocalChannels(){songControls?.refreshLocal();}
function localChannelDescription(){return localChannelKeyboard()?.describe?.(localChannel());}
function getLocalChannelState(){return {source:codeActive?'code':'normal',snapshots:{
  ym2612:fmEdits?.read()??null,psg:psgAudio.getPsg()?.readWrittenState?.()??null,pcm:pcmAudio.getPcm()?.readWrittenState?.()??null,
},projectSnapshot:(chip,frozen)=>chip==='ym2612'?fmEdits?.readWrittenSnapshot?.(frozen)??frozen:
  (chip==='psg'?psgAudio.getPsg():pcmAudio.getPcm())?.readWrittenSnapshot?.(frozen)??frozen};}
// A new normal PCM slot has no registers yet. Initialize that one slot on its
// first key only. Configured Code slots retain their RAM and recorded tuning.
const localPcmKeyboard={
  describe(channel){
    const api=pcmAudio.getPcm(),voice=api?.readWrittenState?.().channels[channel];
    if(voice&&!voice.tuningConfigured&&!codeActive)return {playable:true,reason:'',channel};
    return api?.channelKeyboard?.describe(channel);
  },
  noteOn(channel,block,fnum){
    const api=pcmAudio.getPcm(),voice=api?.readWrittenState?.().channels[channel];
    if(!api?.channelKeyboard)return null;
    if(voice&&!voice.tuningConfigured&&!codeActive){
      const preset=pcmPlaybackVoice.getPreset(),s=preset.settings;
      const step=Math.max(1,Math.min(65535,Math.round(preset.sample.sampleRate/PCM_NATIVE_RATE*2048*2**((60-s.rootNote)/12))));
      const mask=voice.writtenMask??0;
      api.setChannel(channel,{start:0,loopStart:s.loopEnabled?s.loopStart:s.loopEnd+1,
        ...(mask&1?{}:{volume:s.volume}),...(mask&2?{}:{pan:{left:s.panLeft,right:s.panRight}}),step});
    }
    return api.channelKeyboard.noteOn(channel,block,fnum);
  },
  noteOff:channel=>pcmAudio.getPcm()?.channelKeyboard?.noteOff(channel),
  setFrequency:(...args)=>pcmAudio.getPcm()?.channelKeyboard?.setFrequency(...args),
};

// During Play the keyboard writes into the reference YM2612 itself. Pause
// deliberately keeps the existing independent, frozen audition instrument.
function isFmSongPlaying() {
  return songTargetState.playback==='playing'&&songTargetState.manualReady;
}

function isPsgSongPlaying() {return songTargetState.playback==='playing'&&songTargetState.psgManualReady;}
function isPcmSongPlaying() {return songTargetState.playback==='playing'&&songTargetState.pcmManualReady;}
function isPcmReferenceKeyboard() {
  return editorChip==='pcm'&&isPcmSongPlaying()&&isSongChannelTarget()&&songTargetState.chip==='pcm';
}
function isReferenceKeyboard() {
  return editorChip==='ym2612'&&isFmSongPlaying()||editorChip==='psg'&&isPsgSongPlaying()||isPcmReferenceKeyboard();
}

function canEditSongFm() {return Boolean(songLiveView?.editable);}
function canEditSongPsg() {return Boolean(songPsgLiveView?.editable);}
function canEditSongPcm() {return Boolean(songPcmLiveView?.editable);}

const songManualVoice={
  noteOn(channel,block,fnum) {return songControls.noteOnFm(`keyboard:${channel}`,{block,fnum},{channel});},
  noteOff(channel) {return songControls.noteOffFm(`keyboard:${channel}`);},
};
const psgSongManualVoice={
  noteOn(channel,block,fnum) {
    return songControls.noteOnPsg(`keyboard:${channel}`,{block,fnum},{channel,pitchClock:synth?.clock??YM2612_CLOCK});
  },
  noteOff(channel) {return songControls.noteOffPsg(`keyboard:${channel}`);},
};
const pcmSongManualVoice={
  noteOn(channel,block,fnum) {
    return songControls.noteOnPcm(`keyboard:${channel}`,{block,fnum},{channel,pitchClock:synth?.clock??YM2612_CLOCK});
  },
  noteOff(channel) {return songControls.noteOffPcm(`keyboard:${channel}`);},
};

function editSongFm(changes) {
  if(!canEditSongFm())return false;
  const {channel,source}=songLiveView;
  const result=source==='local' ? fmEdits?.editWrittenChannel(channel,changes) : songControls.editFm({channel,changes});
  if(source==='local')refreshLocalChannels();
  const voice=result?.channels?.[channel];
  if(voice) {
    const specialMode=Boolean(voice.specialMode && voice.specialFrequencies[3]?.fnum);
    synthFiles?.saveChannelEdit(channel,{...voice.preset,capturedVoice:{
      keyMask:voice.selectedKeyMask ?? (voice.keyMask || voice.lastKeyMask || 15),
      specialMode,specialFrequencies:specialMode?voice.specialFrequencies:[]
    }});
  }
  return result;
}

function editObservedPsg(changes){
  if(!canEditSongPsg())return false;
  const result=songPsgLiveView.source==='local'?psgAudio.getPsg()?.editWrittenChannel?.(songPsgLiveView.channel,changes)
    :songControls.editPsg({channel:songPsgLiveView.channel,changes});
  if(songPsgLiveView.source==='local'){
    const channel=songPsgLiveView.channel;
    const voice=result?.channels?.[channel];
    if(voice&&!codeActive&&(!Object.hasOwn(changes,'period')||channel===3)){
      const path=channelPresetPath('psg',channel);
      const previous=synthProject.fs.has(path)?synthProject.readTone(path).preset.settings:{};
      const {attenuation,noiseType,noiseRate}=psgAudio.getPsg().channelKeyboard.describe(channel);
      const settings={...previous,source:channel===3?'noise':'tone',attenuation};
      if(channel===3)Object.assign(settings,{noiseType,noiseRate,tone3Period:noiseRate==='tone3'?voice.period:undefined});
      synthFiles.saveChannelEdit(channel,createPsgPreset(settings),'psg');
    }
    refreshLocalChannels();
  }
  return result;
}
function editObservedPcm(changes){
  if(!canEditSongPcm())return false;
  const result=songPcmLiveView.source==='local'?pcmAudio.getPcm()?.editWrittenChannel?.(songPcmLiveView.channel,changes)
    :songControls.editPcm({channel:songPcmLiveView.channel,changes});
  if(songPcmLiveView.source==='local'){
    const channel=songPcmLiveView.channel,path=channelPresetPath('pcm',channel);
    if(result&&!codeActive&&synthProject.fs.has(path)){
      const preset=synthProject.readTone(path).preset;
      const {step,...settings}=changes;
      Object.assign(preset.settings,settings);
      if(step>0){
        // The hardware control sets the speed at C4, even for a transposed source.
        preset.settings.rootNote=60;
        preset.sample.sampleRate=step*PCM_NATIVE_RATE/2048;
      }
      if(step===undefined||step>0&&preset.sample.sampleRate<=PCM_MAX_SAMPLE_RATE)synthFiles.saveChannelEdit(channel,preset,'pcm');
      else setStatus('This raw step is outside the PCM preset rate range. Live register only.');
    }
    refreshLocalChannels();
  }
  return result;
}

function forwardAuthorFmEdit(changes) {
  if(isFmSongPlaying())for(let channel=0;channel<VOICE_COUNT;channel++)songControls.editFm({channel,changes});
}

function forwardAuthorPsgSettings(patch) {
  if(!isPsgSongPlaying())return;
  const settings=psgVoice.getSettings();
  // Preset-style level changes update sounding channels and the next manual
  // note level without unmuting unused tone oscillators at period 0.
  if(Object.hasOwn(patch,'source'))patch=settings;
  const fields=settings.source==='noise'?['attenuation','noiseType','noiseRate']:['attenuation'];
  const changes=Object.fromEntries(fields.filter(field=>Object.hasOwn(patch,field)).map(field=>[field,settings[field]]));
  if(settings.source==='noise'&&settings.noiseRate==='tone3'&&settings.tone3Period!==undefined&&
    (Object.hasOwn(patch,'tone3Period')||Object.hasOwn(patch,'noiseRate')))changes.period=settings.tone3Period;
  if(!Object.keys(changes).length)return;
  for(const channel of settings.source==='noise'?[3]:[0,1,2])songControls.applyPsgPreset(channel,changes);
}

function isPerformanceInputEnabled() {
  if(codeRuntime?.getState().busy)return false;
  if(editorChip==='cdda')return !editorSwitchPending&&!switchingAudioOutput&&!referenceRecordingStop&&Boolean(cddaHost?.source.read().track);
  if(isLocalChannelTarget()&&localChannelDescription()?.playable===false)return false;
  let referenceKeyboard=isReferenceKeyboard();
  if(referenceKeyboard&&isSongChannelTarget()) {
    if(editorChip!==songTargetState.chip)referenceKeyboard=false;
    else {
      const channel=Number(String(songTargetState.target).split(':').at(-1));
      const description=editorChip==='pcm'?songControls.describePcm(channel):editorChip==='psg'?songControls.describePsg(channel):songControls.describeFm(channel);
      referenceKeyboard=Boolean(description?.playable);
    }
  }
  return !editorSwitchPending && !switchingAudioOutput && !referenceRecordingStop && songTargetState.playback !== 'seeking' && (!isSongChannelTarget() || Boolean(songAuditionVoice)||referenceKeyboard);
}

async function ensurePerformanceAudioReady() {
  await ensureAudioReady();
  if(!isPerformanceInputEnabled())return;
  // Code Stop keeps its fade closed until the old program is fully retired.
  // A new hand note can reopen that route even while Code remains the view.
  if(!codeActive)codeOutput.open();
}

function getCurrentPerformanceVoice() {
  if(isDeferredAuthorEdit()&&savedFmPlayback){
    if(savedFmPlayback.capturedVoice)return savedFmPlayback.capturedVoice;
    if(currentPerformanceVoice)return null;
  }
  return getEditingPerformanceVoice();
}

function getEditingPerformanceVoice() {
  if(!currentPerformanceVoice&&!channel3SpecialState.enabled)return null;
  return {keyMask:currentPerformanceVoice?.keyMask??15,specialMode:channel3SpecialState.enabled,
    specialFrequencies:channel3SpecialState.enabled?channel3SpecialState.frequencies:[]};
}

function recordingBlocked() {
  return eventRecordingBlocked();
}

function hasActiveRecordingPerformance() {
  if(currentLooperCapture||referenceRecordingStop||eventRecordSessionActive)return true;
  if([looper,psgLooper,pcmLooper].some(owner=>{
    const state=owner?.getState();
    return state?.running||state?.recording||state?.armed||state?.busy||
      owner?._starting||owner?._recordStarting||owner?._finishing||owner?._stopping;
  }))return true;
  return [megaSynth,psgEventRecorder,pcmEventRecorder].some(owner=>
    owner?.isRecording()||owner?.isRecordingPlaybackActive());
}

function eventRecordingBlocked() {
  return editorChip==='cdda'||codeActive||Boolean(codeControls?.isCodeMode())||switchingAudioOutput||Boolean(referenceRecordingStop)||
    ['loading','playing','seeking'].includes(songTargetState.playback)||isSongChannelTarget()||isLocalChannelTarget();
}

function recordingUnavailableReason() {
  if(editorChip==='cdda')return 'CD-DA uses its track transport or Code; Looper and Event Rec are for the chip instruments.';
  if(codeActive)return 'Stop Code to use Looper or Event Rec.';
  if(codeControls?.isCodeMode())return 'Choose Keyboard to use Looper or Event Rec.';
  if(isLocalChannelTarget())return 'Choose Auto to record your instrument.';
  return 'Pause or Stop the VGM and choose Auto to record your instrument.';
}

function recordingOperationCurrent(epoch,chip=editorChip) {return epoch===recordingEpoch&&chip===editorChip&&!recordingBlocked();}
function activeLooper() {return editorChip==='pcm'?pcmLooper:editorChip==='psg'?psgLooper:looper;}
function eventRecordingOperationCurrent(epoch,chip) {return epoch===recordingEpoch&&chip===editorChip&&!eventRecordingBlocked();}
function eventRecordingSource() {return editorChip==='pcm'?pcmEventRecorder:editorChip==='psg'?psgEventRecorder:megaSynth;}
function canPlayEventRecording(recording) {
  return editorChip==='psg'||editorChip==='pcm'?recording?.commands?.some(command=>command.type==='noteOn'):Boolean(recording?.commands?.length);
}
function releaseEventTakeKeys() {
  if(editorChip==='pcm') {
    for(const channel of pcmPlaybackVoice.getState().heldChannels)pcmPlaybackVoice.noteOff(channel);
    clearInputState();return;
  }
  if(editorChip!=='psg'){stopAllNotes();return;}
  for(const channel of psgPlaybackVoice.getState().heldChannels)psgPlaybackVoice.noteOff(channel);
  clearInputState();
}

function restoreEditorAfterEventPlayback() {
  stopAllNotes();
  synth?.reset();
  applyPatchToVoices();
  updateEventRecordUi();
}

// Stop asynchronous recording/capture before reference audio may start. The
// epoch also invalidates actions that were still waiting for audio readiness.
function stopRecordingForReference({keepCode=false}={}) {
  const epoch=++recordingEpoch;
  // The initial Code Run has already awaited full recording cleanup, and
  // recording cannot start in Code mode. Idle recorder/looper stop methods
  // still release their shared editor chip, so never call them again on Apply.
  if(keepCode&&codeActive)return referenceRecordingStop??Promise.resolve();
  // Idle recorder/looper cleanup also releases shared editor voices. A song
  // or output switch must retire Code behind its fade before touching them.
  if(!keepCode&&codeActive)return stopSynthCode().then(()=>
    epoch===recordingEpoch?stopRecordingForReference():referenceRecordingStop);
  if(psgEventRecorder?.isRecording()) {psgPlaybackVoice.stop();psgEventRecorder.stopRecord();}
  psgEventRecorder?.stopRecordingPlayback();
  if(pcmEventRecorder?.isRecording()) {pcmPlaybackVoice.stop();pcmEventRecorder.stopRecord();}
  pcmEventRecorder?.stopRecordingPlayback();
  const stoppingPsg=psgLooper?.stop();
  const stoppingPcm=pcmLooper?.stop();
  const stoppingCode=keepCode?null:stopSynthCode();
  eventRecordSessionActive=false;
  if(referenceRecordingStop)return stoppingCode?Promise.all([referenceRecordingStop,stoppingCode]):referenceRecordingStop;
  if(!keepCode||!codeActive)stopAllNotes();
  if(megaSynth?.isRecording())megaSynth.stopRecord();
  megaSynth?.stopRecordingPlayback();
  eventRecordSessionActive=false;
  stopLooperAudioPlayback();
  if(loopOutputBus)loopOutputBus.gain.value=0;
  const pending=Promise.all([stoppingPsg,stoppingPcm,stoppingCode,Promise.resolve().then(()=>looper?.stop())]).then(()=>{
    stopLooperAudioPlayback();
    loopSynth?.reset();
    if(!keepCode||!codeActive)stopAllNotes();
  }).finally(()=>{
    if(referenceRecordingStop!==pending)return;
    stopLooperAudioPlayback();
    loopSynth?.reset();
    if(!keepCode||!codeActive){synth?.reset();applyPatchToVoices();}
    referenceRecordingStop=null;
    if(loopOutputBus)loopOutputBus.gain.value=1;
    updateLooperUi();updateEventRecordUi();updateKeyboardAvailability();
  });
  referenceRecordingStop=pending;
  pending.catch(error=>setStatus(`Unable to stop recording: ${error.message}`));
  updateLooperUi();updateEventRecordUi();updateKeyboardAvailability();
  return pending;
}

// A third, lazy keyboard chip keeps audition notes out of the song engine,
// original editor chip, and looper/event recorder. It shares the final output
// and Master level, but has its own mute for release tails at mode changes.
function ensureSongAuditionReady() {
  if (songAuditionReady) return songAuditionReady;
  if (!songAuditionBus) {
    songAuditionBus = audioContext.createGain();
    songAuditionBus.gain.value = 0;
    fmAuditionSourceBus=audioContext.createGain();fmAuditionSourceBus.connect(finalOutputBus);
    songAuditionBus.connect(fmAuditionSourceBus);applySourceMix();
  }
  const candidate = new MegaDriveSynth({audioContext, workletUrl:activeWorkletUrl,
    stereoWidthWorkletUrl:new URL('../js/stereo-width-worklet.js',import.meta.url),
    bitcrusherWorkletUrl:new URL('../js/bitcrusher-worklet.js',import.meta.url),
    ym2612WasmUrl:activeYm2612WasmUrl, outputNode:songAuditionBus, masterVolume});
  songAuditionMegaSynth = candidate;
  songAuditionReady = candidate.start().then(() => {
    if (songAuditionMegaSynth === candidate) applySourceMix();
    return candidate.fm;
  }).catch(error => {
    void candidate.close();
    if (songAuditionMegaSynth === candidate) {
      songAuditionReady = null;
      songAuditionMegaSynth = null;
    }
    throw error;
  });
  return songAuditionReady;
}

function setSongTargetState(next) {
  if(next.source==='local'){
    const changed=songTargetState.source!=='local'||next.target!==songTargetState.target||next.chip!==songTargetState.chip;
    songTargetState=next;
    if(changed){
      syncChannelPresetSelection();
      Promise.resolve().then(restoreLocalPreset).catch(error=>setStatus(error.message));
      if(activeKeys.size||activePointers.size||voices.some(voice=>voice.held))stopAllNotes();
      ++songAuditionGeneration;songAuditionVoice=null;songAuditionSignature='';songAuditionPreparing=false;
      pcmSongAudio.setEnabled(false);if(songAuditionBus)songAuditionBus.gain.value=0;
      updatePitchBend(0);
    }
    pcmAudio.setEnabled(codeActive||editorChip==='pcm');
    updateKeyboardAvailability();updateLooperUi();updateEventRecordUi();return;
  }
  const wasPlaying=['loading','playing','seeking'].includes(songTargetState.playback);
  const startingSeek=next.playback==='seeking'&&songTargetState.playback!=='seeking';
  const recordingStateChanged=next.playback!==songTargetState.playback||next.target!==songTargetState.target;
  const leavingEditor=songTargetState.target==='synth'&&next.target!=='synth'&&next.playback==='paused';
  const channelTarget = next.target !== 'synth' && (next.view?.retained||['loading','playing','paused','seeking'].includes(next.playback));
  const audition = channelTarget && (next.playback === 'paused'||next.view?.retained) ? next.view : null;
  const signature = JSON.stringify([next.chip,channelTarget ? next.target : 'synth', next.playback, next.manualReady,next.psgManualReady,next.pcmManualReady,
    audition?.snapshot.revision, audition?.snapshot.frame,
    audition?.chip==='psg'&&describeSynthPsgSongVoice(audition.snapshot,audition.channel).playable]);
  if (songTargetState.playback !== next.playback) {
    setLoading('song', next.playback === 'loading' ? 'Loading VGM playback…' :
      next.playback === 'seeking' ? 'Seeking VGM…' : null);
  }
  songTargetState = next;
  if(startingSeek||!wasPlaying&&['loading','playing'].includes(next.playback)||leavingEditor)void stopRecordingForReference();
  if(recordingStateChanged){updateLooperUi();updateEventRecordUi();}
  if (signature === songAuditionSignature) {
    if(audition)songAuditionVoice?.update?.(audition.snapshot);
    updateKeyboardAvailability();return;
  }
  songAuditionSignature = signature;
  ++pcmLoadGeneration;
  const generation = ++songAuditionGeneration;
  releaseTabInput();
  if(songAuditionVoice)songAuditionMegaSynth?.fm?.reset();
  songAuditionVoice = null;songAuditionPreparing=false;
  pcmSongAudio.setEnabled(false);
  pcmAudio.setEnabled(codeActive||editorChip==='pcm'&&!channelTarget);
  pcmEventAudio.setEnabled(editorChip==='pcm'&&!channelTarget);
  pcmLoopAudio.setEnabled(editorChip==='pcm'&&!channelTarget);
  if (songAuditionBus) songAuditionBus.gain.value = 0;
  // The wheels are performance state, not part of a captured instrument.
  updatePitchBend(0);
  updateKeyboardAvailability();
  if (!audition) return;
  if(next.chip==='pcm') {
    if(!audition.pcmDraft)return;
    songAuditionPreparing=true;updateKeyboardAvailability();
    void pcmSongAudio.prepare(audioContext,finalOutputBus).then(async pcm=>{
      if(generation!==songAuditionGeneration)return;
      const voice=createSynthPcmVoice({getPcm:()=>pcm,getPitchClock:()=>synth?.clock??YM2612_CLOCK,preset:audition.pcmDraft.preset});
      voice.channel=audition.channel;
      await voice.install();
      if(generation!==songAuditionGeneration)return;
      songAuditionVoice=voice;songAuditionPreparing=false;
      pcmSongAudio.setEnabled(true);pcmControls.update(null);synthFiles?.refresh();updateKeyboardAvailability();
    }).catch(error=>{
      if(generation!==songAuditionGeneration)return;
      songAuditionPreparing=false;updateKeyboardAvailability();
      setStatus(`PCM CH${audition.channel+1} audition failed: ${error.message}`);
    });
    return;
  }
  if (next.chip === 'psg') {
    const description = describeSynthPsgSongVoice(audition.snapshot, audition.channel);
    if (!description.playable) return;
    keyboard.dataset.songAudition = 'loading';
    void psgAudio.prepare(audioContext,performanceOutputBus).then(psg => {
      if (generation !== songAuditionGeneration) return;
      songAuditionVoice = createSynthPsgSongVoice(psg,songTargetState.view.snapshot,audition.channel);
      updateKeyboardAvailability();
    }).catch(error => {
      if (generation !== songAuditionGeneration) return;
      keyboard.dataset.songAudition = 'unavailable';
      setStatus(`PSG audition failed: ${error.message}`);
    });
    return;
  }
  const description = describeSynthSongVoice(audition.snapshot, audition.channel);
  if (!description.playable) return;
  keyboard.dataset.songAudition = 'loading';
  void ensureSongAuditionReady().then(chip => {
    if (generation !== songAuditionGeneration) return;
    const voice = createSynthSongVoice(chip, songTargetState.view.snapshot, audition.channel);
    songAuditionVoice = {...voice, noteOn(...args) {
      songAuditionBus.gain.value = 1;
      voice.noteOn(...args);
    }};
    updateKeyboardAvailability();
  }).catch(error => {
    if (generation !== songAuditionGeneration) return;
    keyboard.dataset.songAudition = 'unavailable';
    setStatus(`CH${audition.channel + 1} audition failed: ${error.message}`);
  });
}

function refreshVisualizerDescription() {
  visualizerDescription.textContent = visualMode === 'envelope' && songLiveView
    ? `${songLiveView.paused ? 'Paused' : songLiveView.following ? 'Live' : 'Frozen'} CH${songLiveView.channel + 1} · written settings · envelope guides${songLiveView.editable?' · edit this song CH':' · read-only'}.`
    : visualDescriptions[visualMode];
}

function setFmSongLiveView(next) {
  const active = Boolean(next);
  const changedMode = active !== Boolean(songLiveView)||Boolean(next?.editable)!==Boolean(songLiveView?.editable);
  const voice = next?.snapshot.channels[next.channel];
  const signature = next ? JSON.stringify([next.channel, next.paused, voice,
    next.snapshot.lfo, next.snapshot.dacEnabled, next.snapshot.channels[2].specialMode,
    next.snapshot.channels[2].specialFrequencies]) : '';
  songLiveView = next;
  if (changedMode) {
    envelopeSelectionRevision++;
    document.querySelector('.synth-editor').dataset.liveView = String(active);
    document.querySelector('.synth-editor').dataset.liveEditable = String(Boolean(next?.editable));
    operatorEnvelopeRoot.querySelector('.operator-envelope-plot').inert = active&&!next.editable;
    for (const wheel of modulationWheels) wheel.disabled = active || editorChip === 'psg';
    synthFiles?.refresh();
  }
  if (signature !== songLiveSignature) {
    songLiveSignature = signature;
    // updateVisual changes only the control's displayed/edit basis. The actual
    // instrument state, original files and keyboard synth remain untouched.
    syncControlsFromState();
    renderAlgorithmDiagram();
    renderChannel3SpecialMonitor();
    operatorEnvelopeView.invalidateOutput();
    drawEnvelopeGuide();
  }
  // The helper also sees transport/follow changes when parameter values stay
  // identical, so Pause / Live Off / CH changes cannot leave a stale pulse.
  liveHighlighter?.update(next);
  refreshVisualizerDescription();
}

const dacScope = document.getElementById('synthDacScope');
const dacStatus = document.getElementById('synthDacStatus');
let heldDacSource = null, dacPeak = 0;
const heldDacSamples = new Float32Array(512);
const fmVisual = document.getElementById('synthFmVisual');
const pwmPanel = document.getElementById('synthChipPwm');
const pwmHint = document.getElementById('synthPwmHint');
const scopeCanvases = {dac:[dacScope.querySelector('canvas')], pwm:[...pwmPanel.querySelectorAll('canvas')]};
const scopeSamples = {dac:[new Float32Array(512)], pwm:[new Float32Array(512), new Float32Array(512)]};
let lastScopeKey = null, lastScopeDraw = -Infinity;
let lastScopeView = null, lastScopeState = null;

let dacScopePort = null, nextDacRequest = 0, codeDacWave = null;
function receiveDacWave(event) {
  if (event.data?.type === 'synth-dac-wave') codeDacWave = event.data;
}
function pollCodeDacScope() {
  const wanted = codeActive && !document.hidden && !document.getElementById('synthChipYm2612').hidden &&
    document.getElementById('synthSongChannelSelect').value === '5' && lastScopeView?.source !== 'vgm' &&
    fmVisual.parentElement.getClientRects().length;
  const port = wanted ? megaSynth?.node?.port : null;
  if (port !== dacScopePort) {
    dacScopePort?.removeEventListener('message', receiveDacWave);
    dacScopePort = port;
    codeDacWave = null;
    nextDacRequest = 0;
    port?.addEventListener('message', receiveDacWave);
  }
  if (port && performance.now() >= nextDacRequest) {
    nextDacRequest = performance.now() + 50;
    port.postMessage({type:'synth-read-dac-wave'});
  }
}

function updateSongScope(view, state) {
  const showDac = document.getElementById('synthSongChannelSelect').value === '5';
  const vgmRunning = ['playing','paused'].includes(state.playback);
  const codeDac = codeActive && !vgmRunning && Boolean(codeDacWave?.enabled);
  const dacEnabled = codeDac || vgmRunning && Boolean(state.liveState?.dacEnabled);
  const source = vgmRunning ? 'vgm/' + state.name : codeActive ? 'code' : null;
  if (heldDacSource !== source || !showDac) {
    heldDacSource = null;
    dacPeak = 0;
  }
  dacScope.hidden = !showDac;
  const kind = !pwmPanel.hidden ? 'pwm' : showDac ? 'dac' : null;
  if (!kind || document.hidden || !scopeCanvases[kind][0].getClientRects().length) return;
  if (kind === 'dac') {
    const status = dacEnabled ? (state.playback === 'paused' ? 'Paused' : 'Live') :
      heldDacSource ? 'Last DAC waveform' : 'Waiting for DAC';
    if (dacStatus.textContent !== status) dacStatus.textContent = status;
    if (!dacEnabled) dacPeak = 0;
  }
  const useCode = kind === 'dac' ? codeDac :
    codeActive && !['playing','paused','seeking','loading'].includes(state.playback);
  const key = useCode ? 'code-' + kind : [kind,state.name,state.playback,state.consumedFrames].join('/');
  const now = performance.now();
  if (!useCode && key === lastScopeKey) return;
  if ((useCode || state.playback === 'playing') && lastScopeKey && now - lastScopeDraw < 50) return;
  lastScopeKey = key;
  lastScopeDraw = now;
  const traces = scopeSamples[kind];
  if (codeDac && kind === 'dac') {
    for (let i=0; i<512; i++) traces[0][i]=codeDacWave.samples[(codeDacWave.cursor+i)%512];
  }
  let available = codeDac && kind === 'dac' ? true : useCode ? codeAudio?.readPwmWave(traces) : ['playing','paused'].includes(state.playback) && songControls?.readWave(kind,state.consumedFrames,traces);
  if (kind === 'dac') {
    const samples = traces[0];
    const span = dacEnabled && available ? Math.max(...samples) - Math.min(...samples) : 0;
    if (span >= dacPeak && span > (heldDacSource ? 0.02 : 0)) {
      heldDacSamples.set(samples);
      heldDacSource = source;
      dacPeak = span;
    }
    if (span < 0.02) {
      dacPeak = 0;
      if (heldDacSource) {
        samples.set(heldDacSamples);
        available = true;
      }
    }
  }
  if (kind === 'pwm') {pwmHint.hidden = Boolean(available);pwmOverviewAvailable=Boolean(available);}
  scopeCanvases[kind].forEach((canvas, lane) => {
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = '#415453';
    ctx.beginPath();
    ctx.moveTo(0,36); ctx.lineTo(canvas.width,36); ctx.stroke();
    if (!available) return;
    ctx.strokeStyle = lane ? '#eea263' : '#70d4c5';
    ctx.beginPath();
    traces[lane].forEach((sample,x) => {
      const y = 36 - 34 * Math.max(-1, Math.min(1,sample));
      if (x) ctx.lineTo(x,y); else ctx.moveTo(x,y);
    });
    ctx.stroke();
  });
}

function setSongLiveView(next, state) {
  lastScopeView = next;
  lastScopeState = state;
  updateSongScope(next, state);
  for(const [chip,id]of [['ym2612','synthChipYm2612'],['psg','synthChipPsg'],['pcm','synthChipPcm']]){
    const waiting=isLocalChannelTarget()&&songTargetState.chip===chip&&!next;
    document.getElementById(id).inert=waiting;
  }
  const hadView=Boolean(songLiveView||songPsgLiveView||songPcmLiveView);
  const hadPsgView=Boolean(songPsgLiveView);
  const hadPsgEditable=Boolean(songPsgLiveView?.editable);
  const previousPcmRam=songPcmLiveView?.snapshot.ram;
  const hadPcmView=Boolean(songPcmLiveView);
  const hadPcmEditable=Boolean(songPcmLiveView?.editable);
  songPsgLiveView=next?.chip==='psg'?next:null;
  songPcmLiveView=next?.chip==='pcm'?next:null;
  setFmSongLiveView(next?.chip==='ym2612'?next:null);
  const psgChannel=songPsgLiveView?.snapshot.channels[songPsgLiveView.channel];
  const psgPreset=psgChannel?.selectedAttenuation===undefined?psgChannel?.preset:
    {...psgChannel.preset,attenuation:psgChannel.selectedAttenuation};
  const signature=psgPreset?JSON.stringify([songPsgLiveView.channel,psgPreset,songPsgLiveView.snapshot.channels[songPsgLiveView.channel].period,songPsgLiveView.editable,songPsgLiveView.paused]):'';
  const hardwarePlayback=Boolean(isPsgSongPlaying());
  if(signature!==songPsgLiveSignature||hadPsgView&&!songPsgLiveView||hardwarePlayback!==psgControlHardwarePlayback) {
    songPsgLiveSignature=signature;
    psgControlHardwarePlayback=hardwarePlayback;
    psgControls?.update(psgPreset);
  }
  psgLiveHighlighter?.update(songPsgLiveView);
  if(hadPsgView!==Boolean(songPsgLiveView)||hadPsgEditable!==Boolean(songPsgLiveView?.editable))synthFiles?.refresh();
  const pcmObserving=isSongChannelTarget()&&songTargetState.chip==='pcm';
  const pcmSignature=songPcmLiveView?JSON.stringify([songPcmLiveView.channel,songPcmLiveView.snapshot.clockHz,songPcmLiveView.snapshot.enabled,
    songPcmLiveView.snapshot.channels[songPcmLiveView.channel],songPcmLiveView.editable,songPcmLiveView.paused]):
    pcmObserving?`unavailable:${songTargetState.target}:${songTargetState.playback}`:'';
  if(pcmSignature!==songPcmLiveSignature||previousPcmRam!==songPcmLiveView?.snapshot.ram||hadPcmView&&!songPcmLiveView) {
    songPcmLiveSignature=pcmSignature;
    pcmControls?.update(pcmDraftVoice()?null:songPcmLiveView?{...createSynthPcmSongDisplay(songPcmLiveView.snapshot,songPcmLiveView.channel),
      editable:songPcmLiveView.editable,referenceStep:songPcmLiveView.snapshot.channels[songPcmLiveView.channel].referenceStep}:
      pcmObserving?{preset:null,frames:0,channel:Number(String(songTargetState.target).split(':')[1]),
        volume:0,panLeft:0,panRight:0,step:0,sourceLoopStart:0,
        reason:'No RF5C164 PCM snapshot at this position.'}:null);
  }
  pcmLiveHighlighter?.update(songPcmLiveView);
  if(hadPcmView!==Boolean(songPcmLiveView)||hadPcmEditable!==Boolean(songPcmLiveView?.editable))synthFiles?.refresh();
  document.querySelector('.synth-editor').dataset.liveView=String(isSongChannelTarget()||isLocalChannelTarget());
  document.querySelector('.synth-editor').dataset.liveEditable=String(Boolean(next?.editable));
  const mode=isSongChannelTarget()||isLocalChannelTarget()?(songTargetState.chip??'ym2612'):'editor';
  if(mode!==songObservationMode) {songObservationMode=mode;refreshChipAvailability();}
}

function formatLooperProgress(
  state
) {
  if (
    !state.running ||
    state.loopLength === null ||
    !audioContext
  ) {
    return null;
  }

  const elapsed =
    Math.max(0,audioContext.currentTime -
    (state.loopStartedAt ?? 0));
  const wrapped =
    ((elapsed % state.loopLength) +
      state.loopLength) %
    state.loopLength;
  const percent =
    Math.floor(
      (wrapped / state.loopLength) * 100
    );
  const unitLabel =
    `Loop(${state.unitCount})`;

  return `${unitLabel} ${state.loopLength.toFixed(2)}s ${percent}%`;
}

function updateLooperUi() {
  const looper=activeLooper();
  const blocked=recordingBlocked();
  if(looperStateRoot)looperStateRoot.title=editorChip==='pcm'?'Software Looper · each layer keeps its recorded PCM and settings in this session.':'';
  if(looperStartButton) {
    looperStartButton.disabled=blocked;
    looperStartButton.title=blocked?recordingUnavailableReason():editorChip==='pcm'?'Software Looper · overdub independent PCM layers; retained in memory for this session.':'';
  }
  if(looperRecordButton)looperRecordButton.disabled=blocked;
  if (!looper) {
    if (looperStateRoot) {
      looperStateRoot.textContent =
        "Looper idle.";
    }
    if (looperStartButton) {
      looperStartButton.textContent =
        "Looper Start";
    }
    if (looperRecordButton) {
      looperRecordButton.hidden =
        true;
      looperRecordButton.textContent =
        "Record [Space]";
    }
    if (looperStopButton) {
      looperStopButton.textContent =
        "Undo";
      looperStopButton.disabled =
        true;
    }
    looperClearButton &&
      (looperClearButton.disabled =
        true);
    looperRecordButton?.classList.remove(
      "is-selected"
    );
    return;
  }

  const state = looper.getState();
  if(looperRecordButton)looperRecordButton.disabled=blocked||Boolean(state.busy);
  const progressText =
    formatLooperProgress(state);

  if (looperStateRoot) {
    if (state.busy) {
      looperStateRoot.textContent='Preparing loop…';
    } else if (state.recording) {
      looperStateRoot.textContent =
        progressText
          ? `${progressText} REC`
          : state.loopLength === null
            ? "Recording first loop..."
            : "Recording...";
    } else if (progressText) {
      looperStateRoot.textContent =
        progressText;
    } else if (state.running) {
      looperStateRoot.textContent =
        state.loopLength === null
          ? "Loop pending..."
          : `Loop ${state.loopLength.toFixed(2)}s`;
    } else {
      looperStateRoot.textContent =
        state.unitCount > 0
          ? `Loop ${state.loopLength?.toFixed(2) ?? "0.00"}s`
          : "Looper idle.";
    }
  }

  if (looperStartButton) {
    looperStartButton.textContent =
      state.running
        ? "Looper Stop"
        : "Looper Start";
  }
  if (looperRecordButton) {
    looperRecordButton.hidden =
      !state.running;
    looperRecordButton.textContent =
      state.recording
        ? "Stop [Space]"
        : "Record [Space]";
  }
  if (looperStopButton) {
    looperStopButton.textContent =
      "Undo";
    looperStopButton.disabled =
      !state.canUndo &&
      !state.recording;
  }
  looperClearButton &&
    (looperClearButton.disabled =
      state.unitCount === 0 &&
      !state.recording && !state.rendering);

  looperRecordButton?.classList.toggle(
    "is-selected",
    state.recording
  );
}

function updateEventRecordUi() {
  const dedicated=editorChip==='psg'||editorChip==='pcm';
  const recordingSource =
    eventRecordingSource();
  const recording =
    (dedicated?null:recordingSource?.exportRecording?.()) ??
    null;
  const isRecording =
    recordingSource?.isRecording?.() ??
    false;
  const isPlaying =
    recordingSource?.isRecordingPlaybackActive?.() ??
    false;
  const commandCount =
    dedicated?(recordingSource?.commandCount??0):(recording?.commands?.length??0);

  if (eventRecordStartButton) {
    eventRecordStartButton.disabled=eventRecordingBlocked();
    eventRecordStartButton.title=eventRecordingBlocked()?recordingUnavailableReason():
      editorChip==='pcm'?'Software Event Rec · records notes, samples and sound-setting changes.':'';
    eventRecordStartButton.textContent =
      eventRecordSessionActive
        ? "Event Rec Stop"
        : "Event Rec Start";
  }

  if (eventRecordStopButton) {
    eventRecordStopButton.hidden =
      !eventRecordSessionActive;
    eventRecordStopButton.disabled =
      !eventRecordSessionActive||eventRecordingBlocked();
    eventRecordStopButton.textContent =
      isRecording
        ? "Stop [Space]"
        : "Record [Space]";
  }

  if (eventRecordPlayButton) {
    eventRecordPlayButton.disabled =
      !recordingSource ||
      eventRecordingBlocked() ||
      isRecording ||
      !(dedicated?recordingSource?.hasNotes:canPlayEventRecording(recording));
    eventRecordPlayButton.textContent =
      isPlaying
        ? "Stop Play"
        : "Play";
  }

  if (eventRecordExportButton) {
    eventRecordExportButton.disabled =
      !recordingSource ||
      isRecording ||
      commandCount === 0;
  }
  if(eventRecordImportInput)eventRecordImportInput.disabled=eventRecordingBlocked()||isRecording;

  if (eventRecordStateRoot) {
    eventRecordStateRoot.title=editorChip==='pcm'?'Software performance recording · includes PCM samples and settings.':'';
    if (isRecording) {
      eventRecordStateRoot.textContent =
        `Event: REC ${commandCount}`;
    } else if (isPlaying && dedicated) {
      eventRecordStateRoot.textContent=`Event: LOOP ${commandCount}`;
    } else if (
      eventRecordSessionActive
    ) {
      eventRecordStateRoot.textContent =
        commandCount > 0
          ? `Event: ready ${commandCount}`
          : "Event: ready";
    } else if (commandCount > 0) {
      eventRecordStateRoot.textContent =
        isPlaying
          ? `Event: LOOP ${commandCount}`
          : `Event: ${commandCount} cmds`;
    } else {
      eventRecordStateRoot.textContent =
        "Event: none";
    }
  }
}

function buildEventPlaybackOptions() {
  if(editorChip==='psg'||editorChip==='pcm')return {loop:true,ignorePatch:eventRecordIgnoreOperators.checked};
  return {
    loop: true,
    get ignoreOperators() {
      return (
        eventRecordIgnoreOperators?.checked ===
        true
      );
    },
    get ignorePatch() {
      return this.ignoreOperators;
    },
    get reset() {
      return !this.ignoreOperators;
    },
  };
}

async function playEventSource(source,recording=null) {
  const epoch=recordingEpoch,chip=editorChip;
  try {
    const loop=activeLooper();
    if(loop?.running) {
      await loop.stop();
      if(!eventRecordingOperationCurrent(epoch,chip))return null;
      stopAllNotes();
    }
    return await source.playRecording(recording,buildEventPlaybackOptions());
  }
  catch(error) {
    if(error.name!=='AbortError')setStatus(`Event playback failed: ${error.message}`);
    return null;
  } finally {updateEventRecordUi();}
}

async function runLooperAction(action) {
  try {return await action();}
  catch(error) {
    if(error.name!=='AbortError')setStatus(`Looper operation failed: ${error.message}`);
    updateLooperUi();return null;
  }
}

function handleLooperStateChange(
  detail
) {
  updateLooperUi();
  if(detail.reason==='record-error'||detail.reason==='error') {
    setStatus(`Unable to prepare ${detail.chip==='pcm'?'PCM':'PSG'} loop: ${detail.error?.message??detail.error??'Unknown error'}`);
    return;
  }

  if (
    detail.reason ===
      "record-finish" &&
    detail.auto
  ) {
    setStatus(
      `${detail.unit?.id ?? "Unit"} reached the loop end and stopped automatically.`
    );
    return;
  }

  if (
    detail.reason ===
    "record-empty"
  ) {
    setStatus(
      "No notes were played. Empty loop unit was discarded."
    );
    return;
  }

  if (
    detail.reason ===
    "record-carry"
  ) {
    setStatus(
      "No notes yet. Recording continues into the next loop."
    );
    return;
  }

  if (
    detail.reason ===
    "record-cancel"
  ) {
    setStatus(
      "Recording canceled."
    );
  }
}

async function toggleEventRecordSession() {
  if(eventRecordingBlocked())return;
  ++recordingEpoch;
  ++eventImportGeneration;
  if(!eventRecordSessionActive&&activeLooper()?.running)void activeLooper().stop();
  const epoch=recordingEpoch,chip=editorChip;
  await ensureAudioReady();
  if(!eventRecordingOperationCurrent(epoch,chip))return;
  const source=eventRecordingSource();

  if (!source) {
    return;
  }

  if (
    !eventRecordSessionActive &&
    activeLooper()?.running
  ) {
    updateLooperUi();
    updateEventRecordUi();
    setStatus(
      "Stopping looper..."
    );
    await activeLooper().stop();
    if(!eventRecordingOperationCurrent(epoch,chip))return;
    stopAllNotes();
  }

  if (eventRecordSessionActive) {
    if (source.isRecording()) {
      releaseEventTakeKeys();
      const recording =
        source.stopRecord();
      if (
        canPlayEventRecording(recording)
      ) {
        const played=await playEventSource(source,recording);
        if(!eventRecordingOperationCurrent(epoch,chip))return;
        if(!played) {eventRecordSessionActive=false;updateLooperUi();updateEventRecordUi();return;}
      }
    }

    eventRecordSessionActive =
      false;
    updateLooperUi();
    updateEventRecordUi();
    setStatus(
      "Event record mode stopped."
    );
    return;
  }

  eventRecordSessionActive = true;
  updateLooperUi();
  updateEventRecordUi();
  setStatus(
    "Event record mode ready. Press Record [Space]."
  );
}

async function toggleEventTakeRecording() {
  if(eventRecordingBlocked())return;
  ++eventImportGeneration;
  const epoch=recordingEpoch,chip=editorChip;
  await ensureAudioReady();
  if(!eventRecordingOperationCurrent(epoch,chip))return;
  const source=eventRecordingSource();

  if (
    !source ||
    !eventRecordSessionActive
  ) {
    setStatus(
      "Start Event Rec first."
    );
    return;
  }

  if (source.isRecording()) {
    releaseEventTakeKeys();
    const recording =
      source.stopRecord();
    if (
      canPlayEventRecording(recording)
    ) {
      const played=await playEventSource(source,recording);
      if(!eventRecordingOperationCurrent(epoch,chip))return;
      if(!played)return;
    }
    updateEventRecordUi();
    setStatus(
      canPlayEventRecording(recording)?`Event recording stopped. ${recording.commands.length} commands looping.`:"No notes were played. Empty event take kept silent."
    );
    return;
  }

  stopAllNotes();if(chip!=='psg'&&chip!=='pcm')applyPatchToVoices();
  source.startRecord();
  updateEventRecordUi();
  setStatus(
    "Event recording started."
  );
}

async function playEventRecording() {
  if(eventRecordingBlocked())return;
  ++recordingEpoch;
  ++eventImportGeneration;
  if(activeLooper()?.running)void activeLooper().stop();
  const epoch=recordingEpoch,chip=editorChip;
  await ensureAudioReady();
  if(!eventRecordingOperationCurrent(epoch,chip))return;
  const source=eventRecordingSource();

  if (!source) {
    return;
  }

  if (
    source.isRecordingPlaybackActive()
  ) {
    source.stopRecordingPlayback();
    updateEventRecordUi();
    setStatus(
      "Event playback stopped."
    );
    return;
  }

  const recording =
    await playEventSource(source);
  if(!eventRecordingOperationCurrent(epoch,chip))return;
  if(!recording)return;
  updateEventRecordUi();
  setStatus(
    `Playing recorded event stream (${recording?.commands?.length ?? 0} commands) in a loop.`
  );
}

function exportEventRecording() {
  const source=eventRecordingSource();
  if (!source) {
    return;
  }

  const recording =
    source.exportRecording();

  if (!recording) {
    setStatus(
      "No event recording to export."
    );
    return;
  }

  const blob =
    new Blob(
      [
        JSON.stringify(
          recording,
          null,
          2
        ),
      ],
      {
        type: "application/json",
      }
    );
  const url =
    URL.createObjectURL(blob);
  const anchor =
    document.createElement("a");
  anchor.href = url;
  anchor.download =
    editorChip==='pcm'?'tetorica-pcm-recording.json':editorChip==='psg'?'tetorica-psg-recording.json':'megasynth-recording.json';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
  setStatus(
    `Exported ${recording.commands?.length ?? 0} event commands.`
  );
}

async function importEventRecording(
  event
) {
  if(eventRecordingBlocked()||eventRecordingSource()?.isRecording())return;
  const epoch=recordingEpoch,chip=editorChip;
  const [file] =
    event.target.files || [];

  if (!file) {
    return;
  }
  event.target.value='';
  const generation=++eventImportGeneration;
  const current=()=>generation===eventImportGeneration&&eventRecordingOperationCurrent(epoch,chip);

  try {
    if(chip==='pcm'&&file.size>PCM_RECORDING_MAX_JSON_BYTES)throw Error(`PCM recording exceeds ${PCM_RECORDING_MAX_JSON_BYTES/1024/1024} MiB.`);
    await ensureAudioReady();
    if(!current())return;
    const source=eventRecordingSource();
    const text =
      await file.text();
    if(!current())return;
    const recording =
      JSON.parse(text);
    source?.importRecording(
      recording
    );
    source?.stopRecordingPlayback();
    updateEventRecordUi();
    setStatus(
      `Imported event recording: ${file.name}.`
    );
  } catch (error) {
    if(current())setStatus(
      `Failed to import event recording: ${error.message}`
    );
  } finally {
    if (eventRecordImportInput&&generation===eventImportGeneration) {
      eventRecordImportInput.value =
        "";
    }
  }
}

async function startLooperAudioCapture() {
  if (!audioContext) {
    return;
  }

  if (currentLooperCapture) {
    return;
  }

  const captureId =
    `capture-${nextLooperCaptureId}`;
  nextLooperCaptureId += 1;
  const capture = {
    captureId,
    leftChunks: [],
    rightChunks: [],
    frameCount: 0,
  };
  currentLooperCapture = capture;
}

function copyLooperCaptureChunk(
  capture,
  inputBuffer
) {
  if (!capture) {
    return;
  }

  const channelCount =
    Math.min(
      2,
      inputBuffer.numberOfChannels
    );

  if (channelCount <= 0) {
    return;
  }

  const left =
    new Float32Array(
      inputBuffer.getChannelData(0)
    );
  const right =
    channelCount >= 2
      ? new Float32Array(
          inputBuffer.getChannelData(1)
        )
      : new Float32Array(left);

  capture.leftChunks.push(left);
  capture.rightChunks.push(right);
  capture.frameCount +=
    Math.min(
      left.length,
      right.length
    );
}

function buildLooperCaptureAudioResult(
  capture
) {
  if (
    !audioContext ||
    !capture ||
    capture.frameCount <= 0
  ) {
    return null;
  }

  const audio =
    audioContext.createBuffer(
      2,
      capture.frameCount,
      audioContext.sampleRate
    );
  const leftData =
    audio.getChannelData(0);
  const rightData =
    audio.getChannelData(1);

  let writeOffset = 0;
  for (const chunk of capture.leftChunks) {
    leftData.set(chunk, writeOffset);
    writeOffset += chunk.length;
  }

  writeOffset = 0;
  for (const chunk of capture.rightChunks) {
    rightData.set(chunk, writeOffset);
    writeOffset += chunk.length;
  }

  return {
    audio,
    audioDuration:
      audio.duration,
  };
}

async function stopLooperAudioCapture() {
  if (!currentLooperCapture) {
    return null;
  }

  const capture =
    currentLooperCapture;
  currentLooperCapture = null;
  return buildLooperCaptureAudioResult(
    capture
  );
}

function scheduleLooperAudioPlayback(
  unit,
  startTime
) {
  if (
    !audioContext ||
    !loopOutputBus ||
    !unit.audio
  ) {
    return;
  }

  const source =
    audioContext.createBufferSource();
  source.buffer = unit.audio;
  source.connect(loopOutputBus);
  const unitId =
    unit.id ?? "__unknown__";
  const unitSources =
    activeLoopAudioSources.get(
      unitId
    ) ?? new Set();

  source.addEventListener(
    "ended",
    () => {
      unitSources.delete(source);
      if (unitSources.size === 0) {
        activeLoopAudioSources.delete(
          unitId
        );
      }
      source.disconnect();
    }
  );

  unitSources.add(source);
  activeLoopAudioSources.set(
    unitId,
    unitSources
  );
  const scheduledTime =
    Math.max(
      audioContext.currentTime +
        0.01,
      startTime
    );
  source.start(scheduledTime);
}

function stopLooperAudioPlayback(
  unit = null
) {
  const unitId =
    typeof unit === "string"
      ? unit
      : unit?.id ?? null;

  if (unitId !== null) {
    const unitSources =
      activeLoopAudioSources.get(
        unitId
      );

    if (!unitSources) {
      return;
    }

    for (const source of unitSources) {
      try {
        source.stop();
      } catch (_error) {
        // no-op
      }
      source.disconnect();
    }

    activeLoopAudioSources.delete(
      unitId
    );
    return;
  }

  for (const unitSources of activeLoopAudioSources.values()) {
    for (const source of unitSources) {
      try {
        source.stop();
      } catch (_error) {
        // no-op
      }
      source.disconnect();
    }
  }

  activeLoopAudioSources.clear();
}

function setupLooperCaptureTap() {
  if (
    !audioContext ||
    !liveOutputBus ||
    looperCaptureTapNode
  ) {
    return;
  }

  looperCaptureTapNode =
    audioContext.createScriptProcessor(
      2048,
      2,
      2
    );
  looperCaptureSilentGain =
    audioContext.createGain();
  looperCaptureSilentGain.gain.value =
    0;

  looperCaptureTapNode.onaudioprocess =
    (event) => {
      if (!currentLooperCapture) {
        return;
      }

      copyLooperCaptureChunk(
        currentLooperCapture,
        event.inputBuffer
      );
    };

  liveOutputBus.connect(
    looperCaptureTapNode
  );
  looperCaptureTapNode.connect(
    looperCaptureSilentGain
  );
  looperCaptureSilentGain.connect(
    audioContext.destination
  );
}

function updateKeyboardAvailability() {
  const dacControl=commonControls.get('dacEnabled');
  if(dacControl)dacControl.element.inert=Boolean(songLiveView)||isFmSongPlaying();
  const channel = isSongChannelTarget();
  const isInitializing = audioInitStarted && !synth || (channel?songAuditionPreparing:editorChip === 'psg' && psgAudio.isPreparing() || editorChip==='pcm'&&(pcmAudio.isPreparing()||pcmAudio.getPcm()&&!pcmPlaybackVoice.isReady()));

  keyboard.classList.toggle(
    "is-loading",
    isInitializing
  );

  prepareOverlay?.classList.toggle(
    "is-visible",
    isInitializing
  );
  prepareOverlay?.setAttribute(
    "aria-hidden",
    String(!isInitializing)
  );
  const enabled = isPerformanceInputEnabled();
  const manual=isReferenceKeyboard();
  keyboard.dataset.channelSource=isLocalChannelTarget()?'local':channel?'vgm':'auto';
  keyboard.dataset.channelTarget=String(songTargetState.target);
  keyboard.dataset.songAudition = manual?(enabled?'live':'unavailable'):!channel ? 'off' : songAuditionVoice ? 'ready' : songAuditionPreparing?'loading':'unavailable';
  keyboard.setAttribute('aria-disabled', String(!enabled));
  const targetName = songTargetState.chip === 'psg'
    ? ['Tone 1','Tone 2','Tone 3','Noise'][Number(String(songTargetState.target).split(':')[1])]
    : songTargetState.chip==='pcm'?`PCM CH${Number(String(songTargetState.target).split(':')[1])+1}`:`CH${songTargetState.target + 1}`;
  keyboard.setAttribute('aria-label', isLocalChannelTarget()?`${targetName} keyboard · ${codeActive?'Code':'Normal'} physical channel`:channel
    ? `${targetName} keyboard${manual&&enabled?' · writes into the playing song':songAuditionVoice ? ' audition' : ' unavailable; pause the song to audition this channel'}`
    : editorChip==='cdda'?'CD-DA keyboard · selected stereo track at original rate':editorChip==='pcm'?'Mega CD PCM 8-channel keyboard':editorChip === 'psg' ? `Sega PSG ${psgVoice.getSettings().source} keyboard` : 'Synth keyboard');
  keyboard.classList.toggle('is-song-unavailable', !enabled);
}

function rebuildFretboardLayout() {
  fretboardLayout =
    createFretboardLayout({
      state: fretboardState,
      octave: keyboardOctave,
      getClock: () => synth?.clock ?? YM2612_CLOCK,
    });
}

function appendOutputEnvelopePoints(
  rmsValues
) {
  const heldVoiceCount = voices.filter(
    (voice) => voice.held
  ).length;
  const anyVoiceHeld =
    heldVoiceCount > 0;
  let chunkPeak = 0;

  if (
    heldVoiceCount >
    outputEnvelopeHeldVoicePeak
  ) {
    outputEnvelopeHeldVoicePeak =
      heldVoiceCount;
  }

  for (const value of rmsValues) {
    if (value > chunkPeak) {
      chunkPeak = value;
    }
  }

  const treatAsSilentTail =
    !anyVoiceHeld &&
    chunkPeak <
      OUTPUT_ENVELOPE_SILENCE_FLOOR * 2;

  for (const value of rmsValues) {
    const nextValue =
      treatAsSilentTail ? 0 : value;
    outputEnvelopeHistory.push(nextValue);
  }

  while (
    outputEnvelopeHistory.length >
    OUTPUT_ENVELOPE_HISTORY_SIZE
  ) {
    outputEnvelopeHistory.shift();
  }
  operatorEnvelopeView.invalidateOutput();
}

function applyPatchToVoices(preset=appliedFmPreset()) {
  if (!synth) {
    return;
  }

  const modulation = modulationSettings({...commonState,lfoEnabled:preset.lfo?.enabled??false,lfoFrequency:preset.lfo?.frequency??0,pms:preset.pms??0}, modulationWheelValue);
  const special=preset.capturedVoice??(!isDeferredAuthorEdit()||!currentPerformanceVoice?{specialMode:channel3SpecialState.enabled,specialFrequencies:channel3SpecialState.frequencies}:null);
  const specialFrequencies=special?.specialMode?special.specialFrequencies:channel3SpecialState.frequencies;
  synth.setLfo(modulation.lfoEnabled, modulation.lfoFrequency);
  synth.setDacEnabled(
    commonState.dacEnabled
  );
  synth.setChannel3SpecialMode(
    Boolean(special?.specialMode)
  );

  for (
    let operator = 0;
    operator < 4;
    operator += 1
  ) {
    const frequency =
      specialFrequencies[operator];
    synth.setChannel3SpecialFrequency(
      operator,
      frequency.block,
      frequency.fnum
    );
  }

  synth.setFrequency(
    2,
    specialFrequencies[3].block,
    specialFrequencies[3].fnum
  );

  for (
    let channel = 0;
    channel < VOICE_COUNT;
    channel += 1
  ) {
    for (const operator of OPERATOR_NUMBERS) {
      synth.setOperator(
        channel,
        displayOperatorToApiOperator(
          operator
        ),
        {
          ...(preset.operators?.[preset.operators?.[0]!==undefined?operator-1:operator]??DEFAULT_OPERATOR_STATE),
        }
      );
    }

    synth.setAlgo(
      channel,
      preset.algorithm,
      preset.feedback
    );

    synth.setPan(
      channel,
      preset.pan?.left??true,
      preset.pan?.right??true,
      preset.ams??0,
      modulation.pms
    );
  }
  updatePitchBend(pitchBendSemitones * 500);
}

function syncControlsFromState() {
  const preset = songLiveView?.snapshot.channels[songLiveView.channel].preset;
  const common = preset ? {...preset, lfoEnabled:preset.lfo.enabled, lfoFrequency:preset.lfo.frequency,
    dacEnabled:songLiveView.snapshot.dacEnabled} : commonState;
  const operators = preset?.operators ?? operatorStates;
  for (const config of COMMON_PARAM_DEFS) {
    commonControls
      .get(config.id)
      ?.updateVisual(
        common[config.id]
      );
  }

  for (const operator of OPERATOR_NUMBERS) {
    const rowControls =
      operatorControls.get(operator);

    for (const config of OPERATOR_PARAM_DEFS) {
      rowControls
        ?.get(config.id)
        ?.updateVisual(
          operators[operator][
            config.id
          ]
        );
    }
  }

  if (presetSelect) {
    syncChannelPresetSelection();
  }

  syncOperatorGates();
  syncChannel3SpecialControls();
  // DAC/mode controls change chip-wide playback policy rather than the viewed
  // instrument. Leave them under the VGM program while editing a song CH.
  const dacControl=commonControls.get('dacEnabled');
  if(dacControl)dacControl.element.inert=Boolean(songLiveView)||isFmSongPlaying();
}

function updateTfiSummary() {
  if (!tfiSummary) {
    return;
  }

  if (!importedTfiName) {
    tfiSummary.textContent =
      synthProject.listTones().length
        ? `${synthProject.listTones().length} instruments in Cassette`
        : "Drop VGM / VGZ / S98 / TFI / VGI anywhere to load.";
    return;
  }

  tfiSummary.textContent =
    `TFI/VGI: ${importedTfiName}`;
}

function applyPresetState(
  presetName
) {
  const preset = presetName.startsWith('vfs:')
    ? synthProject.readTone(presetName.slice(4)).preset
    : Object.hasOwn(PCM_BUILTIN_SHAPES,presetName) ? createPcmBuiltinPreset(PCM_BUILTIN_SHAPES[presetName]) : presetName === 'psg-default' ? createPsgPreset({}) : FM_PRESETS[presetName];

  if (!preset) {
    return;
  }

  applyPresetData(preset, presetName);
}

function applyPresetData(preset, presetName, {restoreEditor=false}={}) {
  const kind = isPcmPreset(preset)?'pcm':isPsgPreset(preset) ? 'psg' : 'fm';
  const psgPreset = kind === 'psg' ? normalizePsgPreset(preset) : null;
  const pcmPreset=kind==='pcm'?normalizePcmPreset(preset):null;
  if (kind !== activeInstrumentKind&&!codeActive) stopAllNotes();
  activeInstrumentKind = kind;
  selectEditorChip(editorButtonForKind(kind));
  // A chosen preset is the authored Auto instrument, including when a local
  // physical CH was being inspected. Keep Code / VGM running and choose the
  // preset's chip first; restoring an editor tab alone must retain its target.
  if(!restoreEditor) {
    songControls?.selectChip(editorChip);
    songControls?.selectTarget('synth');
  }
  if(kind==='pcm') {
    ++pcmLoadGeneration;
    // Explicit reload also replaces Code-owned RAM when this is the same
    // authored preset. A passive tab restore must leave that RAM untouched.
    if(!restoreEditor||JSON.stringify(pcmVoice.getPreset())!==JSON.stringify(pcmPreset)) {
      pcmVoice.setPreset(pcmPreset);if(!isDeferredAuthorEdit())applyPcmAuthorPreset(pcmPreset,{force:!restoreEditor});
    }
    currentPcmPresetName=presetName;pcmPresetSelect.value=presetName;pcmControls.update();
    if(audioContext)void ensureAudioReady({announce:false}).catch(error=>setStatus(`PCM audio: ${error.message}`));
    return;
  }
  if (kind === 'psg') {
    psgVoice.setSettings({tone3Period:undefined,...psgPreset.settings});
    if(!isDeferredAuthorEdit())applyPsgAuthorPreset(psgPreset);
    currentPsgPresetName = presetName;
    psgPresetSelect.value = presetName;
    psgControls.update();
    if(!restoreEditor&&!isDeferredAuthorEdit())forwardAuthorPsgSettings(psgPreset.settings);
    return;
  }
  envelopeSelectionRevision++;
  currentPresetName = presetName;
  importedTfiName = presetName.startsWith('vfs:') ? presetName.split('/').pop() : '';
  currentPresetPan = {...(preset.pan ?? {left:true, right:true})};
  currentPresetB4 = preset.b4 ?? 0xc0;
  const hadPerformanceVoice=Boolean(currentPerformanceVoice);
  currentPerformanceVoice=preset.capturedVoice?structuredClone(preset.capturedVoice):null;
  if(currentPerformanceVoice) {
    channel3SpecialState.enabled=currentPerformanceVoice.specialMode;
    if(currentPerformanceVoice.specialMode)channel3SpecialState.frequencies=structuredClone(currentPerformanceVoice.specialFrequencies);
  } else if(hadPerformanceVoice)channel3SpecialState.enabled=false;
  commonState.algorithm =
    preset.algorithm ?? 7;
  commonState.feedback =
    preset.feedback ?? 0;
  commonState.ams =
    preset.ams ?? 0;
  commonState.pms =
    preset.pms ?? 0;
  commonState.lfoEnabled = preset.lfo?.enabled ?? false;
  commonState.lfoFrequency = preset.lfo?.frequency ?? 0;

  // Built-in presets use 0-based arrays; imported TFI/VGI and saved
  // Synth snapshots use logical operator numbers 1..4.
  const operators = preset.operators ?? {};
  const operatorIndexOffset = operators[0] !== undefined ? 0 : 1;
  for (const operator of OPERATOR_NUMBERS) {
    const nextOperator =
      operators[operator - 1 + operatorIndexOffset] ??
      {};

    operatorStates[operator] = {
      ...DEFAULT_OPERATOR_STATE,
      ...nextOperator,
      am: nextOperator.am ?? false,
    };
  }

  syncControlsFromState();
  operatorEnvelopeView.invalidate();
  updateTfiSummary();
  renderAlgorithmDiagram();
  drawEnvelopeGuide();

  // Returning to an editor tab restores its authoring UI. Its chip is already
  // present during Code, including any live code register and CH3 pitch edits.
  if (synth&&!restoreEditor&&!isDeferredAuthorEdit()) {
    applyPatchToVoices();
  }
  if(!restoreEditor&&!isDeferredAuthorEdit()&&isFmSongPlaying()) {
    const patch=buildCurrentPresetState();
    for(let channel=0;channel<VOICE_COUNT;channel++)songControls.applyFmPreset(channel,{...patch,keyMask:patch.capturedVoice?.keyMask??15});
  }
  updateLooperUi();
  updateEventRecordUi();
}

function buildCurrentPresetState() {
  const preset = {
    algorithm:
      commonState.algorithm,
    feedback:
      commonState.feedback,
    ams: commonState.ams,
    pms: commonState.pms,
    pan: {...currentPresetPan},
    b4: (currentPresetB4 & 0x08) | (currentPresetPan.left ? 0x80 : 0) | (currentPresetPan.right ? 0x40 : 0) | (commonState.ams << 4) | commonState.pms,
    lfo: {
      enabled:
        commonState.lfoEnabled,
      frequency:
        commonState.lfoFrequency,
    },
    operators: {},
  };
  if(currentPerformanceVoice)preset.capturedVoice={keyMask:currentPerformanceVoice.keyMask,
    specialMode:channel3SpecialState.enabled,
    specialFrequencies:channel3SpecialState.enabled?structuredClone(channel3SpecialState.frequencies):[]};

  for (const operator of OPERATOR_NUMBERS) {
    // TFI's preset encoder uses logical operator labels 1..4.
    preset.operators[operator] = {
      ...operatorStates[operator],
    };
  }

  return preset;
}

function buildCurrentInstrumentState() {
  return activeInstrumentKind==='pcm'?pcmVoice.getPreset():activeInstrumentKind === 'psg' ? createPsgPreset(psgVoice.getSettings()) : buildCurrentPresetState();
}

function buildLooperPatchSnapshot() {
  const preset=appliedFmPreset(),modulation=appliedFmModulation();
  const operatorOffset=preset.operators[0]===undefined?1:0;
  return {
    algorithm:
      preset.algorithm,
    feedback:
      preset.feedback,
    ams: preset.ams,
    pms: modulation.pms,
    lfoEnabled:
      modulation.lfoEnabled,
    lfoFrequency:
      modulation.lfoFrequency,
    dacEnabled:
      commonState.dacEnabled,
    pan: {...preset.pan},
    capturedVoice:getCurrentPerformanceVoice()?structuredClone(getCurrentPerformanceVoice()):null,
    operators: [
      {
        ...preset.operators[operatorOffset],
      },
      {
        ...preset.operators[1+operatorOffset],
      },
      {
        ...preset.operators[2+operatorOffset],
      },
      {
        ...preset.operators[3+operatorOffset],
      },
    ],
  };
}

function applyLooperPatchToChannel(
  patch,
  channel
) {
  applySynthLooperPatch(loopSynth,patch,channel);
}

function renderAlgorithmDiagram() {
  if (!envelopeDescription) {
    return;
  }

  const view = songLiveView?.snapshot.channels[songLiveView.channel].preset ?? commonState;
  const algorithm = view.algorithm;
  const feedback = view.feedback;
  const description =
    ALGORITHM_DESCRIPTIONS[
      algorithm
    ] || `ALGO ${algorithm}`;

  const feedbackText =
    feedback === 0
      ? "FB off"
      : `OP1 feedback ${feedback}.`;

  envelopeDescription.className =
    "algo-inline";
  envelopeDescription.innerHTML =
    `${description} ${feedbackText}`;
}

function drawEnvelopeGuide() {
  // Envelope redraws only for edits or incoming RMS batches, on one canvas.
  if(editorChip==='pcm') {
    if(pcmControls.getVisualMode()==='sample')pcmControls.drawSample();
    else outputVisualizer.draw(pcmControls.canvas,pcmControls.canvas.getContext('2d'),pcmControls.getVisualMode());
    return;
  }
  if (editorChip === 'psg') {
    outputVisualizer.draw(psgControls.canvas, psgControls.canvas.getContext('2d'), psgControls.getVisualMode());
    return;
  }
  if (editorChip !== 'ym2612' || visualMode === 'envelope') return;
  outputVisualizer.draw(envelopeCanvas, envelopeContext, visualMode);
}

function renderChannel3SpecialMonitor() {
  if (
    !channel3SpecialMonitor ||
    !channel3SpecialModePill
  ) {
    return;
  }

  if (songLiveView) {
    channel3SpecialModePill.textContent = songLiveView.snapshot.channels[2].specialMode ? 'Special On' : 'Special Off';
    syncChannel3SpecialControls();
    return;
  }
  if(currentPerformanceVoice||channel3SpecialState.enabled||megaSynth?.isRecordingPlaybackActive()) {
    channel3SpecialModePill.textContent=channel3SpecialState.enabled?'Special On':'Special Off';
    syncChannel3SpecialControls();
    return;
  }

  if (!synth) {
    channel3SpecialModePill.textContent =
      "Special Off";
    return;
  }

  const state = synth.getState?.();
  const channel =
    state?.channels?.[2];
  const specialFrequencies =
    channel?.specialFrequencies ??
    [];
  const specialMode =
    channel?.specialMode === true;

  channel3SpecialModePill.textContent =
    specialMode
      ? "Special On"
      : "Special Off";

  for (
    let operator = 0;
    operator < 4;
    operator += 1
  ) {
    const entry =
      specialFrequencies[operator] ??
      {
        block: 0,
        fnum: 0,
      };
    channel3SpecialState
      .frequencies[operator] = {
      block: entry.block,
      fnum: entry.fnum,
    };
  }
  syncChannel3SpecialControls();
}

function syncChannel3SpecialControls() {
  const live = songLiveView?.snapshot.channels[2];
  const enabled = live ? live.specialMode : channel3SpecialState.enabled;
  const frequencies = live ? live.specialFrequencies : channel3SpecialState.frequencies;
  channel3SpecialControls
    .get("enabled")
    ?.updateVisual(
      enabled
    );

  for (
    let operator = 0;
    operator < 4;
    operator += 1
  ) {
    const frequency =
      frequencies[operator];
    channel3SpecialControls
      .get(`op${operator}-block`)
      ?.updateVisual(
        frequency.block
      );
    channel3SpecialControls
      .get(`op${operator}-fnum`)
      ?.updateVisual(
        frequency.fnum
      );
  }
}

function buildChannel3SpecialControls() {
  if (!channel3SpecialControlsRoot) {
    return;
  }

  channel3SpecialControlsRoot.innerHTML =
    "";
  channel3SpecialControlsRoot.className =
    "special-control-strip";

  const modeControl =
    createParamControl({
      label: "MODE",
      min: 0,
      max: 1,
      step: 1,
      booleanMode: true,
      category: "modulation",
      value:
        channel3SpecialState.enabled,
      onChange: (nextValue) => {
        if (songLiveView) return;
        if(nextValue&&!channel3SpecialState.frequencies[3].fnum) {
          syncChannel3SpecialControls();
          setStatus('Set an OP4 base frequency above zero before enabling CH3 keyboard mode.');
          return;
        }
        if(!currentPerformanceVoice||!isDeferredAuthorEdit())stopAllNotes();
        channel3SpecialState.enabled =
          Boolean(nextValue);
        if (synth&&(!currentPerformanceVoice||!isDeferredAuthorEdit())) {
          synth.setChannel3SpecialMode(
            channel3SpecialState.enabled
          );
        }
        renderChannel3SpecialMonitor();
        if(currentPerformanceVoice){markPresetEdited();updateLooperUi();updateEventRecordUi();}
      },
    });
  channel3SpecialControls.set(
    "enabled",
    modeControl
  );
  channel3SpecialControlsRoot.appendChild(
    modeControl.element
  );

  for (
    let operator = 0;
    operator < 4;
    operator += 1
  ) {
    const blockControl =
      createParamControl({
        label: `OP${operator + 1}B`,
        min: 0,
        max: 7,
        step: 1,
        category: "pitch",
        value:
          channel3SpecialState
            .frequencies[operator]
            .block,
        onChange: (nextValue) => {
          if (songLiveView) return;
          channel3SpecialState
            .frequencies[operator]
            .block = nextValue;
          if (synth&&(!currentPerformanceVoice||!isDeferredAuthorEdit())) {
            synth.setChannel3SpecialFrequency(
              operator,
              channel3SpecialState
                .frequencies[operator]
                .block,
              channel3SpecialState
                .frequencies[operator]
                .fnum
            );
            if (operator === 3) {
              synth.setFrequency(
                2,
                channel3SpecialState
                  .frequencies[operator]
                  .block,
                channel3SpecialState
                  .frequencies[operator]
                  .fnum
              );
            }
          }
          renderChannel3SpecialMonitor();
          if(currentPerformanceVoice)markPresetEdited();
        },
      });
    channel3SpecialControls.set(
      `op${operator}-block`,
      blockControl
    );

    const fnumControl =
      createParamControl({
        label: `OP${operator + 1}F`,
        min: 0,
        max: 2047,
        step: 1,
        category: "pitch",
        value:
          channel3SpecialState
            .frequencies[operator]
            .fnum,
        onChange: (nextValue) => {
          if (songLiveView) return;
          if(channel3SpecialState.enabled&&operator===3&&!nextValue) {
            syncChannel3SpecialControls();
            setStatus('CH3 keyboard transposition needs an OP4 base frequency above zero.');
            return;
          }
          channel3SpecialState
            .frequencies[operator]
            .fnum = nextValue;
          if (synth&&(!currentPerformanceVoice||!isDeferredAuthorEdit())) {
            synth.setChannel3SpecialFrequency(
              operator,
              channel3SpecialState
                .frequencies[operator]
                .block,
              channel3SpecialState
                .frequencies[operator]
                .fnum
            );
            if (operator === 3) {
              synth.setFrequency(
                2,
                channel3SpecialState
                  .frequencies[operator]
                  .block,
                channel3SpecialState
                  .frequencies[operator]
                  .fnum
              );
            }
          }
          renderChannel3SpecialMonitor();
          if(currentPerformanceVoice)markPresetEdited();
        },
      });
    channel3SpecialControls.set(
      `op${operator}-fnum`,
      fnumControl
    );

    channel3SpecialControlsRoot.appendChild(
      blockControl.element
    );
    channel3SpecialControlsRoot.appendChild(
      fnumControl.element
    );
  }
}

function toggleParamHelp(config) {
  if (
    !paramHelp ||
    !paramHelpTitle ||
    !paramHelpText ||
    !config?.help
  ) {
    return;
  }

  if (activeHelpId === config.id) {
    activeHelpId = "";
    paramHelp.hidden = true;
    paramHelpTitle.textContent = "";
    paramHelpText.textContent = "";
    return;
  }

  activeHelpId = config.id;
  paramHelpTitle.textContent = config.label;
  paramHelpText.textContent = config.help;
  paramHelp.hidden = false;
}

const pcmStatusDetails=document.getElementById('synthPcmStatusDetails');
const pcmStatusKey='tetorica-fm2612-synth-pcm-status-details';
try {pcmStatusDetails.checked=localStorage.getItem(pcmStatusKey)!=='off';}catch{}
pcmStatusDetails.addEventListener('change',()=>{
  try {localStorage.setItem(pcmStatusKey,pcmStatusDetails.checked?'on':'off');}catch{}
  songControls?.refreshLocal();
  pcmStatusDetails.blur();
});
const overviewToggles=[...document.querySelectorAll('[data-show-all]')];
const overviewKey='tetorica-fm2612-synth-show-all';
let showAllChannels=false;
try {showAllChannels=localStorage.getItem(overviewKey)==='on';}catch{}
const overviewRoots=['channelOverview','CddaOverview','PwmOverview'].map(id=>document.getElementById(id));
const overviewRenderers=overviewRoots.map(createChannelOverview);
let nextOverview=0,lastOverviewChip='',lastOverviewPlayback='',cddaOverviewState=null,pwmOverviewAvailable=false;
function refreshOverviewPreference(){
  for(const input of overviewToggles)input.checked=showAllChannels;
  for(const root of overviewRoots)root.hidden=!showAllChannels;
  nextOverview=0;
}
refreshOverviewPreference();
for(const input of overviewToggles)input.addEventListener('change',()=>{
  showAllChannels=input.checked;
  try {localStorage.setItem(overviewKey,showAllChannels?'on':'off');}catch{}
  refreshOverviewPreference();
  songControls?.refreshLocal();
  refreshStereoOverview();
  input.blur();
});
function renderVoiceOverview(chip,snapshot,playback){
  const now=performance.now();
  if(chip===lastOverviewChip&&playback===lastOverviewPlayback&&playback==='playing'&&now<nextOverview)return;
  nextOverview=now+125;lastOverviewChip=chip;lastOverviewPlayback=playback;
  overviewRenderers[0](chip,snapshot);
}
function refreshStereoOverview(){
  if(!showAllChannels||document.hidden)return;
  const chip=editorChip;
  if(chip!=='cdda'&&chip!=='pwm')return;
  const index=chip==='cdda'?1:2;
  if(!overviewRoots[index].getClientRects().length)return;
  const now=performance.now();
  if(lastOverviewChip===chip&&now<nextOverview)return;
  nextOverview=now+125;lastOverviewChip=chip;
  const lanes=commonMix.getState().channels.filter(ch=>ch.groupId===chip);
  const rows=lanes.map((lane,i)=>{
    const mix=lane.effectiveMuted?'Muted':'On';
    if(chip==='cdda')return ['Stereo',cddaOverviewState?.state??'empty',cddaOverviewState?.track?.number??'—',mix];
    let peak=0;
    if(pwmOverviewAvailable)for(const value of scopeSamples.pwm[i])peak=Math.max(peak,Math.abs(value));
    return [lane.label,pwmOverviewAvailable?peak.toFixed(3):'—',mix];
  });
  overviewRenderers[index](chip,null,rows);
}
const activityToggle=document.getElementById('synthActivityToggle');
const activityPreference='tetorica-fm2612-synth-tab-activity';
try { activityToggle.checked=localStorage.getItem(activityPreference)!=='off'; } catch {}
const pwmActivityWave=[new Float32Array(512),new Float32Array(512)];
const dacActivityWave=[new Float32Array(128)];
const activityChannels=document.getElementById('synthChannelTabs');
let nextActivityUpdate=0, cddaPlaying=false;

let activityPort=null,codeFmMask=0;
function receiveActivity(event) {
  if(event.data?.type==='synth-activity') codeFmMask=event.data.mask;
}
function setActivityPort(port) {
  if(port===activityPort)return;
  activityPort?.removeEventListener('message',receiveActivity);
  activityPort=port;
  codeFmMask=0;
  port?.addEventListener('message',receiveActivity);
}
function setTabActivity(button,active) {
  if(active && !button.hasAttribute('data-sounding')) button.dataset.sounding='true';
  else if(!active && button.hasAttribute('data-sounding')) button.removeAttribute('data-sounding');
}
function hasSignalChange(samples) {
  return samples.some(sample=>Math.abs(sample-samples[0])>0.0001);
}
function updateTabActivity(now) {
  if(!activityToggle.checked || document.hidden || now<nextActivityUpdate) return;
  nextActivityUpdate=now+80;
  setActivityPort(codeActive ? megaSynth?.node?.port??null : null);
  activityPort?.postMessage({type:'synth-read-activity'});
  const state=lastScopeState;
  const playing=state?.playback==='playing';
  const mask=(snapshot,active)=>snapshot?.channels.reduce((bits,voice,ch)=>active(voice,ch)?bits|(1<<ch):bits,0)??0;
  const fm=playing?mask(state.liveState,(voice,ch)=>voice.gate && !(ch===5 && state.liveState.dacEnabled)):0;
  const dac=playing && state.liveState?.dacEnabled && songControls?.readWave('dac',state.consumedFrames,dacActivityWave) && hasSignalChange(dacActivityWave[0]);
  const masks={
    ym2612:(fm|(dac?32:0)) | (activityPort?codeFmMask:fmEdits?.activeMask()??0),
    psg:(playing?mask(state.psgLiveState,v=>v.active):0) | (psgAudio.getPsg()?.activeMask()??0),
    pcm:(playing?mask(state.pcmLiveState,v=>v.active):0) | (pcmAudio.getPcm()?.activeMask()??0),
  };
  const pwmWave=playing && songControls?.readWave('pwm',state.consumedFrames,pwmActivityWave);
  const pwm=Boolean(pwmWave && pwmActivityWave.some(hasSignalChange) ||
    codeActive && codeAudio?.readPwmWave(pwmActivityWave) && pwmActivityWave.some(hasSignalChange));
  const active={...masks,pwm,cdda:cddaPlaying};
  for(const button of editorChipTabs) setTabActivity(button,active[button.dataset.synthChip]);
  const chip=songTargetState.chip;
  for(const button of activityChannels.children) {
    const target=button.dataset.synthChannelTarget;
    if(target==='synth') continue;
    const ch=Number(target.split(':').at(-1));
    setTabActivity(button,masks[chip] & (1<<ch));
  }
}
activityToggle.addEventListener('change',()=>{
  try { localStorage.setItem(activityPreference,activityToggle.checked?'on':'off'); } catch {}
  if(!activityToggle.checked) {
    setActivityPort(null);
    for(const tab of [...editorChipTabs,...activityChannels.children]) setTabActivity(tab,false);
  } else {nextActivityUpdate=0;updateTabActivity(performance.now());}
  activityToggle.blur();
});

function updateVisuals() {
  updateTabActivity(performance.now());
  refreshStereoOverview();
  pollCodeDacScope();
  if (lastScopeState && (dacScopePort || lastScopeKey === 'code-dac' || !pwmPanel.hidden && (codeActive || lastScopeKey === 'code-pwm'))) {
    updateSongScope(lastScopeView, lastScopeState);
  }
  if (!document.getElementById('synthChipYm2612').hidden) renderChannel3SpecialMonitor();
  if (editorChip !== 'pcm' || !document.getElementById('synthChipPcm').hidden) drawEnvelopeGuide();
  if (activeLooper()?.running) {
    updateLooperUi();
  }
  visualFrame =
    requestAnimationFrame(
      updateVisuals
    );
}

function ensureVisualLoop() {
  if (!visualFrame) {
    visualFrame =
      requestAnimationFrame(
        updateVisuals
      );
  }
}

function buildCommonControls() {
  buildCommonControlsView({
    root: commonControlsRoot,
    defs: COMMON_PARAM_DEFS,
    state: commonState,
    controlsMap: commonControls,
    stackedLabels: true,
    referenceColumnCount:
      OPERATOR_PARAM_DEFS.length,
    gapPx: 4,
    onHelpToggle: toggleParamHelp,
    onChange: (id, nextValue) => {
      const field={lfoEnabled:'lfo.enabled',lfoFrequency:'lfo.frequency'}[id]??id;
      if (songLiveView) {
        if(id!=='dacEnabled')editSongFm({[field]:nextValue});
        return;
      }
      commonState[id] = nextValue;
      if (id !== 'dacEnabled') markPresetEdited();
      renderAlgorithmDiagram();
      drawEnvelopeGuide();
      applyCommonParam(id);
      if(id!=='dacEnabled'&&!isDeferredAuthorEdit())forwardAuthorFmEdit({[field]:nextValue});
    },
  });
}

function buildCommonHeader() {
  if (
    commonHeaderRoot?.parentElement
  ) {
    commonHeaderRoot.parentElement.style.display =
      "none";
  }
}

function buildOperatorHeader() {
  buildHeader(
    operatorHeaderRoot,
    OPERATOR_PARAM_DEFS,
    { onHelpToggle: toggleParamHelp }
  );
}

function buildOperatorControls() {
  buildOperatorControlsView({
    root: operatorControlsRoot,
    operatorNumbers:
      OPERATOR_NUMBERS,
    defs: OPERATOR_PARAM_DEFS,
    operatorStates,
    controlsMap: operatorControls,
    gateControls: operatorGateControls,
    getOperatorEnabled: operator => Boolean((currentPerformanceVoice?.keyMask ?? 15) & (1 << (operator - 1))),
    onOperatorGateChange: setOperatorGate,
    onChange: (
      operator,
      id,
      nextValue
    ) => {
      applyOperatorParams(operator, {[id]: nextValue});
    },
  });
}

function syncOperatorGates() {
  // During Live observation show the actual current key bits, including all
  // Off between notes. lastKeyMask is only useful for copying/auditioning.
  const mask = songLiveView
    ? songLiveView.snapshot.channels[songLiveView.channel].selectedKeyMask??songLiveView.snapshot.channels[songLiveView.channel].keyMask
    : currentPerformanceVoice?.keyMask ?? 15;
  for (const [operator, button] of operatorGateControls) {
    const pressed = String(Boolean(mask & (1 << (operator - 1))));
    if (button.getAttribute('aria-pressed') !== pressed) button.setAttribute('aria-pressed', pressed);
    button.disabled = Boolean(songLiveView)&&!canEditSongFm();
  }
}

function setOperatorGate(operator, enabled) {
  if (songLiveView) {
    if(!canEditSongFm())return;
    editSongFm({[`gates.${operator}`]:enabled});return;
  }
  const voice = getEditingPerformanceVoice() ?? {keyMask:15, specialMode:false, specialFrequencies:[]};
  const bit = 1 << (operator - 1);
  const keyMask = enabled ? voice.keyMask | bit : voice.keyMask & ~bit;
  if (keyMask === voice.keyMask) return;
  // The optional sidecar field also describes authored OP selections. Keeping
  // its existing name preserves saved copied instruments and old Cassettes.
  currentPerformanceVoice = {...voice, keyMask};
  if(!isDeferredAuthorEdit())forwardAuthorFmEdit({[`gates.${operator}`]:enabled});
  if(!isDeferredAuthorEdit())codeAudio?.syncFmVoice?.();
  syncOperatorGates();
  markPresetEdited();
  if (!isSongChannelTarget()&&!isDeferredAuthorEdit()) {
    const target = getPlayableSynth();
    for (const held of voices) if (held.held) target?.setKeyMask(held.channel);
  }
}

// Numeric and graphical edits share persistence and update only this operator.
// Do not reset envelopes, re-key held notes, or rewrite channel frequencies.
function applyOperatorParams(operator, patch) {
  if (songLiveView) {
    editSongFm(Object.fromEntries(Object.entries(patch).map(([field,value])=>[`operators.${operator}.${field}`,value])));return;
  }
  Object.assign(operatorStates[operator], patch);
  for (const [id, value] of Object.entries(patch)) operatorControls.get(operator)?.get(id)?.updateVisual(value);
  markPresetEdited();
  operatorEnvelopeView.invalidate();
  drawEnvelopeGuide();
  if (synth&&!isDeferredAuthorEdit()) {
    const changes=Object.fromEntries(Object.entries(patch).map(([field,value])=>[`operators.${operator}.${field}`,value]));
    for (let channel = 0; channel < VOICE_COUNT; channel++) fmEdits.apply(channel,changes);
  }
  if(!isDeferredAuthorEdit())forwardAuthorFmEdit(Object.fromEntries(Object.entries(patch).map(([field,value])=>[`operators.${operator}.${field}`,value])));
}

// Common knob edits must not restore CH3 frequencies, DAC, all operators or
// envelopes while Code is playing. Change only the requested register group.
function applyCommonParam(id) {
  if(!synth)return;
  if(id!=='dacEnabled'&&isDeferredAuthorEdit())return;
  const modulation=modulationSettings(commonState,modulationWheelValue);
  if(id==='dacEnabled'){synth.setDacEnabled(commonState.dacEnabled);return;}
  const field={lfoEnabled:'lfo.enabled',lfoFrequency:'lfo.frequency'}[id]??id;
  const value=id==='lfoEnabled'?modulation.lfoEnabled:id==='lfoFrequency'?modulation.lfoFrequency:id==='pms'?modulation.pms:commonState[id];
  for(let channel=0;channel<(field.startsWith('lfo.')?1:VOICE_COUNT);channel++)fmEdits.apply(channel,{[field]:value});
}

function updateKeyboardVisuals() {
  for (const button of keyboard.querySelectorAll(".key")) {
    button.classList.toggle(
      "is-active",
      activeKeys.has(button.dataset.key)
    );
  }
}

function clearInputState() {
  inputController?.clearRepeats();
  clearRuntimeInputState({
    heldKeys,
    activePointers,
    voices,
    activeKeys,
    updateKeyboardVisuals,
    onCleared: () => {
      outputEnvelopeHeldVoicePeak = 1;
    },
  });
}

function renderFretboardUi() {
  document.getElementById('octaveValue').textContent = `${keyboardOctave > 0 ? '+' : ''}${keyboardOctave}`;
  document.getElementById('octaveDown').disabled = keyboardOctave <= -2;
  document.getElementById('octaveUp').disabled = keyboardOctave >= 2;
  renderFretboardControls({
    instrumentRoot:
      instrumentControlsRoot,
    positionRoot:
      positionControlsRoot,
    fretDisplayRoot,
    stringDisplayRoot,
    stringWindowRoot:
      stringWindowControlsRoot,
    state: fretboardState,
    onInstrumentChange: (
      instrument
    ) => {
      stopAllNotes();
      setInstrument(
        fretboardState,
        instrument
      );
      rebuildFretboardLayout();
      buildKeyboard();
      updateKeyboardVisuals();
      renderFretboardUi();
    },
    onPositionPresetSelect: (
      fret
    ) => {
      stopAllNotes();
      setFretPosition(
        fretboardState,
        fret
      );
      rebuildFretboardLayout();
      buildKeyboard();
      updateKeyboardVisuals();
      renderFretboardUi();
    },
    onStringWindowChange: (
      index
    ) => {
      stopAllNotes();
      setStringWindowIndex(
        fretboardState,
        index
      );
      rebuildFretboardLayout();
      buildKeyboard();
      updateKeyboardVisuals();
      renderFretboardUi();
    },
  });
}

function releaseTabInput() {
  if (heldKeys.size || activeKeys.size || activePointers.size || voices.some(voice=>voice.held)) stopAllNotes();
}

function stopAllNotes() {
  void cddaHost?.keyboard.cancel().catch(error=>{if(error.name!=='AbortError')setStatus(`CD-DA: ${error.message}`);});
  fmEdits?.channelKeyboard?.releaseKeyboard();
  psgAudio.getPsg()?.channelKeyboard?.releaseKeyboard();
  pcmAudio.getPcm()?.channelKeyboard?.releaseKeyboard();
  songControls?.releaseFmKeyboard();
  songControls?.releasePsgKeyboard();
  songControls?.releasePcmKeyboard();
  if(codeActive&&codeAudio){
    for(const [name,target,count]of [['segapsg',psgPlaybackVoice,4],['rf5c164',pcmPlaybackVoice,8],['ym2612',editorPerformanceTarget,6]])
      for(let ch=0;ch<count;ch++)codeAudio.keyboardTarget(name,target).noteOff(ch);
    clearInputState();return;
  }
  pcmPlaybackVoice.stop();
  psgPlaybackVoice.stop();
  if(looper?.recording)for(const voice of voices)if(voice.channel<6&&voice.held)looper.noteOff(voice.channel);
  songAuditionVoice?.noteOff(songAuditionVoice.channel);
  if (songAuditionBus) songAuditionBus.gain.value = 0;
  stopAllRuntimeNotes({
    synth,
    voices:voices.slice(0,VOICE_COUNT),
    heldKeys,
    activePointers,
    activeKeys,
    updateKeyboardVisuals,
    onCleared: () => {
      outputEnvelopeHeldVoicePeak = 1;
    },
  });
  clearInputState();
}

function getPlayableSynth() {
  if(editorChip==='cdda')return cddaKeyboardVoice;
  if(isLocalChannelTarget())return localChannelKeyboard();
  if(isPcmReferenceKeyboard())return pcmSongManualVoice;
  if(isPsgSongPlaying()&&editorChip==='psg')return psgSongManualVoice;
  if(isFmSongPlaying()&&editorChip==='ym2612')return songManualVoice;
  if (isSongChannelTarget()) return songAuditionVoice;
  // Key-up must still reach a held PCM voice while an End RAM update is
  // awaiting acknowledgement. Key-down waits for ensureAudioReady itself.
  if(editorChip==='pcm')return pcmAudio.getPcm()?(codeActive&&codeAudio?codeAudio.keyboardTarget('rf5c164',pcmPlaybackVoice):pcmPlaybackVoice):null;
  if (editorChip === 'psg') return psgAudio.getPsg() ? codeActive&&codeAudio?codeAudio.keyboardTarget('segapsg',psgPlaybackVoice):psgPlaybackVoice : null;
  if (looper?.running) {
    return looper;
  }

  return getEditorPlayableSynth();
}

// CD audio is one stereo transport, so keyboard notes trigger it at its
// original rate. Ownership prevents a late key-up from stopping newer Code/UI.
const cddaKeyboardVoice={
  noteOn(channel){
    const id=`keyboard:${channel}`;
    void cddaHost.keyboard.press(id).then(started=>{
      if(started&&cddaHost.keyboard.read().activeId===id){if(!codeActive)codeOutput.open();setStatus('CD-DA keyboard · selected track at original rate.');}
    }).catch(error=>{if(error.name!=='AbortError')setStatus(`CD-DA: ${error.message}`);});
  },
  noteOff(channel){void cddaHost?.keyboard.release(`keyboard:${channel}`).catch(error=>{if(error.name!=='AbortError')setStatus(`CD-DA: ${error.message}`);});},
  setFrequency(){},
};

// OP gates and CH3 pitch ratios share the keyboard and recording path.
// The existing parameter controls still program the chip directly.
function getEditorPlayableSynth() {
  return synth?(codeActive&&codeAudio?codeAudio.keyboardTarget('ym2612',editorPerformanceTarget):editorPerformanceTarget):null;
}

async function ensureLooper() {
  const chip=editorChip,epoch=recordingEpoch;
  await ensureAudioReady();
  if(!recordingOperationCurrent(epoch,chip))return null;

  if(chip==='pcm') {
    await pcmLoopAudio.prepare(audioContext,finalOutputBus);
    if(!recordingOperationCurrent(epoch,chip))return null;
    if(!pcmLooper)pcmLooper=new SynthPcmLooper({
      now:()=>audioContext.currentTime,
      getPreset:()=>pcmPlaybackVoice.getPreset(),getPitchClock:()=>synth?.clock??YM2612_CLOCK,
      releaseLiveNotes() {
        for(const channel of pcmPlaybackVoice.getState().heldChannels)pcmPlaybackVoice.noteOff(channel);
        if(editorChip==='pcm')clearInputState();
      },
      renderRecording:(recording,{signal})=>renderSynthPcmLoop(recording,{sampleRate:audioContext.sampleRate,signal}),
      async preparePlaybackUnit(unit,{loopLength,signal}) {
        const {id,left,right,offsetSeconds}=unit;
        const prepared=await pcmLoopAudio.getPcm().prepareLooperUnit({id,left,right,offsetSeconds},{loopLength,signal});
        signal.throwIfAborted();pcmPreparedLoopUnits.set(unit,prepared);
      },
      async startPlayback(configuration,units) {
        configuration.signal?.throwIfAborted();
        const api=pcmLoopAudio.getPcm();pcmLoopAudio.setEnabled(editorChip==='pcm'&&!isSongChannelTarget());
        pcmLoopSession=await api.startLooper({loopLength:configuration.loopLength,startTime:configuration.startTime},
          {units:units.map(unit=>pcmPreparedLoopUnits.get(unit)),signal:configuration.signal});
      },
      addPlaybackUnit:(unit,{signal}={})=>{
        signal?.throwIfAborted();
        return pcmLoopAudio.getPcm()?.addPreparedLooperUnit(pcmLoopSession,pcmPreparedLoopUnits.get(unit),{signal});
      },
      removePlaybackUnit:unit=>pcmLoopSession===null?undefined:pcmLoopAudio.getPcm()?.removeLooperUnit(pcmLoopSession,unit.id),
      stopPlayback() {pcmLoopAudio.getPcm()?.stopLooperPlayback();pcmLoopSession=null;},
      onStateChange:detail=>handleLooperStateChange({...detail,chip:'pcm'}),
    });
    updateLooperUi();return pcmLooper;
  }

  if(chip==='psg') {
    await psgLoopAudio.prepare(audioContext,finalOutputBus);
    if(!recordingOperationCurrent(epoch,chip))return null;
    if(!psgLooper)psgLooper=new SynthPsgLooper({
      now:()=>audioContext.currentTime,
      getSettings:()=>psgPlaybackVoice.getSettings(),
      getPitchClock:()=>synth?.clock??YM2612_CLOCK,
      releaseLiveNotes() {
        for(const channel of psgPlaybackVoice.getState().heldChannels)psgPlaybackVoice.noteOff(channel);
        if(editorChip==='psg')clearInputState();
      },
      renderRecording:(recording,{signal})=>renderSynthPsgLoop(recording,{sampleRate:audioContext.sampleRate,signal}),
      async preparePlaybackUnit(unit,{loopLength,signal}) {
        const {id,left,right,offsetSeconds}=unit;
        const prepared=await psgLoopAudio.getPsg().prepareLooperUnit({id,left,right,offsetSeconds},{loopLength,signal});
        signal.throwIfAborted();psgPreparedLoopUnits.set(unit,prepared);
      },
      startPlayback(configuration,units) {
        configuration.signal?.throwIfAborted();
        const api=psgLoopAudio.getPsg();
        psgLoopAudio.setEnabled(editorChip==='psg');
        psgLoopSession=api.startLooper({loopLength:configuration.loopLength,startTime:configuration.startTime});
        for(const unit of units)api.addPreparedLooperUnit(psgLoopSession,psgPreparedLoopUnits.get(unit));
      },
      addPlaybackUnit:(unit,{signal}={})=>{
        signal?.throwIfAborted();
        return psgLoopAudio.getPsg()?.addPreparedLooperUnit(psgLoopSession,psgPreparedLoopUnits.get(unit));
      },
      removePlaybackUnit:unit=>psgLoopSession===null?undefined:psgLoopAudio.getPsg()?.removeLooperUnit(psgLoopSession,unit.id),
      stopPlayback() {psgLoopAudio.getPsg()?.stopLooperPlayback();psgLoopSession=null;},
      onStateChange:handleLooperStateChange,
    });
    updateLooperUi();return psgLooper;
  }

  if (!megaSynth || !loopMegaSynth) {
    return null;
  }

  if (!looper) {
    looper = new SynthLooper({
      synth: loopMegaSynth,
      now: () =>
        audioContext.currentTime,
      liveTarget: editorPerformanceTarget,
      playbackTarget: loopPerformanceTarget,
      getPatch:
        buildLooperPatchSnapshot,
      applyPatch: (
        patch,
        channel
      ) => {
        applyLooperPatchToChannel(
          patch,
          channel
        );
      },
      startAudioCapture:
        startLooperAudioCapture,
      stopAudioCapture:
        stopLooperAudioCapture,
      scheduleAudioPlayback:
        scheduleLooperAudioPlayback,
      stopAudioPlayback:
        stopLooperAudioPlayback,
      onStateChange:
        handleLooperStateChange,
    });
  }

  updateLooperUi();
  return looper;
}

async function toggleLooperStart() {
  if(recordingBlocked())return;
  ++recordingEpoch;
  const epoch=recordingEpoch,chip=editorChip;
  const existing=activeLooper();
  if(existing?.running) {
    setStatus('Stopping looper...');
    const stopping=existing.stop();updateLooperUi();updateEventRecordUi();
    await stopping;
    if(!recordingOperationCurrent(epoch,chip))return;
    stopAllNotes();updateLooperUi();updateEventRecordUi();setStatus('Looper stopped.');return;
  }
  if (!activeLooper()?.running) {
    const source=eventRecordingSource();
    if (source?.isRecording()) {
      stopAllNotes();
      source.stopRecord();
    }
    source?.stopRecordingPlayback();
    eventRecordSessionActive = false;
    updateEventRecordUi();
  }

  const currentLooper =
    await ensureLooper();
  if(!recordingOperationCurrent(epoch,chip))return;

  if (!currentLooper) {
    return;
  }

  if (currentLooper.running) {
    updateLooperUi();
    updateEventRecordUi();
    setStatus("Stopping looper...");
    await currentLooper.stop();
    updateLooperUi();
    updateEventRecordUi();
    stopAllNotes();
    setStatus("Looper stopped.");
    return;
  }

  const starting=currentLooper.start();
  updateLooperUi();await starting;
  if(!recordingOperationCurrent(epoch,chip))return;
  if(!currentLooper.running)return;
  updateLooperUi();
  updateEventRecordUi();
  setStatus(
    "Looper started. Press Record [Space] to capture a unit."
  );
}

async function toggleLooperRecord() {
  if(recordingBlocked())return;
  const epoch=recordingEpoch,chip=editorChip;
  const currentLooper =
    await ensureLooper();
  if(!recordingOperationCurrent(epoch,chip))return;

  if (!currentLooper) {
    return;
  }

  if (!currentLooper.running) {
    setStatus(
      "Start the looper first."
    );
    return;
  }
  if(currentLooper.getState().busy)return;

  const wasRecording =
    currentLooper.recording;
  if(wasRecording)releaseEventTakeKeys();
  const pendingToggle =
    currentLooper.toggleRecord();
  updateLooperUi();
  const rendered=chip==='psg'||chip==='pcm';
  if(!rendered||currentLooper.getState().busy||currentLooper.recording)setStatus(
    wasRecording ? "Finalizing take..." : "Recording started. Press Space again to stop."
  );
  const completedUnit =
    await pendingToggle;
  if(!recordingOperationCurrent(epoch,chip))return;
  updateLooperUi();
  if(rendered&&!completedUnit&&!currentLooper.recording)return;

  if (wasRecording) {
    if (completedUnit) {
      setStatus(
        `Recorded ${completedUnit.id}.`
      );
    } else if(!rendered) {
      setStatus(
        "Recording finished."
      );
    }
  } else {
    setStatus(
      "Recording started. Press Space again to stop."
    );
  }
}

async function undoLooper() {
  const looper=activeLooper(),epoch=recordingEpoch,chip=editorChip;
  if (!looper) {
    return;
  }

  updateLooperUi();
  setStatus(
    looper.recording
      ? "Canceling recording..."
      : "Undoing last unit..."
  );
  const undoneUnit =
    await looper.undo();
  if(!recordingOperationCurrent(epoch,chip))return;
  updateLooperUi();

  if (!undoneUnit) {
    setStatus(
      "Nothing to undo."
    );
    return;
  }

  setStatus(
    undoneUnit.type ===
      "record-cancel"
      ? "Recording canceled."
      : `Undid ${undoneUnit.id}.`
  );
}

function clearLooper() {
  const looper=activeLooper(),epoch=recordingEpoch,chip=editorChip;
  if (!looper) {
    return;
  }

  void looper.clear().then(() => {
    if(!recordingOperationCurrent(epoch,chip))return;
    updateLooperUi();
    stopAllNotes();
    setStatus("Looper cleared.");
  }).catch(error=>setStatus(`Unable to clear loop: ${error.message}`));
}

function togglePrimaryRecordAction() {
  if (eventRecordSessionActive) {
    if(eventRecordingBlocked()) {setStatus(recordingUnavailableReason());return;}
    void toggleEventTakeRecording();
    return;
  }
  if(recordingBlocked()) {
    setStatus(recordingUnavailableReason());
    return;
  }
  void runLooperAction(toggleLooperRecord);
}

async function initializeDirectAudio() {
  updateKeyboardAvailability();

  if (!finalOutputBus) {
    finalOutputBus = audioContext.createGain();
    finalOutputBus.connect(audioContext.destination);
  }
  performanceFadeBus=audioContext.createGain();performanceFadeBus.connect(finalOutputBus);
  performanceMasterBus=audioContext.createGain();performanceMasterBus.connect(performanceFadeBus);
  performanceOutputBus=audioContext.createGain();performanceOutputBus.connect(performanceMasterBus);

  liveOutputBus =
    audioContext.createGain();
  fmSourceBus=audioContext.createGain();fmSourceBus.connect(performanceOutputBus);
  liveOutputBus.connect(
    fmSourceBus
  );

  const runtime =
    await initializeDirectAudioRuntime({
      audioContext,
      workletUrl: activeWorkletUrl,
      ym2612WasmUrl:
        activeYm2612WasmUrl,
      outputNode:
        liveOutputBus,
      setStatus,
    });

  megaSynth = runtime.megaSynth;
  synth = runtime.synth;
  fmEdits?.dispose();
  fmEdits=createSynthFmEdits(synth);
  megaSynth.recordingManager=new SynthRecordingManager({synth,now:()=>audioContext.currentTime,
    onPlaybackStopped:restoreEditorAfterEventPlayback});
  applyMasterVolume();
  setupLooperCaptureTap();
  loopOutputBus =
    audioContext.createGain();
  fmLoopSourceBus=audioContext.createGain();fmLoopSourceBus.connect(finalOutputBus);
  loopOutputBus.connect(
    fmLoopSourceBus
  );
  const loopRuntime =
    await initializeDirectAudioRuntime({
      audioContext,
      workletUrl: activeWorkletUrl,
      ym2612WasmUrl:
        activeYm2612WasmUrl,
      outputNode:
        loopOutputBus,
      setStatus,
    });

  loopMegaSynth =
    loopRuntime.megaSynth;
  loopSynth =
    loopRuntime.synth;
  applyMasterVolume();
  looper = new SynthLooper({
    synth: loopMegaSynth,
    now: () =>
      audioContext.currentTime,
    liveTarget: editorPerformanceTarget,
    playbackTarget: loopPerformanceTarget,
    getPatch:
      buildLooperPatchSnapshot,
    applyPatch: (
      patch,
      channel
    ) => {
      applyLooperPatchToChannel(
        patch,
        channel
      );
    },
    startAudioCapture:
      startLooperAudioCapture,
    stopAudioCapture:
      stopLooperAudioCapture,
    scheduleAudioPlayback:
      scheduleLooperAudioPlayback,
    stopAudioPlayback:
      stopLooperAudioPlayback,
    onStateChange:
      handleLooperStateChange,
  });

  attachOutputEnvelopeTap({
    megaSynth,
    onEnvelope:
      appendOutputEnvelopePoints,
  });
  megaSynth.setOutputEnvelopeOptions({enabled: visualMode === 'envelope'});
  outputVisualizer.connect(audioContext, [finalOutputBus]);

  applyPatchToVoices();
  // Keys held during startup are still waiting for this endpoint.
  ensureVisualLoop();
  updateKeyboardAvailability();

  setStatus(
    `Audio ready. YM2612 via MegaDriveSynth at ${audioContext.sampleRate} Hz.`
  );
  updateLooperUi();
  updateEventRecordUi();
}

// Keep the controls usable during lazy imports. Overlapping operations can
// finish out of order. Skip the banner for fast, already-cached operations.
const loadingNotice = document.getElementById('loadingNotice');
const pendingLoads = new Map();
let loadingTimer;
function setLoading(id, label) {
  if (label) pendingLoads.set(id, label);
  else pendingLoads.delete(id);
  if (!pendingLoads.size) {
    clearTimeout(loadingTimer);
    loadingTimer = undefined;
    loadingNotice.hidden = true;
    loadingNotice.textContent = '';
  } else if (!loadingNotice.hidden) {
    loadingNotice.textContent = pendingLoads.values().next().value;
  } else if (loadingTimer === undefined) {
    loadingTimer = setTimeout(() => {
      loadingNotice.textContent = pendingLoads.values().next().value;
      loadingNotice.hidden = false;
    }, 120);
  }
}

async function withLoading(label, prepare) {
  const id = Symbol();
  setLoading(id, label);
  try { return await prepare(); }
  finally { setLoading(id, null); }
}

function ensureAudioReady(options) {
  if (!audioReadyPromise || audioContext?.state !== 'running' ||
      (editorChip === 'psg' && !psgAudio.getPsg()) ||
      (editorChip === 'pcm' && !pcmPlaybackVoice.isReady())) {
    return withLoading('Loading audio engine…', () => prepareAudio(options));
  }
  return prepareAudio(options);
}

async function prepareAudio({announce=true}={}) {
  if (!audioContext) {
    audioContext =
      new AudioContext({
        sampleRate:
          YM2612_NATIVE_SAMPLE_RATE,
      });
  }

  if (
    audioContext.state !== "running"
  ) {
    await audioContext.resume();
  }

  if (!audioReadyPromise) {
    audioInitStarted = true;
    updateKeyboardAvailability();
    audioReadyPromise =
      initializeDirectAudio();
  }

  try {
    await audioReadyPromise;
  } catch (error) {
    audioReadyPromise = null;
    audioInitStarted = false;
    updateKeyboardAvailability();
    throw error;
  }
  if (editorChip === 'psg'&&!isPsgSongPlaying()) {
    const pending = psgAudio.prepare(audioContext, performanceOutputBus);
    updateKeyboardAvailability();
    try {
      await pending;
      if (announce && editorChip === 'psg') setStatus('Audio ready. Sega PSG · Tone / Noise.');
    } finally {updateKeyboardAvailability();}
  }
  if(editorChip==='pcm'&&!isSongChannelTarget()) {
    const pcm=await pcmAudio.prepare(audioContext,performanceOutputBus);
    updateKeyboardAvailability();
    try {
      while(editorChip==='pcm'&&!pcmPlaybackVoice.isReady()&&!(codeActive&&isLocalChannelTarget())) {
        if(pcmAudio.getPcm()!==pcm)return;
        await pcmPlaybackVoice.install(pcm);
      }
      if(announce&&editorChip==='pcm'&&pcmPlaybackVoice.isReady())setStatus('Audio ready. Mega CD PCM · RF5C164.');
    } finally {updateKeyboardAvailability();}
  }

  refreshLocalChannels();
}

function buildKeyboard() {
  buildKeyboardView({
    root: keyboard,
    rowDefs:
      fretboardLayout.rowDefs,
    layoutEntries:
      fretboardLayout.entries,
    showPitch:editorChip !== 'psg'&&editorChip!=='cdda',
    onPointerDown: (
      event,
      entry,
      button
    ) =>
      inputController
        ?.handlePointerDown(
          event,
          entry,
          button
        ),
    onPointerUp: (
      event,
      entry,
      button
    ) =>
      inputController?.handlePointerUp(
        event,
        entry,
        button
      ),
    onPointerCancel: (
      event,
      entry,
      button
    ) =>
      inputController?.handlePointerCancel(
        event,
        entry,
        button
      ),
  });
}

function buildPresetSelect() {
  if (!presetSelect) {
    return;
  }

  presetSelect.innerHTML = "";

  const customOption =
    document.createElement("option");
  customOption.value = "custom";
  customOption.textContent =
    "Custom";
  presetSelect.appendChild(
    customOption
  );

  for (const presetName of FM_PRESET_ORDER) {
    const preset =
      FM_PRESETS[
        presetName
      ];

    const option =
      document.createElement("option");
    option.value = presetName;
    option.textContent =
      preset?.label || presetName;
    presetSelect.appendChild(option);
  }

  presetSelect.addEventListener(
    "change",
    () => {
      const next = presetSelect.value;
      if (synthFiles) {
        void synthFiles.selectPreset(next).then(() => {syncChannelPresetSelection();presetSelect.blur();});
      } else if (next !== 'custom') {
        stopAllNotes(); applyPresetState(next); presetSelect.blur();
      }
    }
  );

  presetSelect.value =
    currentPresetName;
}

function markPresetEdited() {
  if (!synthFiles?.activeTonePath) currentPresetName = 'custom';
  if (presetSelect) presetSelect.value = currentPresetName;
  synthFiles?.markDirty();
}

function syncChannelPresetSelection(){
  for(const [select,kind,current] of [[psgPresetSelect,'psg',currentPsgPresetName],[pcmPresetSelect,'pcm',currentPcmPresetName]]){
    const channel=presetTarget(kind);
    if(kind==='psg'&&select.dataset.channelFilter!==String(channel)){
      select.dataset.channelFilter=String(channel);
      for(const option of select.options){
        if(option.dataset.source)option.disabled=typeof channel==='number'&&option.dataset.source!==(channel===3?'noise':'tone');
      }
    }
    if(channel===null||channel==='synth'){select.value=current;continue;}
    const path=channelPresetPath(kind,channel);
    select.value=synthProject.fs.has(path)?'vfs:'+path:'';
  }
  if(isLocalChannelTarget()&&editorChip==='ym2612'){
    const path='/presets/ch'+(localChannel()+1)+'.fm.json';
    presetSelect.value=synthProject.fs.has(path)?'vfs:'+path:'custom';
  }else presetSelect.value=songLiveView?.source==='vgm'?'custom':currentPresetName;
}

function syncFilePresetOptions() {
  delete psgPresetSelect.dataset.channelFilter;
  for (const [select, kind] of [[presetSelect,'fm'], [psgPresetSelect,'psg'], [pcmPresetSelect,'pcm']]) {
    for (const group of select.querySelectorAll('[data-file-presets]')) group.remove();
    const groups = new Map();
    for (const file of synthProject.listTones()) {
      if ((isPcmTonePath(file.path)?'pcm':isPsgTonePath(file.path)?'psg':'fm')!==kind) continue;
      const directory = file.path.slice(0, file.path.lastIndexOf('/'));
      if (!groups.has(directory)) {
        const group = document.createElement('optgroup');
        group.label = directory.slice(1);
        group.dataset.filePresets = '';
        groups.set(directory, group);
      }
      const option = document.createElement('option');
      option.value = 'vfs:' + file.path;
      if(kind==='psg'){
        try{option.dataset.source=synthProject.readTone(file.path).preset.settings.source;}catch{option.disabled=true;}
      }
      option.textContent = file.path.split('/').pop();
      groups.get(directory).append(option);
    }
    const first = select.firstChild;
    for (const group of groups.values()) select.insertBefore(group, first);
    select.value = kind==='pcm'?currentPcmPresetName:kind==='psg'?currentPsgPresetName:currentPresetName;
  }
  syncChannelPresetSelection();
  updateTfiSummary();
}

function exportAllFmPresets() {
  try {
    const entries = Object.create(null);
    const add = (name,preset) => {
      let stem = name;
      for (let suffix=2; Object.hasOwn(entries,stem+'.tfi'); suffix++) stem=name+'-'+suffix;
      entries[stem+'.tfi'] = createTfiFromPreset(preset);
      entries[stem+'.vgi'] = createVgiFromPreset(preset);
    };
    for (const id of FM_PRESET_ORDER) add('built-in/'+id,FM_PRESETS[id]);
    for (const {path} of synthProject.listTones()) {
      if (isPsgTonePath(path) || isPcmTonePath(path)) continue;
      add('files'+path.replace(/\.(?:tfi|vgi|fm\.json)$/i,''),synthProject.readTone(path).preset);
    }
    const url=URL.createObjectURL(new Blob([zipSync(entries,{level:0})],{type:'application/zip'}));
    const link=document.createElement('a');
    link.href=url;
    link.download='fm2612-instruments.zip';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
    setStatus('Exported '+Object.keys(entries).length/2+' FM instruments as TFI and VGI.');
  } catch(error) {
    setStatus('FM instrument export failed: '+error.message);
  }
}

for (const [id, delta] of [['octaveDown', -1], ['octaveUp', 1]]) {
  document.getElementById(id).addEventListener('click', () => {
    stopAllNotes();
    keyboardOctave = Math.max(-2, Math.min(2, keyboardOctave + delta));
    rebuildFretboardLayout();
    buildKeyboard();
    updateKeyboardVisuals();
    renderFretboardUi();
  });
}

inputController =
  createSynthInputController({
    getKeyLayout: () =>
      fretboardLayout.entries,
    findLayoutEntry,
    hasLayoutKey,
    heldKeys,
    activePointers,
    activeKeys,
    voices,
    getPitchBend: () => isReferenceKeyboard()?0:pitchBendSemitones,
    isInputEnabled: isPerformanceInputEnabled,
    getSynth: () =>
      getPlayableSynth(),
    tremoloEnabled: () => editorChip === 'ym2612',
    ensureAudioReady:ensurePerformanceAudioReady,
    chooseVoice: available => editorChip==='cdda'?available[0]:isLocalChannelTarget()?available[localChannel()]
      :isPcmReferenceKeyboard()?available[Number(String(songTargetState.target).split(':')[1])]
      : isPsgSongPlaying()&&editorChip==='psg'
      ? isSongChannelTarget()?available[Number(String(songTargetState.target).split(':')[1])]
        :chooseVoice(available.filter(voice=>psgPlaybackVoice.getChannels().includes(voice.channel)&&songControls.describePsg(voice.channel)?.playable))
      : isFmSongPlaying()&&editorChip==='ym2612'
      ? isSongChannelTarget()?available[Number(songTargetState.target)]:chooseVoice(available.filter(voice=>voice.channel<VOICE_COUNT&&songControls.describeFm(voice.channel)?.playable))
      : isSongChannelTarget() ? available[songAuditionVoice?.channel]
      : editorChip==='pcm'?chooseVoice(available)
      : editorChip === 'psg' ? chooseVoice(available.filter(voice => psgPlaybackVoice.getChannels().includes(voice.channel)))
      : getCurrentPerformanceVoice()?.specialMode?available[2]:chooseVoice(available.filter(voice=>voice.channel<VOICE_COUNT)),
    updateKeyboardVisuals,
    setStatus,
    stopAllNotes,
    onShiftFret: (delta) => {
      stopAllNotes();
      shiftFretPosition(
        fretboardState,
        delta
      );
      rebuildFretboardLayout();
      buildKeyboard();
      updateKeyboardVisuals();
      renderFretboardUi();
    },
    onShiftStringWindow: (
      delta
    ) => {
      stopAllNotes();
      shiftStringWindowIndex(
        fretboardState,
        delta
      );
      rebuildFretboardLayout();
      buildKeyboard();
      updateKeyboardVisuals();
      renderFretboardUi();
    },
    onToggleRecord: () => {
      togglePrimaryRecordAction();
    },
  });

const tremoloRoot = document.getElementById('fmKeyboardTremolo');
let tremoloMode = 'normal';
const tremoloTimes = {on:125, off:10};
function applyTremoloTiming() {
  inputController.setTremolo(tremoloMode, tremoloTimes.on, tremoloTimes.off);
}
for (const [phase, id] of [['on','fmRepeatInterval'], ['off','fmRepeatOffInterval']]) {
  const control = createParamControl({
    label:`Tremolo key ${phase} time in milliseconds`, showLabel:false, min:phase === 'on' ? 20 : 0, max:2000,
    step:1, value:tremoloTimes[phase], dragPixelsPerStep:1, wheelAdjust:false,
    onChange(ms) { tremoloTimes[phase] = ms; applyTremoloTiming(); },
  });
  document.getElementById(id).append(control.element);
}
function updateTremoloButtons() {
  for (const button of tremoloRoot.querySelectorAll('[data-repeat]')) {
    const selected = button.dataset.repeat === tremoloMode;
    button.classList.toggle('is-selected', selected);
    button.setAttribute('aria-pressed', String(selected));
  }
  for (const button of tremoloRoot.querySelectorAll('#fmRepeatInterval button')) button.disabled = tremoloMode === 'normal';
  for (const button of tremoloRoot.querySelectorAll('#fmRepeatOffInterval button')) button.disabled = tremoloMode !== 'on-off';
}
tremoloRoot.addEventListener('mousedown', event => event.preventDefault());
tremoloRoot.addEventListener('click', event => {
  const button = event.target.closest('[data-repeat]');
  if (!button || button.dataset.repeat === tremoloMode) return;
  tremoloMode = button.dataset.repeat;
  applyTremoloTiming();
  updateTremoloButtons();
});
updateTremoloButtons();
inputController.attachWindowInput();
setupSynthMenu({document, window});

buildCommonHeader();
buildCommonControls();
buildOperatorHeader();
buildOperatorControls();
buildChannel3SpecialControls();
// Resolve value nodes once. Live updates read the already-decoded snapshot;
// they do not query the DOM, scan text, or measure layout to find differences.
const highlightBindings=[];
const bindHighlight=(control,read)=>{
  const element=control?.element.querySelector('.param-value');
  if(element)highlightBindings.push({element,read});
};
for(const {id} of COMMON_PARAM_DEFS)bindHighlight(commonControls.get(id),view=>{
  if(id==='lfoEnabled')return view.snapshot.lfo.enabled;
  if(id==='lfoFrequency')return view.snapshot.lfo.frequency;
  if(id==='dacEnabled')return view.snapshot.dacEnabled;
  return view.snapshot.channels[view.channel].preset[id];
});
for(const operator of OPERATOR_NUMBERS)for(const {id} of OPERATOR_PARAM_DEFS) {
  bindHighlight(operatorControls.get(operator)?.get(id),view=>view.snapshot.channels[view.channel].preset.operators[operator][id]);
}
bindHighlight(channel3SpecialControls.get('enabled'),view=>view.snapshot.channels[2].specialMode);
for(let operator=0;operator<4;operator++)for(const field of ['block','fnum']) {
  bindHighlight(channel3SpecialControls.get(`op${operator}-${field}`),view=>view.snapshot.channels[2].specialFrequencies[operator][field]);
}
liveHighlighter=createSynthLiveHighlighter({controls:highlightBindings,enabled:songHighlightToggle.checked});
psgLiveHighlighter=createSynthLiveHighlighter({enabled:songHighlightToggle.checked,controls:[
  ['source',document.querySelector('[data-psg-source]').parentElement],
  ['attenuation',document.getElementById('synthPsgAttenuation')],
  ['noiseType',document.querySelector('[data-psg-noise-type]').parentElement],
  ['noiseRate',document.querySelector('[data-psg-noise-rate]').parentElement],
].map(([field,element])=>({element,read:view=>view.snapshot.channels[view.channel].preset[field]}))});
pcmLiveHighlighter=createSynthLiveHighlighter({enabled:songHighlightToggle.checked,controls:[
  ['volume','synthPcmVolume'],['panLeft','synthPcmPanLeft'],['panRight','synthPcmPanRight'],
  ['step','synthPcmStep'],['loopStart','synthPcmLoopStart'],
].map(([field,id])=>({element:document.getElementById(id),read:view=>view.snapshot.channels[view.channel][field]})).concat([
  {element:document.getElementById('synthPcmCanvas'),read:view=>view.snapshot.memoryRevision},
  {element:document.getElementById('synthPcmSampleInfo'),read:view=>view.snapshot.channels[view.channel].start},
])});
buildPresetSelect();
exportFmBankButton.addEventListener('click',exportAllFmPresets);
psgPresetSelect.addEventListener('change', () => {
  void synthFiles.selectPreset(psgPresetSelect.value).finally(() => {
    syncChannelPresetSelection();
    psgPresetSelect.blur();
  });
});
pcmPresetSelect.addEventListener('change',()=>{
  void synthFiles.selectPreset(pcmPresetSelect.value).finally(()=>{syncChannelPresetSelection();pcmPresetSelect.blur();});
});
exportPcmButton.addEventListener('click',()=>{
  if(activeInstrumentKind!=='pcm'||isSongChannelTarget())return;
  const url=URL.createObjectURL(new Blob([serializePcmPreset(pcmVoice.getPreset())],{type:'application/json'}));
  const anchor=document.createElement('a');anchor.href=url;
  anchor.download=currentPcmPresetName.startsWith('vfs:')?currentPcmPresetName.split('/').pop():'instrument.pcm.json';
  document.body.append(anchor);anchor.click();anchor.remove();URL.revokeObjectURL(url);setStatus('Exported PCM instrument.');
});
exportPsgButton.addEventListener('click', () => {
  if (activeInstrumentKind !== 'psg' || isSongChannelTarget()) return;
  const text = serializePsgPreset(createPsgPreset(psgVoice.getSettings()));
  const url = URL.createObjectURL(new Blob([text], {type:'application/json'}));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = currentPsgPresetName.startsWith('vfs:') ? currentPsgPresetName.split('/').pop() : 'instrument.psg.json';
  document.body.append(anchor); anchor.click(); anchor.remove(); URL.revokeObjectURL(url);
  setStatus('Exported PSG instrument.');
});
looperStartButton?.addEventListener(
  "click",
  () => {
    void runLooperAction(toggleLooperStart);
  }
);
looperRecordButton?.addEventListener(
  "click",
  () => {
    togglePrimaryRecordAction();
  }
);
looperStopButton?.addEventListener(
  "click",
  () => {
    void runLooperAction(undoLooper);
  }
);
looperClearButton?.addEventListener(
  "click",
  () => {
    clearLooper();
  }
);
eventRecordStartButton?.addEventListener(
  "click",
  () => {
    void toggleEventRecordSession();
  }
);
eventRecordStopButton?.addEventListener(
  "click",
  () => {
    void toggleEventTakeRecording();
  }
);
eventRecordPlayButton?.addEventListener(
  "click",
  () => {
    void playEventRecording();
  }
);
eventRecordExportButton?.addEventListener(
  "click",
  () => {
    exportEventRecording();
  }
);
eventRecordImportInput?.addEventListener(
  "change",
  (event) => {
    void importEventRecording(
      event
    );
  }
);
renderFretboardUi();
buildKeyboard();
applyPresetState(currentPresetName);
synthFiles = setupSynthFiles({
  project:synthProject,
  getPreset:buildCurrentInstrumentState,
  getPresetId:()=>activeInstrumentKind==='pcm'?currentPcmPresetName:activeInstrumentKind === 'psg' ? currentPsgPresetName : currentPresetName,
  getEditorKind:()=>activeInstrumentKind,
  getBuiltin(id){
    if(id==='psg-default'||id==='psg-noise')return createPsgPreset({source:id==='psg-noise'?'noise':'tone'});
    return Object.hasOwn(PCM_BUILTIN_SHAPES,id)?createPcmBuiltinPreset(PCM_BUILTIN_SHAPES[id]):FM_PRESETS[id];
  },
  getPresetTarget:presetTarget,
  async validateTarget(kind,channel,preset){
    if(kind==='pcm'&&!codeActive&&isLocalChannelTarget()&&!pcmPlaybackVoice.isReady()){
      await ensureAudioReady({announce:false});
    }
    validateChannelPreset(kind,channel,preset);
  },
  selectAuto(kind){
    songControls.selectChip(kind==='fm'?'ym2612':kind);
    songControls.selectTarget('synth');
    selectEditorChip(editorButtonForKind(kind));
  },
  async applyChannel(kind,channel,preset){
    if(kind==='psg'&&songPsgLiveView?.source==='vgm'&&canEditSongPsg()){
      songControls.applyPsgPreset(channel,psgChannelSettings(preset));return;
    }
    if(songLiveView?.source==='vgm'&&canEditSongFm()){
      songControls.applyFmPreset(channel,{...preset,keyMask:preset.capturedVoice?.keyMask??15});
      return;
    }
    await applyLocalPreset(kind,channel,preset);
  },
  setEditorKind(kind) {
    activeInstrumentKind = kind;
    selectEditorChip(editorButtonForKind(kind));
    songControls?.selectChip(kind==='pcm'?'pcm':kind === 'psg' ? 'psg' : 'ym2612');
  },
  getDefaultPresetId:kind=>kind==='pcm'?'pcm-sine':kind === 'psg' ? 'psg-default' : 'one-op-basic',
  getDefaultPreset:kind=>kind==='pcm'?createPcmBuiltinPreset('sine'):kind==='psg'?createPsgPreset({}):FM_PRESETS['one-op-basic'],
  onApplySaved:applySavedAuthors,
  onAutoApplyChanged(enabled) {
    // Switching to manual saving freezes the last accepted authoring state.
    // Do not overwrite registers that a running Code loop has since changed.
    if(!enabled)savedFmPlayback=synthFiles.getSavedEditorPreset('fm');
  },
  getPresetKind:id=>Object.hasOwn(PCM_BUILTIN_SHAPES,id)?'pcm':null,
  applyPlayingChannelPreset(id,preset=id==='psg-default'?createPsgPreset({}):FM_PRESETS[id]) {
    if(isPsgPreset(preset)&&songPsgLiveView?.source==='vgm'&&canEditSongPsg()) {
      const {attenuation,noiseType,noiseRate}=preset.settings;
      editObservedPsg(songPsgLiveView.channel===3?{attenuation,noiseType,noiseRate}:{attenuation});
      return true;
    }
    if (!preset || isPsgPreset(preset) || isPcmPreset(preset) ||
        songLiveView?.source!=='vgm' || !canEditSongFm()) return false;
    const {channel}=songLiveView;
    const keyMask=preset.capturedVoice?.keyMask;
    songControls.applyFmPreset(channel,keyMask===undefined ? preset : {...preset,keyMask});
    setStatus(`Applied ${preset.label??id.replace(/^vfs:/,'')} to VGM CH${channel+1}.`);
    return true;
  },
  applyPreset:applyPresetState,
  applySnapshot:applyPresetData,
  onSaved(path) {
    if(isPcmTonePath(path)) {
      currentPcmPresetName='vfs:'+path;pcmPresetSelect.value=currentPcmPresetName;
    } else if (isPsgTonePath(path)) {
      currentPsgPresetName = 'vfs:' + path;
      syncChannelPresetSelection();
    } else {
      currentPresetName='vfs:'+path;
      importedTfiName=path.split('/').pop();
      presetSelect.value=currentPresetName;
    }
    updateTfiSummary();
  },
  onListChanged:syncFilePresetOptions,
  onBeforeWorkspaceReplace:async()=>{
    await songControls?.stop();
    await stopRecordingForReference();
    stopAllNotes();
    await cddaHost?.beforeWorkspaceReplace();
  },
  onWorkspaceReplaced:async()=>{songControls?.reset();await cddaHost?.resetWorkspace();},
  isObserving:()=>isSongChannelTarget()||isLocalChannelTarget(),
  canEditObservation:canEditSongFm,
  canEditPsgObservation:canEditSongPsg,
  canEditPcmObservation:canEditSongPcm,canEditPcmSample:()=>Boolean(pcmDraftVoice()),
  canLoadWhileObserving:()=>codeActive||isLocalChannelTarget()||isFmSongPlaying()||isPsgSongPlaying()||isPcmSongPlaying(),
  isChipModeLocked:isFmSongPlaying,
  stopAllNotes:()=>{if(!editorSwitchPending&&!codeActive&&!isFmSongPlaying()&&!isPsgSongPlaying()&&!isPcmSongPlaying())stopAllNotes();},
  setStatus,
});
export const startupReady = synthFiles.ready.then(()=>applySavedAuthors({initial:true})).catch(error=>setStatus(`Saved sounds: ${error.message}`));
songControls = setupSynthSongControls({
  useNukedEngine,
  getLocalState:getLocalChannelState,
  showPcmDetails:()=>pcmStatusDetails.checked,
  showAll:()=>showAllChannels,onOverview:renderVoiceOverview,
  mix:commonMix,
  project:synthProject,
  getAudio:async()=>{
    await ensureAudioReady();
    await referenceRecordingStop;
    return {context:audioContext, output:finalOutputBus};
  },
  beforeResume:stopRecordingForReference,
  getVolume:()=>masterVolume,
  onFileSelected:path=>synthFiles.selectFile(path),
  onLiveView:setSongLiveView,
  onTargetState:state => {
    if (!['cdda','pwm'].includes(editorChip)&&state.target !== 'synth' && ['loading','playing','paused','seeking'].includes(state.playback)) {
      const chip = state.chip === 'pcm'?'pcm':state.chip === 'psg' ? 'psg' : 'ym2612';
      if (editorChip !== chip) selectEditorChip(editorButtonForKind(chip==='ym2612'?'fm':chip));
    }
    setSongTargetState(state);
    if(!['cdda','pwm'].includes(editorChip)&&state.target==='synth'&&!editorSwitchPending){
      const kind=state.chip==='pcm'?'pcm':state.chip==='psg'?'psg':'fm';
      if(kind!==activeInstrumentKind)void switchEditorChip(editorButtonForKind(kind));
    }
  },
  async onCopyToSynth(preset,name,metadata) {
    if(metadata?.source==='local')return synthFiles.saveFromPreset(preset,name);
    const copied = await synthFiles.createFromPreset(preset,name);
    // Copy auditions an FM instrument. OP metadata on an ordinary saved tone
    // must not otherwise change the chip-wide DAC switch when it is opened.
    if (copied && !isPsgPreset(preset) && !isPcmPreset(preset)) {
      commonState.dacEnabled = false;
      synth?.setDacEnabled(false);
      loopSynth?.setDacEnabled(false);
      syncControlsFromState();
    }
    return copied;
  },
  onStatus:setStatus,
});
const codeTools=setupFmCodeTools();
codeControls=setupSynthCodeControls({
  transformDeclarations:codeTools.declarations,
  allowTextFiles:true,
  writeText(path,source){
    if(/\.json$/i.test(path))parseJsonTone(path,source);
    synthProject.fs.writeText(path,source);
  },
  keepRunningOnKeyboard:true,
  persistentExpanded:true,
  onViewChange:mode=>expandedTabs?.showInput(mode),
  onExpandedChange:value=>expandedTabs?.setExpanded(value),
  project:synthProject,files:synthFiles,getRuntime:getCodeRuntime,onBeforeRun:beforeCodeRun,
  onModeChange:mode=>{
    if(mode==='code'&&!codeActive&&hasActiveRecordingPerformance())void stopRecordingForReference({keepCode:true});
    if(mode==='keyboard')codeOutput.open();
    updateKeyboardAvailability();updateLooperUi();updateEventRecordUi();
  },
  setStatus,
});
document.getElementById('synthStopAll').addEventListener('click',async event=>{
  event.currentTarget.blur();
  const stops=await Promise.allSettled([codeControls.stop(),songControls.stop(),cddaHost?.stop()]);
  try {
    await stopRecordingForReference();
    const failure=stops.find(result=>result.status==='rejected'&&result.reason?.name!=='AbortError');
    if(failure)throw failure.reason;
  }catch(error){setStatus(error.message);}
});
expandedTabs=setupSynthExpandedTabs({codeControls,elements:{chipTabs:editorChipTabs},selectChip:button=>switchEditorChip(button)});
const cddaFiles=createSynthCodeProject(synthProject);
cddaHost=setupSynthCdda({
  project:synthProject,ready:synthFiles.ready,readFile:cddaFiles.readFile,
  ensureAudio:()=>ensureAudioReady({announce:false}),getContext:()=>audioContext,getInput:()=>performanceOutputBus,
  getMaster:()=>codeActive?1:masterVolume,
  getMix:()=>{const muted=commonMix.getChannelMuted('cdda:0');return{volume:commonMix.getGroupVolumes().cdda,pan:0,muted,effectiveMuted:muted};},
  onStatus:setStatus,isVisible:()=>editorChip==='cdda'&&!document.hidden,
  onOutput(){
    if(editorChip==='cdda'&&cddaHost&&!cddaHost.keyboard.read().ownsPlayback){
      for(const [key]of activeKeys){activeKeys.delete(key);heldKeys.delete(key);}
      for(const voice of voices){voice.held=false;voice.key=null;voice.startedAt=0;}
    }
    updateKeyboardAvailability();updateKeyboardVisuals();
  },
  openOutput:()=>{if(!codeActive)codeOutput.open();},
  addFiles:()=>document.getElementById('cddaProjectInput').click(),
});
cddaHost.source.subscribe(state=>{cddaPlaying=state.state==='playing';cddaOverviewState=state;});
const cddaProjectInput=document.getElementById('cddaProjectInput');
cddaProjectInput.addEventListener('change',()=>{
  const files=Array.from(cddaProjectInput.files??[]);cddaProjectInput.value='';
  void synthFiles.importMediaFiles(files).catch(error=>setStatus(`CD-DA Files: ${error.message}`));
});
window.addEventListener('pagehide',event=>{
  void codeControls?.stop();
  stopAllNotes();
  void stopRecordingForReference();
  if(event.persisted){songControls.stop();void cddaHost?.stop();}
  else {
    songControls.dispose();
    liveHighlighter.dispose();
    psgLiveHighlighter.dispose();
    pcmLiveHighlighter.dispose();
    codeControls?.dispose();expandedTabs?.dispose();void codeAudio?.dispose();
    void cddaHost?.dispose();
    psgControls.dispose();
    pcmControls.dispose();pcmAudio.dispose();pcmSongAudio.dispose();pcmEventAudio.dispose();pcmLoopAudio.dispose();
    psgAudio.dispose();
    psgEventAudio.dispose();
    psgLoopAudio.dispose();
    ++songAuditionGeneration;
    if (songAuditionBus) songAuditionBus.gain.value = 0;
    void songAuditionMegaSynth?.close();
    songAuditionBus?.disconnect();
  }
});
updateKeyboardAvailability();
updateMasterVolumeUi();

// A desktop output adapter observes/reroutes this final bus. Chip rendering,
// analyser branches and the looper's live capture remain in the Web Audio graph.
if (window.__TAURI_INTERNALS__) {
  Object.defineProperty(window, 'tetoricaSynthAudio', {
    value: Object.freeze({
      setSwitching(value) {
        switchingAudioOutput = value === true;
        if(switchingAudioOutput)void stopRecordingForReference();
        updateKeyboardAvailability();updateLooperUi();updateEventRecordUi();
      },
      async ensureReady() {
        await ensureAudioReady();
        return {context: audioContext, output: finalOutputBus};
      },
      async stopPlayback() {
        songControls?.stop();
        await stopRecordingForReference();
        stopAllNotes();
        await cddaHost?.stop();
        // Key-off alone can leave a long release tail playing after switching.
        synth?.reset();
        loopSynth?.reset();
        applyPatchToVoices();
        updateLooperUi();
        updateEventRecordUi();
      },
    }),
  });
  window.dispatchEvent(new Event('tetorica-synth-ready'));
}
masterVolumeRange?.addEventListener(
  "input",
  () => {
    masterVolume =
      Number(masterVolumeRange.value) /
      100;
    updateMasterVolumeUi();
    applyMasterVolume();
  }
);
updateLooperUi();
updateEventRecordUi();
