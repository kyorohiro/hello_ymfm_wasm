// SPDX-License-Identifier: BSD-3-Clause
import {renderVoiceEditor} from './pcm-voice-editor.mjs';
import {setupReferencePlayer} from './pcm-reference.mjs';
import {createSynthOutputVisualizer} from '../docs/synth/synth_output_visualizer.js';
import {createFretboardState,createFretboardLayout,setInstrument,setFretPosition,setStringWindowIndex,renderFretboardControls,buildKeyboard} from '../docs/synth/synth_keyboard.js';
import {setupWaveEditor} from './pcm-wave-editor.mjs';
import {waveShapes,validWave,waveAdsr,waveVolumeCode} from './pcm-wave.mjs';
import {pulseWidths,squareAdsr,squareLimits,validSquareAdsr} from './pcm-square.mjs';
import {setupSequencer} from './pcm-sequencer.mjs';
import {setupSamples,presetKey,compareFileNames} from './pcm-files.mjs';
import {installSpuFileContextMenu} from '../docs/synth-spu/file_context_menu.js';
import {scriptPath,setupProject} from './pcm-cassette.mjs';
import {loadMonacoRuntime} from '../docs/playground/playground_monaco.js?v=fm2610-code-monaco-1';
import {setupSynthMonacoEditor} from '../docs/synth/synth_monaco_editor.js';
import {mp2kDeclarations} from './pcm-code-types.mjs';
import {clockHz,effectiveTrackShift,frameLength,maxPcmVoices,outputModes,validVoiceLimit} from './instrument.mjs';
import {compileNativeBundle} from './pcm-native-bundle.mjs';
import {zipSync} from '../docs/playground/vendor/fflate.js';
import {compileNativeScore} from './pcm-native-score.mjs';
import {compileSong,controlValue,initialTrackChanges,trackDefaults,midi,trackControlLimits as trackLimits} from './pcm-song.mjs';
import {setupWorkspace} from './pcm-workspace.mjs';
import {voiceNumber,voiceAddress,packVoice,voiceDescriptor} from './pcm-voice-files.mjs';
let audioNode,codeEditor,referenceState;
let selectedTrack=-1, followedTrack=0;
const trackIndex=()=>selectedTrack<0 ? followedTrack : selectedTrack;
const names = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
const groupKeys=new Uint8Array(16).fill(60);
let inspectedAssignment,inspectedSample;
const assignments=Array(16).fill(null);
// Track assignments can select a numbered voice or a library preset.
function factoryPrograms() {
  return {'0/0':{path:''},'0/1':{path:'',square:1,squareDuty:2},
    '0/2':{path:'',square:2,squareDuty:2},'0/3':{path:'',wave:[...waveShapes.stairs]},
    '0/4':{path:'',noiseWidth:15},'1/0':{path:'demo-bass.wav'},'7/0':{path:'demo-kick.wav'}};
}
let programs=factoryPrograms();
function programKey(bank,program) {
  if (![bank,program].every(n=>Number.isInteger(n) && n>=0 && n<=127))
    throw RangeError('Bank and program must be integers from 0 to 127');
  return bank+'/'+program;
}
function programAt(bank,program) {
  const key=programKey(bank,program);
  if (!Object.hasOwn(programs,key)) throw Error('Empty voice program '+key);
  return programs[key];
}
function useProgram(track,bank,program) {
  if (!Number.isInteger(track) || track<0 || track>=16) throw RangeError('Expected CH1–CH16');
  const descriptor=programAt(bank,program);
  const sample=assignmentSample(descriptor);
  if (track===trackIndex() && !el('adsr-panel').hidden) {
    pcmPreviewTrack=undefined;
    psgPreviewTrack=undefined;
  }
  assignments[track]={...descriptor,bank,program};
  const index=psgIndex(descriptor);
  if (index>=0) psgSettings[track][index]=assignments[track];
  audioNode?.port.postMessage({type:'trackSample',track,sample});
  if (track===trackIndex()) {inspectTrack();followVoice();}
  else showTrack();
}
function storeProgram(track,bank,program) {
  if (!Number.isInteger(track) || track<0 || track>=16) throw RangeError('Expected CH1–CH16');
  const key=programKey(bank,program);
  const descriptor={...assignments[track],path:assignments[track]?.path ?? ''};
  delete descriptor.bank;
  delete descriptor.program;
  programs[key]=copyVoice(descriptor,voiceNumber(bank,program));
  saveVoiceFiles();
  for (let i=0;i<assignments.length;i++)
    if (i===track || (assignments[i]?.bank===bank && assignments[i]?.program===program))
      useProgram(i,bank,program);
}
const lfoDefaults={target:"pitch",delay:0};
const controls=Array.from({length:16},()=>({...trackDefaults,...lfoDefaults}));
const performanceMods=Array(16).fill(0);
let sequencer;
const files=setupSamples(message=>{
  const track=trackIndex();
  if (message.type==='restoreSong') {sequencer.restore(message.name);return;}
  if (message.type==='restoreScript') {
    drafts.set(message.id,message.data);
    if (selectedExample===message.id) {codeEditor.setSource(message.data);updateRunLabel();}
    return;
  }
  if (['refreshAssignments','sharedPresetEdited','mappingEdited','settings'].includes(message.type)) {
    inspectedSample=null;
    showGroupTone();
  }
  if (message.type==='refreshAssignments') {
    for (let i=0;i<assignments.length;i++) sendPreset(i);
    return;
  }
  if (message.type==='sharedPresetEdited') {
    if (message.channelPath) {
      for (const [i,item] of assignments.entries()) if (item?.path===message.channelPath) sendPreset(i);
      return;
    }
    for (const [i,item] of assignments.entries()) {
      if (!item?.path || (message.mappingsOnly && /\.wav$/i.test(item.path))) continue;
      if (files.usesPreset(item.path,message.path)) sendPreset(i);
    }
    return;
  }
  if (message.type==='channelTarget') {
    assignments[track]={...assignments[track],path:message.path};
    inspectedSample=null;
    sendPreset(track);showTrack();return;
  }
  if (message.type==='mappingEdited') {
    for (const [i,item] of assignments.entries()) if (item?.path===message.path) sendPreset(i);
    return;
  }
  if (message.type==='sample' && !message.displayOnly) {
    assignments[track]={path:message.path};
    audioNode?.port.postMessage({type:'trackSample',track,sample:message.sample});
    showTrack();
  } else if (message.type==='settings') {
    for (const [i,item] of assignments.entries()) {
      if (item?.owned || (item?.path ?? '')!==(message.channelPath || message.settings.wav)) continue;
      const settings={...message.settings};
      if (settings.adsr && item?.release!==undefined) settings.adsr={...settings.adsr,release:item.release};
      if (item?.playbackRate) settings.playbackRate=item.playbackRate;
      audioNode?.port.postMessage({type:'trackSampleSettings',track:i,settings,channelEdit:!!message.channelPath});
    }
  }
  if (message.type==='settings' && message.channelPath) return;
  if (message.type!=='sample') audioNode?.port.postMessage(message);
},trackIndex);
const el = id => document.getElementById(id);
const menu=el('project-menu');
el('import-sample').onclick=()=>el('import').click();
menu.addEventListener('click',event=>{
  if (event.target.closest('button')) menu.open=false;
});
document.addEventListener('pointerdown',event=>{
  if (menu.open && !menu.contains(event.target)) menu.open=false;
});
document.addEventListener('keydown',event=>{
  if (event.key==='Escape' && menu.open) {
    menu.open=false;
    menu.querySelector('summary').focus();
  }
});
function assignmentSample(item) {
  const path=item?.path;
  const sample=item?.noiseWidth ? {type:"noise",width:item.noiseWidth,adsr:item.noiseAdsr ?? squareAdsr} : item?.wave ? {type:"wave",points:item.wave,adsr:item.waveAdsr ?? waveAdsr} : item?.squareDuty!==undefined ? {type:"square"+(item.square ?? 1),duty:item.squareDuty,sweep:item.squareSweep ?? 0,adsr:item.squareAdsr ?? squareAdsr} : item?.owned ? {...item.owned} : path ? files.resolvePreset(/\.wav$/i.test(path) ? path+'.json' : path) : files.reedPreset();
  if (sample && !item?.noiseWidth && !item?.wave && item?.squareDuty===undefined && item?.release!==undefined) sample.adsr={...sample.adsr,release:item.release};
  if (sample && item?.playbackRate) sample.playbackRate=item.playbackRate;
  return sample;
}
function copyVoice(item,id) {
  if (psgIndex(item)>=0) {
    const copy=structuredClone(item);
    delete copy.owned;
    delete copy.bank;
    delete copy.program;
    return {...copy,path:''};
  }
  const {doc,bytes}=packVoice({owned:assignmentSample(item),name:programLabel(item)},id);
  return voiceDescriptor(doc,null,id,bytes);
}
function restorePrograms(stored) {
  programs=structuredClone(stored);
  programs['0/0']??={path:''};
  let migrated=false;
  for (const [id,item] of voiceEntries()) {
    if (item.owned || psgIndex(item)>=0) continue;
    programs[voiceAddress(id).join('/')]=copyVoice(item,id);
    migrated=true;
  }
  if (migrated) files.updateWorkspace([[':voices',programs]]);
}
function nativeBundle(song,effect) {
  return compileNativeBundle(song,(bank,program)=>assignmentSample(programAt(bank,program)),Number(rateSetting.value),effect,
    el('reverb-depth').valueAsNumber,el('pcm-master').valueAsNumber,Number(voiceSetting.value),controls);
}
el('export-native').onclick=()=>{
  el('native-effect').replaceChildren(new Option('None',''),...files.songs().map(([name])=>new Option(name,name)));
  el('native-export-dialog').returnValue='';
  el('native-export-dialog').showModal();
};
el('native-export-dialog').onclose=()=>{
  if (el('native-export-dialog').returnValue!=='export') return;
  try {
    const name=el('score-select').value;
    const effect=el('native-effect').value;
    const zip=zipSync(nativeBundle(sequencer.readSong(name),effect?sequencer.readSong(effect):undefined));
    const link=document.createElement('a');
    link.href=URL.createObjectURL(new Blob([zip],{type:'application/zip'}));
    link.download=name.replace(/\.json$/i,'')+'.mp2k.zip';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  } catch (error) { window.alert(error.message); }
};
function sendPreset(track) {
  if (audioNode) audioNode.port.postMessage({type:'trackSample',track,sample:assignmentSample(assignments[track])});
}
function showGroupTone() {
  if (el('mapping-panel').hidden) return;
  const track=trackIndex(),item=assignments[track],key=groupKeys[track];
  if (inspectedAssignment!==item || !inspectedSample) {
    inspectedSample=assignmentSample(item);
    inspectedAssignment=item;
  }
  const path=item?.path && inspectedSample.keys ? item.path+' · ' : '';
  el('group-key').value=key;
  el('group-tone').textContent=path+keyToneLabel(inspectedSample,key);
}
function keyToneLabel(sample,key) {
  const child=sample.keys?.[key];
  const tone=sample.keys ? child?.sample : sample;
  const types={square1:'Square 1',square2:'Square 2',wave:'Wave',noise:'Noise'};
  const sound=tone && (types[tone.type] ?? ((tone.playbackRate==='fixed'?'Fixed PCM':'PCM')+' · '+(tone.wav || 'Reed')));
  return noteName(key)+' → '+(tone ? sound+' · Play key '+(child?.playKey ?? key) : 'Unassigned');
}
el('group-key').oninput=()=>{
  const key=el('group-key').valueAsNumber;
  if (Number.isInteger(key) && key>=0 && key<=127) {
    groupKeys[trackIndex()]=key;
    showGroupTone();
  }
};
el('group-key').onchange=showGroupTone;
function programLabel(voice) {
  return voice.noiseWidth ? 'Noise' : voice.wave ? 'Wave' : voice.squareDuty!==undefined ? 'Square '+(voice.square ?? 1) : voice.name || voice.path || 'Reed';
}
function voiceEntries() {
  return Object.entries(programs).map(([key,voice])=>[voiceNumber(...key.split('/').map(Number)),voice]).sort((a,b)=>a[0]-b[0]);
}
let selectedVoice=0;
let activeSong,lastSong;
function showVoiceTrackUsage() {
  if (el('group-panel').hidden) return;
  const tracks=[];
  for (const [i,voice] of assignments.entries()) {
    if (voice?.program!==undefined && voiceNumber(voice.bank,voice.program)===selectedVoice)
      tracks.push('CH'+(i+1));
  }
  const usage=el('voice-track-usage');
  const label=selectedVoice===undefined ? '' : tracks.length ? 'Used by '+tracks.join(', ') : 'No tracks assigned';
  let text=label;
  if (activeSong?.tracks && selectedVoice!==undefined) {
    const live=activeSong.tracks.filter(row=>voiceNumber(...row.voice)===selectedVoice)
      .map(row=>row.track).sort((a,b)=>a-b);
    text='Track assignment: '+(tracks.join(', ') || '—')+' · Sequencer: '+(live.map(i=>'CH'+(i+1)).join(', ') || '—');
  }
  if (usage.textContent!==text) usage.textContent=text;
}
function showVoiceDefinitions() {
  if (el('group-panel').hidden) return;
  const body=el('voice-definitions');
  const entries=voiceEntries();
  if (!entries.some(([number])=>number===selectedVoice)) selectedVoice=entries[0]?.[0];
  showVoiceTrackUsage();
  body.replaceChildren();
  for (const [number,voice] of entries) {
    const button=document.createElement('button');
    button.textContent='V'+number;button.title=programLabel(voice);
    button.setAttribute('aria-pressed',number===selectedVoice);
    button.onclick=()=>{selectedVoice=number;showVoiceDefinitions();body.querySelector('[aria-pressed=true]').focus();};
    body.append(button);
  }
  const item=entries.find(([number])=>number===selectedVoice)?.[1];
  const picker=el('voice-preset');
  picker.replaceChildren();picker.disabled=!item;
  el('voice-file-title').textContent=item?'V'+selectedVoice+' · '+selectedVoice+'.voice.json':'Voice Group';
  const source=el('voice-copy-track');
  for (const [i,option] of [...source.options].entries()) option.text='CH'+(i+1)+' · '+programLabel(assignments[i] ?? {});
  el('store-program').disabled=!item;
  el('store-program').textContent=item?'Copy CH'+(source.selectedIndex+1)+' to V'+selectedVoice:'Copy';
  el('group-status').textContent='';
  el('voice-source').textContent='';
  if (!item) return;
  picker.add(new Option('Copy preset…','@copy'));
  for (const option of el('synth-preset').options) picker.add(new Option(option.text,option.value));
  picker.value='@copy';
  el('voice-source').textContent=programLabel(item);
  renderVoiceEditor(el('voice-editor'),item,assignmentSample(item),saveSelectedVoice);

}
function renderVoiceFiles() {
  const list=el('voice-files');
  list.replaceChildren();
  for (const [number,voice] of voiceEntries()) {
    const button=document.createElement('button');
    button.textContent=number+'.voice.json';button.dataset.filePath='/voices/'+button.textContent;button.onclick=()=>openVoice(number);
    list.append(button);
    if (voice.owned?.samples || Object.values(voice.owned?.keys ?? {}).some(entry=>entry.sample.samples)) {
      const data=button.cloneNode();
      data.textContent=number+'.voice.dat';data.dataset.filePath='/voices/'+data.textContent;
      data.onclick=()=>openVoice(number);list.append(data);
    }
  }
}
function saveVoiceFiles() {
  files.updateWorkspace([[':voices',structuredClone(programs)]]);
  renderVoiceFiles();showVoiceDefinitions();showProgramChoices();
}
function openVoice(number) {
  selectedVoice=number;
  el('top-tabs').querySelector('[data-panel=mp2k]').click();
  el('mp2k-tabs').querySelector('[data-panel=group]').click();
}
el('voice-preset').onchange=()=>{
  const key=voiceAddress(selectedVoice).join('/');
  const path=el('voice-preset').value;
  if (path==='@copy') return;
  programs[key]=copyVoice({path},selectedVoice);
  saveSelectedVoice();
};
function saveSelectedVoice(refresh=true) {
  const [bank,program]=voiceAddress(selectedVoice);
  for (const [i,linked] of assignments.entries()) {
    if (linked?.bank!==bank || linked.program!==program) continue;
    if (refresh) useProgram(i,bank,program);
    else {
      assignments[i]={...programAt(bank,program),bank,program};
      const index=psgIndex(assignments[i]);
      if (index>=0) psgSettings[i][index]=assignments[i];
      sendPreset(i);
    }
  }
  if (refresh) saveVoiceFiles();
  else files.updateWorkspace([[':voices',structuredClone(programs)]]);
};
el('new-voice').onclick=()=>{
  openVoice(selectedVoice);
  const input=el('add-voice-number');
  let next=0;
  const taken=new Set(voiceEntries().map(([number])=>number));
  while (taken.has(next)) next++;
  input.value=next;input.setCustomValidity('');
  el('add-voice-form').hidden=false;input.focus();input.select();
};
el('add-voice-number').oninput=e=>e.target.setCustomValidity('');
el('cancel-add-voice').onclick=()=>{el('add-voice-form').hidden=true;};
el('add-voice-form').onsubmit=e=>{
  e.preventDefault();
  const input=el('add-voice-number'),number=input.valueAsNumber;
  const key=programKey(...voiceAddress(number));
  if (Object.hasOwn(programs,key)) {input.setCustomValidity('Voice number already exists');input.reportValidity();return;}
  selectedVoice=number;programs[key]=copyVoice({path:''},number);
  el('add-voice-form').hidden=true;saveVoiceFiles();
};
function syncTrackVoice() {
  const assigned=assignments[trackIndex()];
  el('track-voice-field').hidden=selectedTrack<0;
  el('track-current-voice').hidden=selectedTrack>=0 && assigned?.program!==undefined;
  el('track-voice').value=assigned?.program===undefined ? '' : String(voiceNumber(assigned.bank,assigned.program));
}
el('track-voice').onchange=()=>{
  if (selectedTrack<0) return;
  useProgram(selectedTrack,...voiceAddress(Number(el('track-voice').value)));
  el('tracks').querySelector('[aria-pressed=true]').focus({preventScroll:true});
};
function showProgramChoices() {
  const options=voiceEntries().map(([number,voice])=>new Option('Voice '+number+' · '+programLabel(voice),String(number)));
  const direct=new Option('Direct preset','');
  direct.disabled=true;
  el('track-voice').replaceChildren(direct,...options);
  syncTrackVoice();
}
renderVoiceFiles();
showProgramChoices();
const copyTrack=el('voice-copy-track');
for (let i=0;i<assignments.length;i++) copyTrack.add(new Option('CH'+(i+1),String(i)));
copyTrack.onchange=showVoiceDefinitions;
el('store-program').onclick=()=>{
  try {
    const track=Number(copyTrack.value);
    const key=voiceAddress(selectedVoice).join('/');
    programs[key]=copyVoice(assignments[track] ?? {path:''},selectedVoice);
    saveSelectedVoice();
    el('group-status').textContent='Copied CH'+(track+1)+' to V'+selectedVoice+'.';
  } catch(error) {el('group-status').textContent=error.message;}
};
const trackSliders=new Map();
for (const [field,title] of Object.entries({volume:'Volume',pan:'Pan',bend:'Bend',bendRange:'Bend range',keyShift:'Key shift (semitones)',tune:'Tune (1/64 semitone)'})) {
  const label=document.createElement('label'),slider=document.createElement('input'),value=document.createElement('output');
  slider.id='track-'+field;slider.type='range';
  [slider.min,slider.max]=trackLimits[field];
  slider.setAttribute('aria-label','Track '+title);
  const command={volume:'VOL',pan:'PAN',bend:'BEND',bendRange:'BENDR',keyShift:'KEYSH',tune:'TUNE'}[field];
  label.title=title+' · '+command;
  label.append(command+' ',slider,value);el('track-controls').append(label);
  let dragTrack;
  slider.onpointerdown=event=>{dragTrack=trackIndex();slider.setPointerCapture(event.pointerId);};
  slider.onlostpointercapture=()=>{dragTrack=undefined;showControls(trackIndex());};
  slider.oninput=()=>setControl(dragTrack ?? trackIndex(),field,slider.valueAsNumber);
  trackSliders.set(field,{slider,value});
}
function showControls(track) {
  if (!audioNode) showLfoState(0,0);
  const {bend,echoLevel,echoFrames}=controls[track];
  showSlider('echo-level',echoLevel);
  showSlider('echo-frames',echoFrames);
  el('lfo-target').value=controls[track].target;
  el('lfo-unit').textContent=lfoUnit(controls[track].target);
  el('lfo-delay').disabled=controls[track].target==='pitch';
  for (const field of ['speed','depth','delay']) {
    el('lfo-'+field).value=controls[track][field];
    el('lfo-'+field).nextElementSibling.value=controls[track][field];
  }
  el('key-pitch').value=bend;
  el('key-mod').value=performanceMods[track];
  for (const [field,{slider,value}] of trackSliders) slider.value=value.value=controls[track][field];
}
function setVolumeLfo(track,speed,depth,delay=0) {
  setLfo(track,speed,depth,'volume',delay);
}
function setPanLfo(track,speed,depth,delay=0) {
  setLfo(track,speed,depth,'pan',delay);
}
function setPitchLfo(track,speed,depth) {
  setLfo(track,speed,depth,'pitch',0);
}
function setLfo(track,speed,depth,target,delay) {
  if (!Number.isInteger(track) || track<0 || track>15 ||
      ![speed,depth,delay].every(n=>Number.isInteger(n) && n>=0 && n<=127))
    throw RangeError('Expected a track and 7-bit LFO speed and depth');
  Object.assign(controls[track],{speed,depth,target,delay});
  sendLfo(track);
  if (track===trackIndex()) showControls(track);
}
function sendLfo(track) {
  const {speed,depth,target,delay}=controls[track],wheel=performanceMods[track];
  audioNode?.port.postMessage({type:'pitchLfo',track,speed,depth,target,delay,wheel});
}
el('key-mod').oninput=()=>{
  const track=trackIndex();
  performanceMods[track]=el('key-mod').valueAsNumber;
  sendLfo(track);
};
let pitchTrack;
function releasePitch() {
  if (pitchTrack===undefined) return;
  setControl(pitchTrack,'bend',0);
  pitchTrack=undefined;
}
el('key-pitch').oninput=()=>{
  pitchTrack ??= trackIndex();
  setControl(pitchTrack,'bend',el('key-pitch').valueAsNumber);
};
for (const event of ['pointerup','pointercancel','keyup','blur']) el('key-pitch').addEventListener(event,releasePitch);
for (const field of ['target','speed','depth','delay']) el('lfo-'+field).oninput=()=>{
  setLfo(trackIndex(),el('lfo-speed').valueAsNumber,el('lfo-depth').valueAsNumber,el('lfo-target').value,el('lfo-delay').valueAsNumber);
};
const psgIds=['assign-square','assign-square2','assign-wave','assign-noise'];
const psgSettings=Array.from({length:16},()=>[]);
function psgIndex(item) {
  if (item?.noiseWidth) return 3;
  if (item?.wave) return 2;
  return item?.squareDuty!==undefined ? (item.square ?? 1)-1 : -1;
}
function setSquare(track,duty=2,live=false,adsr=assignments[track]?.squareAdsr ?? squareAdsr,sweep=assignments[track]?.squareSweep ?? 0,square=assignments[track]?.square ?? 1) {
  if (!Number.isInteger(track)||track<0||track>15||!Number.isInteger(duty)||duty<0||duty>3)
    throw RangeError('Expected CH1–CH16 and duty 0–3');
  if (!Number.isInteger(sweep)||sweep<0||sweep>127) throw RangeError("Expected Square 1 sweep byte 0–127");
  if (!validSquareAdsr(adsr)) throw RangeError('Expected PSG attack, decay, release 0–7 and sustain 0–15');
  assignments[track]={...assignments[track],bank:undefined,program:undefined,noiseWidth:undefined,noiseAdsr:undefined,wave:undefined,square,squareSweep:sweep,squareAdsr:{...adsr},path:assignments[track]?.path ?? '',squareDuty:duty};
  psgSettings[track][psgIndex(assignments[track])]=assignments[track];
  sendPreset(track);
  if (live) audioNode?.port.postMessage({type:'squareDuty',square,track,duty});
  showTrack();
}
function setNoise(track,width=15,adsr=assignments[track]?.noiseAdsr ?? squareAdsr) {
  if (!Number.isInteger(track)||track<0||track>15||![7,15].includes(width)||!validSquareAdsr(adsr))
    throw RangeError('Expected CH1–CH16, noise width 7 or 15, and PSG ADSR');
  assignments[track]={path:assignments[track]?.path ?? '',noiseWidth:width,noiseAdsr:{...adsr}};
  psgSettings[track][psgIndex(assignments[track])]=assignments[track];
  sendPreset(track);
  showTrack();
}

function editPsgProgram(change) {
  const track=trackIndex();
  if (psgIndex(assignments[track])<0) selectPsg(0);
  const previous=assignments[track];
  change(track);
  if (previous?.program!==undefined && psgIndex(previous)===psgIndex(assignments[track]))
    storeProgram(track,previous.bank,previous.program);
}
for (const width of [7,15]) el('noise-'+width).onclick=()=>editPsgProgram(track=>setNoise(track,width));
function setWave(track,shape='stairs',adsr=assignments[track]?.waveAdsr ?? waveAdsr) {
  if (!validSquareAdsr(adsr)) throw RangeError('Expected Wave attack, decay, release 0–7 and sustain 0–15');
  const points=typeof shape==='string' ? waveShapes[shape] : shape;
  if (!Number.isInteger(track)||track<0||track>15||!validWave(points))
    throw RangeError('Expected CH1–CH16 and 32 wave samples (0–15)');
  assignments[track]={path:assignments[track]?.path ?? '',wave:[...points],waveAdsr:{...adsr}};
  psgSettings[track][psgIndex(assignments[track])]=assignments[track];
  sendPreset(track);
  showTrack();
}

el('create-wave-split').onclick=()=>{
  const item=assignments[trackIndex()];
  if (!item?.wave) return;
  files.createWaveSplit(item.wave,item.waveAdsr ?? waveAdsr);
  el('mp2k-detail-tabs').querySelector('[data-panel=mapping]').click();
};
for (const shape of Object.keys(waveShapes)) el('wave-'+shape).onclick=()=>editPsgProgram(track=>setWave(track,shape));
function selectPsg(index) {
  const track=trackIndex(),current=assignments[track];
  if (index===psgIndex(current)) return;
  const saved=psgSettings[track][index];
  if (saved?.program!==undefined && psgIndex(programs[programKey(saved.bank,saved.program)])===index)
    return useProgram(track,saved.bank,saved.program);
  if (!saved && psgIndex(programs[programKey(0,index+1)])===index)
    return useProgram(track,0,index+1);
  if (index===2) setWave(track,saved?.wave ?? 'stairs',saved?.waveAdsr ?? waveAdsr);
  else if (index===3) setNoise(track,saved?.noiseWidth ?? 15,saved?.noiseAdsr ?? squareAdsr);
  else setSquare(track,saved?.squareDuty ?? 2,false,saved?.squareAdsr ?? squareAdsr,saved?.squareSweep ?? 0,index+1);
}
psgIds.forEach((id,index)=>{
  const button=el(id);
  button.onclick=()=>selectPsg(index);
  button.onkeydown=event=>{
    const next={ArrowRight:(index+1)%4,ArrowLeft:(index+3)%4,Home:0,End:3}[event.key];
    if (next===undefined) return;
    event.preventDefault();event.stopPropagation();
    el(psgIds[next]).focus();selectPsg(next);
  };
});
el('group-psg').onclick=()=>{
  el('mp2k-tabs').querySelector('[data-panel=track]').click();
  el('mp2k-detail-tabs').querySelector('[data-panel=psg]').click();
};
el('group-pcm').onclick=()=>files.select(assignments[trackIndex()]?.path ?? '');
for (const [duty,width] of pulseWidths.entries()) {
  const button=document.createElement('button');
  button.textContent=width*100+'%';
  button.onclick=()=>editPsgProgram(track=>setSquare(track,duty,true));
  el('square-duty').append(button);
}
function editSweep(field) {
  const track=trackIndex(),item=assignments[track];
  if (psgIndex(item)>0) return;
  const current=item?.squareSweep ?? 0;
  const sweep=field==='direction' ? current^8 :
    (el('sweep-period').valueAsNumber<<4)|(current&8)|el('sweep-shift').valueAsNumber;
  editPsgProgram(i=>setSquare(i,item?.squareDuty ?? 2,false,item?.squareAdsr,sweep,1));
}
el('sweep-direction').onclick=()=>editSweep('direction');
for (const field of ['period','shift']) el('sweep-'+field).oninput=()=>editSweep(field);
const squareStates=[null,null,null,null];
const waveCanvas=el('square-wave');
const renderWave=setupWaveEditor(waveCanvas,el('wave-point'),{
  identity:trackIndex,read:()=>assignments[trackIndex()]?.wave,
  write:points=>editPsgProgram(track=>setWave(track,points)),playing:()=>squareStates[2]?.points,
  playingLabel:el('wave-playing')
});
// Keep the default Square 1 audition when opening its envelope from PSG.
let psgPreviewTrack, psgPreviewAssignment, pcmPreviewTrack;
function previewPcmEnvelope(track) {
  return !el('adsr-panel').hidden && pcmPreviewTrack===track;
}
function showPsgControls(track) {
  return !previewPcmEnvelope(track) && (psgIndex(assignments[track])>=0 || previewSquareEnvelope(track));
}
function updateEnvelopeSource(track) {
  const psg=showPsgControls(track);
  el('body-pane').classList.toggle('square-track',psg);
  if (el('adsr-panel').hidden) return;
  const source=psg ? 'psg' : 'pcm';
  for (const button of el('mp2k-detail-tabs').querySelectorAll('.audition-source button')) {
    button.setAttribute('aria-pressed',String(button.dataset.panel===source));
  }
}
function previewSquareEnvelope(track) {
  return !el('adsr-panel').hidden && psgPreviewTrack===track &&
    psgPreviewAssignment===assignments[track] && psgIndex(assignments[track])<0;
}
function showSquareEnvelope(track) {
  const wave=assignments[track]?.wave;
  const noise=assignments[track]?.noiseWidth;
  const squarePlaying=squareStates[noise ? 3 : wave ? 2 : (assignments[track]?.square ?? 1)-1];
  el('square-state').textContent=squarePlaying
    ? trackLabel(squarePlaying.track)+' · '+noteName(squarePlaying.key)+(noise?' · NR43 0x'+squarePlaying.nr43.toString(16).toUpperCase().padStart(2,'0'):wave?' · Wave':' · '+(pulseWidths[squarePlaying.duty]*100)+'%')+(squarePlaying.sweepMuted?' · Sweep overflow':'')
    : 'Idle';
  if (wave) {
    renderWave();
  }
  el('square-env-state').textContent=squarePlaying?.track===track
    ? squarePlaying.stage+' · '+squarePlaying.level+'/15'+(wave?' · NR32 0x'+waveVolumeCode(squarePlaying.level).toString(16).padStart(2,'0'):'') : 'Idle';
}
for (const [field,max] of Object.entries(squareLimits)) {
  const label=document.createElement('label'),slider=document.createElement('input'),value=document.createElement('output');
  label.append(field[0].toUpperCase()+field.slice(1),slider,value);
  slider.type='range';slider.min=0;slider.max=max;slider.id='sq-'+field;slider.setAttribute('aria-label','Square '+field);
  slider.oninput=()=>{
    const track=trackIndex();
    let item=assignments[track];
    const value=slider.valueAsNumber;
    if (psgIndex(item)<0 && previewSquareEnvelope(track)) {
      selectPsg(0);
      item=assignments[track];
    }
    const index=psgIndex(item);
    if (index<0) return;
    const property=['squareAdsr','squareAdsr','waveAdsr','noiseAdsr'][index];
    const adsr={...(item[property] ?? (index===2 ? waveAdsr : squareAdsr)),[field]:value};
    const linked=item.program!==undefined;
    if (linked) programs[programKey(item.bank,item.program)]={...programAt(item.bank,item.program),[property]:adsr};
    assignments.forEach((other,i)=>{
      if (i!==track && !(linked && other?.bank===item.bank && other?.program===item.program)) return;
      assignments[i]={...other,[property]:adsr};
      psgSettings[i][index]=assignments[i];
      sendPreset(i);
      audioNode?.port.postMessage({type:'squareAdsr',square:index+1,track:i,adsr});
    });
    if (linked) saveVoiceFiles();
    showTrack();
  };
  el('square-adsr').append(label);
}
function showTrack() {
  showVoiceTrackUsage();
  const track=trackIndex();
  showControls(track);
  const noise=assignments[track]?.noiseWidth;
  const duty=assignments[track]?.squareDuty;
  const sweep=assignments[track]?.squareSweep ?? 0;
  el('sweep-direction').textContent=(sweep&8) ? 'Down' : 'Up';
  for (const [field,value] of [['period',sweep>>4],['shift',sweep&7]]) {
    const input=el('sweep-'+field);
    input.disabled=false;
    input.value=value;
    input.nextElementSibling.value=value || '0 (off)';
  }

  showSquareEnvelope(track);
  for (const field of Object.keys(squareLimits)) {
    const slider=el('sq-'+field);
    slider.value=slider.nextElementSibling.value=(noise ? assignments[track].noiseAdsr ?? squareAdsr : assignments[track]?.wave ? assignments[track].waveAdsr ?? waveAdsr : (psgIndex(assignments[track])<0 && psgIndex(programs['0/1'])===0 ? programs['0/1'].squareAdsr : assignments[track]?.squareAdsr) ?? squareAdsr)[field];
    slider.setAttribute('aria-label',(noise ? 'Noise ' : assignments[track]?.wave ? 'Wave ' : 'Square ')+field);
  }
  const wave=assignments[track]?.wave;
  el('body-pane').classList.toggle('wave-track',!!wave);
  updateEnvelopeSource(track);
  const square=assignments[track]?.square ?? 1;
  const name=noise?'Noise':wave?'Wave':'Square '+square;
  el('psg-name').textContent=!noise && !wave && duty===undefined ? 'PSG' : name;
  if (noise || wave || duty!==undefined) el('synth-preset').selectedIndex=-1;
  else el('synth-preset').value=assignments[track]?.path ?? '';
  const assignedVoice=assignments[track];
  const preview=psgIndex(assignedVoice)<0 && psgIndex(programs['0/1'])===0;
  const voice=preview ? {bank:0,program:1} : assignedVoice;
  el('env-name').textContent=voice?.program!==undefined
    ? 'Voice Group · VOICE '+voiceNumber(voice.bank,voice.program)+' · '+name
    : 'Direct PSG preset · '+name;
  const selected=Math.max(0,psgIndex(assignments[track]));
  psgIds.forEach((id,i)=>{
    const button=el(id);
    button.setAttribute('aria-selected',i===selected);
    button.tabIndex=i===selected ? 0 : -1;
  });
  el('psg-editor').setAttribute('aria-labelledby',psgIds[selected]);
  el('square-sweep').hidden=selected!==0;
  el('sample-name').textContent=noise || wave || duty!==undefined ? name : (assignments[track]?.name || assignments[track]?.path || 'Reed');
  el('noise-options').hidden=!noise;
  placeRegisterControls();
  for (const width of [7,15]) el('noise-'+width).setAttribute('aria-pressed',noise===width);
  el('square-wave').hidden=!!noise;
  el('group-pcm').disabled=!noise && !wave && duty===undefined;
  el('wave-options').hidden=!wave;
  waveCanvas.tabIndex=wave ? 0 : -1;
  waveCanvas.setAttribute('aria-label',wave ? 'Edit next Wave note' : 'PSG waveform');
  for (const [shape,points] of Object.entries(waveShapes))
    el('wave-'+shape).setAttribute('aria-pressed',!!wave && points.every((v,i)=>v===wave[i]));
  el('square-duty').hidden=!!noise || !!wave;
  const canvas=el('square-wave'),ctx=canvas.getContext('2d');
  if (!wave) ctx.clearRect(0,0,canvas.width,canvas.height);
  [...el('square-duty').children].forEach((button,i)=>{
    button.disabled=false;
    button.setAttribute('aria-pressed',i===(duty ?? 2));
  });
  if (selected<2) {
    ctx.beginPath();ctx.strokeStyle='#b5e0db';ctx.lineWidth=2;
    for (let i=0;i<4;i++) {
      const x=i*160,edge=x+160*pulseWidths[duty ?? 2];
      if (!i) ctx.moveTo(x,64);
      ctx.lineTo(x,64);ctx.lineTo(edge,64);ctx.lineTo(edge,16);ctx.lineTo(x+160,16);
    }
    ctx.stroke();
  }
  showGroupTone();
  const assigned=assignments[track];
  syncTrackVoice();
  el('track-voice-source').textContent=assigned?.program===undefined ? 'Direct preset' : 'VOICE '+voiceNumber(assigned.bank,assigned.program);
  updateAutoVoiceLabel();
  el('track-name').textContent='CH'+(track+1);
  el('controls-heading').textContent='Track '+(track+1);
  el('lfo-heading').textContent='Track '+(track+1)+' · LFO';
  for (const [i,b] of [...el('tracks').children].entries()) b.setAttribute('aria-pressed',i-1===selectedTrack);
  for (const [i,b] of [...el('assignments').children].entries()) b.textContent='CH'+(i+1)+' · '+(assignments[i]?.noiseWidth ? 'Noise' : assignments[i]?.wave ? 'Wave' : assignments[i]?.squareDuty!==undefined ? 'Square '+(assignments[i].square ?? 1) : assignments[i]?.path || 'Reed');
}
el('compare-wav').onclick=()=>{
  const path=files.selected();
  for (const [track,playbackRate] of ['fixed','pitched'].entries()) {
    assignments[track]={path,playbackRate};
    sendPreset(track);
  }
  chooseTrack(0);
};
function inspectTrack() {
  const track=trackIndex(),path=assignments[track]?.path ?? '';
  showProgramChoices();
  el('group-status').textContent='';
  showLfoState(0,0);
  files.showPlayback({position:null});
  audioNode?.port.postMessage({type:'inspectTrack',track});
  if (files.selected()!==path) files.select(path,true);
  files.showEditTarget();
  showTrack();
}
function chooseTrack(track) {
  selectedTrack=track;
  if (track>=0) copyTrack.value=String(track);
  inspectTrack();followVoice();
}
const apuRows=['Square 1','Square 2','Wave','Noise'].map(name=>{
  const row=el('apu-voices').tBodies[0].insertRow();
  row.insertCell().textContent=name;
  for (let i=1;i<row.parentNode.parentNode.tHead.rows[0].cells.length;i++) row.insertCell();
  return row;
});
// Direct edits target the sounding physical voice. A new note starts from the MP2K preset.
const registerControls=['Square 1','Square 2','Wave','Noise'].map((name,index)=>{
  const box=document.createElement('fieldset'),legend=document.createElement('legend');
  legend.textContent=name+' · live registers';
  box.title='Hold a note to edit. The next note uses its preset.';
  box.append(legend);
  const fields=index===3 ? [['shift','Clock shift',15],['divider','Divider code',7],['width','LFSR width',1]]
    : [['frequency','Frequency register',2047]];
  const widgets=fields.map(([field,title,max])=>{
    const label=document.createElement('label'),input=document.createElement('input'),value=document.createElement('output');
    input.type='range';input.min=0;input.max=max;input.id='apu-'+index+'-'+field;
    let dragId;
    input.onpointerdown=event=>{dragId=squareStates[index]?.id;input.setPointerCapture(event.pointerId);};
    input.onlostpointercapture=()=>{dragId=undefined;};
    input.oninput=()=>audioNode?.port.postMessage({type:'psgRegister',index,id:dragId ?? squareStates[index]?.id,field,value:input.valueAsNumber});
    label.append(title+' ',input,' ',value);box.append(label);
    return {field,input,value};
  });
  return {box,widgets};
});
function refreshRegisterControls(index) {
  const state=squareStates[index],{box,widgets}=registerControls[index];
  if (box.hidden) return;
  if (referenceState && box.parentNode===el('apu-live')) {
    const r=referenceState.registers;
    box.disabled=true;
    for (const {field,input,value} of widgets) {
      const lo=[3,8,13][index];
      const n=field==='frequency' ? r[lo]+((r[lo+1]&7)<<8) :
        field==='width' ? (r[18]>>3)&1 : field==='divider' ? r[18]&7 : r[18]>>4;
      input.value=n;
      value.value=field==='frequency' ? n+' · '+((index===2?65536:131072)/(2048-n)).toFixed(1)+' Hz' :
        field==='width' ? (n?'7-bit':'15-bit') : String(n);
    }
    return;
  }
  box.disabled=!state || (box.parentNode===el('psg-live') && state.track!==trackIndex());
  for (const {field,input,value} of widgets) {
    if (!state) {value.value='—';continue;}
    const reg=state.nr43;
    const n=field==='frequency' ? 2048-state.period : field==='width' ? (reg>>3)&1 : field==='divider' ? reg&7 : reg>>4;
    input.value=n;
    value.value=field==='frequency' ? n+' · '+((index===2?65536:131072)/state.period).toFixed(1)+' Hz'
      : field==='width' ? (n?'7-bit':'15-bit') : String(n);
  }
}
function placeRegisterControls() {
  const overview=!el('dmgapu-panel').hidden;
  const parent=el(overview?'apu-live':'psg-live');
  const selected=Math.max(0,psgIndex(assignments[trackIndex()]));
  registerControls.forEach(({box},i)=>{
    if (box.parentNode!==parent) parent.append(box);
    box.hidden=!overview && i!==selected;
    refreshRegisterControls(i);
  });
}
function showApuVoice(i) {
  const state=squareStates[i],row=apuRows[i];
  if (referenceState) {
    const {registers:r,levels,gb}=referenceState;
    const base=i*5, route=(r[21]>>i)&17;
    const fields=['—','—',gb?'VGM writes':'GSF registers',
      i===2 ? 'NR32 '+r[12].toString(16) : 'Initial '+(r[base+2]>>4),
      i===3 ? 'NR43 '+r[18].toString(16) : String(2048-(r[base+3]+((r[base+4]&7)<<8))),
      ['—','R','L','L + R'][(route&1)+((route>>4)*2)], i===0 ? '0x'+r[0].toString(16) : '—',
      levels ? [levels[2*i],levels[2*i+1]].map(v=>Math.round(v*100)+'%').join(' / ') : '—'];
    row.toggleAttribute('data-active',!!levels && (levels[2*i]>0 || levels[2*i+1]>0));
    fields.forEach((v,j)=>row.cells[j+1].textContent=v);
    return;
  }
  row.toggleAttribute('data-active',!!state);
  row.cells[1].textContent=state ? trackLabel(state.track) : '—';
  row.cells[2].textContent=state ? noteName(state.key) : '—';
  row.cells[3].textContent=state?.stage ?? 'Idle';
  row.cells[4].textContent=String(state?.level ?? 0);
  const hex=n=>'0x'+n.toString(16).toUpperCase().padStart(2,'0');
  row.cells[5].textContent=!state ? '—' : i===3
    ? 'NR43 '+hex(state.nr43)+' · '+((state.nr43&8) ? 7 : 15)+' bit'
    : String(state.period);
  const left=!!(state?.route&16),right=!!(state?.route&1);
  row.cells[6].textContent=left ? (right ? 'L + R' : 'L') : (right ? 'R' : '—');
  row.cells[7].textContent=i!==0 || !state ? '—' : hex(state.sweep ?? 0)+(state.sweepMuted ? ' · Overflow' : '');
  const waveCode=waveVolumeCode(state?.level ?? 0);
  const gain=i===2 ? (waveCode===0x60 ? 0.25 : waveCode===0x40 ? 0.5 : 0) : (state?.level ?? 0)/15;
  row.cells[8].textContent=[left,right].map(enabled=>Math.round((enabled ? gain : 0)*100)+'%').join(' / ');
}
const fifoCanvases=[el('fifo-a'),el('fifo-b')];
function drawFifos(pairs,start=0,length=frameLength,remaining=0) {
  fifoCanvases.forEach((canvas,side)=>{
    const ctx=canvas.getContext('2d'),half=canvas.height/2;
    ctx.clearRect(0,0,canvas.width,canvas.height);
    ctx.strokeStyle='#81788c';ctx.beginPath();ctx.moveTo(0,half);ctx.lineTo(canvas.width,half);ctx.stroke();
    if (!pairs) return;
    const samples=pairs.length/2;
    ctx.strokeStyle='#645c72';ctx.beginPath();
    for (let boundary=samples+remaining-length;boundary>=0;boundary-=length) {
      const x=Math.round(boundary*canvas.width/samples)+0.5;
      ctx.moveTo(x,0);ctx.lineTo(x,canvas.height);
    }
    ctx.stroke();
    ctx.strokeStyle='#b5e0db';ctx.beginPath();
    for (let x=0;x<canvas.width;x++) {
      const first=Math.floor(x*pairs.length/(2*canvas.width));
      const end=Math.floor((x+1)*pairs.length/(2*canvas.width));
      let low=127,high=-128;
      for (let i=first;i<end;i++) {
        const value=pairs[(start+2*i+side)%pairs.length];
        low=Math.min(low,value);high=Math.max(high,value);
      }
      ctx.lineTo(x,half-high*half/128);ctx.lineTo(x,half-low*half/128);
    }
    ctx.stroke();
  });
}
let monitorPlayhead=false,captureFifos=false,monitorLfo=false;
let selectedSlot=null,monitoredSlot=null;
let synthVoices=[];
function showSlotDetail(state) {
  el('voice-readout').textContent=state?'Slot '+(monitoredSlot+1)+' · '+trackLabel(state.track)+' · '+noteName(state.key)+' · '+
    state.hz.toFixed(1)+' Hz · Env '+state.level+' · Gain '+state.left+' / '+state.right:'';
}
function watchSlot() {
  const sounding=synthVoices.findIndex(Boolean);
  const index=selectedSlot!==null && synthVoices[selectedSlot]?selectedSlot:sounding;
  const slot=el('pcm-panel').hidden || !el('pcm-voice-list').open || document.hidden || (referenceState && !referenceState.gb) || index<0 ? null : index;
  if (slot===monitoredSlot) return;
  monitoredSlot=slot;showSlotDetail(null);
  audioNode?.port.postMessage({type:'inspectSlot',slot});
}
el('pcm-voice-list').ontoggle=()=>{watchSlot();showReferencePanels();};
function chooseSlot(slot) {
  selectedSlot=slot;
  indicators.forEach((button,i)=>button.setAttribute('aria-pressed',i===slot));
  watchSlot();showReferencePanels();
}
function lfoUnit(target) {
  return target==='volume'?'volume units':target==='pan'?'pan units':'semitones';
}
function showLfoState(phase,offset,effective=effectiveTrackShift(controls[trackIndex()],offset),gainOffset=0) {
  el('lfo-effective').textContent=(effective>0?'+':'')+effective;
  el('lfo-phase').textContent=String(phase);
  const target=controls[trackIndex()].target;
  el('lfo-offset').textContent=String(target==="pitch"?offset:gainOffset);
  el('lfo-unit').textContent=lfoUnit(target);
}
function monitorPanel() {
  showVoiceDefinitions();
  const track=trackIndex();
  if (!el('psg-panel').hidden) {
    pcmPreviewTrack=undefined;
    psgPreviewTrack=track;
    psgPreviewAssignment=assignments[track];
  } else if (el('adsr-panel').hidden) {
    psgPreviewTrack=undefined;
    pcmPreviewTrack=el('pcm-panel').hidden ? undefined : track;
  }
  updateAutoVoiceLabel();
  updateEnvelopeSource(track);
  placeRegisterControls();
  watchSlot();
  showReferencePanels();
  showGroupTone();
  if (!el('sequencer-panel').hidden) void sequencer?.show();
  if (codeEditor && !el('code-panel').hidden) {codeEditor.load();codeEditor.layout();}
  const showPlayhead=(!el('pcm-panel').hidden || !el('adsr-panel').hidden) && !document.hidden;
  if (showPlayhead!==monitorPlayhead) {
    monitorPlayhead=showPlayhead;
    audioNode?.port.postMessage({type:'monitorPlayhead',enabled:showPlayhead});
    files.showPlayback({position:null});
  }
  const lfoVisible=!el('lfo-panel').hidden && !document.hidden;
  if (monitorLfo!==lfoVisible) {
    monitorLfo=lfoVisible;
    audioNode?.port.postMessage({type:'monitorLfo',enabled:lfoVisible});
  }
  const enabled=!el('direct-panel').hidden && !document.hidden;
  if (captureFifos!==enabled) {
    captureFifos=enabled;
    audioNode?.port.postMessage({type:'monitorFifos',enabled});
    if (enabled) drawFifos(referenceState?.waves,0,referenceState?Infinity:frameLength);
  }
  if (!el('dmgapu-panel').hidden) apuRows.forEach((_,i)=>showApuVoice(i));
}
apuRows.forEach((_,i)=>showApuVoice(i));
drawFifos();
const {keyboardFamily,followVoice}=setupWorkspace(chooseTrack,monitorPanel,()=>psgIndex(assignments[trackIndex()])>=0 ? 'psg' : 'pcm');
document.addEventListener('visibilitychange',monitorPanel);
for (let i=0;i<16;i++) {
  const b=document.createElement('button');b.onclick=()=>chooseTrack(i);el('assignments').append(b);
}
showTrack();
const rateSetting=el('output-rate');
for (const [length,{divider}] of outputModes) {
  rateSetting.add(new Option((clockHz/divider/1000).toFixed(2)+' kHz · '+length+' samples/update',String(length)));
}
rateSetting.value=String(frameLength);
const rateMessage=()=>({type:'rate',length:Number(rateSetting.value)});
function showFifoTiming() {
  const length=Number(rateSetting.value),hz=clockHz/outputModes.get(length).divider;
  el('fifo-timing').textContent=length+' samples/update · '+(length*1000/hz).toFixed(2)+' ms/update · '+hz.toFixed(0)+' Hz';
}
showFifoTiming();
rateSetting.onchange=()=>{showFifoTiming();audioNode?.port.postMessage(rateMessage());};

function noteName(n) { return names[n%12]+(Math.floor(n/12)-1); }
function displaySlot(div,voice) {
  const [input,stage,track,sample,playKey,velocity,priority]=voice ?? [];
  const heading=voice ? noteName(input)+' · '+trackLabel(track)+' · '+sample : '—';
  const details=voice ? 'Play '+noteName(playKey)+' · Vel '+velocity+' · Pri '+priority : '';
  div.className='voice'+(voice ? stage==='release' ? ' release' : ' active' : '');
  div.querySelector('b').textContent=heading;
  div.dataset.stage=stage ?? 'idle';
  div.title=voice ? [heading,details,stage].join(' · ') : 'Idle';
}
const indicators = Array.from({length:maxPcmVoices},(_,i)=>{
  const div = document.createElement('button');
  div.type='button';div.setAttribute('aria-pressed','false');
  div.onclick=()=>chooseSlot(selectedSlot===i?null:i);
  div.append('Slot '+(i+1),document.createElement('b'));
  displaySlot(div,null);
  el('voices').append(div);
  return div;
});
const voiceSetting=el('voice-limit');
for (let n=1;n<=maxPcmVoices;n++) voiceSetting.add(new Option(String(n)));
voiceSetting.value='8';
function showSlotCount(voices,limit) {
  const count=el('pcm-slot-count');
  const used=voices.slice(0,limit).filter(Boolean).length;
  const text=limit==null?'Unavailable':used+' / '+limit+' in use';
  if (count.textContent!==text) count.textContent=text;
}
const voiceMessage=()=>({type:'voices',count:Number(voiceSetting.value)});
voiceSetting.onchange=()=>{
  const message=voiceMessage();
  if (selectedSlot!==null && selectedSlot>=message.count) chooseSlot(null);
  if (!referenceState || referenceState.gb) {
    showSlotCount(synthVoices,message.count);
    indicators.forEach((div,i)=>{
      div.hidden=i>=message.count;
      if (div.hidden) displaySlot(div,null);
    });
  }
  el('voices').dataset.count=String(message.count);
  audioNode?.port.postMessage(message);
};
voiceSetting.onchange();
let audio, ready, mixGain, apuGain, masterGain;
const resetReference=setupReferencePlayer(async()=>{
  await startAudio();
  return {context:audio,apuGain,masterGain,referenceMix:()=>({direct:el('mix-volume').valueAsNumber/100,apu:el('apu-volume').valueAsNumber/100})};
},updateReference,()=>captureFifos);
function gsfVoices(bytes) {
  if (!bytes) return [];
  const rows=[];
  for (let i=0;i<bytes.length;i+=75) {
    const v=bytes.subarray(i,i+75);
    if (!v[0]) {rows.push(null);continue;}
    const view=new DataView(v.buffer,v.byteOffset,v.byteLength);
    rows.push({key:noteName(v[17]),status:v[0]&0x40?'release':'on',level:v[9],
      adsr:Array.from(v.slice(4,8)).join(' / '),hz:view.getUint32(32,true),
      gain:v[3]+' / '+v[2],sample:'$'+view.getUint32(36,true).toString(16).toUpperCase().padStart(8,'0'),
      owner:v[64]?'$'+view.getUint32(44,true).toString(16).toUpperCase().padStart(8,'0'):'—',
      mix:v[64]?[v[65],64+view.getInt8(66),view.getInt8(67)].join(' / '):'—',
      lfo:v[64]?[['Pitch','Volume','Pan'][v[70]] ?? v[70],v[71],v[69],v[73],v[72],view.getInt8(68)]:null});
  }
  return rows;
}
function gsfTable(panel,values,empty) {
  const box=el('gsf-'+panel),body=box.querySelector('tbody');
  while (body.rows.length>values.length) body.deleteRow(-1);
  values.forEach((fields,i)=>{
    const row=body.rows[i] ?? body.insertRow();
    fields.forEach((value,j)=>{
      const cell=row.cells[j] ?? row.insertCell();
      if (cell.textContent!==String(value)) cell.textContent=value;
    });
  });
  box.querySelector('table').hidden=!values.length;
  const status=box.querySelector('output');
  status.textContent=values.length?'':empty;
}
function showReferencePanels() {
  const gsf=referenceState?.gb===false ? referenceState : null;
  document.querySelector('main').classList.toggle('gsf-monitor',!!gsf);
  if (!el('lfo-panel').hidden) el('lfo-heading').textContent=gsf ? 'GSF · Track LFO' : 'Track '+(trackIndex()+1)+' · LFO';
  if (!el('controls-panel').hidden) el('controls-heading').textContent=gsf ? 'GSF · Track controls' : 'Track '+(trackIndex()+1);
  const apu=el('apu-voices');
  const psgVisible=gsf && !el('psg-panel').hidden;
  const parent=el(psgVisible?'gsf-psg':'dmgapu-panel');
  if (apu.parentElement!==parent) parent.append(apu);
  if (psgVisible || !el('dmgapu-panel').hidden) apuRows.forEach((_,i)=>showApuVoice(i));
  if (!gsf) return;
  const voices=gsfVoices(gsf.mp2k);
  showSlotCount(voices,gsf.mp2k?voices.length:null);
  const empty=gsf.mp2k?'No active PCM voices':'MP2K voice data unavailable';
  if (!el('pcm-panel').hidden && el('pcm-voice-list').open) {
    indicators.forEach((button,i)=>{
      button.hidden=i>=voices.length;
      if (button.hidden) return;
      const v=voices[i];
      button.className='voice'+(v?v.status==='release'?' release':' active':'');
      button.dataset.stage=v?.status ?? 'idle';
      button.querySelector('b').textContent=v?v.key+' · '+v.sample:'—';
      button.title=v?v.hz+' Hz · Gain '+v.gain:'Idle';
    });
    const index=selectedSlot!==null && voices[selectedSlot]?selectedSlot:voices.findIndex(Boolean);
    const v=voices[index];
    el('voice-readout').textContent=v?'Slot '+(index+1)+' · '+v.key+' · '+v.hz+' Hz · Env '+v.level+' · Gain '+v.gain:gsf.mp2k?'':empty;
  }
  for (const panel of ['adsr','lfo','group','controls']) {
    if (el((panel==='group'?'mapping':panel)+'-panel').hidden) continue;
    const rows=[];
    voices.forEach((v,i)=>{
      if (!v) return;
      const label='V'+(i+1);
      if (panel==='adsr') rows.push([label,v.key,v.level,v.adsr]);
      if (panel==='lfo' && v.lfo) rows.push([label,...v.lfo]);
      if (panel==='controls') rows.push([label,v.owner,v.mix]);
      if (panel==='group') rows.push([label,v.key,v.sample,v.owner,v.mix]);
    });
    gsfTable(panel,rows,panel==='lfo' && voices.some(Boolean)?'Track LFO unavailable':empty);
  }
}
function updateReference(snapshot) {
  const wasGsf=referenceState && !referenceState.gb;
  referenceState=snapshot;
  if (wasGsf && (!snapshot || snapshot.gb)) {
    showSlotCount(synthVoices,Number(voiceSetting.value));
    indicators.forEach((button,i)=>{button.hidden=i>=Number(voiceSetting.value);displaySlot(button,synthVoices[i]);});
    showSlotDetail(null);
  }
  watchSlot();showReferencePanels();
  if (!el('dmgapu-panel').hidden) placeRegisterControls();
  if (snapshot) {
    for (const [i,canvas] of fifoCanvases.entries()) {
      const bits=snapshot.registers[24]>>(i*4);
      canvas.previousElementSibling.textContent='FIFO '+('AB'[i])+' · '+(snapshot.gb?'Unavailable':
        ['Off','Right','Left','Left + Right'][bits&3]+' · Timer '+((bits>>2)&1)+' · '+(snapshot.registers[23]&(4<<i)?100:50)+'%');
    }
    el('fifo-timing').textContent=snapshot.gb?'Game Boy APU':'GSF · 48 kHz output observation';
    if (captureFifos) drawFifos(snapshot.waves,0,Infinity);
  } else {
    fifoCanvases.forEach((canvas,i)=>canvas.previousElementSibling.textContent=i?'FIFO B · Left':'FIFO A · Right');
    showFifoTiming();
    if (captureFifos) drawFifos();
  }
}
const scope=createSynthOutputVisualizer({waveformMinRange:.0625});
const plot=el('output-plot'),plotContext=plot.getContext('2d');
let scopeMode='waveform',scopeTimer;
function drawOutput() {
  clearTimeout(scopeTimer);
  if (document.hidden || !plot.clientWidth || !el('output-panel').open) return;
  const w=plot.clientWidth,h=plot.clientHeight,scale=devicePixelRatio || 1;
  if (plot.width!==Math.round(w*scale) || plot.height!==Math.round(h*scale)) {
    plot.width=Math.round(w*scale);plot.height=Math.round(h*scale);
  }
  plotContext.setTransform(scale,0,0,scale,0,0);
  scope.draw({width:w,height:h},plotContext,scopeMode);
  if (audio?.state==='running') scopeTimer=setTimeout(drawOutput,50);
}
for (const mode of ['waveform','spectrum']) el(mode).onclick=()=>{
  scopeMode=mode;
  for (const button of ['waveform','spectrum']) el(button).setAttribute('aria-pressed',button===mode);
  plot.setAttribute('aria-label','Output '+mode);drawOutput();
};
new ResizeObserver(drawOutput).observe(plot);
el('output-panel').ontoggle=drawOutput;
document.addEventListener('visibilitychange',drawOutput);
function volumeControl(name,getGain) {
  const input=el(name+'-volume');
  input.oninput=()=>{
    const percent=input.valueAsNumber;
    el(name+'-value').value=percent+'%';
    getGain()?.gain.setTargetAtTime(percent/100,audio.currentTime,0.005);
  };
}
volumeControl('mix',()=>mixGain);
volumeControl('apu',()=>apuGain);
volumeControl('master',()=>masterGain);
async function startAudio() {
  if (!audio) audio = new AudioContext();
  const resumed = audio.resume();
  if (!ready) ready = audio.audioWorklet.addModule(new URL('./worklet.mjs',import.meta.url)).then(()=>{
    const node = new AudioWorkletNode(audio,'tetorica-mp2k',{numberOfInputs:0,numberOfOutputs:2,outputChannelCount:[2,2]});
    node.port.addEventListener('message',({data})=>{
      if (node!==audioNode) return;
      if (data.type==='slotState' && data.slot===monitoredSlot && !(referenceState && !referenceState.gb)) showSlotDetail(data.state);
      if (data.type==='songControl') {
        const {track,control,value}=data;
        if (control==='pitchLfo') Object.assign(controls[track],lfoDefaults,value);
        else if (control==='pseudoEcho') Object.assign(controls[track],{echoLevel:value.level,echoFrames:value.frames});
        else controls[track][control]=value;
        if (track===trackIndex()) showControls(track);
      }
      if (data.type==='squareState') {
        squareStates[data.square-1]=data.state;showSquareEnvelope(trackIndex());
        refreshRegisterControls(data.square-1);
        if (!el('dmgapu-panel').hidden) showApuVoice(data.square-1);
      }
      if (data.type==='followTrack') {
        const changed=followedTrack!==data.track;
        followedTrack=data.track;
        if (selectedTrack<0 && changed) inspectTrack();
      }
      if (data.type==='lfoState' && monitorLfo && data.track===trackIndex()) showLfoState(data.phase,data.offset,data.effective,data.gainOffset);
      if (data.type==='fifoWave' && captureFifos && !referenceState) drawFifos(data.pairs,data.start,data.length,data.remaining);
      if (data.type==='playhead' && monitorPlayhead && data.track===trackIndex()) files.showPlayback(data);
    });
    node.port.onmessage=({data})=>{
      if (audioNode!==node || !Array.isArray(data)) return;
      synthVoices=data;
      if (referenceState && !referenceState.gb) return;
      showSlotCount(data,Number(voiceSetting.value));
      data.forEach((voice,i)=>displaySlot(indicators[i],voice));
      watchSlot();
    };
    audioNode=node;
    if (monitorPlayhead) node.port.postMessage({type:'monitorPlayhead',enabled:true});
    if (monitorLfo) node.port.postMessage({type:'monitorLfo',enabled:true});
    setPcmMaster(el('pcm-master').valueAsNumber);
    setReverb(el('reverb-depth').valueAsNumber);
    if (captureFifos) node.port.postMessage({type:'monitorFifos',enabled:true});
    assignments.forEach((item,i)=>{
      if (item?.squareDuty!==undefined || item?.wave || item?.noiseWidth) {
        const pcm=item.path && /\.wav$/i.test(item.path) ? files.resolvePreset(item.path+'.json') : files.reedPreset();
        node.port.postMessage({type:'keyboardPcm',track:i,sample:pcm});
      }
      sendPreset(i);
      sendLfo(i);
      setPseudoEcho(i,controls[i].echoLevel,controls[i].echoFrames);
      for (const control of trackSliders.keys()) node.port.postMessage({type:'trackControl',track:i,control,value:controls[i][control]});
    });
    inspectTrack();
    node.port.postMessage(rateMessage());
    node.port.postMessage(voiceMessage());
    if (monitoredSlot!==null) node.port.postMessage({type:'inspectSlot',slot:monitoredSlot});
    node.port.postMessage(files.inspectWav());
    mixGain=audio.createGain();
    mixGain.gain.value=el('mix-volume').valueAsNumber/100;
    masterGain=audio.createGain();
    masterGain.gain.value=el('master-volume').valueAsNumber/100;
    apuGain=audio.createGain();
    apuGain.gain.value=el('apu-volume').valueAsNumber/100;
    node.connect(mixGain,0).connect(masterGain);
    node.connect(apuGain,1).connect(masterGain);
    masterGain.connect(audio.destination);
    scope.connect(audio,[masterGain]);audio.onstatechange=drawOutput;drawOutput();
    return node;
  }).catch(error=>{ready=null; throw error;});
  const [node] = await Promise.all([ready,resumed,files.ready]);
  return node;
}
let serial=0;
function setControl(track,control,value) {
  if (!Number.isInteger(track)||track<0||track>15) throw Error('Expected CH1 through CH16');
  const [min,max]=trackLimits[control];
  if (!Number.isInteger(value)||value<min||value>max) throw Error('Expected '+control+' from '+min+' to '+max);
  controls[track][control]=value;
  if (track===trackIndex()) showControls(track);
  audioNode?.port.postMessage({type:'trackControl',track,control,value});
}
function showSlider(id,value) {
  const slider=el(id);
  slider.value=value;
  slider.nextElementSibling.value=value;
}
function setPcmMaster(value) {
  if (!Number.isInteger(value) || value<0 || value>15) throw RangeError('Expected PCM master from 0 to 15');
  showSlider('pcm-master',value);
  audioNode?.port.postMessage({type:'pcmMaster',value});
}
function setReverb(depth) {
  if (!Number.isInteger(depth) || depth<0 || depth>127) throw RangeError('Expected reverb depth from 0 to 127');
  showSlider('reverb-depth',depth);
  audioNode?.port.postMessage({type:'reverb',depth});
}
function setPseudoEcho(track,level,frames) {
  if (!Number.isInteger(track)||track<0||track>15) throw RangeError('Expected CH1 through CH16');
  if (![level,frames].every(v=>Number.isInteger(v)&&v>=0&&v<=255)) throw RangeError('Expected pseudo echo level and frames from 0 to 255');
  Object.assign(controls[track],{echoLevel:level,echoFrames:frames});
  audioNode?.port.postMessage({type:'trackControl',track,control:'pseudoEcho',value:{level,frames}});
  if (track===trackIndex()) showControls(track);
}
el('pcm-master').oninput=e=>setPcmMaster(e.target.valueAsNumber);
el('reverb-depth').oninput=e=>setReverb(e.target.valueAsNumber);
for (const field of ['level','frames']) {
  const slider=el('echo-'+field);
  let dragTrack;
  slider.onpointerdown=e=>{dragTrack=trackIndex();slider.setPointerCapture(e.pointerId);};
  slider.onlostpointercapture=()=>{dragTrack=undefined;showControls(trackIndex());};
  slider.oninput=()=>{
    const track=dragTrack ?? trackIndex();
    const {echoLevel,echoFrames}=controls[track];
    setPseudoEcho(track,field==='level'?slider.valueAsNumber:echoLevel,field==='frames'?slider.valueAsNumber:echoFrames);
  };
}
sequencer=setupSequencer(files,async song=>client(await startAudio()).playSong(song),
  ()=>activeSong?.send(activeSong.paused?'resume':'pause'),()=>{activeSong?.stop();consoleChip?.stopEffect();},
  bank=>Object.keys(programs).filter(key=>key.startsWith(bank+'/')).map(key=>({
    program:Number(key.split('/')[1]),name:programLabel(programs[key])
  })),loadMonacoRuntime);
function displayTransport(state) {
  if (activeSong && state) activeSong.tracks=state.tracks;
  showVoiceTrackUsage();
  el('song-transport').hidden=!lastSong;
  el('stop').disabled=!session && !activeSong;
  el('song-pause').disabled=el('song-seek').disabled=!activeSong;
  el('song-replay').disabled=!!session && !activeSong;
  el('song-pause').textContent=(state?.paused ?? activeSong?.paused) ? 'Resume' : 'Pause';
  if (state) {
    el('song-clock').textContent=state.seeking!==undefined ? 'Seeking '+state.seeking :
      state.position+' / '+(state.end ?? '∞');
  }
  sequencer.transport(activeSong,state);
}
el('song-pause').onclick=()=>activeSong?.send(activeSong.paused?'resume':'pause');
el('song-seek').onclick=()=>{
  const position=el('song-position').valueAsNumber;
  if (Number.isSafeInteger(position) && position>=0) activeSong?.send('seek',position);
};
el('song-replay').onclick=async()=>{
  if (activeSong) {activeSong.send('replay');return;}
  if (!lastSong || session) return;
  const run=session={active:true,chip:lastSong.chip};
  el('stop').disabled=false;el('status').textContent='Running';
  try {await lastSong.play();if(run.active) el('status').textContent='Done';}
  catch(e){if(run.active) el('status').textContent=e.message;}
  finally {if(session===run){session=null;el('stop').disabled=true;displayTransport();}}
};
function trackLabel(track) {return (track>=16 ? 'SFX CH' : 'CH')+(track%16+1);}
function client(node,audition=false,family,effect=false) {
  const owner=++serial;
  let cancelSchedule,songCommand,effectPlayer;
  function command(action,position) {
    if (!songCommand) throw Error('No active song for this player');
    songCommand(action,position);
  }
  function scheduleNotes(events,endFrame,loop,song) {
    if ((!effect && cancelSchedule) || (song && activeSong) || !Array.isArray(events) || (!events.length && endFrame===undefined)) throw Error('Expected one note sequence with events or an end frame');
    const sequence=++serial, held=new Map();
    let previous=-1;
    const sounds=new Map(),noteIds=new Map();
    function prepareEvent(event) {
      if (!event || typeof event!=='object') throw Error('Expected an event object');
      const {frame,track,bpm,voice,note,bank,program,noteId,control,value,off=false,inspect=false,priority=8,velocity=100}=event;
      if (!Number.isSafeInteger(frame)||frame<0||frame<previous) throw Error('Expected ascending update numbers');
      if (song && (bpm!==undefined || voice)) {previous=frame;return {frame,track,bpm,voice};}
      if (!Number.isInteger(track)||track<0||track>15||!Number.isInteger(priority)||priority<0||priority>255||
          !Number.isInteger(velocity)||velocity<0||velocity>127) throw Error('Invalid scheduled note');
      previous=frame;
      if (control!==undefined) {
        if (note!==undefined || bank!==undefined || program!==undefined || off || inspect || noteId!==undefined)
          throw Error('Scheduled control cannot include a note');
        return {frame,track,control,value:controlValue(control,value,'frame '+frame)};
      }
      const key=midi(note), token=track+':'+key;
      const count=held.get(token) ?? 0;
      let id=off ? undefined : ++serial;
      if (noteId!==undefined) {
        if (!Number.isSafeInteger(noteId) || noteId<0) throw Error('Invalid scheduled noteId');
        const heldNote=noteIds.get(noteId);
        if (off) {
          if (heldNote?.token!==token) throw Error('Invalid paired note-off');
          id=heldNote.id;
          noteIds.delete(noteId);
        } else {
          if (heldNote) throw Error('Duplicate active noteId');
          noteIds.set(noteId,{id,token});
        }
      }
      if (off) {
        if (!count) throw Error('Scheduled note-off needs an earlier note-on');
        held.set(token,count-1);
      } else {
        held.set(token,count+1);
      }
      let sound;
      if (bank!==undefined || program!==undefined) {
        if (off) throw Error('Program selection requires note-on');
        sound=programKey(bank,program);
        if (!sounds.has(sound)) sounds.set(sound,assignmentSample(programAt(bank,program)));
      }
      return {frame,track,key,id,off,inspect,priority,velocity,sound};
    }
    const batch=Array.from(events,(event,index)=>{
      try {return prepareEvent(event);}
      catch(error) {
        const track=Number.isInteger(event?.track) ? ' · CH'+(event.track+1) : '';
        const frame=Number.isSafeInteger(event?.frame) ? ' · update '+event.frame : '';
        const Type=error instanceof RangeError ? RangeError : Error;
        throw new Type('Scheduled event '+index+track+frame+': '+error.message,{cause:error});
      }
    });
    if (endFrame!==undefined && (!Number.isSafeInteger(endFrame) || endFrame<Math.max(0,previous))) throw RangeError('Invalid sequence end frame');
    if (effect) cancelSchedule?.(true,false); // Replacement is one worklet message.
    return new Promise((resolve,reject)=>{
      if (song) {
        const transport={label:song.label,source:song.source,id:sequence,paused:false,stop:()=>cancelSchedule?.(true),
          send(action,position) {
            if (action==='pause' || action==='resume' || action==='replay') transport.paused=action==='pause';
            node.port.postMessage({type:'songTransport',sequence,action,position});
          }};
        activeSong=transport;
        songCommand=activeSong.send;
        displayTransport();
      }
      const cleanup=()=>{
        if (activeSong?.id===sequence) {activeSong=null;songCommand=null;displayTransport();}
        node.port.removeEventListener('message',receive);cancelSchedule=null;};
      const receive=({data})=>{
        if (data.type==='transportState' && data.id===activeSong?.id) displayTransport(data);
        if (data.sequence!==sequence) return;
        if (song && !data.error) el('song-clock').textContent=endFrame+' / '+endFrame;
        cleanup();
        if (data.error) reject(Error(data.error)); else resolve(data.results);
      };
      cancelSchedule=(finish=false,notify=true)=>{
        if (notify) node.port.postMessage({type:'cancelSchedule',sequence});
        cleanup();
        if (finish) resolve([]); else reject(Error('Stopped'));
      };
      node.port.addEventListener('message',receive);
      node.port.postMessage({type:'schedule',effect,owner,sequence,events:batch,sounds,endFrame,loop,transport:!!song,initialChanges:song?.initialChanges});
    });
  }
  const api={
    setPcmMaster,setReverb,setPseudoEcho,
    setPitchLfo,setPanLfo,setVolumeLfo,
    setNoise,setWave,setProgram:useProgram,storeProgram,
    setSquare1:(track,duty=2,adsr,sweep)=>setSquare(track,duty,false,adsr,sweep,1),
    setSquare2:(track,duty=2,adsr)=>setSquare(track,duty,false,adsr,0,2),
    setVolume(track,value) {setControl(track,'volume',value);},
    setKeyShift(track,value) {setControl(track,'keyShift',value);},
    setTune(track,value) {setControl(track,'tune',value);},
    setBendRange(track,value) {setControl(track,'bendRange',value);},
    setPitchBend(track,value) {setControl(track,'bend',value);},
    setPan(track,value) {setControl(track,'pan',value);},
    setPreset(track,path,{playbackRate,release,show=false}={}) {
      if (!Number.isInteger(track)||track<0||track>15) throw Error('Expected CH1 through CH16');
      const sample=path===null ? null : files.resolvePreset(path);
      if (playbackRate!==undefined) {
        if (!sample || sample.keys || !['pitched','fixed'].includes(playbackRate)) throw Error('Expected a WAV preset and pitched or fixed playbackRate');
      }
      if (release!==undefined && (!sample || sample.keys || !Number.isInteger(release) || release<0 || release>255)) throw Error('Expected a WAV preset and release byte');
      const preset = sample && {...sample};
      if (release!==undefined) preset.adsr = {...sample.adsr,release};
      if (playbackRate!==undefined) preset.playbackRate = playbackRate;
      const selected=path && presetKey(path)!==files.reedFileName() && !/\.wav\.json$/i.test(path) ? presetKey(path) : sample?.wav ?? '';
      assignments[track]={path:selected,playbackRate,release};
      if (show && selectedTrack<0) followedTrack=track;
      if (track===trackIndex()) inspectTrack();
      else showTrack();
      node.port.postMessage({type:'trackSample',track,sample:preset ?? files.reedPreset()});
    },
    noteOn(track,note,{priority=8,velocity=100}={}) {
      const key=midi(note);
      if (!Number.isInteger(track)||track<0||track>15||!Number.isInteger(priority)||priority<0||priority>255||
          !Number.isInteger(velocity)||velocity<0||velocity>127) throw Error('Invalid track, priority or velocity');
      const id=++serial;
      const preview=typeof family==='number' ? assignmentSample(programAt(...voiceAddress(family))) : family==='square1' && psgIndex(programs['0/1'])===0 ? assignmentSample(programs['0/1']) : undefined;
      node.port.postMessage({on:true,id,track,key,priority,velocity,audition,owner,family:typeof family==='number'?'voice':family,preview});
      return id;
    },
    noteOff(track,note) {
      const key=note===undefined ? undefined : midi(note);
      if (!Number.isInteger(track)||track<0||track>15) throw Error('Expected CH1 through CH16');
      node.port.postMessage({type:'releaseNotes',owner,track,key});
    },
    readSong:sequencer.readSong,
    compileSong:song=>compileSong(song,Number(rateSetting.value)),
    compileNativeBundle:nativeBundle,
    compileNativeScore:song=>compileNativeScore(song,Number(rateSetting.value)),
    playSong(song) {
      const {events,endFrame,loop,sourceFrames}=compileSong(song,Number(rateSetting.value),!effect);
      if (effect) return scheduleNotes(events,endFrame,loop);
      const initial={source:sourceFrames && {tracks:[...song.commandTracks],frames:sourceFrames},label:sequencer.name(song) ?? 'Code',initialChanges:initialTrackChanges(events,controls,true)};
      const play=()=>scheduleNotes(events,endFrame,loop,initial);
      const completion=play();
      lastSong={play,chip:api};
      displayTransport();
      return completion;
    },
    playEffect(song) {
      effectPlayer??=client(node,false,undefined,true);
      return effectPlayer.playSong(song);
    },
    stopEffect() {effectPlayer?.stopSong();},
    stopSong() {if (songCommand || effect) cancelSchedule?.(true);},
    pauseSong:()=>command('pause'),
    resumeSong:()=>command('resume'),
    replaySong:()=>command('replay'),
    seekSong(position) {
      if (!Number.isSafeInteger(position) || position<0) throw RangeError('Expected a nonnegative update number');
      command('seek',position);
    },
    scheduleNotes:(events,endFrame)=>scheduleNotes(events,endFrame),
    releaseAll() {
      effectPlayer?.releaseAll();
      cancelSchedule?.();
      node.port.postMessage({type:'releaseNotes',owner});
    }
  };
  return api;
}
for (let i=1;i<=16;i++) window['CH'+i]=i-1;
let consoleChip;
window.useSoundChip=async name=>{
  if (name!=='mp2k') throw Error('Expected mp2k');
  const node=await startAudio();
  return consoleChip ??= client(node);
};
const layout='awsedftgyhujk';
const held=new Map();
const buttons=[];
function lift(token) {
  const press=held.get(token);
  if (!press) return;
  held.delete(token);
  press.chip?.releaseAll();
  press.button.classList.toggle('down',[...held.values()].some(v=>v.button===press.button));
}
for (const id of ['key-velocity','key-priority']) {
  const input=el(id);
  input.oninput=()=>{input.nextElementSibling.value=input.value;};
}
function psgAudition(track) {
  return !el('psg-panel').hidden || !el('dmgapu-panel').hidden ||
    (!el('adsr-panel').hidden && showPsgControls(track));
}
function updateAutoVoiceLabel() {
  el('auto-track-voice').hidden=el('auto-keyboard-voice').hidden=selectedTrack>=0 || !el('group-panel').hidden || psgAudition(trackIndex()) || previewPcmEnvelope(trackIndex());
}
function keyboardTarget(track) {
  if (!el('group-panel').hidden) return selectedVoice;
  if (psgAudition(track)) return psgIndex(assignments[track])<0?'square1':'psg';
  if (previewPcmEnvelope(track)) return 'pcm';
  return selectedTrack<0?0:keyboardFamily();
}
async function press(token,key,button) {
  if (held.has(token)) return;
  const track=trackIndex();
  groupKeys[track]=key;
  showGroupTone();
  const options={velocity:el('key-velocity').valueAsNumber,priority:el('key-priority').valueAsNumber};
  const state={button,track,key,family:keyboardTarget(track)};
  held.set(token,state);
  button.classList.add('down');
  try {
    const node=await startAudio();
    if (held.get(token)!==state) return;
    state.chip=client(node,true,state.family);
    state.chip.noteOn(state.track,state.key,options);
  } catch(e) {lift(token); el('status').textContent=e.message;}
}
let whites=0;
for (const [i,k] of [...layout].entries()) {
  const b=document.createElement('button');
  const black=names[i%12].endsWith('#');
  b.className=black?'black':'white';
  if (black) b.style.left=(whites*12.5)+'%';
  else whites++;
  b.textContent=k.toUpperCase();
  const label=document.createElement('span');
  label.className='key-note'; label.textContent=noteName(60+i); b.append(label);
  el('keys').append(b); buttons.push(b);
  b.onpointerdown=e=>{e.preventDefault(); b.setPointerCapture(e.pointerId); press(e.pointerId,Number(el('key-base').value)+i,b);};
  b.onlostpointercapture=e=>lift(e.pointerId);
  b.onpointerup=b.onpointercancel=e=>lift(e.pointerId);
}
el('key-base').onchange=()=>buttons.forEach((button,i)=>{
  button.lastChild.textContent=noteName(Number(el('key-base').value)+i);
});
const board=createFretboardState();
let piano=false,octave=0,entries=[];
function refreshKeyboard() {
  for (const token of [...held.keys()]) lift(token);
  el('piano-keys').hidden=!piano;
  el('piano').setAttribute('aria-pressed',piano);
  el('fret-options').hidden=el('fret-keys').hidden=piano;
  el('octave').value='Oct '+(octave>0?'+':'')+octave;
  el('oct-down').disabled=octave<=-2;
  el('oct-up').disabled=octave>=2;
  renderFretboardControls({state:board,instrumentRoot:el('instruments'),positionRoot:el('positions'),fretDisplayRoot:el('fret-position'),stringWindowRoot:el('strings'),
    onInstrumentChange:id=>{setInstrument(board,id);piano=false;refreshKeyboard();},
    onPositionPresetSelect:n=>{setFretPosition(board,n);refreshKeyboard();},
    onStringWindowChange:n=>{setStringWindowIndex(board,n);refreshKeyboard();}});
  if (piano) {el('instruments').querySelector('.is-selected')?.classList.remove('is-selected');return;}
  const map=createFretboardLayout({state:board,octave});
  entries=map.entries;
  buildKeyboard({root:el('fret-keys'),rowDefs:map.rowDefs,layoutEntries:entries,showPitch:false,
    onPointerDown:(event,entry,button)=>press(event.pointerId,entry.midi,button),
    onPointerUp:event=>lift(event.pointerId),onPointerCancel:event=>lift(event.pointerId)});
}
el('piano').onclick=()=>{piano=true;refreshKeyboard();};
el('oct-down').onclick=()=>{octave--;refreshKeyboard();};
el('oct-up').onclick=()=>{octave++;refreshKeyboard();};
refreshKeyboard();
window.addEventListener('keydown',e=>{
  if (e.target.closest('dialog,.monaco-editor,textarea,select,input:not([type=range]):not([type=checkbox]),[contenteditable=true]')||e.metaKey||e.ctrlKey||e.altKey) return;
  if (!piano && !e.target.closest('input') && ['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)) {
    e.preventDefault();
    if (e.key==='ArrowLeft' || e.key==='ArrowRight') setFretPosition(board,Math.min(24,board.horizontalFretPosition+(e.key==='ArrowLeft'?-1:1)));
    else setStringWindowIndex(board,board.stringWindowIndex+(e.key==='ArrowUp'?1:-1));
    refreshKeyboard();return;
  }
  if (e.key.length!==1) return;
  const key=e.key.toLowerCase();
  const i=layout.indexOf(key);
  const entry=piano ? null : entries.find(item=>item.key===key);
  if (piano ? i<0 : !entry) return;
  e.preventDefault();
  if (!e.repeat) {
    if (piano) press(e.code,Number(el('key-base').value)+i,buttons[i]);
    else press(e.code,entry.midi,el('fret-keys').querySelector('[data-key="'+key+'"]'));
  }
});
window.addEventListener('keyup',e=>lift(e.code));
window.addEventListener('blur',()=>{for (const token of held.keys()) lift(token);});
let session;
function stop() {
  if (!session) activeSong?.stop();
  if (session) {session.active=false; session.chip?.releaseAll();}
  session=null; el('stop').disabled=true; el('status').textContent='Stopped';displayTransport();
}
const example=el('example');
let selectedExample=example.value;
let lastRunCode=null;
function updateRunLabel() {
  el('run').textContent=lastRunCode!==null && el('code').value!==lastRunCode ? 'Apply' : 'Run';
}

el('code-panel').addEventListener('focusin',event=>{
  if (event.target.closest('#code,#code-editor')) files.selectFile(':js:'+selectedExample);
});
el('code-panel').addEventListener('keydown',event=>{
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase()==='s') {
    event.preventDefault();event.stopPropagation();files.selectFile(':js:'+selectedExample);el('file-save').click();
  }
},true);
const entry=await fetch(new URL('./index.js',import.meta.url));
if (!entry.ok) throw Error('Could not load index.js');
const defaultCode=await entry.text();
const drafts=new Map(Array.from(example.options,option=>[option.value,option.value==='index' ? defaultCode : option.value==='bass'
  ? el('code').value : el(option.value+'-code').content.textContent.trim()]));
el('code').value=drafts.get(selectedExample);
codeEditor=setupSynthMonacoEditor({
  textarea:el('code'),editorHost:el('code-editor'),editorNote:el('editor-note'),
  getPath:()=>scriptPath(selectedExample),
  listFiles:()=>Array.from(drafts,([id,data])=>({path:scriptPath(id),type:'text',data})),
  openFile:path=>{
    for (const id of drafts.keys()) if (scriptPath(id)===path && id!==selectedExample) {
      example.value=id;example.dispatchEvent(new Event('change'));break;
    }
  },
  onEdit:()=>{
    drafts.set(selectedExample,el('code').value);
    files.stage(':js:'+selectedExample,el('code').value);updateRunLabel();
  },
  run:()=>el('run').click(),visible:()=>!el('code-panel').hidden,chip:'mp2k',
  declarationsOnly:true,allowTopLevelReturn:true,transformDeclarations:()=>mp2kDeclarations
});
example.onchange=()=>{
  if (session) stop();
  if (!activeSong) lastSong=null;
  displayTransport();
  drafts.set(selectedExample,el('code').value);
  selectedExample=example.value;files.selectFile(':js:'+selectedExample);
  el('allocation-result').textContent='';
  codeEditor.setSource(drafts.get(selectedExample));
  lastRunCode=null; updateRunLabel();
};
el('stop').onclick=stop;
el('run').onclick=async()=>{
  if (session) stop();
  if (activeSong?.paused) activeSong.stop();
  if (!activeSong) lastSong=null;
  displayTransport();
  el('allocation-result').textContent='';
  const source=el('code').value;
  lastRunCode=source; updateRunLabel();
  const run=session={active:true};
  const check=()=>{if (!run.active) throw Error('Stopped');};
  el('stop').disabled=false; el('status').textContent='Running';
  try {
    const node=await startAudio(); check();
    const chip=run.chip=client(node);
    const api={setVoiceLimit(count){check();if(!validVoiceLimit(count)) throw RangeError('Expected 1–12 PCM voices');voiceSetting.value=String(count);voiceSetting.onchange();},setPseudoEcho(...args){check();chip.setPseudoEcho(...args);},setReverb(...args){check();chip.setReverb(...args);},setBendRange(...args){check();chip.setBendRange(...args);},setPitchBend(...args){check();chip.setPitchBend(...args);},setVolume(...args){check();chip.setVolume(...args);},setPan(...args){check();chip.setPan(...args);},setPreset(...args){check();chip.setPreset(...args);},noteOn(...args){check();return chip.noteOn(...args);},noteOff(...args){check();chip.noteOff(...args);}};
    for (const method of ['readSong','compileSong','compileNativeScore','compileNativeBundle','playSong','playEffect','stopEffect','stopSong','pauseSong','resumeSong','replaySong','seekSong','scheduleNotes','setProgram','storeProgram','setPcmMaster','setKeyShift','setTune','setPitchLfo','setPanLfo','setVolumeLfo','setSquare1','setSquare2','setWave','setNoise']) api[method]=(...args)=>{check();return chip[method](...args);};
    const get=async name=>{check();if(name!=='mp2k')throw Error('Expected mp2k');return api;};
    const sleep=async seconds=>{await new Promise(resolve=>setTimeout(resolve,seconds*1000));check();};
    const AsyncFunction=Object.getPrototypeOf(async()=>{}).constructor;
    const loops=new Map();
    const liveLoop=(name,callback)=>{
      check();
      if (typeof name!=='string' || !name || typeof callback!=='function') throw Error('Expected liveLoop(name, callback)');
      loops.set(name,callback);
    };
    const result=await new AsyncFunction('useSoundChip','sleep','liveLoop',source)(get,sleep,liveLoop);
    await Promise.all(Array.from(loops.values(),async callback=>{
      while (run.active) {
        await callback();
        // Yield to Stop and Apply even when a callback uses no sleep.
        await sleep(0);
      }
    }));
    check(); if (typeof result==='string') el('allocation-result').textContent=result;
    el('status').textContent='Done';
  } catch(e) {if(run.active) el('status').textContent=e.message;}
  finally {run.chip?.releaseAll();run.active=false;if(session===run){session=null;el('stop').disabled=true;displayTransport();}}
};

function highlightScript() {
  for (const button of document.querySelectorAll('#files-pane button[data-example]'))
    button.setAttribute('aria-pressed',button.dataset.example===example.value);
}
const filePane=el('files-pane');
const fixedFolders=new Map([['/examples','example-files'],['/presets','preset-files'],['/files','sample-files'],['/songs','song-files']]);
const folders=new Set();
const parentPath=path=>path.slice(0,path.lastIndexOf('/')) || '/';
const basename=path=>path.slice(path.lastIndexOf('/')+1);
const scriptId=path=>path==='/index.js'?'index':/^\/examples\/[^/]+\.js$/.test(path)?basename(path).slice(0,-3):path;
const titles=new Map([...example.options].map(option=>[option.value,option.textContent]));
function projectLayout() {return {ids:[...drafts.keys()],folders:[...folders]};}
function renderScriptFiles() {
  const collapsed=new Set([...filePane.querySelectorAll('[data-custom-folder]:not([open])')].map(row=>row.dataset.customFolder));
  for (const row of filePane.querySelectorAll('[data-custom-folder],button[data-example]')) row.remove();
  const parents=new Map([['/',el('root-script')]]);
  for (const [path,id] of fixedFolders) parents.set(path,el(id).parentElement);
  for (const path of [...folders].sort(compareFileNames)) {
    const details=document.createElement('details'),summary=document.createElement('summary');
    details.className='file-folder';details.dataset.customFolder=path;details.open=!collapsed.has(path);
    summary.dataset.filePath=path;summary.textContent=basename(path)+'/';
    details.append(summary);parents.get(parentPath(path))?.append(details);parents.set(path,details);
  }
  example.replaceChildren();
  for (const id of [...drafts.keys()].sort((a,b)=>compareFileNames(scriptPath(a),scriptPath(b)))) {
    const path=scriptPath(id),button=document.createElement('button');
    example.add(new Option(titles.get(id) ?? path,id));
    button.textContent=basename(path);button.dataset.example=id;button.dataset.filePath=path;
    button.onclick=()=>{
      if (example.value!==id) {example.value=id;example.dispatchEvent(new Event('change'));}
      files.selectFile(':js:'+id);
      const tabs=document.querySelector('main').classList.contains('code-mode')?'top-tabs':'bottom-tabs';
      el(tabs).querySelector('[data-panel="code"]').click();
    };
    const dir=parentPath(path);
    (dir==='/examples'?el('example-files'):parents.get(dir)).append(button);
  }
  example.value=selectedExample;highlightScript();
}
example.addEventListener('change',highlightScript);
renderScriptFiles();

function askFileName(title,parent,suggestion,extension='') {
  const answer=prompt(title,suggestion);
  if (answer===null) return;
  let leaf=answer.trim();
  if (!leaf || leaf==='.' || leaf==='..' || /[\\/:\x00-\x1f]/.test(leaf)) throw Error('Enter a file or folder name');
  if (extension && !leaf.toLowerCase().endsWith(extension)) leaf+=extension;
  const path=(parent==='/'?'':parent)+'/'+leaf;
  if (filePane.querySelector('[data-file-path="'+CSS.escape(path)+'"]')) throw Error('Name already exists');
  return path;
}
function fileActions(path) {
  if (/^\/voices\/\d+\.voice\.(json|dat)$/.test(path))
    return [{id:'open',label:'Open'},{id:'download',label:'Download'},{id:'copy',label:'Copy path'}];
  const dir=path==='/' || folders.has(path) || fixedFolders.has(path);
  const asset=files.fileContents(path);
  const protectedFile=path==='/index.js' || path==='/presets/'+files.reedFileName() ||
    (path.startsWith('/presets/') && typeof asset?.wav==='string');
  const actions=[];
  if (path!=='/') actions.push({id:'open',label:dir?'Toggle folder':path.startsWith('/songs/')&&!path.endsWith('.js')?'Open in Sequencer':'Open'});
  for (const [id,label] of [['duplicate','Duplicate'],['rename','Rename…'],['delete','Delete']]) {
    actions.push({id,label,disabled:path==='/' || fixedFolders.has(path) || (id!=='duplicate' && protectedFile)});
  }
  actions.push({id:'new',label:'New instrument…'},{id:'code',label:'New JavaScript file…'},{id:'folder',label:'New folder…'},
    {id:'new-song',label:'New song…'},{id:'import-sample',label:'Import WAV / preset JSON…'});
  if (!dir) actions.push({id:'download',label:'Download'},{id:'copy',label:'Copy path'});
  return actions;
}
function editScriptTree(action,path,dest) {
  const dir=folders.has(path),removed=[],entries=[];
  const affected=id=>dir?scriptPath(id).startsWith(path+'/'):scriptPath(id)===path;
  const moved=p=>dest+p.slice(path.length);
  const previous=selectedExample;
  if (action==='folder') folders.add(dest);
  else if (action==='code') {
    const id=scriptId(dest);
    drafts.set(id,'');entries.push([':js:'+id,'']);selectedExample=id;
  } else {
    for (const id of [...drafts.keys()].filter(affected)) {
      if (action!=='delete') {
        const next=scriptId(moved(scriptPath(id))),code=drafts.get(id);
        drafts.set(next,code);entries.push([':js:'+next,code]);
        if (previous===id) selectedExample=next;
      } else if (previous===id) selectedExample='index';
      if (action!=='duplicate') {drafts.delete(id);removed.push(':js:'+id);}
    }
    if (dir) for (const d of [...folders].filter(d=>d===path || d.startsWith(path+'/'))) {
      if (action!=='delete') folders.add(moved(d));
      if (action!=='duplicate') folders.delete(d);
    }
  }
  files.updateWorkspace([...entries,[':layout',projectLayout()]],removed);
  renderScriptFiles();
  if (selectedExample!==previous) {
    if (session) stop();
    codeEditor.setSource(drafts.get(selectedExample));lastRunCode=null;updateRunLabel();
    filePane.querySelector('[data-file-path="'+CSS.escape(scriptPath(selectedExample))+'"]').click();
  }
}
installSpuFileContextMenu({
  root:filePane,closeOnScroll:false,getActions:fileActions,
  async onAction(action,path) {
    if (action==='open') {filePane.querySelector('[data-file-path="'+CSS.escape(path)+'"]')?.click();return;}
    if (action==='new-song' || action==='import-sample') return el(action).click();
    if (action==='copy') return navigator.clipboard.writeText(path);
    const leaf=basename(path),isDir=folders.has(path) || fixedFolders.has(path) || path==='/';
    const parent=isDir?path:parentPath(path);
    if (action==='folder' || action==='code') {
      const dest=askFileName(action==='code'?'New JavaScript file':'New folder',parent,action==='code'?'untitled.js':'untitled',action==='code'?'.js':'');
      if (dest) editScriptTree(action,path,dest);
      return;
    }
    if (action==='new') {
      const dest=askFileName('New instrument','/presets','untitled.json','.json');
      if (dest) files.editAsset('new',path,basename(dest));
      return;
    }
    const script=drafts.has(scriptId(path)) && scriptPath(scriptId(path))===path;
    const song=!isDir && !script && parent==='/songs';
    if (action==='download') {
      const voiceId=Number(leaf.split('.')[0]);
      const data=/^\/voices\/\d+\.voice\.(json|dat)$/.test(path) ? packVoice(programAt(...voiceAddress(voiceId)),voiceId)[leaf.endsWith('.dat')?'bytes':'doc'] : song?files.songText(leaf):script?drafts.get(scriptId(path)):files.fileContents(path);
      const binary=data instanceof ArrayBuffer || ArrayBuffer.isView(data);
      const blob=new Blob([binary || typeof data==='string'?data:JSON.stringify(data,null,2)],{type:leaf.endsWith('.dat')?'application/octet-stream':binary?'audio/wav':script?'text/javascript':'application/json'});
      const link=document.createElement('a');link.download=leaf;link.href=URL.createObjectURL(blob);link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),30000);return;
    }
    const extension=isDir?'':script?'.js':path.startsWith('/files/')?'.wav':'.json';
    let dest;
    if (action==='delete') {if (!confirm('Delete '+path+'?')) return;}
    else {
      const stem=extension?leaf.slice(0,-extension.length):leaf;
      dest=askFileName(action==='rename'?'Rename':'Duplicate',parentPath(path),action==='rename'?leaf:stem+'-copy'+extension,extension);
      if (!dest) return;
    }
    if (script || isDir) {editScriptTree(action,path,dest);return;}
    if (song) {sequencer.editFile(action,leaf,dest && basename(dest));return;}
    files.editAsset(action,path,dest && basename(dest),key=>[...assignments,...Object.values(programs)].some(item=>item?.path===key));
  },
  onError:error=>{el('file-status').textContent=error.message;}
});
setupCassette().catch(error=>{el('file-status').textContent=error.message;});
async function setupCassette() {
  drafts.set(selectedExample,el('code').value);
  const factoryScripts=new Map(drafts);
  const snapshot=()=>{
    drafts.set(selectedExample,el('code').value);
    return {layout:projectLayout(),scripts:Object.fromEntries([...drafts].map(([id,text])=>[id,files.savedScript(id,text)])),example:selectedExample,selected:files.selected(),reed:files.reedSettings(),
      trackControls:controls.map(({volume,pan,bend,bendRange,keyShift,tune,echoLevel,echoFrames})=>({volume,pan,bend,bendRange,keyShift,tune,echoLevel,echoFrames})),
      pcmMaster:el('pcm-master').valueAsNumber,reverbDepth:el('reverb-depth').valueAsNumber,
      keyVelocity:el('key-velocity').valueAsNumber,keyPriority:el('key-priority').valueAsNumber,
      pitchLfo:controls.map(({speed,depth,target,delay})=>({speed,depth,target,delay})),
      fretboard:{...board,piano,octave},mixVolume:el('mix-volume').valueAsNumber,apuVolume:el('apu-volume').valueAsNumber,masterVolume:el('master-volume').valueAsNumber,
      rate:rateSetting.value,voices:voiceSetting.value,keyboard:el('key-base').value,programs,assignments,selectedTrack,followedTrack};
  };
  function apply(project) {
    resetReference();scope.disconnect();clearTimeout(scopeTimer);
    stop();
    activeSong?.stop();
    for (const token of [...held.keys()]) lift(token);
    if (audioNode) audioNode.disconnect();
    if (audio) void audio.close();
    audio=null; mixGain=null; apuGain=null; masterGain=null; audioNode=null; ready=null; consoleChip=null;
    selectedTrack=project.selectedTrack ?? -1;followedTrack=project.followedTrack ?? 0;
    performanceMods.fill(0);pitchTrack=undefined;
    restorePrograms(files.storedVoices() ?? project.programs ?? factoryPrograms());
    renderVoiceFiles();
    showVoiceDefinitions();
    assignments.fill(null);
    groupKeys.fill(60);
    inspectedSample=null;
    psgSettings.forEach(bank=>bank.length=0);
    if (project.assignments) project.assignments.forEach((item,i)=>assignments[i]=item?.bank===undefined ? item : {...programAt(item.bank,item.program),bank:item.bank,program:item.program});
    else assignments[0]={path:project.selected};
    assignments.forEach((item,track)=>{
      const index=psgIndex(item);
      if (index>=0) psgSettings[track][index]=item;
    });
    setPcmMaster(project.pcmMaster ?? 15);
    setReverb(project.reverbDepth ?? 64);
    controls.forEach((c,i)=>Object.assign(c,trackDefaults,lfoDefaults,project.trackControls?.[i]));
    el('key-velocity').value=project.keyVelocity ?? 100;el('key-velocity').oninput();
    el('key-priority').value=project.keyPriority ?? 8;el('key-priority').oninput();
    project.pitchLfo?.forEach(({speed,depth,target="pitch",delay=0},i)=>Object.assign(controls[i],{speed,depth,target,delay}));
    inspectTrack();
    chooseSlot(null);
    synthVoices=[];watchSlot();showSlotDetail(null);
    for (const div of indicators) displaySlot(div,null);
    restoreScripts(project);
    lastSong=null;displayTransport();sequencer.refresh();
    codeEditor.setSource(drafts.get(selectedExample));
    lastRunCode=null; updateRunLabel();
    rateSetting.value=project.rate; showFifoTiming(); voiceSetting.value=project.voices;voiceSetting.onchange();
    const stored=project.fretboard;
    Object.assign(board,createFretboardState(),stored && {instrument:stored.instrument,horizontalFretPosition:stored.horizontalFretPosition,stringWindowIndex:stored.stringWindowIndex});
    piano=stored?.piano ?? true;octave=stored?.octave ?? 0;
    refreshKeyboard();
    el('master-volume').value=project.masterVolume ?? 100;el('master-volume').oninput();
    el('mix-volume').value=project.mixVolume ?? 100;el('mix-volume').oninput();
    el('apu-volume').value=project.apuVolume ?? project.mixVolume ?? el('apu-volume').defaultValue;el('apu-volume').oninput();
    el('key-base').value=project.keyboard;el('key-base').onchange();
    el('allocation-result').textContent='';
    squareStates.fill(null);apuRows.forEach((_,i)=>showApuVoice(i));drawFifos();showSquareEnvelope(trackIndex());el('square-state').textContent='Idle';
  }
  function restoreScripts(project) {
    const layout=files.layout() ?? project.layout;
    folders.clear();
    for (const dir of layout?.folders ?? []) folders.add(dir);
    drafts.clear();
    for (const id of layout?.ids ?? Object.keys(project.scripts)) {
      const code=files.workingScript(id,project.scripts[id] ?? factoryScripts.get(id) ?? '');
      files.initScript(id,code);drafts.set(id,code);
    }
    selectedExample=drafts.has(project.example)?project.example:'index';
    renderScriptFiles();
  }
  await setupProject(files,factoryScripts,snapshot,apply);
  sequencer.refresh();
  if (!files.session()) {
    restorePrograms(files.storedVoices() ?? programs);renderVoiceFiles();showProgramChoices();
    restoreScripts({scripts:Object.fromEntries(factoryScripts),example:'index'});
    codeEditor.setSource(drafts.get(selectedExample));
  }
}
