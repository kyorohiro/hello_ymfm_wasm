import {packSample,unpackSample} from './sample-archive.js';
import {packCassette,unpackCassette} from './cassette.js';
import {listSamples,saveSample,readSample,replaceSamples} from './sample-files.js';
import {readMdx,readPdx,pdxName} from './mdx.js';
import {formatOpmVoice,parseOpm} from '../synth-cps1/opm.js';
import {setupSongPlayer} from './song-player.js';
import {setupSynthMenu} from '../synth/synth_menu.js';
import {arrangeVoiceSections} from '../synth-cps1/voice-tabs.js';
import {createYm2151Audio} from '../js/playground_ym2151_audio.js';
import {createYm2151RegisterClient} from '../js/playground_ym2151.js';
import {Ym2151VoiceInspector} from '../js/playground_ym2151_inspector.js';
import {createChannelOverview} from '../synth/synth_channel_overview.js';
import {ym2151Routing,createPlaygroundYm2151VoicePanel} from '../playground/playground_ym2151_voice_panel.js';
import {createParamControl} from '../synth/synth_controls.js';
import {noteToHz,opmPitchFromHz} from '../js/soundchip_pitch.js';
import {createFretboardLayout,createFretboardState,buildKeyboard,renderFretboardControls,
  setInstrument,setFretPosition,setStringWindowIndex,shiftFretPosition,shiftStringWindowIndex} from '../synth/synth_keyboard.js';
import {createSynthOutputVisualizer} from '../synth/synth_output_visualizer.js';
import {createOki6258Audio} from '../js/playground_okim6258_audio.js';
import {createOki6258Client} from '../js/playground_okim6258.js';
import {encodeOki6258,summarizeOki6258} from '../js/okim6258synth.js';
import {CHIP_CLOCKS} from '../js/playground_chip_clock.js';
import {setupSynthMonacoEditor} from '../synth/synth_monaco_editor.js';

const $ = id => document.getElementById(id);
const clock = CHIP_CLOCKS.x68000;
const status = message => { $('status').textContent = message; };
const fail = error => status(error.message ?? String(error));
const scope = createSynthOutputVisualizer({trace:'#a5df69',waveformMinRange:.04});
let audio, starting, dirty = true, mode = 'waveform', worker, runId = 0;
let songFm, songMasks, songPaused=false, songHasPcm=false;
const keyMasks = Array(8).fill(15);
const inspector = new Ym2151VoiceInspector({clock,dispatch({method,args}) {
  if (method === 'writeRegister') opm.writeRegister(...args);
  if (method === 'forceKeyOff') opm.keyOff(args[0]);
  if (method === 'auditionKeyOn') opm.keyOn(args[0]);
}});
const opm = createYm2151RegisterClient((method,args) => {
  if (method !== 'writeRegister') throw Error('Unsupported OPM command');
  inspector.observeWrite(...args);
  audio?.fm.port.postMessage({method,args});
  dirty = true;
},{clock});
const keyOn = opm.keyOn;
opm.keyOn = (ch,mask=keyMasks[ch]) => keyOn(ch,mask);
let autoChannel=true, nextChannel=0;
let voicePage='Voice';
const autoHeld=new Map();
function editVoice(method,args) {
  if (songFm) {
    if (!songPaused) return;
    const result=songFm.invoke(method,args);
    dirty=true;
    return result;
  }
  const result = inspector.invoke(method,args);
  if (autoChannel && ['setVoice','setOperator'].includes(method)) {
    for (const ch of new Set(autoHeld.values())) if (ch !== args[0]) inspector.invoke(method,[ch,...args.slice(1)]);
  }
  return result;
}
const panel = createPlaygroundYm2151VoicePanel({root:$('fm'),arrangeSections:sections=>arrangeVoiceSections(sections,{
  read:()=>(songMasks ?? keyMasks)[panel.getSelectedChannel()],
  toggle(bit) {
    const ch=panel.getSelectedChannel();
    if (!songFm || songPaused) (songMasks ?? keyMasks)[ch]^=bit;
  },
},(ch,op,patch)=>editVoice('setOperator',[ch,op,patch]),page=>{
  voicePage=page;
  syncKeyChannels();
}),onChannelChange:()=>{autoChannel=false;syncKeyChannels();},createOperatorControl:createParamControl,invoke(method,args) {
  if (method === 'auditionOn') startAudio().catch(fail);
  return editVoice(method,args);
},onError:fail});
panel.setConnected(true);
for (let ch=0;ch<8;ch++) {
  opm.setPan(ch,true,true);
  opm.setAlgo(ch,4,2);
  for (let op=0;op<4;op++) opm.setOperator(ch,op,{
    mul:[2,1,3,1][op],tl:[38,26,46,31][op],ar:31,d1r:8,d1l:5,d2r:2,rr:9,
  });
}

function createKickSample() {
  const sampleRate=15625;
  const kick=Float32Array.from({length:3125},(_,i)=>{
    const t=i/sampleRate;
    return .6*Math.sin(2*Math.PI*(65*t+3*(1-Math.exp(-45*t))))*Math.exp(-22*t);
  });
  return {channels:[kick],sampleRate};
}

async function startAudio() {
  if (audio) { await audio.context.resume(); return audio; }
  if (starting) return starting;
  const context = new AudioContext();
  starting = (async () => {
    try {
      await context.resume();
      const master = context.createGain();
      master.connect(context.destination);
      const gains = ['fm-level','pcm-level'].map(() => {
        const gain = context.createGain(); gain.connect(master); return gain;
      });
      const fm = await createYm2151Audio(context,gains[0]);
      const endpoint = await createOki6258Audio(context,gains[1]);
      const adpcm = createOki6258Client(endpoint.port);
      await adpcm.loadSample(createKickSample());

      fm.port.postMessage({method:'clock',args:[clock]});
      const state = inspector.read();
      const writes = [];
      state.registers.forEach((v,r) => { if (r >= 15 && r !== 0x19) writes.push([r,v]); });
      writes.push([0x19,state.lfo.amDepth],[0x19,128|state.lfo.pmDepth]);
      for (const {channel,keyMask} of state.channels) if (keyMask) writes.push([8,channel|(keyMask<<3)]);
      fm.port.postMessage(writes.map(args => ({method:'writeRegister',args})));
      master.gain.value = Number($('master').value)/100;
      gains.forEach((g,i) => { g.gain.value = Number($(i?'pcm-level':'fm-level').value)/100; });
      scope.connect(context,[master]);
      audio = {context, master, gains, fm, adpcm, endpoint};
      await applyPlaybackRate(adpcm);
      $('power').disabled = true; $('power').textContent = 'Audio on'; status('Audio ready');
      return audio;
    } catch (error) { audio = null; await context.close(); throw error; }
    finally { starting = null; }
  })();
  return starting;
}
$('power').onclick = () => startAudio().catch(fail);
$('master').oninput = () => {
  $('volume').value = $('master').value+'%';
  if (audio) audio.master.gain.setTargetAtTime(Number($('master').value)/100,audio.context.currentTime,.01);
};
const visualModes=document.querySelectorAll('[data-visual-mode]');
for (const button of visualModes) button.onclick=()=>{
  mode=button.dataset.visualMode;
  for (const item of visualModes) item.setAttribute('aria-pressed',String(item===button));
  $('scope').setAttribute('aria-label','Output '+mode);
};
const canvas = $('scope'), ctx = canvas.getContext('2d');
new ResizeObserver(([entry]) => {
  canvas.width = Math.max(1,Math.round(entry.contentRect.width));
  canvas.height = Math.max(1,Math.round(entry.contentRect.height));
}).observe(canvas);
const overview=$('fmOverview'), showAllFm=$('showAllFm');
const renderOverview=createChannelOverview(overview,Array.from({length:8},(_,i)=>ym2151Routing(i)),ch=>panel.selectChannel(ch));
showAllFm.checked=localStorage.getItem('x-fm2151.showAllFm')==='true';
$('settingShowAllFm').checked=showAllFm.checked;
$('opmGlobals').checked=localStorage.getItem('x-fm2151.opmGlobals')==='true';
$('opmGlobals').onchange=()=>localStorage.setItem('x-fm2151.opmGlobals',String($('opmGlobals').checked));
$('settingShowAllFm').onchange=()=>{
  showAllFm.checked=$('settingShowAllFm').checked;
  showAllFm.onchange();
};
overview.hidden=!showAllFm.checked;
showAllFm.onchange=()=>{
  $('settingShowAllFm').checked=showAllFm.checked;
  overview.hidden=!showAllFm.checked;
  dirty=true;
  localStorage.setItem('x-fm2151.showAllFm',String(showAllFm.checked));
};
function draw() {
  if (dirty && !$('fm').hidden) {
    const state=(songFm ?? inspector).read();
    panel.update(state);
    if (!overview.hidden) renderOverview('ym2151',state);
    syncKeyChannels();
    dirty=false;
  }
  scope.draw(canvas,ctx,mode);
  requestAnimationFrame(draw);
}
draw();
function setFilesOpen(open) {
  $('files').hidden=!open;
  $('filesToggle').setAttribute('aria-expanded',String(open));
}
$('filesToggle').onclick=()=>setFilesOpen($('files').hidden);
const main = document.querySelector('main');
const tabs = [...document.querySelectorAll('[data-tab]')];
const synthView = {source:'fm',performance:'keyboardPanel'};
let codeView = 'code', lastCodeChip='fm';
let editor;
let pcmKeyboard=false;
function renderWorkspace() {
  const synth = main.dataset.mode === 'synth';
  $('performanceTabs').hidden = !synth;
  $('sourceTabs').setAttribute('aria-label',synth ? 'Sound chips' : 'Code workspace');
  $('synthMode').setAttribute('aria-pressed',String(synth));
  $('codeMode').setAttribute('aria-pressed',String(!synth));
  for (const tab of tabs) {
    const id = tab.dataset.tab;
    const visible = synth ? id === synthView.source || id === synthView.performance : id === codeView;
    $(id).hidden = !visible;
    tab.setAttribute('role','tab');
    tab.setAttribute('aria-selected',String(visible));
    tab.tabIndex=visible?0:-1;
    $(id).setAttribute('role','tabpanel');
    tab.setAttribute('aria-controls',id);
  }
  pcmKeyboard=!$('pcm').hidden || (!synth && lastCodeChip==='pcm');
  $('keyboardPanel').classList.toggle('pcm-keys',pcmKeyboard);
  $('pcmKeysHint').hidden=!pcmKeyboard;
  $('keyChannels').hidden=$('fretboardControls').hidden=pcmKeyboard;
  panel.setVisible(!$('fm').hidden);
  if (editor && !$('code').hidden) editor.load().then(()=>editor.layout());
  syncKeyChannels();
}
function changeMode(mode) {
  if (mode === 'synth') synthView.performance = 'keyboardPanel';
  if (main.dataset.mode === mode) {renderWorkspace();return;}
  main.dataset.mode = mode;
  const codeTab = tabs.find(tab=>tab.dataset.tab==='code');
  const keyboardTab = tabs.find(tab=>tab.dataset.tab==='keyboardPanel');
  if (mode === 'code') {
    setFilesOpen(true);
    $('sourceTabs').prepend(codeTab);
    $('sourceTabs').append(keyboardTab);
    if(['fm','pcm'].includes(synthView.source))lastCodeChip=synthView.source;
    codeView = 'code';
  } else {
    $('performanceTabs').append(keyboardTab,codeTab);
  }
  renderWorkspace();
}
$('synthMode').onclick = () => changeMode('synth');
$('codeMode').onclick = () => changeMode('code');
for (const tab of tabs) tab.onclick = () => {
  const id = tab.dataset.tab;
  if(id==='pcm' || id==='fm')lastCodeChip=id;
  if (main.dataset.mode === 'code') {
    codeView=id;
  }
  else if (tab.parentElement === $('performanceTabs')) synthView.performance = id;
  else synthView.source = id;
  renderWorkspace();
};
for (const bar of [$('sourceTabs'),$('performanceTabs')]) {
  bar.setAttribute('role','tablist');
  bar.onkeydown=e=>{
    const items=[...bar.children], index=items.indexOf(e.target);
    if (index<0 || !['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) return;
    e.preventDefault();
    const target=e.key==='Home'?0:e.key==='End'?items.length-1:(index+(e.key==='ArrowRight'?1:-1)+items.length)%items.length;
    items[target].focus();items[target].click();
  };
}
renderWorkspace();

function keyboardChannel() {
  if (autoChannel && voicePage==='Noise' && !$('fm').hidden) return 7;
  return autoChannel?-1:panel.getSelectedChannel();
}
function syncKeyChannels() {
  const target=autoChannel?-1:panel.getSelectedChannel();
  if (!$('fmOverview').hidden) {
    for (const button of $('fmOverview').querySelectorAll('[data-overview-channel]')) {
      button.setAttribute('aria-pressed',String(Number(button.dataset.overviewChannel)===target));
    }
  }
  const showNoise=target===-1 || target===7;
  const noiseTab=$('fm').querySelector('[data-voice-page="Noise"]');
  noiseTab.hidden=!showNoise;
  if (!showNoise && voicePage==='Noise') {
    $('fm').querySelector('[data-voice-page="Voice"]').click();
    return;
  }
  for (const button of document.querySelectorAll('[data-key-channel],[data-chip-channel]')) {
    const ch=Number(button.dataset.keyChannel ?? button.dataset.chipChannel);
    button.setAttribute('aria-pressed',String(ch===target));
    if (button.hasAttribute('data-key-channel') && ch>=0) button.dataset.sounding=String(Boolean((songFm ?? inspector).keyMasks[ch]));
  }
}
function channelButton(ch) {
  const button=document.createElement('button');
  button.dataset.keyChannel=String(ch);button.textContent=ch<0?'AUTO':'CH'+(ch+1);
  button.onclick=()=>{
    if (ch<0) {autoChannel=true;nextChannel=panel.getSelectedChannel();syncKeyChannels();}
    else panel.selectChannel(ch);
  };
  return button;
}
$('fm').querySelector('.chip-channel-list').prepend(channelButton(-1));
for (let ch=-1;ch<8;ch++) $('keyChannels').append(channelButton(ch));
syncKeyChannels();
const fretboard = createFretboardState();
let layout = createFretboardLayout({state:fretboard});
let keyboardOctave=0;
function refreshFretboard(){
  layout=createFretboardLayout({state:fretboard,octave:keyboardOctave});
  // Update the mounted keys so a held pointer can still release its original note.
  const keys=$('keys');
  for(const row of keys.querySelectorAll('.key-row'))row.dataset.string=layout.rowDefs[Number(row.dataset.row)].stringNumber;
  for(const entry of layout.entries){
    const button=keys.querySelector('[data-key="'+entry.key+'"]');
    button.dataset.string=entry.stringNumber;
    button.dataset.fret=entry.fret;
    button.querySelector('span').textContent=entry.noteName;
  }
  renderFretboardControls({
    instrumentRoot:$('instrumentControls'),positionRoot:$('positionControls'),stringWindowRoot:$('stringWindowControls'),
    fretDisplayRoot:$('fretDisplay'),stringDisplayRoot:$('stringDisplay'),state:fretboard,
    onInstrumentChange:value=>{setInstrument(fretboard,value);refreshFretboard();},
    onPositionPresetSelect:value=>{setFretPosition(fretboard,value);refreshFretboard();},
    onStringWindowChange:value=>{setStringWindowIndex(fretboard,value);refreshFretboard();},
  });
  for(const button of $('fretboardControls').querySelectorAll('.toolbar-button')){
    button.setAttribute('aria-pressed',String(button.classList.contains('is-selected')));
  }
}
const octaveControl = createParamControl({label:'Octave',min:-2,max:2,step:1,value:0,showLabel:false,
  formatValue:value => value > 0 ? '+'+value : String(value),
  onChange:value=>{keyboardOctave=value;refreshFretboard();},
});
$('keyOctave').append(octaveControl.element);
const held = new Map();
function press(id,entry) {
  if (held.has(id)) return;
  if (pcmKeyboard) { trigger(); return; }
  if (songFm) {
    if (!songPaused) return;
    const ch=panel.getSelectedChannel();
    held.set(id,ch);
    editVoice('auditionOn',[ch,entry.midi,id]);
    return;
  }
  let ch=keyboardChannel();
  if (ch<0) {
    ch=panel.getSelectedChannel();
    const channels=inspector.read().channels;
    const free=Array.from({length:8},(_,i)=>(nextChannel+i)%8).find(i=>!channels[i].active);
    const oldest=autoHeld.entries().next().value;
    if (free===undefined && !oldest) return;
    const target=free ?? oldest[1];
    for (const [owner,used] of autoHeld) if (used===target) autoHeld.delete(owner);
    if (target!==ch) {
      const {algorithm,feedback,pan,ams,pms,operators}=channels[ch];
      inspector.invoke('setVoice',[target,{algorithm,feedback,pan,ams,pms,operators}]);
      keyMasks[target]=keyMasks[ch];
    }
    ch=target;nextChannel=(ch+1)%8;autoHeld.set(id,ch);
  }
  held.set(id,ch); inspector.invoke('auditionOn',[ch,entry.midi,id]); startAudio().catch(fail);
}
function release(id) {
  if(held.has(id)){
    editVoice('auditionOff',[held.get(id),id]);
  }
  held.delete(id);autoHeld.delete(id);
}
buildKeyboard({root:$('keys'),rowDefs:layout.rowDefs,layoutEntries:layout.entries,showPitch:false,
  onPointerDown:(e,key) => press('pointer'+e.pointerId,layout.entries.find(entry => entry.key === key.key)),
  onPointerUp:e => release('pointer'+e.pointerId),onPointerCancel:e => release('pointer'+e.pointerId)});
refreshFretboard();
window.addEventListener('keydown',e => {
  if (e.defaultPrevented || e.isComposing || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target.closest('dialog,.monaco-editor,textarea,input:not([type=range]),select,[contenteditable=true]')) return;
  if(!pcmKeyboard && !e.target.closest('input,[role="tablist"],dialog') && ['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){
    e.preventDefault();
    if(e.key==='ArrowLeft'||e.key==='ArrowRight')shiftFretPosition(fretboard,e.key==='ArrowRight'?1:-1);
    else shiftStringWindowIndex(fretboard,e.key==='ArrowUp'?1:-1);
    refreshFretboard();return;
  }
  const entry = layout.entries.find(v => v.key === e.key.toLowerCase());
  if (entry) {e.preventDefault();press(e.code,entry);}
});
window.addEventListener('keyup',e => release(e.code));
window.addEventListener('blur',() => {for (const id of held.keys()) release(id);});

// Standard X68000 rates. 7.8125 kHz can also be obtained with 4 MHz / 512.
const playbackRates = [[4000000,1024],[4000000,768],[8000000,1024],[8000000,768],[8000000,512]];
const rateSelect = $('playbackRate');
for (const [index,[hz,divider]] of playbackRates.entries()) {
  const khz = (hz / divider / 1000).toFixed(3);
  rateSelect.add(new Option(khz+' kHz · '+hz/1000000+' MHz ÷ '+divider,String(index)));
}
rateSelect.selectedIndex = playbackRates.length - 1;
function applyPlaybackRate(adpcm) {
  const [hz,divider] = playbackRates[rateSelect.selectedIndex] ?? customRate;
  // Post both controls in order, even when the previous clock acknowledgement is pending.
  const applied = adpcm.setClock(hz);
  adpcm.setDivider(divider);
  return applied;
}
rateSelect.onchange = () => { if (audio) applyPlaybackRate(audio.adpcm).catch(fail); };
let customRate, pausedSample, loadedWave, loadVersion=0;
function selectRate(clock,divider) {
  if (rateSelect.options.length>playbackRates.length) rateSelect.remove(playbackRates.length);
  const index=playbackRates.findIndex(([hz,div])=>hz===clock && div===divider);
  if (index>=0) rateSelect.selectedIndex=index;
  else {
    customRate=[clock,divider];
    rateSelect.add(new Option((clock/divider).toFixed(1)+' Hz · '+clock+' Hz ÷ '+divider));
    rateSelect.selectedIndex=playbackRates.length;
  }
}
function showWave(wave) {
  const canvas=$('pcmSongWave');
  canvas.hidden=!wave?.length;
  if (canvas.hidden) return;
  const ctx=canvas.getContext('2d');
  ctx.clearRect(0,0,canvas.width,canvas.height);
  ctx.strokeStyle='#a6edae'; ctx.beginPath();
  wave.forEach((v,i)=>{
    const x=i*canvas.width/Math.max(1,wave.length-1), y=(1-v)*canvas.height/2;
    if (i===0) ctx.moveTo(x,y); else ctx.lineTo(x,y);
  });
  ctx.stroke();
}
function sampleName(id) { return 'sample-'+id+'.adpcm'; }
async function loadCapture(id,codeActive) {
  const version=++loadVersion;
  const sample=await readSample(id);
  if (!sample) throw Error('Sample not found: /samples/'+sampleName(id));
  const synth=await startAudio();
  const current=()=>version===loadVersion && (codeActive ? codeActive() : !songHasPcm);
  if (!current()) throw Error('Sample load superseded');
  // Prepare a fresh decoder so the VGM's 10/12-bit output setting follows the sample.
  const endpoint=await createOki6258Audio(synth.context,synth.gains[1],{clock:sample.clock,flags:sample.flags});
  let adopted=false;
  try {
    const adpcm=createOki6258Client(endpoint.port,{clock:sample.clock});
    adpcm.setDivider(sample.divisor);
    adpcm.setPan(!(sample.pan&2),!(sample.pan&1));
    await adpcm.loadMemory(sample.bytes);
    if (!current()) throw Error('Sample load superseded');
    synth.endpoint.dispose();
    Object.assign(synth,{adpcm,endpoint});
    adopted=true;
    $('sampleChoice').value=String(id);
    selectRate(sample.clock,sample.divisor);
    loadedWave=summarizeOki6258(sample.bytes,{bins:256}).waveform;
    if (!songHasPcm) showWave(loadedWave);
    $('material').textContent=sampleName(id)+' · '+sample.bytes.length+' bytes · '+sample.range+' · '+['L + R','L','R','Muted'][sample.pan];
    if (!codeActive) {
      document.querySelector('[data-tab=pcm]').click();
      selectFile('/samples/'+sampleName(id));
      status('Loaded /samples/'+sampleName(id));
    }
  } finally { if (!adopted) endpoint.dispose(); }
}
async function refreshSamples(selected) {
  const ids=await listSamples();
  $('sampleFiles').replaceChildren(...ids.map(id=>{
    const button=document.createElement('button');
    button.className='file-entry';
    button.dataset.path='/samples/'+sampleName(id);
    button.textContent=sampleName(id);
    button.onclick=()=>loadCapture(id).catch(fail);
    return button;
  }));
  const choice=$('sampleChoice'), previous=selected ?? choice.value;
  choice.replaceChildren(...ids.map(id=>new Option(sampleName(id),String(id))));
  if (ids.includes(Number(previous))) choice.value=String(previous);
  $('exportCapture').disabled=!ids.length;
  $('sampleFolder').hidden=!ids.length;
  selectFile(currentFile);
  syncAssetLoop();
}
refreshSamples().catch(fail);
$('saveSample').onclick=async () => {
  const sample=pausedSample;
  if (!sample) return;
  try {
    const id=await saveSample(sample);
    await refreshSamples(id);
    setFilesOpen(true);
    $('sampleFolder').open=true;
    status('Saved /samples/'+sampleName(id));
  } catch(error) { fail(error); }
};
let triggerVersion = 0;
async function trigger() {
  if (songHasPcm) {
    if (songPaused) sendPreview({sample:'play'});
    return;
  }
  const version = ++triggerVersion;
  try { const {adpcm} = await startAudio(); if (version === triggerVersion) adpcm.play(); } catch (error) { fail(error); }
};
$('hitPad').onclick = $('trigger').onclick = trigger;
$('stopSample').onclick = () => { triggerVersion++; if(songHasPcm) sendPreview({sample:'stop'}); else audio?.adpcm.stop(); };
$('file').onchange = async e => {
  const file = e.target.files[0];
  if (!file) return;
  const version=++loadVersion;
  $('file').disabled = $('hitPad').disabled = $('trigger').disabled = true;
  try {
    const {context,adpcm} = await startAudio();
    const sample = await context.decodeAudioData(await file.arrayBuffer());
    if (version!==loadVersion) return;
    adpcm.stop();
    // Encode at a fixed reference rate so the selector transposes imported and built-in sounds alike.
    const channels = Array.from({length:sample.numberOfChannels}, (_,i) => sample.getChannelData(i));
    const encoded = encodeOki6258({channels,sampleRate:sample.sampleRate},15625);
    await adpcm.loadMemory(encoded.bytes);
    if (version!==loadVersion) return;
    adpcm.setPan(true,true);
    loadedWave=summarizeOki6258(encoded.bytes,{bins:256}).waveform;
    if (!songHasPcm) showWave(loadedWave);
    $('material').textContent = file.name;
  } catch (error) { fail(error); }
  finally {
    $('file').disabled=false;
    $('hitPad').disabled=$('trigger').disabled=songHasPcm && !pausedSample;
  }
};
for (const [index,id] of ['fm-level','pcm-level'].entries()) $(id).oninput = e => {
  e.target.nextElementSibling.value = e.target.value + '%';
  if (audio) audio.gains[index].gain.setTargetAtTime(Number(e.target.value)/100,audio.context.currentTime,.01);
};

const storageKey = 'x-fm2151.index.js';
const starterCode = `setBpm(120);
liveLoop('x68', async () => {
  for (const note of ['C3','E3','G3','D3']) {
    opm.noteOn(0,note);
    adpcm.play();
    await beat(0.4);
    opm.keyOff(0);
    await beat(0.1);
  }
});`;
$('editor').value = localStorage.getItem(storageKey) ?? starterCode;
function saveCode() { localStorage.setItem(storageKey,$('editor').value); }
editor = setupSynthMonacoEditor({
  textarea:$('editor'), editorHost:$('codeEditorHost'), editorNote:$('editorNote'), chip:'x68000',
  transformDeclarations:source=>source+
    '\ninterface PlaygroundYm2151 {loadVoice(channel:number,path:string):Promise<void>}'+
    '\ninterface PlaygroundOki6258 {loadSample(path:string):Promise<void>}',
  getPath:()=>'/index.js', listFiles:()=>[{path:'/index.js',type:'text',data:$('editor').value}],
  openFile:()=>changeMode('code'), onEdit:saveCode, visible:()=>!$('code').hidden,
  run:apply=>$(apply?'applyCode':'run').click(),
});
$('filesToggle').disabled = false;
let currentFile='/index.js';
function selectFile(path) {
  currentFile=path;
  for (const item of $('fileTree').querySelectorAll('.file-entry')) {
    if(item.dataset.path===path)item.setAttribute('aria-current','true');
    else item.removeAttribute('aria-current');
  }
}
$('openScript').onclick = () => {
  codeView='code';
  changeMode('code');
  selectFile('/index.js');
};
const presetKey = 'x-fm2151.opm-presets';
function readPresets() {
  return JSON.parse(localStorage.getItem(presetKey) ?? '{}');
}
function showPresets(presets,selected) {
  const list = $('opmFiles');
  list.replaceChildren();
  for (const [name,text] of Object.entries(presets)) {
    const button = document.createElement('button');
    button.className='file-entry';
    button.dataset.path='/presets/'+name;
    button.textContent = name;
    button.title = 'Load on the selected FM channel';
    button.onclick = () => {
      try {
        const [voice] = parseOpm(text);
        const ch = panel.getSelectedChannel();
        panel.selectChannel(ch);
        editVoice('setVoice',[ch,voice.patch]);
        (songMasks ?? keyMasks)[ch] = voice.mask;
        if ($('opmGlobals').checked) {
          editVoice('setLFO',[voice.lfo]);
          editVoice('setNoise',[voice.noise]);
        }
        $('voiceChoice').value=name;
        selectFile(button.dataset.path);
        document.querySelector('[data-tab=fm]').click();
        dirty = true;
        status('Loaded /presets/'+name+' on CH'+(ch+1));
      } catch (error) { fail(error); }
    };
    list.append(button);
  }
  const choice=$('voiceChoice'), previous=selected ?? choice.value;
  choice.replaceChildren(...Object.keys(presets).map(name=>new Option(name,name)));
  if (Object.hasOwn(presets,previous)) choice.value=previous;
  $('exportVoice').disabled=!list.childElementCount;
  $('presetFolder').hidden = !list.childElementCount;
  selectFile(currentFile);
  syncAssetLoop();
}
try { showPresets(readPresets()); } catch (error) { fail(error); }
$('saveCh').onclick = () => {
  try {
    const ch = panel.getSelectedChannel();
    const state = (songFm ?? inspector).read();
    const voice = {...state.channels[ch],keyMask:(songMasks ?? keyMasks)[ch]};
    const stem='ch'+(ch+1);
    const text=formatOpmVoice(stem,voice,state.lfo,state.noise,'Tetorica X FM2151 Synth');
    const [name]=storeVoiceFiles([{stem,text}]);
    status('Saved /presets/'+name);
  } catch (error) { fail(error); }
};
function stopCode() {
  runId++;
  worker?.terminate();
  worker = null;
  $('applyCode').disabled = true;
  for (let ch=0;ch<8;ch++) opm.keyOff(ch);
  audio?.adpcm.stop();
}
$('stop').onclick = () => {stopCode(); status('Stopped');};
$('run').onclick = async () => {
  stopCode();
  const current = runId;
  try {
    await startAudio();
    if (current !== runId) return;
    worker = new Worker(new URL('./code-worker.js',import.meta.url),{type:'module'});
    let editId=0;
    worker.onmessage = async ({data}) => {
      if (current !== runId) return;
      try {
        if (data.request!==undefined) {
          const sender=worker, epoch=editId;
          const active=()=>current===runId && epoch===editId;
          try {
            const [first,path]=data.args;
            if (data.method==='loadVoice') {
              const match=typeof path==='string' && /^\/?presets\/([^/]+\.opm)$/i.exec(path);
              const presets=readPresets();
              if (!match || !Object.hasOwn(presets,match[1])) throw Error('Voice not found: '+path);
              const [voice]=parseOpm(presets[match[1]]);
              inspector.invoke('setVoice',[first,voice.patch]);
              keyMasks[first]=voice.mask;
            } else if (data.method==='loadSample') {
              const match=typeof first==='string' && /^\/?samples\/sample-([1-9]\d*)\.adpcm$/.exec(first);
              if (!match) throw Error('Sample not found: '+first);
              await loadCapture(Number(match[1]),active);
            } else throw Error('Unknown file operation');
            if (current===runId) sender.postMessage({reply:data.request});
          } catch(error) {
            if (current===runId) sender.postMessage({reply:data.request,error:error.message});
          }
          return;
        }
        if (data.error) throw Error(data.error);
        if (data.status) {status(data.status); $('applyCode').disabled=false; return;}
        if (data.done) {worker.terminate(); worker=null; $('applyCode').disabled=true; status('Finished'); return;}
        (data.chip==='ym2151'?opm:audio.adpcm)[data.method](...data.args);
      } catch (error) {stopCode(); fail(error);}
    };
    worker.onerror = e => {stopCode(); fail(e);};
    $('applyCode').onclick=()=>{
      editId++;
      worker?.postMessage({source:$('editor').value,apply:true});
    };
    worker.postMessage({source:$('editor').value});
  } catch (error) {fail(error);}
};



setupSynthMenu({document,window});
function replaceScript(source) {
  if ($('editor').value !== source && !window.confirm('Replace the current index.js?')) return;
  stopCode();
  editor.setSource(source);
  saveCode();
  changeMode('code');
}
function syncAssetLoop() {
  $('assetLoop').disabled=!$('voiceChoice').value || !$('sampleChoice').value;
}
$('assetLoop').onclick=()=>{
  const voice=JSON.stringify('/presets/'+$('voiceChoice').value);
  const sample=JSON.stringify('/samples/'+sampleName($('sampleChoice').value));
  replaceScript('await opm.loadVoice(0, '+voice+');\nawait adpcm.loadSample('+sample+');\n\n'+starterCode);
};
$('newScript').onclick = () => replaceScript(starterCode);
$('chooseSample').onclick = () => $('file').click();
$('chooseScript').onclick = () => $('scriptFile').click();
$('scriptFile').onchange = async event => {
  const input = event.target;
  const file = input.files[0];
  input.value = '';
  if (!file) return;
  try { replaceScript(await file.text()); } catch (error) { fail(error); }
};
function storeVoiceFiles(files) {
  const presets=readPresets(), names=[];
  for (const {stem,text} of files) {
    let name=stem+'.opm';
    for (let n=2; Object.hasOwn(presets,name); n++) name=stem+'-'+n+'.opm';
    presets[name]=text;
    names.push(name);
  }
  localStorage.setItem(presetKey,JSON.stringify(presets));
  showPresets(presets,names[0]);
  setFilesOpen(true);
  $('presetFolder').open=true;
  return names;
}
function download(name,data,type) {
  const url=URL.createObjectURL(new Blob([data],{type}));
  const link=document.createElement('a');
  link.href=url;
  link.download=name;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
$('exportCassette').onclick=async ()=>{
  try {
    const source=$('editor').value, presets=readPresets();
    const ids=await listSamples();
    const samples=await Promise.all(ids.map(async id=>[id,await readSample(id)]));
    download('x-fm2151-cassette.zip',packCassette(source,presets,samples),'application/zip');
  } catch(error) { fail(error); }
};
async function storeCassette({source,presets,samples}) {
  const previous=[storageKey,presetKey].map(key=>[key,localStorage.getItem(key)]);
  stopCode();
  loadVersion++;
  try {
    localStorage.setItem(storageKey,source);
    localStorage.setItem(presetKey,JSON.stringify(presets));
    await replaceSamples(samples);
  } catch(error) {
    for (const [key,value] of previous) {
      if (value===null) localStorage.removeItem(key);
      else localStorage.setItem(key,value);
    }
    throw error;
  }
}
$('newCassette').onclick=async ()=>{
  if (!window.confirm('Start a new cassette? This replaces index.js and clears all saved FM voices and ADPCM samples.')) return;
  try {
    await storeCassette({source:starterCode,presets:{},samples:[]});
    // Reinitialize the chip registers, sample decoder and reference player together.
    window.location.reload();
  } catch(error) { fail(error); }
};
async function openCassette(cassette) {
  await storeCassette(cassette);
  editor.setSource(cassette.source);
  selectFile('/index.js');
  showPresets(cassette.presets);
  await refreshSamples();
  setFilesOpen(true);
  changeMode('code');
}
$('demoCassette').onclick=async ()=>{
  if (!window.confirm('Open the bass and kick demo? This replaces index.js, saved FM voices and ADPCM samples.')) return;
  try {
    const kick=createKickSample();
    const sample={bytes:encodeOki6258(kick,kick.sampleRate).bytes,clock:8000000,divisor:512,
      pan:0,flags:4,range:'Synthesized kick'};
    const bass=[
      '@:0 Pulse Bass','LFO: 0 0 0 0 0','CH: 192 3 4 0 0 120 0',
      'M1: 31 15 4 9 6 28 0 1 0 0 0','C1: 31 9 3 10 4 15 0 1 0 0 0',
      'M2: 31 20 6 9 8 34 0 2 0 0 0','C2: 31 12 3 10 5 19 0 1 0 0 0',
    ].join('\n')+'\n';
    const source=`await opm.loadVoice(0, "/presets/bass.opm");
await adpcm.loadSample("/samples/sample-1.adpcm");
setBpm(112);

// Edit the eight bass notes or kick steps, then press Apply.
const bass = ["C2", "C2", "G2", "Eb2", "F2", "Ab2", "G2", "Bb1"];
const kick = [true, false, false, true, true, false, false, false];

liveLoop("bass-and-kick", async () => {
  for (let step = 0; step < bass.length; step++) {
    if (kick[step]) adpcm.play();
    opm.noteOn(0, bass[step]);
    await beat(0.35);
    opm.keyOff(0);
    await beat(0.15);
  }
});`;
    await openCassette({source,presets:{'bass.opm':bass},samples:[[1,sample]]});
    status('Bass and kick demo ready');
  } catch(error) { fail(error); }
};
$('importCassette').onclick=()=>$('cassetteFile').click();
$('cassetteFile').onchange=async ({target})=>{
  const [file]=target.files;
  target.value='';
  if (!file) return;
  try {
    const {source,presets,samples}=await unpackCassette(file);
    if (!window.confirm('Replace index.js, saved FM voices and ADPCM samples with this cassette?')) return;
    await openCassette({source,presets,samples});
    status('Imported '+file.name);
  } catch(error) { fail(error); }
};
$('exportScript').onclick=()=>download('index.js',$('editor').value,'text/javascript');
$('exportVoice').onclick=()=>{
  const name=$('voiceChoice').value;
  const text=readPresets()[name];
  if (text) download(name,text,'text/plain');
};
$('exportCapture').onclick=async ()=>{
  try {
    const id=Number($('sampleChoice').value);
    download('sample-'+id+'.zip',packSample(await readSample(id)),'application/zip');
  } catch(error) { fail(error); }
};
$('importVoice').onclick=()=>$('voiceFile').click();
$('voiceFile').onchange=async ({target})=>{
  const [file]=target.files;
  target.value='';
  if (!file) return;
  try {
    const text=await file.text(), voices=parseOpm(text);
    const stem=file.name.replace(/\.opm$/i,'').replace(/[/\\]/g,'_') || 'voice';
    const files=voices.length===1 ? [{stem,text}] : voices.map((voice,i)=>({
      stem:stem+'-'+(i+1),
      text:formatOpmVoice(voice.name,{...voice.patch,keyMask:voice.mask},voice.lfo,voice.noise,'Tetorica X FM2151 Synth')
    }));
    const names=storeVoiceFiles(files);
    status('Imported '+names.length+' YM2151 voice(s) into /presets/');
  } catch(error) { fail(error); }
};
$('importMdx').onclick=()=>$('mdxFile').click();
$('mdxFile').onchange=async ({target})=>{
  const [file]=target.files;
  target.value='';
  if (!file) return;
  try {
    const {bank,voices}=readMdx(new Uint8Array(await file.arrayBuffer()));
    selectSongs([file]);
    if (voices.length) storeVoiceFiles(voices);
    const expected=pdxName(bank);
    $('importPdx').textContent=expected ? 'PDX ADPCM sample ('+expected+')…' : 'PDX ADPCM sample…';
    status(file.name+' · '+voices.length+' FM voices'+(expected ? ' · Select '+expected+' separately for ADPCM.' : ''));
  } catch(error) { fail(error); }
};
let pdxSamples=[];
$('importPdx').onclick=()=>$('pdxFile').click();
$('pdxFile').onchange=async ({target})=>{
  const [file]=target.files;
  target.value='';
  if (!file) return;
  try {
    pdxSamples=readPdx(new Uint8Array(await file.arrayBuffer()));
    $('pdxName').textContent=file.name;
    $('pdxSlot').replaceChildren(...pdxSamples.map(({slot,bytes},i)=>new Option('#'+slot+' · '+bytes.length+' bytes',i)));
    $('pdxPicker').returnValue='';
    $('pdxPicker').showModal();
  } catch(error) { fail(error); }
};
$('pdxPicker').onclose=async ()=>{
  const sample=pdxSamples[Number($('pdxSlot').value)];
  pdxSamples=[];
  if ($('pdxPicker').returnValue!=='import' || !sample) return;
  try {
    const range=$('pdxName').textContent+' #'+sample.slot;
    const id=await saveSample({bytes:sample.bytes.slice(),clock:8000000,divisor:512,pan:0,flags:4,range});
    await refreshSamples(id);
    setFilesOpen(true);
    $('sampleFolder').open=true;
    if (!songHasPcm) await loadCapture(id);
    else status('Imported /samples/'+sampleName(id));
  } catch(error) { fail(error); }
};
$('importCapture').onclick=()=>$('captureFile').click();
$('captureFile').onchange=async ({target})=>{
  const [file]=target.files;
  target.value='';
  if (!file) return;
  try {
    const id=await saveSample(await unpackSample(file));
    await refreshSamples(id);
    setFilesOpen(true);
    $('sampleFolder').open=true;
    status('Imported /samples/'+sampleName(id));
  } catch(error) { fail(error); }
};

const {sendPreview,selectSongs} = setupSongPlayer(startAudio,fail,updateSongMonitor,()=>{
  for (const id of held.keys()) release(id);
  panel.releaseAll();
  $('saveCh').disabled=true;
  $('saveSample').hidden=true;
});
function updateSongMonitor(data) {
  const paused=Boolean(data?.paused);
  if (paused!==songPaused || Boolean(data?.fm)!==Boolean(songFm)) {
    for (const id of held.keys()) release(id);
    panel.releaseAll();
  }
  songPaused=paused;
  if (data?.fm) {
    if (!songFm) songFm=new Ym2151VoiceInspector({clock:data.fm.clock, dispatch({method,args}) {
      let write=args;
      if (method==='forceKeyOff') write=[8,args[0]];
      if (method==='auditionKeyOn') write=[8,args[0]|(songMasks[args[0]]<<3)];
      songFm.observeWrite(...write);
      sendPreview({write});
    }});
    const {registers,keyMasks,amDepth,pmDepth}=data.fm;
    Object.assign(songFm,{registers,keyMasks,amDepth,pmDepth});
    songMasks=data.masks;
  } else {songFm=null; songMasks=null;}
  $('saveCh').disabled = Boolean(songFm && !paused);
  $('opmFiles').inert = $('saveCh').disabled;
  const pcm=data?.pcm;
  songHasPcm=Boolean(pcm);
  $('sampleFiles').inert=songHasPcm;
  pausedSample=paused && pcm?.sample?.length ? {
    bytes:pcm.sample,clock:pcm.clock,divisor:pcm.divisor,pan:pcm.pan,flags:pcm.flags,range:pcm.range
  } : null;
  $('saveSample').hidden=!pausedSample;
  $('songPcm').hidden=!pcm;
  $('sampleControls').hidden=Boolean(pcm);
  $('fmSongState').hidden=!songFm;
  if (songFm) $('fmSongState').textContent=paused?'Song paused · play the selected CH':'Song live';
  // Channel selection stays available while the song owns the parameter values.
  $('fm').querySelector('.voice-pages').inert=Boolean(songFm && !paused);
  if(songFm && autoChannel) {
    const active=data.fm.keyMasks.findIndex(mask=>mask!==0);
    if(active>=0 && !data.fm.keyMasks[panel.getSelectedChannel()]) {panel.selectChannel(active);autoChannel=true;}
  }
  if (pcm) {
    $('pcmSongState').textContent=(paused?'Paused':pcm.playing?'Playing':'Idle')+' · '+
      (pcm.clock/1e6)+' MHz ÷ '+pcm.divisor+' · '+(pcm.clock/pcm.divisor).toFixed(1)+' Hz'+
      (paused?' · '+pcm.bytes+' bytes · '+pcm.range:'');
    const wave=paused && pcm.sample?.length ? summarizeOki6258(pcm.sample,{bins:256}).waveform : pcm.wave;
    showWave(wave);
  } else showWave(loadedWave);
  $('trigger').disabled=$('hitPad').disabled=Boolean(pcm && (!paused || !pcm.bytes)) || $('file').disabled;
  $('stopSample').disabled=Boolean(pcm && !paused);
  dirty=true;
}
