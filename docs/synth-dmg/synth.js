// SPDX-License-Identifier: BSD-3-Clause
import {setupReferenceTransport} from '../synth/reference_transport.js';
import {setupDirectSound} from './direct_sound.js';
import {gbsTracks} from './gbs.js';
import {createAudio} from './audio.js?v=dmg-gbs-1';
import {setupGameboyCodeHost} from './code_host.js?v=dmg-slots-1';
import {createGameboyCodeLive,gameboyCodeLiveView} from './code_live.js?v=dmg-vgm-manual-1';
import {createEditor} from './editor.js?v=dmg-lights-1';
import {createGameboyCodeEdit} from './code_parameter_edit.js?v=dmg-vgm-manual-1';
import {createChannelOverview} from './channel_overview.js?v=dmg-gbs-1';
import {createSynthLiveHighlighter} from '../synth/synth_live_highlight.js';
import {autoPath,channelPaths,channelDisplay} from './channel_slots.js';
import {createGameboyChannelBank,readGameboyChannelBank,applyGameboyChannelEdit,updateGameboyChannelBank} from './channel_bank.js?v=dmg-vgm-manual-1';
import {setupGameboyVgmImport} from './vgm_library.js?v=dmg-vgm-manual-1';
import {setupSynthMenu} from '../synth/synth_menu.js';
import {setupSynthExpandedTabs} from '../synth/synth_expanded_tabs.js?v=huc-code-workspace-1';
import {setupGameboySongControls} from './song_controls.js?v=dmg-gbs-1';
import {createGameboySongAudition} from './song_audition.js?v=dmg-vgm-manual-1';
import {prepareGameboySongVoice} from './song_voice.js?v=dmg-vgm-manual-1';
import {createDefaultPreset, readPreset, presetToCode} from './preset.js';
import {applyGameboyDocumentChanges} from './instrument_document_edit.js';
import {createSpuOutputVisualizer} from '../synth-spu/spu_synth_visualizer.js';
import {createFretboardState, createFretboardLayout, renderFretboardControls, buildKeyboard,
  setInstrument, setFretPosition, setStringWindowIndex, midiToNoteName} from '../synth/synth_keyboard.js';

const $ = id => document.getElementById(id);
function displayPreference(id,name,onChange){
  const input=$(id),key='tetorica-dmg-synth.'+name;
  try{input.checked=localStorage.getItem(key)!=='false';}catch{}
  input.addEventListener('change',()=>{
    try{localStorage.setItem(key,String(input.checked));}catch{}
    input.blur();onChange(input.checked);
  });
  return input;
}
const protectKey='tetorica-dmg-synth.protectPresets';
let protectPresets=true;
try { protectPresets=localStorage.getItem(protectKey)!=='false'; } catch {}
$('dmgSettingProtect').checked=protectPresets;
const tremolo={root:$('keyboardTremolo'),mode:'normal',onMs:125,offMs:10,change:updateTremolo};
const channelButtons=$('dmgChannelSelect').querySelectorAll('button');
const status = (text, error = false) => {
  $('audioStatus').textContent = text;
  $('audioStatus').dataset.error = String(error);
};
const report = error => status(error?.message ?? String(error), true);
let audio = null, opening = null, disposed = false, epoch = 0, sequence = 0, importSequence = 0, switchingAudioOutput = false;
let preset = createDefaultPreset(), revision = 0, octave = 0, pitch = 0;
let playbackPreset=readPreset(preset),playbackRevision=0;
const autoUpdateKey='tetorica-dmg-synth.autoUpdate';
let autoUpdate=true;
try { autoUpdate=localStorage.getItem(autoUpdateKey)!=='false'; } catch { /* Keep the session default if storage is unavailable. */ }
let channelBank=createGameboyChannelBank(preset),channelTarget='synth',editorLive=null;
let queue = Promise.resolve(), captureWork = null;
let vgmImport = null, codeHost = null, codeLive = null, applySequence = 0, liveSignature = null, songControls = null, lastSongState = null, audition = null, auditionSelectionKey = null, pausedVoiceCache = null;
let localGateMask=0, referenceGateMask=0, auditionGateMask=0;
let expandedTabs=null, gsfPlayer=null, gsfVoiceState=null;
const notes = new Map(), auditionNotes = new Map(), vgmNotes = new Map(), fret = createFretboardState();
const pitchWheels = [[$('pitchBend'), $('pitchValue')], [$('keyboardPitchBend'), $('keyboardPitchValue')]];
const visualizer = createSpuOutputVisualizer({canvas: $('outputCanvas')});
visualizer.setMode('waveform');
const enqueue = action => {
  const task = queue.then(action);
  queue = task.catch(report);
  return task;
};
const capacity = () => channelTarget!=='synth'?1:playbackPreset.source === 'pulse' && !channelBank[0].pulse.sweep.enabled ? 2 : 1;
function updateKeys() {
  const keys = new Set([...notes.values(),...auditionNotes.values(),...vgmNotes.values()].map(note => note.key));
  for (const button of $('keyboard').querySelectorAll('.key')) {
    const active = keys.has(button.dataset.key);
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
    const entry=layout?.entries.find(item=>item.key===button.dataset.key);
    if(entry)button.disabled=!active&&!canPlay(entry.midi+octave*12);
  }
  visualizer.setRunning(notes.size > 0 || Boolean(codeHost?.isRunning()) || Boolean(lastSongState?.playing) || Boolean(audition?.read().soundingCount));
  updateKeyboardHint();
}
function readVoices(state) {
  if(state.channelPresets)channelBank=readGameboyChannelBank(state.channelPresets);
  const owners = new Set(state.voices.map(voice => voice.id));
  for (const [source, note] of notes) if (note.started && !owners.has(note.id)) notes.delete(source);
  updateKeys();
  updateKeyboardHint();
}
function reviewingSong(state=lastSongState){return Boolean(state?.paused||state?.retained);}
function channelContext(){return isSongActive()||lastSongState?.retained?'vgm':codeHost?.isRunning()?'code':'synth';}
function selectedPreset(){return pausedSongVoice()?.preset??(channelTarget==='synth'||channelContext()==='vgm'?readPreset(preset):readPreset(channelBank[channelTarget]));}
function updateKeyboardHint() {
  const trial=pausedSongVoice();
  $('dmgKeyboardHint').textContent=reviewingSong()&&isSongChannelView()?trial?.playable?`${lastSongState.retained?'Last':'Paused'} ${lastSongState.format} CH ${lastSongState.liveVoice+1} · keyboard audition · one physical voice${trial.source==='noise'?' · keys retrigger the same Noise':''}.`:trial?.reason??'Select a playable VGM channel.':lastSongState?.playing?'Pause to audition a song channel.':'Every key plays the selected source. No keyboard split.';
  if(lastSongState?.playing){
    $('dmgKeyboardHint').textContent=lastSongState.canInteract?'Keyboard and controls write to the same four song channels. Later VGM writes can change them again.':lastSongState.interactionMessage??'Finishing the song…';
    return;
  }
  if(isSongActive()&&isSongChannelView()) return;
  if(codeHost?.isRunning()){
    const target=keyboardTarget();
    $('dmgKeyboardHint').textContent=target.channel===null?'Keyboard uses the selected source. Code continues; the latest Key On owns each physical channel.':`Keyboard plays CH ${target.channel+1}, using its live settings. The latest Key On owns this physical channel.`;
    return;
  }
  if(channelTarget!=='synth'){
    $('dmgKeyboardHint').textContent='Display, controls and keyboard use this physical channel. Selecting it does not copy settings.';
    return;
  }
}
function updatePresetUi() {
  renderChannelView();
  if (document.activeElement !== $('instrumentName')) $('instrumentName').value = preset.name;
  if (!$('codeOutput').hidden) $('codeOutput').value = presetToCode(preset);
  updateKeyboardHint();
  if (!layout || keyboardSource !== preset.source) renderKeyboard();
  else updateKeys();
}
function audioFailed(error) {
  localGateMask=0;renderChannelActivity();
  gsfPlayer?.stop();
  songControls?.stop();
  void stopAudition().catch(()=>{});
  epoch++;
  void codeHost?.stop();
  notes.clear(); updateKeys();
  const failed = audio; audio = null;
  visualizer.disconnect();
  if (failed) void failed.dispose().catch(() => {});
  $('startAudio').textContent = 'Enable audio';
  report(error);
}
// Show slow operations without moving controls or intercepting Stop.
const pendingLoads = new Map();
let loadingTimer;
function loading(id, message) {
  if (pendingLoads.get(id) === message) return;
  if (message) pendingLoads.set(id,message);
  else pendingLoads.delete(id);
  const notice = $('dmgLoading');
  function render() {
    loadingTimer = null;
    notice.textContent = pendingLoads.values().next().value ?? '';
    notice.hidden = !pendingLoads.size;
  }
  if (!pendingLoads.size || !notice.hidden) {
    clearTimeout(loadingTimer);
    render();
  } else if (!loadingTimer) loadingTimer = setTimeout(render,120);
}

async function ensureAudio() {
  if (disposed) throw new Error('DMG Synth is closed');
  if (!audio && !opening) {
    $('startAudio').disabled = true;
    status('Preparing DMG audio…');
    loading('audio','Loading DMG audio…');
    opening = (async () => {
      const engine = await createAudio({volume: Number($('masterVolume').value), apuVolume: Number($('dmgApuVolume').value), onGateChange:mask=>{localGateMask=mask;renderChannelActivity();}, onError: audioFailed});
      try {
        // Manual drafts remain visible while WASM loads, but only accepted
        // settings and the existing physical-channel bank may reach the APU.
        let applied, appliedPitch;
        do {
          applied = playbackRevision; appliedPitch = pitch;
          await engine.command('loadPreset', [readPreset(playbackPreset)]);
          await engine.command('loadChannelBank',[readGameboyChannelBank(channelBank)]);
          await engine.command('setPitch', [appliedPitch]);
        } while (applied !== playbackRevision || appliedPitch !== pitch);
        if (disposed) throw new Error('DMG Synth is closed');
        engine.setVolume(Number($('masterVolume').value));
        engine.setApuVolume(Number($('dmgApuVolume').value));
        if(lastSongState?.channelMuteMask)void engine.command('setChannelMask',[lastSongState.channelMuteMask]).catch(report);
        audio = engine;
        visualizer.connect(engine.context, engine.outputNode);
        $('startAudio').textContent = 'Audio ready';
        status('Audio ready · play the keyboard. Choose Pulse, Wave or Noise to explore.');
        syncChannelObservers();renderChannelView();
        return engine;
      } catch (error) {await engine.dispose(); throw error;}
    })().finally(() => {opening = null; loading('audio'); $('startAudio').disabled = false;});
  }
  const engine = audio ?? await opening;
  await engine.resume();
  return engine;
}
async function applyPreset(value, {load=false,message,isCurrent=()=>true,keepSongPaused=false,
  record=true,applyAudio,displayPreset}={}) {
  const next=readPreset(value),shown=readPreset(displayPreset??next),files=codeHost?.files;
  if(disposed||!isCurrent())return false;
  const audible=applyAudio??(record?files?.isAutoApply?.()!==false:true);
  try{if(record){files?.canEditSound?.();files?.validateSoundEdit?.(shown);}}
  catch(error){liveSignature=null;updatePresetUi();throw error;}
  // Selecting an author document shows its working version in Auto. Physical
  // CH selection itself never copies settings into this document.
  // Capture owns the view change until its Files transaction commits.
  if(load)editor.discardWaveDraft();
  if(load&&!keepSongPaused&&channelTarget!=='synth'){
    channelTarget='synth';liveSignature=null;songControls?.setView?.('synth',{notify:false});syncChannelObservers();
  }
  if(!audible){
    if(record)files?.recordSoundEdit?.(shown);
    preset=shown;revision++;updatePresetUi();
    status(message??'Unsaved sound changes · Save in Files to apply.');
    return true;
  }
  const request=++applySequence,displayRevision=revision;
  const retainPause=Boolean(lastSongState?.paused),retainSong=Boolean(lastSongState?.playing);
  const interactionRun=retainSong?lastSongState.interaction?.runId:null;
  if(isSongActive()&&!retainPause&&!retainSong&&!keepSongPaused)songControls?.stop();
  if(audition?.isRunning())await stopAudition();
  if(disposed||request!==applySequence||!isCurrent())return false;
  const engineAtSelection=audio,keepCode=Boolean(engineAtSelection&&codeHost?.isRunning());
  const codeClient=keepCode?engineAtSelection.getGameboyClient():null;
  void codeClient?.catch(()=>{});
  const previous=playbackPreset;
  const replacesVoices=load||previous.source!==next.source;
  function publish(){
    // Do not replace a newer manual JSON/drawing that arrived during the reply.
    if(revision===displayRevision){
      if(record)files?.recordSoundEdit?.(shown);
      preset=readPreset(shown);revision++;
    }
    updatePresetUi();
  }
  if(!audio){
    channelBank=updateGameboyChannelBank(channelBank,previous,next,{replace:load});
    playbackPreset=next;playbackRevision++;publish();
    if(load||previous.source!==next.source)setPitchUi(0);
    status(message??'Instrument updated · enable audio, then play.');return true;
  }
  return enqueue(async()=>{
    const engine=audio;let client,accepted;
    const current=()=>!disposed&&request===applySequence&&isCurrent()&&audio===engine
      &&(keepCode?engine===engineAtSelection&&codeHost?.isRunning()&&client?.isCurrent():!codeHost?.isRunning());
    async function reconcile(){
      if(!accepted||disposed||request!==applySequence||audio!==engine||(!keepSongPaused&&!isCurrent()))return;
      const state=await engine.read();
      if(disposed||request!==applySequence||audio!==engine||(!keepSongPaused&&!isCurrent()))return;
      // A Stop may arrive after native acceptance but before its reply. The
      // checkpoint already contains this edit; keep its accepted author cache
      // aligned without replacing a later working draft or a newer selection.
      if(JSON.stringify(state.preset)===JSON.stringify(accepted)){
        if(revision===displayRevision)publish();
        playbackPreset=next;playbackRevision++;readVoices(state);
      }
    }
    try{
      client=codeClient?await codeClient:null;
      if(!engine||!current())return false;
      // Session CH edits must survive an unrelated Save. The native common edit
      // also compares only these fields, preserving Code notes, gates and pan.
      const stateBefore=await engine.read();if(!current())return false;
      accepted=load?next:applyGameboyDocumentChanges(stateBefore.preset,previous,next);
      if(record){files?.canEditSound?.();files?.validateSoundEdit?.(shown);}
      if(keepCode)await engine.applyCodePreset(accepted,{isCurrent:current,replace:load});
      else await engine.command(load?'loadPreset':'setPreset',[accepted]);
      if(!current()){await reconcile();return false;}
      playbackPreset=next;playbackRevision++;publish();
      if(replacesVoices&&!keepCode){epoch++;notes.clear();updateKeys();}
      if(!keepCode&&(load||previous.source!==next.source)){setPitchUi(0);await engine.command('setPitch',[0]);}
      if(!current())return false;
      const state=await engine.read();if(!current())return false;
      readVoices(state);
      if(retainSong&&interactionRun!==null&&interactionRun!==undefined)songControls?.applyPreset(next,{previous,replace:load,runId:interactionRun});
      visualizer.wake();
      status(message??(retainSong?'Instrument updated · VGM continues; later song writes can change it again.':'Instrument updated.'));
      return true;
    }catch(error){
      await reconcile();
      if(error.name==='AbortError')return false;
      throw error;
    }
  });
}
async function applyEditorChange(value,{previous,channel,origin}={}) {
  if(channel===null||channel===undefined)return applyPreset(value);
  const edit=createGameboyCodeEdit(previous,value,channel);
  if(!Object.keys(edit.changes).length)return true;
  if(origin!=='Slot'&&(origin==='VGM'||origin==='VGM live'||channelContext()==='vgm')){
    if(reviewingSong()){
      if(!songControls.editSnapshot(edit))return false;
      status(`${lastSongState.format??'VGM'} CH ${channel+1} updated · play a key to audition.`);return true;
    }
    if(!lastSongState?.playing||!lastSongState.canInteract)return false;
    songControls.applyEdit(edit);visualizer.wake();status(`${lastSongState.format??'VGM'} CH ${channel+1} updated · playback continues.`);return true;
  }
  if(origin!=='Slot'&&codeHost?.files?.recordChannel){
    codeHost.files.recordChannel(channel,value);
    if(protectPresets&&!codeHost.files.isAutoApply()){
      renderChannelView();status('Save in Files to apply CH'+(channel+1)+'.');return true;
    }
  }
  if(!audio){
    channelBank=applyGameboyChannelEdit(channelBank,edit);playbackRevision++;
    renderChannelView();return true;
  }
  // Keep successive knob edits in order; a later whole-instrument load may
  // cancel them, but a second field edit must not discard the first field.
  const code=Boolean(codeHost?.isRunning()),engine=audio,request=applySequence,client=code?engine.getGameboyClient():null;
  void client?.catch(()=>{});
  return enqueue(async()=>{
    let lease;
    const current=()=>!disposed&&audio===engine&&request===applySequence&&(code?lease?.isCurrent()&&codeHost?.isRunning():!codeHost?.isRunning());
    try{
      if(client)lease=await client;
      if(!current())return false;
      const state=code?await engine.applyCodeEdit(edit,{isCurrent:current}):await engine.applyChannelEdit(edit,{isCurrent:current});
      if(disposed||audio!==engine||request!==applySequence)return false;
      readVoices(state);
      visualizer.wake();
      status(`CH ${channel+1} updated${code?' · Code continues':''}.`);
      const observer=code?codeLive:editorLive;
      if(autoUpdate)void observer?.refresh().catch(report);
      else observer?.commitEdit(edit);
      return true;
    }catch(error){
      // A Stop can win after the native edit commits but before its reply.
      if(!disposed&&audio===engine&&request===applySequence){
        const state=await engine.read();
        if(!disposed&&audio===engine&&request===applySequence){readVoices(state);updatePresetUi();}
      }
      if(error.name==='AbortError')return false;
      throw error;
    }
  });
}
const editor = createEditor({tremolo,root: $('voiceEditor'), sourceControls: $('dmgSourceControls'), onChange: applyEditorChange, onError: report});
const overviewRoot=$('dmgOverview'),overview=createChannelOverview(overviewRoot);
const showAllKey='tetorica-dmg-synth.showAll';
let showAll=false;
try{showAll=localStorage.getItem(showAllKey)==='true';}catch{}
function syncOverview(){
  $('dmgShowAll').checked=$('dmgSettingShowAll').checked=showAll;
  overviewRoot.hidden=!showAll;
}
syncOverview();
for(const input of [$('dmgShowAll'),$('dmgSettingShowAll')])input.addEventListener('change',()=>{
  showAll=input.checked;input.blur();
  try{localStorage.setItem(showAllKey,String(showAll));}catch{}
  overview.clear();syncOverview();renderChannelActivity();syncChannelObservers();renderChannelView();
});
const overviewVisible=()=>showAll&&!document.hidden&&!$('dmgApuPanel').hidden&&!$('dmgSynthEditor').hidden;
const highlightToggle=displayPreference('dmgSettingHighlight','liveHighlight',enabled=>{
  highlighter.setEnabled(enabled);renderChannelView();
});
const highlighter=createSynthLiveHighlighter({controls:editor.getLiveHighlightControls(),enabled:highlightToggle.checked});
setupSynthMenu({document,window});
vgmImport = setupGameboyVgmImport({root:$('vgmImport'),onStatus:status,
  onSource:async(source,options)=>{
    const result=await codeHost.files.saveSongSource(source,options);
    if(result) showReferenceFormat('vgm');
    return result;
  },
  onSounds:(sounds,options)=>codeHost.files.saveVgmSounds(sounds,options)});

const keyboard = document.createElement('div'); keyboard.className = 'keyboard';
$('keyboard').append(keyboard);
const tools = Object.fromEntries(['instrument','position','fret','strings','window'].map(name => {
  const node = document.createElement('div');
  node.className = `fretboard-${name} ${['fret','strings'].includes(name) ? 'fret-display' : 'toolbar-group'}`;
  return [name,node];
}));
const toolbar = document.createElement('div'); toolbar.className = 'fretboard-toolbar';
const summary = document.createElement('div'); summary.className = 'fretboard-row fretboard-summary'; summary.append(tools.fret,tools.strings,$('keyboardTremolo'));
const choices = document.createElement('div'); choices.className = 'fretboard-row';
for (const name of ['instrument','position','window']) choices.append(tools[name]);
toolbar.append(summary,choices); $('keyboardFretboard').append(toolbar);
let layout, keyboardSource, keyboardEntries;
function renderKeyboard() {
  {
    keyboardSource = preset.source;
    layout = createFretboardLayout({state:fret});
    renderFretboardControls({instrumentRoot:tools.instrument,positionRoot:tools.position,fretDisplayRoot:tools.fret,
      stringDisplayRoot:tools.strings,stringWindowRoot:tools.window,state:fret,
      onInstrumentChange(value) {stopNotes();setInstrument(fret,value);renderKeyboard();},
      onPositionPresetSelect(value) {stopNotes();setFretPosition(fret,value);renderKeyboard();},
      onStringWindowChange(value) {stopNotes();setStringWindowIndex(fret,value);renderKeyboard();}});
    const entries = keyboardEntries = layout.entries.map(entry => ({...entry,midi:entry.midi+octave*12,noteName:midiToNoteName(entry.midi+octave*12)}));
    buildKeyboard({root:keyboard,rowDefs:layout.rowDefs,layoutEntries:entries,showPitch:false,
      onPointerDown(event,entry) {if (event.button===0) press(`pointer:${event.pointerId}`,entry);},
      onPointerUp(event) {release(`pointer:${event.pointerId}`);},onPointerCancel(event) {release(`pointer:${event.pointerId}`);}});
    for (const button of keyboard.querySelectorAll('.key')) {
      const entry = entries.find(item => item.key === button.dataset.key);
      button.disabled = !canPlay(entry.midi);
      if (button.disabled) button.title = 'Below this hardware channel’s pitch range. Raise the octave.';
      button.addEventListener('keydown', event => {
        if (event.key===' '||event.key==='Enter') {event.preventDefault(); if(!event.repeat) press(`button:${entry.key}`,entry);}
      });
      button.addEventListener('keyup',event=>{if(event.key===' '||event.key==='Enter') {event.preventDefault();release(`button:${entry.key}`);}});
    }
  }
  $('octaveValue').textContent = `${octave>0?'+':''}${octave}`;
  $('octaveDown').disabled = octave<=-2; $('octaveUp').disabled = octave>=2;
  updateKeys();
}
function canPlay(midi) {
  if(lastSongState?.seeking||lastSongState?.seekPreparing)return false;
  if(isSongActive()&&!lastSongState?.paused&&(!lastSongState?.playing||!lastSongState.canInteract))return false;
  const hz = 440*2**((midi-69)/12);
  const trial=pausedSongVoice();
  if(reviewingSong()&&isSongChannelView()&&(!trial?.playable||lastSongState.capturing))return false;
  const source=trial?.source??keyboardTarget().source;
  return midi>=0 && midi<=127 && (source==='noise' || hz>=(source==='wave'?32:64));
}
function keyboardTarget(){
  const channel=channelTarget==='synth'?null:channelTarget;
  return {channel,source:channel===null?playbackPreset.source:channel<2?'pulse':channel===2?'wave':'noise'};
}
function armTremolo(note){
  clearTimeout(note.timer);
  const {mode}=tremolo;
  if(note.gateClosed && (mode!=='on-off' || tremolo.offMs===0)){
    note.gateClosed=false;
    sendGate(true);
  }
  if(mode==='normal')return;
  function sendGate(on){
    if(note.isHeld())Promise.resolve().then(()=>note.isHeld() && note.gate(on)).catch(report);
  }
  function tick(){
    if(!note.isHeld())return;
    if(mode==='on-off' && !note.gateClosed){
      sendGate(false);
      note.gateClosed=tremolo.offMs>0;
    }else{
      note.gateClosed=false;
    }
    if(!note.gateClosed)sendGate(true);
    schedule();
  }
  function schedule(){
    note.timer=setTimeout(tick,note.gateClosed?tremolo.offMs:tremolo.onMs);
  }
  schedule();
}
function attachTremolo(note,map,source,gate){
  note.isHeld=()=>!disposed && map.get(source)===note;
  note.gate=gate;
  if(note.isHeld())armTremolo(note);
}
function updateTremolo(phase){
  for(const map of [notes,vgmNotes,auditionNotes]){
    for(const note of map.values()){
      if(note.gate && (!phase || phase===(note.gateClosed?'off':'on')))armTremolo(note);
    }
  }
}
function pressVgm(source,entry){
  if(switchingAudioOutput||vgmNotes.has(source)||!canPlay(entry.midi))return;
  const note={id:`dmg-vgm-key:${++sequence}`,key:entry.key,midi:entry.midi};
  vgmNotes.set(source,note);
  try{
    const result=songControls.noteOn(note.id,note.midi,keyboardTarget());
    if(!result){vgmNotes.delete(source);updateKeys();return;}
    if(result.stolenId)for(const [key,old]of vgmNotes)if(old.id===result.stolenId)vgmNotes.delete(key);
    attachTremolo(note,vgmNotes,source,on=>songControls.keyboardGate(note.id,on));
    updateKeys();status(`VGM CH ${result.channel+1} · keyboard plays alongside the song.`);
  }catch(error){vgmNotes.delete(source);updateKeys();report(error);}
}
function press(source, entry) {
  if(codeHost?.getState?.()?.busy)return;
  if(lastSongState?.seekPreparing){status('Finishing the previous seek · try the keyboard again when ready.');return;}
  if(lastSongState?.playing){pressVgm(source,entry);return;}
  if(reviewingSong()&&isSongChannelView()){pressAudition(source,entry);return;}
  if(isSongActive()&&!lastSongState?.paused)return;
  if (switchingAudioOutput||notes.has(source)||!canPlay(entry.midi)) return;
  const note = {id:`gameboy-synth:${++sequence}`,key:entry.key,midi:entry.midi,epoch,started:false};
  notes.set(source,note); updateKeys();
  void enqueue(async () => {
    if (switchingAudioOutput || notes.get(source)!==note || note.epoch!==epoch) return;
    const engine = await ensureAudio();
    if (switchingAudioOutput||notes.get(source)!==note||note.epoch!==epoch) return;
    if(codeHost?.getState?.()?.busy||!codeHost?.isRunning()&&codeHost?.openOutput?.()===false){notes.delete(source);updateKeys();return;}
    note.started = true;
    const target=keyboardTarget();
    const result = await engine.command('noteOn',[note.id,note.midi,...(target.channel===null?[]:[{channel:target.channel}])]);
    if (audio!==engine||note.epoch!==epoch) return;
    if (result.stolenId) for (const [key,old] of notes) if (old.id===result.stolenId) notes.delete(key);
    attachTremolo(note,notes,source,on=>engine.command('keyboardGate',[note.id,on]));
    readVoices(await engine.read());
    status(target.source==='noise' ? 'Noise triggered · pitch is set by Noise clock controls.' : `${midiToNoteName(note.midi)} · ${notes.size}/${capacity()} voices`);
  }).catch(error=>{if(notes.get(source)===note) notes.delete(source);updateKeys();report(error);});
}
function release(source) {
  if(vgmNotes.has(source)){const note=vgmNotes.get(source);vgmNotes.delete(source);if(!disposed)songControls?.noteOff(note.id);updateKeys();return;}
  if(auditionNotes.has(source)){const note=auditionNotes.get(source);auditionNotes.delete(source);updateKeys();void audition.noteOff(note.id).catch(report);return;}
  const note = notes.get(source);
  if (!note) return;
  notes.delete(source);updateKeys();
  if (note.started) void enqueue(async()=>{
    if (audio && note.epoch===epoch) {await audio.command('noteOff',[note.id]);updateKeyboardHint();}
  });
}
function stopNotes(message) {
  epoch++; notes.clear(); auditionNotes.clear();vgmNotes.clear();if(!disposed)songControls?.releaseKeyboard();updateKeys();
  const retiring=audition?.stop();
  return enqueue(async()=>{await retiring;if(audio)await audio.command(codeHost?.isRunning()?'releaseKeyboard':'stop');if(!codeHost?.isRunning()&&!lastSongState?.playing)visualizer.stop();if(message) status(message);});
}
$('startAudio').addEventListener('click',()=>{$('startAudio').blur();void enqueue(ensureAudio).catch(report);});
$('stopAudio').addEventListener('click',()=>{$('stopAudio').blur();void stopAll('Stopped · instrument retained. Play to resume.').catch(report);});
for(const [id,delta] of [['octaveDown',-1],['octaveUp',1]]) {
  const button=$(id);
  button.addEventListener('mousedown',event=>event.preventDefault());
  button.addEventListener('click',()=>{
    octave=Math.max(-2,Math.min(2,octave+delta));
    // Keep the original buttons and pointer captures until their keys are released.
    for(const [index,entry] of keyboardEntries.entries()){
      entry.midi=layout.entries[index].midi+octave*12;
      entry.noteName=midiToNoteName(entry.midi);
      keyboard.querySelector(`[data-key="${entry.key}"] span`).textContent=entry.noteName;
    }
    $('octaveValue').textContent=octave>0?`+${octave}`:String(octave);
    $('octaveDown').disabled=octave<=-2;
    $('octaveUp').disabled=octave>=2;
    updateKeys();
  });
}
function editing(target) {
  if(target?.closest?.('dialog[open],.monaco-editor,#synthCodeEditorHost,[contenteditable]:not([contenteditable="false"])'))return true;
  const control=target?.closest?.('input,select,textarea');
  return control&&!control.matches?.('input[type="range"]');
}
window.addEventListener('keydown',event=>{
  if(document.getElementById('spuFileContextMenu')?.hidden===false)return;
  if(event.defaultPrevented||event.isComposing||event.ctrlKey||event.metaKey||event.altKey||editing(event.target)) return;
  const key=event.key.toLowerCase(),entry=layout.entries.find(item=>item.key===key);
  if(!entry) return;
  event.preventDefault(); if(!event.repeat) press(`key:${event.code||key}`,{...entry,midi:entry.midi+octave*12});
});
window.addEventListener('keyup',event=>release(`key:${event.code||event.key.toLowerCase()}`));
window.addEventListener('blur',()=>{stopNotes();setPitch(0);});
document.addEventListener('visibilitychange',()=>{if(document.hidden) {stopNotes();setPitch(0);}});
function setPitchUi(value) {
  pitch=value;
  for (const [wheel, output] of pitchWheels) {
    wheel.value=String(value);
    output.textContent=`${value>=0?'+':''}${value.toFixed(2)}`;
  }
}
function setPitch(value) {
  const previous=pitch;setPitchUi(value);
  if(lastSongState?.seekPreparing){setPitchUi(0);return;}
  if(lastSongState?.playing){
    if(keyboardTarget().source==='noise'){setPitchUi(0);return;}
    try{songControls?.setPitch(value);visualizer.wake();}catch(error){setPitchUi(previous);report(error);}return;
  }
  if(reviewingSong()&&isSongChannelView()){
    if(pausedSongVoice()?.source==='noise'){setPitchUi(0);return;}
    void Promise.resolve().then(()=>audition?.setPitch(value)).catch(error=>{if(pitch===value)setPitchUi(previous);report(error);});return;
  }
  if(audio&&(!isSongActive()||lastSongState?.paused&&!isSongChannelView())) void enqueue(async()=>{
    try{await audio?.command('setPitch',[value]);visualizer.wake();}
    catch(error){if(pitch===value) setPitchUi(previous);throw error;}
  });
}
for (const [wheel] of pitchWheels) {
  wheel.addEventListener('input',()=>setPitch(Number(wheel.value)));
  for(const event of ['pointerup','pointercancel','lostpointercapture','change']) wheel.addEventListener(event,()=>setPitch(0));
  wheel.addEventListener('keydown',event=>{if(event.key==='Home'||event.key==='Escape') {event.preventDefault();setPitch(0);}});
}
function setVolume() {
  const value=Number($('masterVolume').value);
  $('masterVolumeValue').textContent=`${Math.round(value*100)}%`;
  $('masterVolume').dataset.boosted=String(value>1);
  audio?.setVolume(value);visualizer.wake();
}
$('masterVolume').addEventListener('input',setVolume);
$('masterVolume').addEventListener('change',()=>$('masterVolume').blur());
for(const button of document.querySelectorAll('[data-visual-mode]')) button.addEventListener('click',()=>{
  const mode=button.dataset.visualMode;visualizer.setMode(mode);
  for(const peer of document.querySelectorAll('[data-visual-mode]')) peer.setAttribute('aria-pressed',String(peer===button));
  button.blur();
});
const monitorResize = new ResizeObserver(() => {
  const canvas=$('outputCanvas');
  if(!canvas.clientWidth||!canvas.clientHeight) return;
  canvas.width=Math.max(240,Math.round(canvas.clientWidth));
  canvas.height=Math.round(canvas.clientHeight);
  visualizer.setMode(document.querySelector('[data-visual-mode][aria-pressed="true"]').dataset.visualMode);
});
monitorResize.observe($('outputCanvas'));
function commitName() {
  if($('instrumentName').readOnly)return;
  void applyPreset({...preset,name:$('instrumentName').value}).catch(report);$('instrumentName').blur();
}
$('instrumentName').addEventListener('change',commitName);
$('instrumentName').addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();commitName();}});
function saveFile(name, text) {
  const url=URL.createObjectURL(new Blob([text],{type:'application/json'})),link=document.createElement('a');
  link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
$('savePreset').addEventListener('click',()=>{
  $('savePreset').blur();
  try{saveFile('dmg-voice.json',JSON.stringify(selectedPreset(),null,2)+'\n');status('Preset saved · Pulse, Wave, Noise and routing included.');}catch(error){report(error);}
});
$('loadPreset').addEventListener('click',()=>{$('loadPreset').blur();$('presetFileInput').click();});
$('presetFileInput').addEventListener('change',async()=>{
  const file=$('presetFileInput').files?.[0];$('presetFileInput').value='';$('presetFileInput').blur();
  if(!file) return;
  const token=++importSequence;
  try {
    if(!/\.json$/i.test(file.name))throw new Error('Choose a .json file for a DMG instrument.');
    if(file.size>65536) throw new Error('Preset must be at most 64 KiB');
    const next=readPreset(JSON.parse(await file.text()));
    if(disposed||token!==importSequence)return;
    const paths=await codeHost.files.importFiles([file],{isCurrent:()=>!disposed&&token===importSequence});
    if(disposed||token!==importSequence||!paths.length)return;
    codeHost.files.setVisible(true);
    status(`${next.name} added to Files · select its JSON to load it. Current instrument kept.`);
  }catch(error){if(!disposed&&token===importSequence)report(error);}
});
$('resetPreset').addEventListener('click',()=>{$('resetPreset').blur();void applyPreset(createDefaultPreset(),{load:true,message:'Instrument reset · Pulse ready.'}).catch(report);});
$('copyCode').addEventListener('click',async()=>{
  $('copyCode').blur();
  try {
    const code=presetToCode(selectedPreset());$('codeOutput').value=code;$('codeOutput').hidden=false;
    try{await navigator.clipboard.writeText(code);status('JavaScript copied · paste into Playground Game Boy mode.');}
    catch{status('JavaScript ready below · select and copy it into Playground Game Boy mode.');}
  }catch(error){report(error);}
});
window.addEventListener('pagehide',event=>{
  if(event.persisted){void stopAll();return;}
  gsfPlayer?.stop();
  expandedTabs?.dispose();
  disposed=true;songControls?.dispose();void audition?.dispose().catch(()=>{});epoch++;applySequence++;notes.clear();vgmNotes.clear();codeLive?.dispose();editorLive?.dispose();monitorResize.disconnect();visualizer.dispose();overview.dispose();highlighter.dispose();editor.dispose();vgmImport.dispose();
  const closing=audio;
  void Promise.resolve(codeHost?.dispose()).catch(()=>{}).finally(()=>closing?.dispose()).catch(()=>{});
  audio=null;
});
async function stopAll(message) {
  gsfPlayer?.stop();
  songControls?.stop();
  await songControls?.whenIdle();
  await captureWork?.catch(()=>{});
  await stopAudition();
  await codeHost?.stop();
  await stopNotes(message);
  syncCodeActivity();
}
function renderCodeLive() {renderChannelView();}
function renderChannelView(){
  if(disposed)return;
  const ch=channelTarget==='synth'?null:channelTarget,song=lastSongState;
  const context=ch!==null && gsfVoiceState?'gsf':channelContext();
  const observed=context==='code'?codeLive?.read():context==='synth'?editorLive?.read():null;
  const snapshot=context==='gsf'?gsfVoiceState:context==='vgm'?song?.liveState:observed?.liveState;
  if(overviewVisible()){
    const source=gsfVoiceState?'GSF':context==='vgm'?song.format:context==='code'?'Code':'Synth';
    overview.update({source,snapshot:gsfVoiceState??snapshot,bank:channelBank,selected:ch,
      retained:context==='vgm'&&song?.retained,highlight:highlightToggle.checked&&autoUpdate,
      paused:source==='GSF'?gsfPaused:context==='vgm'&&(!song?.playing||song.seeking||song.seekPreparing)});
  }else if(showAll)overview.clear();
  codeHost?.files.refreshTarget();
  $('dmgEditTarget').textContent=protectPresets?'Edit target · '+(ch===null?autoPath:channelPaths[ch]):'';
  $('dmgPresetSelect').parentElement.parentElement.hidden=context==='vgm'||context==='gsf';
  const blocked=context==='gsf'||context==='vgm'&&(Boolean(song?.seeking||song?.seekPreparing||song?.capturing)||song?.playing&&!song.canInteract||ch!==null&&!song?.playing&&!(reviewingSong(song)&&snapshot))||context==='code'&&ch!==null&&!snapshot;
  for(const button of channelButtons){
    const selected=button.value===String(channelTarget);
    button.setAttribute('aria-selected',String(selected));
    button.tabIndex=selected?0:-1;
    if(selected) $('dmgVoicePanel').setAttribute('aria-labelledby',button.id);
    button.disabled=Boolean(song?.capturing||song?.seeking);
  }
  $('dmgSettingAutoUpdate').checked=autoUpdate;
  const busy=Boolean(song?.capturing||song?.seeking);
  $('dmgSettingAutoUpdate').disabled=busy;
  $('dmgSongCaptureButton').hidden=context!=='vgm'||ch===null||!reviewingSong(song);
  $('dmgRestoreChannels').hidden=!song?.retained;
  $('dmgRestoreChannels').disabled=busy;
  $('dmgSourceControls').inert=blocked;
  $('voiceEditor').inert=blocked;$('voiceEditor').dataset.readonly=String(blocked);
  $('voiceEditor').setAttribute('aria-label',context==='gsf'?`GSF CH ${ch+1} register settings`:context==='vgm'&&ch!==null?blocked?'Unavailable VGM channel settings':`Edit VGM CH ${ch+1}`:ch===null?'Round robin instrument editor':`Edit CH ${ch+1}`);
  $('instrumentName').readOnly=ch!==null;
  for(const [wheel]of pitchWheels)wheel.disabled=Boolean(song?.seeking||song?.seekPreparing)||context==='vgm'&&(song?.playing?!song.canInteract:!reviewingSong(song)||ch!==null&&!pausedSongVoice()?.playable)||keyboardTarget().source==='noise';
  let value=preset,readout='',origin='Synth';
  if(ch!==null){
    if(snapshot){
      try{const view=gameboyCodeLiveView(snapshot,ch,preset);readout=view.readout;if(context!=='synth')value=view.preset;}
      catch(error){readout=error.message;}
    }
    if(context==='synth')value=channelBank[ch];
    if(context==='synth'||context==='code')value=codeHost?.files.channelDraft(ch)??value;
    origin=context==='gsf'?'GSF':context==='vgm'?song?.playing?'VGM live':'VGM':context==='code'?'Code':'Synth';
  }
  const targetKey=`${context}:${channelTarget}${context==='vgm'?song?.playing?':playing':':paused':''}`,signature=JSON.stringify(value)+':'+targetKey;
  const sameTarget=liveSignature?.endsWith(':'+targetKey);
  if(signature!==liveSignature&&(!editor.isInteracting()||!sameTarget)){editor.update(value,{channel:ch,origin});liveSignature=signature;}
  // Compare the already displayed values. A new voice, seek or hidden panel
  // starts a fresh baseline without another audio read.
  if(highlightToggle.checked){
    const following=ch!==null&&autoUpdate&&!document.hidden&&!$('dmgApuPanel').hidden&&
      !editor.isInteracting()&&!observed?.liveError&&!observed?.liveWaiting&&
      (context==='synth'||Boolean(snapshot))&&
      (context!=='vgm'||song?.playing&&!busy&&!song.seekPreparing)&&
      (context!=='gsf'||!gsfPaused);
    highlighter.update(following?{channel:targetKey,snapshot:{preset:value,revision:signature}}:null);
  }
  const mixed=ch===null&&preset.source==='pulse'&&!channelBank[0].pulse.sweep.enabled&&
    JSON.stringify([channelBank[0].pulse.duty,channelBank[0].pulse.volume,channelBank[0].pulse.envelope,channelBank[0].pan])!==JSON.stringify([channelBank[1].pulse.duty,channelBank[1].pulse.volume,channelBank[1].pulse.envelope,channelBank[1].pan]);
  const source=context==='gsf'?'GSF':context==='vgm'?`${song.format} · ${song?.retained?'Last sound':song?.paused?'Paused':song?.seeking?'Seeking':'Playing'}`:context==='code'?'Code · Run continues':'Synth';
  const target=ch===null?'Synth (Round robin)':`CH${ch+1} · ${ch<2?'Pulse':ch===2?'Wave':'Noise'}`;
  const mode=context==='gsf'?'observed register settings':context==='vgm'&&song?.playing? song.canInteract?'edit and play · VGM continues':song.interactionMessage??'Finishing the song…':ch===null?`edit common instrument${mixed?' · mixed CH settings':''}`:context==='vgm'?(pausedSongVoice()?.reason||'edit and play this CH'):context==='code'&&!snapshot?'waiting for channel settings…':'edit and play this CH';
  $('dmgChannelStatus').hidden=context==='synth' && !mixed && (ch===null || autoUpdate);
  $('dmgChannelStatus').textContent=`${source} · ${target} · ${mode}${ch!==null&&!autoUpdate?' · Auto update Off':''}`;
  $('dmgChannelReadout').textContent=readout;
  updateKeys();
}
async function setChannelTarget(value,{fromSong=false}={}){
  const target=value==='synth'?'synth':Number(value);
  if(target!=='synth'&&(!Number.isInteger(target)||target<0||target>3))throw new RangeError('Choose Synth or CH1–CH4');
  if(target===channelTarget){renderChannelView();return;}
  channelTarget=target;
  if(!fromSong)songControls?.setView(target,{notify:false});
  if(target!=='synth'){codeLive?.setVoice(target);editorLive?.setVoice(target);}
  syncChannelObservers();syncAuditionSelection();renderChannelView();
  const observer=channelContext()==='code'?codeLive:channelContext()==='synth'?editorLive:null;
  if(target!=='synth'&&!observer?.read().liveState)await observer?.refresh();
}
function syncChannelObservers(){
  const enabled=autoUpdate&&(channelTarget!=='synth'||overviewVisible());
  codeLive?.setEnabled(enabled);editorLive?.setEnabled(enabled);codeLive?.sync();editorLive?.sync();
  const observer=channelContext()==='code'?codeLive:channelContext()==='synth'?editorLive:null;
  if(channelTarget!=='synth'&&!observer?.read().liveState)void observer?.refresh().catch(report);
}
function isSongChannelView() {return lastSongState?.view!=='synth';}
function pausedSongVoice() {
  const state=lastSongState;
  if(!reviewingSong(state)||!isSongChannelView()||!state.liveState)return null;
  if(pausedVoiceCache?.snapshot===state.liveState&&pausedVoiceCache.channel===state.liveVoice)return pausedVoiceCache.voice;
  try{
    const voice=prepareGameboySongVoice(state.liveState,state.liveVoice);
    pausedVoiceCache={snapshot:state.liveState,channel:state.liveVoice,voice};return voice;
  }catch{return null;}
}
function getAuditionSelection() {
  const state=lastSongState;
  if(disposed||switchingAudioOutput||codeHost?.isRunning()||state?.capturing||!reviewingSong(state)||!isSongChannelView()||!state.liveState)return null;
  return {key:JSON.stringify([state.selectedPath,state.retained,state.liveState.positionFrames,state.liveVoice,state.liveState.voice]),snapshot:state.liveState,channel:state.liveVoice};
}
function showAuditionState(state) {
  if(disposed)return;
  auditionGateMask=state.soundingCount && state.channel!==null ? 1<<state.channel : 0;
  renderChannelActivity();
  const root=$('dmgSongPlayer');
  root.dataset.auditionState=state.state;root.dataset.auditionHeld=String(state.heldCount);root.dataset.auditionSounding=String(state.soundingCount);
  $('dmgSongAuditionStatus').textContent=state.active||state.error?state.message:'';
  updateKeys();
}
function syncAuditionSelection() {
  const key=getAuditionSelection()?.key??null;
  if(key===auditionSelectionKey)return;
  const hadSelection=auditionSelectionKey!==null;auditionSelectionKey=key;
  const hadAuthorNotes=notes.size>0;
  if(key!==null){epoch++;notes.clear();}
  auditionNotes.clear();setPitchUi(0);
  const retiring=hadSelection||audition?.isRunning()?audition?.stop():null;
  // Finish the old keyboard owner before either a new trial lease or normal
  // Synth notes can start. The paused song APU is never part of this queue.
  void enqueue(async()=>{
    await retiring;
    if(disposed||codeHost?.isRunning()||key===null)return;
    if(audio){if(hadAuthorNotes)await audio.command('stop');await audio.command('setPitch',[0]);}
  }).catch(report);
}
async function stopAudition() {
  auditionNotes.clear();
  await audition?.stop();
  if(!disposed)updateKeys();
}
function pressAudition(source,entry) {
  if(switchingAudioOutput||auditionNotes.has(source)||!canPlay(entry.midi))return;
  const prepared=pausedSongVoice();
  if(!prepared?.playable){status(prepared?.reason??'Select a playable paused song channel.');return;}
  const note={id:`dmg-trial:${++sequence}`,key:entry.key,midi:entry.midi};
  auditionNotes.set(source,note);updateKeys();
  const keyboardReady=queue,isCurrent=()=>!disposed&&auditionNotes.get(source)===note;
  void Promise.resolve().then(async()=>{
    await keyboardReady;
    return isCurrent()?audition.noteOn(note.id,note.midi,{isCurrent}):null;
  }).then(result=>{
    if(result)attachTremolo(note,auditionNotes,source,on=>audition.keyboardGate(note.id,on));
    if(result?.stolenId)for(const [key,old] of auditionNotes)if(old.id===result.stolenId)auditionNotes.delete(key);
    if(!result&&auditionNotes.get(source)===note)auditionNotes.delete(source);
    updateKeys();
  }).catch(error=>{if(auditionNotes.get(source)===note)auditionNotes.delete(source);updateKeys();if(error.name!=='AbortError')report(error);});
}
function captureSongVoice(payload,options) {
  // Cancellation can unlock the controls before the first rollback finishes.
  // Keep its barrier until completion instead of replacing it with a retry.
  if(captureWork)return Promise.resolve(false);
  const work=performCaptureSongVoice(payload,options);
  captureWork=work;
  void work.then(()=>{if(captureWork===work)captureWork=null;},()=>{if(captureWork===work)captureWork=null;});
  return work;
}
async function performCaptureSongVoice(payload,{isCurrent=()=>true}={}) {
  const original=readPreset(preset),originalAccepted=readPreset(playbackPreset),originalBank=readGameboyChannelBank(channelBank),captured=readPreset(payload.preset);
  let applied=false;
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  async function rollback(){
    if(disposed||!applied||!same(preset,captured))return;
    const restoring=applyPreset(originalAccepted,{record:false,applyAudio:true,displayPreset:original,load:true,keepSongPaused:true,message:'Capture cancelled · original instrument kept.'});
    const request=applySequence;
    if(await restoring===false||disposed||request!==applySequence)return;
    channelBank=originalBank;revision++;
    const engine=audio;
    if(engine){const state=await engine.command('loadChannelBank',[originalBank]);if(!disposed&&audio===engine&&request===applySequence)readVoices(state);}
    if(!disposed&&request===applySequence)renderChannelView();
  }
  try{
    await stopAudition();if(!isCurrent()||disposed)return false;
    const saved=await codeHost.files.saveCapturedSound(captured,{isCurrent,
      apply:async(value,options)=>{applied=true;return applyPreset(value,{...options,record:false,applyAudio:true,load:true,keepSongPaused:true,message:'Captured VGM sound saved to Files.'});}});
    if(!saved){await rollback();return false;}
    return saved;
  }catch(error){await rollback();throw error;}
}
function isSongActive() {
  return ['starting','loading','seeking','playing','paused'].includes(lastSongState?.playback);
}
function renderSongLive(){renderChannelView();}
function syncSongActivity(state){
  lastSongState=state;if(disposed)return;
  if(!state.playing)vgmNotes.clear();
  else if(state.interaction){const owners=new Set(state.interaction.voices.map(voice=>voice.id));for(const [key,note]of vgmNotes)if(!owners.has(note.id))vgmNotes.delete(key);}
  $('dmgSongPlayer').dataset.renderedFrames=String(state.renderedFrames??0);
  $('dmgSongPlayer').dataset.sampleRate=String(state.sampleRate??44100);
  syncAuditionSelection();syncChannelObservers();renderChannelView();
}
function syncCodeActivity(){if(disposed)return;syncChannelObservers();renderChannelView();}
const slots={
  enabled:()=>protectPresets,target:()=>channelTarget,render:renderChannelView,
  apply(ch,sound){
    const previous=channelBank[ch];
    return applyEditorChange(channelDisplay(previous,sound,ch),{previous,channel:ch,origin:'Slot'});
  }
};
$('dmgSettingProtect').addEventListener('change',event=>{
  protectPresets=event.currentTarget.checked;event.currentTarget.blur();
  try{localStorage.setItem(protectKey,String(protectPresets));}catch{}
  if(protectPresets)void codeHost.files.restoreChannels().catch(report);
  renderChannelView();
});
codeHost=setupGameboyCodeHost({slots,ensureAudio,getAudio:()=>audio,getSettings:()=>readPreset(preset),getSaveSoundSettings:selectedPreset,
  applySettings:(value,options={})=>{
    if(options.channelCopy&&channelTarget!=='synth'){
      if(disposed||!options.isCurrent())return false;
      // Saving the selected voice changes the author document only.
      preset=readPreset(value);revision++;updatePresetUi();
      return true;
    }
    return applyPreset(value,{load:true,...options});
  },
  stopKeyboard:()=>stopNotes(),stopSong:async()=>{gsfPlayer?.stop();songControls?.stop();await songControls?.whenIdle();await captureWork?.catch(()=>{});await stopAudition();},beforeRun:async()=>{
    await queue;
    setPitchUi(0);
    // Clear the keyboard bend before the APU checkpoint is borrowed. Apply
    // keeps its existing Code lease and must not send a keyboard-only edit.
    if(audio&&!codeHost?.isRunning())await audio.command('setPitch',[0]);
  },
  beforeSoundApply:async()=>{songControls?.cancelPendingCapture();await captureWork?.catch(()=>{});await songControls?.whenIdle();await stopAudition();},
  onViewChange:mode=>{expandedTabs?.showInput(mode);if(showAll)syncChannelObservers();renderChannelView();},
  onExpandedChange:value=>{expandedTabs?.setExpanded(value);if(showAll)syncChannelObservers();renderChannelView();},
  onActivity(){loading('code',codeHost?.getState().state==='preparing'?'Preparing Code…':undefined);syncCodeActivity();},setStatus:status});
const referenceSong=$('dmgSongSelect'),vgmTracks=$('vgm-track'),gsfTracks=$('reference-track');
let referenceFormat='vgm';
function syncReferenceList(){
  const selected=referenceFormat==='gsf' ? gsfTracks : vgmTracks;
  referenceSong.replaceChildren(...[...vgmTracks.options,...gsfTracks.options].map(option=>option.cloneNode(true)));
  referenceSong.value=selected.value;
  const placeholder=referenceSong.querySelector('option[value=""]');
  if(placeholder) placeholder.textContent='Choose a song…';
}
function showReferenceFormat(format){
  if(referenceFormat!==format){
    if(format==='gsf') songControls?.stop();
    else {gsfPlayer?.stop();fifoActive=false;gsfPaused=false;showSongActivity(0);}
  }
  referenceFormat=format;
  $('dmgSongPlayer').dataset.format=format;
  syncReferenceList();
}
referenceSong.onchange=()=>{
  const value=referenceSong.value;
  const format=(value.startsWith('/vgm/')||value.startsWith('/gbs/'))?'vgm':'gsf';
  const tracks=format==='vgm'?vgmTracks:gsfTracks;
  showReferenceFormat(format);
  tracks.value=value;tracks.dispatchEvent(new Event('change'));referenceSong.value=value;
};
new MutationObserver(syncReferenceList).observe(vgmTracks,{childList:true});
let fifoActive=false,gsfPaused=false;
const activityToggle=displayPreference('dmgSettingActivity','channelActivity',renderChannelActivity);
const activityButtons=[...$('dmgChannelSelect').querySelectorAll('button')].slice(1);
function showSongActivity(mask){
  referenceGateMask=mask??0;
  renderChannelActivity();
}
function renderChannelActivity(){
  const reference=activityToggle.checked?referenceGateMask:0;
  const mask=activityToggle.checked?(localGateMask|reference|auditionGateMask)&~(lastSongState?.channelMuteMask??0):0;
  if(showAll)overview.activity(mask);
  $('directSoundTab').toggleAttribute('data-song-active',activityToggle.checked&&fifoActive);
  $('dmgChipTab').toggleAttribute('data-song-active',!!mask);
  activityButtons.forEach((button,ch)=>{
    const on=!!(mask&(1<<ch));
    button.toggleAttribute('data-song-active',on);
    $('dmgSongChannel'+(ch+1)+'Toggle').toggleAttribute('data-song-active',on);
  });
}
gsfPlayer=setupReferenceTransport({
  workerUrl:()=>new URL('../vgm_analyzer/gsf/worker.js',import.meta.url),
  onImport:()=>showReferenceFormat('gsf'),
  wantsFifos:()=>!document.hidden && $('directSoundPanel').getClientRects().length>0,
  onSnapshot:(snapshot,{paused=false}={})=>{
    if(referenceFormat!=='gsf') return;
    const pauseChanged=gsfPaused!==paused;
    gsfPaused=paused;
    if(paused)highlighter.clear();
    if (snapshot?.waveRam && (!gsfVoiceState || autoUpdate)) {
      const registers=Array(48).fill(0);
      for(let i=0;i<23;i++) registers[i]=snapshot.registers[i];
      registers.splice(32,16,...snapshot.waveRam);
      if (pauseChanged || !gsfVoiceState || registers.some((value,i)=>value!==gsfVoiceState.registers[i])) {
        gsfVoiceState={registers,voice:registers};
        if(channelTarget!=='synth'||showAll) renderChannelView();
      }
    } else if (!snapshot && !paused && gsfVoiceState) {
      gsfVoiceState=null;
      if(channelTarget!=='synth'||showAll) renderChannelView();
    }
    const peaks=snapshot?.levels;
    const active=ch=>peaks && (peaks[2*ch]>0 || peaks[2*ch+1]>0);
    let mask=0;
    for(let ch=0;ch<4;ch++) if(active(ch)) mask|=1<<ch;
    fifoActive=!!(active(4)||active(5));
    showSongActivity(mask & ~(lastSongState?.channelMuteMask??0));
    if (!paused || snapshot) directSound.showReference(snapshot);
  },
  async getAudio(current){
    songControls?.stop();
    const engine=await ensureAudio();
    if(current())await codeHost.stop();
    return {context:engine.context,masterGain:engine.outputNode,
      referenceMuteMask:()=>lastSongState?.channelMuteMask??0,
      referenceMix:()=>({direct:$('directSoundVolume').valueAsNumber,apu:$('dmgApuVolume').valueAsNumber})};
  }
});
const directSound=setupDirectSound($('directSoundPanel'));
document.addEventListener('visibilitychange',()=>{
  if(!disposed&&showAll){syncChannelObservers();renderChannelView();}
});
const chipTabs=[$('dmgChipTab'),$('directSoundTab'),$('dmgMixerTab'),$('dmgSettingTab')];
function selectChip(tab){
  if(disposed||!chipTabs.includes(tab))return false;
  for(const button of chipTabs){
    const selected=button===tab;
    $(button.getAttribute('aria-controls')).hidden=!selected;
    button.setAttribute('aria-selected',String(selected));
    button.tabIndex=selected?0:-1;
  }
  expandedTabs?.showChip(tab);
  if(showAll)syncChannelObservers();
  renderChannelView();visualizer.wake();return true;
}
for(const tab of chipTabs){
  tab.addEventListener('click',()=>{
    selectChip(tab);
    if(codeHost.controls.isExpanded())tab.focus();else tab.blur();
  });
  tab.addEventListener('keydown',event=>{
    if(codeHost.controls.isExpanded())return;
    let next;
    if(event.key==='Home')next=chipTabs[0];
    else if(event.key==='End')next=chipTabs.at(-1);
    else if(['ArrowLeft','ArrowRight'].includes(event.key))next=chipTabs[(chipTabs.indexOf(tab)+(event.key==='ArrowRight'?1:-1)+chipTabs.length)%chipTabs.length];
    if(next){event.preventDefault();selectChip(next);next.focus();}
  });
}
const directVolume=$('directSoundVolume');
directVolume.addEventListener('input',()=>{
  const value=Number(directVolume.value);
  $('directSoundVolumeValue').textContent=`${Math.round(value*100)}%`;
  visualizer.wake();
});
directVolume.addEventListener('change',()=>directVolume.blur());
const apuVolume=$('dmgApuVolume');
apuVolume.addEventListener('input',()=>{
  const value=Number(apuVolume.value);
  $('dmgApuVolumeValue').textContent=`${Math.round(value*100)}%`;
  audio?.setApuVolume(value);visualizer.wake();
});
apuVolume.addEventListener('change',()=>apuVolume.blur());
expandedTabs=setupSynthExpandedTabs({codeControls:codeHost.controls,selectChip,
  elements:{editor:$('dmgSynthEditor'),chipTabs,volume:null},
  getChipView:tab=>tab.dataset.dmgChip});
codeLive=createGameboyCodeLive({getAudio:()=>audio,isRunning:()=>Boolean(codeHost?.isRunning()),onUpdate:renderCodeLive,retainSnapshot:true});
editorLive=createGameboyCodeLive({getAudio:()=>audio,isRunning:()=>Boolean(audio&&channelContext()==='synth'),onUpdate:renderCodeLive,method:'observeEditor',retainSnapshot:true});
for(const button of channelButtons) button.addEventListener('click',()=>{void setChannelTarget(button.value).catch(report);});
$('dmgChannelSelect').addEventListener('keydown',event=>{
  const tabs=Array.from(channelButtons),i=tabs.indexOf(event.target);
  if(i<0 || event.altKey || event.ctrlKey || event.metaKey) return;
  const index={Home:0,End:tabs.length-1,ArrowRight:(i+1)%tabs.length,ArrowLeft:(i+tabs.length-1)%tabs.length}[event.key];
  if(index===undefined || tabs[index].disabled) return;
  event.preventDefault();
  tabs[index].focus();
  void setChannelTarget(tabs[index].value).catch(report);
});
$('dmgSettingAutoUpdate').addEventListener('change',event=>{
  autoUpdate=event.currentTarget.checked;
  try { localStorage.setItem(autoUpdateKey,String(autoUpdate)); } catch { /* The change still applies for this session. */ }
  songControls?.setLiveEnabled(autoUpdate);
  syncChannelObservers();renderChannelView();
});
audition=createGameboySongAudition({ensureAudio,getAudio:()=>audio,getSelection:getAuditionSelection,onUpdate:showAuditionState});
songControls=setupGameboySongControls({project:codeHost.project,getAudio:ensureAudio,onCapture:captureSongVoice,
  channelElement:null,liveElement:null,initialView:channelTarget,initialLiveEnabled:autoUpdate,
  onViewChange:(target)=>{void setChannelTarget(target,{fromSong:true}).catch(report);},
  beforePlay:async({isCurrent=()=>true}={})=>{
    gsfPlayer?.stop();
    if(!isCurrent()||disposed)return;
    await captureWork?.catch(()=>{});
    if(!isCurrent()||disposed)return;
    await stopAudition();
    if(!isCurrent()||disposed)return;
    await codeHost.stop();
    if(!isCurrent()||disposed)return;
    await stopNotes();
    if(!isCurrent()||disposed)return;
    setPitchUi(0);
    if(audio)await audio.command('setPitch',[0]);
  },
  onLiveView:state=>{
    if(audio&&state.channelMuteMask!==lastSongState?.channelMuteMask)void audio.command('setChannelMask',[state.channelMuteMask]).catch(report);
    syncSongActivity(state);
  },onState:state=>{lastSongState=state;
    loading('vgm',state.seeking?'Seeking VGM…':state.loading||state.playback==='starting'?'Loading VGM…':undefined);
    if(referenceFormat==='vgm' && referenceSong.value!==vgmTracks.value) referenceSong.value=vgmTracks.value;
    referenceSong.disabled=Boolean(state.capturing);
    if(referenceFormat==='vgm') showSongActivity(state.activityMask);
    syncCodeActivity();},onStatus:status});
let gbsRequest=0;
$('loadGbs').onclick=()=>$('gbsFile').click();
$('gbsFile').onchange=async event=>{
  const file=event.target.files[0];event.target.value='';
  if(!file)return;
  const token=++gbsRequest;
  try{
    const session=await gbsTracks(file);
    if(disposed||token!==gbsRequest)return;
    showReferenceFormat('vgm');
    if(await songControls.loadGbs(session))status('GBS · choose a subtune in Song and press Play · 120 s');
    syncReferenceList();
  }catch(error){report(error);}
};
$('dmgRestoreChannels').onclick=()=>{songControls.stop();status('Synth channels restored.');};
export const projectReady=codeHost.ready.then(()=>codeHost.files.flushSoundEdits());
void codeHost.ready.then(()=>{if(!disposed)syncCodeActivity();}).catch(report);
updatePresetUi();setVolume();setPitchUi(0);syncCodeActivity();

// Desktop adapters change only the final Master bus. The DMG APU, allocator
// and output monitor keep using the same graph; ordinary sites expose no API.
const localDesktop = (location.protocol === 'tauri:' && location.hostname === 'localhost') ||
  (['http:', 'https:'].includes(location.protocol) && location.hostname === 'tauri.localhost');
if (window.top === window && localDesktop && window.__TAURI_INTERNALS__) {
  Object.defineProperty(window, 'tetoricaSynthAudio', {value:Object.freeze({
    setSwitching(value) {switchingAudioOutput = value === true;},
    async ensureReady() {const engine = await ensureAudio(); return {context:engine.context, output:engine.outputNode};},
    async stopPlayback() {
      setPitchUi(0);
      await stopAll();
      await enqueue(async () => {if (audio) await audio.command('setPitch', [0]);});
    },
  })});
  window.dispatchEvent(new Event('tetorica-synth-ready'));
}
