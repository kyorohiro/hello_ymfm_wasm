import {createAy8910Audio} from '../js/playground_ay8910_audio.js';
import {createAy8910Client} from '../js/playground_ay8910.js';
import {isPsgPreset,readPsgPreset} from './psg-preset.js';
import {setupX1Psg} from './x1-psg.js';
import {extractOpmPatches} from '../vgm_analyzer/opm_export.js';
import {maybeDecodeVgmFile} from '../js/vgm_file.js';
import {packSample,unpackSample} from './sample-archive.js';
import {packCassette,unpackCassette} from './cassette.js';
import {listSamples,saveSample,readSample,deleteSample,replaceSamples} from './sample-files.js';
import {readMdx,readPdx,pdxName} from './mdx.js';
import {encodeVoice,readVoices,voiceExtension} from './voice-file.js';
import {formatOpmVoice} from '../synth-cps1/opm.js';
import {setupSongPlayer} from './song-player.js';
import {setupSynthMenu} from '../synth/synth_menu.js';
import {arrangeVoiceSections} from '../synth-cps1/voice-tabs.js';
import {createYm2151Audio} from '../js/playground_ym2151_audio.js';
import {createTimedOpmClient} from '../js/ym2151_timed.js';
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
import {createTimedSampleClient} from '../js/okim6258_timed.js';
import {encodeOki6258,summarizeOki6258} from '../js/okim6258synth.js';
import {CHIP_CLOCKS} from '../js/playground_chip_clock.js';
import {selectPlaygroundDeclarations} from '../playground/playground_declarations.js';
import {setupSynthMonacoEditor} from '../synth/synth_monaco_editor.js';

const $ = id => document.getElementById(id);
const clock = CHIP_CLOCKS.x68000;
const sampleWorklet={processorName:'tetorica-timed-msm6258',workletUrl:new URL('../js/okim6258_timed_worklet.js',import.meta.url)};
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
function rememberVoice(ch) {
  if (loadingVoice || $('autoApply').checked) return;
  const path=editFile(ch);
  if (!initialVoices.has(path) && savedText(path)===undefined) initialVoices.set(path,voiceText(path.slice(9),ch));
}
function editVoice(method,args) {
  const changesPreset=['setVoice','setOperator','setLFO','setNoise'].includes(method);
  if (changesPreset) rememberVoice(panel.getSelectedChannel());
  if (songFm) {
    const result=songFm.invoke(method,args);
    dirty=true;
    if (changesPreset) stageVoiceEdit(panel.getSelectedChannel());
    return result;
  }
  const result = inspector.invoke(method,args);
  if (autoChannel && ['setVoice','setOperator'].includes(method)) {
    for (const ch of new Set(autoHeld.values())) if (ch !== args[0]) inspector.invoke(method,[ch,...args.slice(1)]);
  }
  if (changesPreset) stageVoiceEdit(panel.getSelectedChannel());
  return result;
}
const panel = createPlaygroundYm2151VoicePanel({root:$('fm'),arrangeSections:sections=>arrangeVoiceSections(sections,{
  read:()=>(songMasks ?? keyMasks)[panel.getSelectedChannel()],
  toggle(bit) {
    const ch=panel.getSelectedChannel();
    rememberVoice(ch);
    (songMasks ?? keyMasks)[ch]^=bit;
    stageVoiceEdit(ch);
  },
},(ch,op,patch)=>editVoice('setOperator',[ch,op,patch]),page=>{
  voicePage=page;
  syncKeyChannels();
},{inlineGlobals:true}),onChannelChange:()=>{autoChannel=false;syncKeyChannels();},createOperatorControl:createParamControl,invoke(method,args) {
  if (method === 'auditionOn') startAudio().catch(fail);
  return editVoice(method,args);
},onError:fail});
panel.setConnected(true);
for (let ch=0;ch<8;ch++) {
  opm.setPan(ch,true,true);
  opm.setAlgo(ch,4,2);
  for (let op=0;op<4;op++) opm.setOperator(ch,op,{
    mul:[2,1,3,1][op],tl:[38,26,32,17][op],ar:31,d1r:8,d1l:5,d2r:2,rr:9,
  });
}

$('opm-page-0').prepend($('voicePresetField'));
const initialState=inspector.read();
const initialPreset=encodeVoice('Initial voice.opm',initialState.channels[0],keyMasks[0],initialState.lfo,initialState.noise);
const bassPreset=[
      '@:0 Pulse Bass','LFO: 0 0 0 0 0','CH: 192 3 4 0 0 120 0',
      'M1: 31 15 4 9 6 28 0 1 0 0 0','C1: 31 9 3 10 4 15 0 1 0 0 0',
      'M2: 31 20 6 9 8 34 0 2 0 0 0','C2: 31 12 3 10 5 19 0 1 0 0 0',
    ].join('\n')+'\n';

function createKickSample() {
  const sampleRate=15625;
  const kick=Float32Array.from({length:3125},(_,i)=>{
    const t=i/sampleRate;
    return .6*Math.sin(2*Math.PI*(65*t+3*(1-Math.exp(-45*t))))*Math.exp(-22*t);
  });
  return {channels:[kick],sampleRate};
}

const levelIds=['fm-level','pcm-level','psg-level'];
const x1Clock=2000000;
const x1=setupX1Psg($,()=>audio?.psg);
async function startAudio() {
  if (audio) { await audio.context.resume(); return audio; }
  if (starting) return starting;
  const context = new AudioContext();
  starting = (async () => {
    try {
      await context.resume();
      const master = context.createGain();
      master.connect(context.destination);
      const gains = levelIds.map(() => {
        const gain = context.createGain(); gain.connect(master); return gain;
      });
      const fm = await createYm2151Audio(context,gains[0],{
        workletUrl:new URL('../js/ym2151_timed_worklet.js',import.meta.url),processorName:'tetorica-timed-opm',
      });
      const endpoint = await createOki6258Audio(context,gains[1],{...sampleWorklet,flags:localSample.flags});
      const psgEndpoint=await createAy8910Audio(context,gains[2],{clock:x1Clock,type:16});
      const psg=createAy8910Client(psgEndpoint.port,psgEndpoint);
      psg.initialize();
      psg.allNotesOff();
      const adpcm = createTimedSampleClient(endpoint.port);
      await adpcm.loadMemory(selectedBytes(localSample));
      adpcm.setPan(!(localSample.pan&2),!(localSample.pan&1));

      fm.port.postMessage({method:'clock',args:[clock]});
      const state = inspector.read();
      const writes = [];
      state.registers.forEach((v,r) => { if (r >= 15 && r !== 0x19) writes.push([r,v]); });
      writes.push([0x19,state.lfo.amDepth],[0x19,128|state.lfo.pmDepth]);
      for (const {channel,keyMask} of state.channels) if (keyMask) writes.push([8,channel|(keyMask<<3)]);
      fm.port.postMessage(writes.map(args => ({method:'writeRegister',args})));
      master.gain.value = Number($('master').value)/100;
      gains.forEach((g,i) => { g.gain.value = Number($(levelIds[i]).value)/100; });
      scope.connect(context,[master]);
      const meters=gains.map(gain=>{
        const meter=context.createAnalyser();
        meter.fftSize=2048;
        gain.connect(meter);
        return meter;
      });
      audio = {context, master, gains, fm, timedOpm:createTimedOpmClient(fm.port,{clock}), adpcm, endpoint, psg, meters};
      x1.initialize();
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
const scopeToggle=$('scopeToggle');
scopeToggle.onpointerdown=event=>{if(event.button===0) event.preventDefault();};
scopeToggle.onclick=()=>{
  const collapse=!canvas.hidden;
  canvas.hidden=collapse;
  $('scopeModes').hidden=collapse;
  scopeToggle.setAttribute('aria-expanded',String(!collapse));
};
new ResizeObserver(([entry]) => {
  canvas.width = Math.max(1,Math.round(entry.contentRect.width));
  canvas.height = Math.max(1,Math.round(entry.contentRect.height));
}).observe(canvas);
const overview=$('fmOverview'), showAllFm=$('showAllFm');
const renderOverview=createChannelOverview(overview,Array.from({length:8},(_,i)=>ym2151Routing(i)),ch=>panel.selectChannel(ch));
showAllFm.checked=localStorage.getItem('x-fm2151.showAllFm')==='true';
$('settingShowAllFm').checked=showAllFm.checked;
$('protectFm').checked=localStorage.getItem('x-fm2151.protectFm')!=='false';
$('protectFm').onchange=()=>localStorage.setItem('x-fm2151.protectFm',String($('protectFm').checked));
$('fmFormat').value=localStorage.getItem('x-fm2151.fmFormat')==='.opm'?'.opm':'.fm.json';
$('fmFormat').onchange=()=>localStorage.setItem('x-fm2151.fmFormat',$('fmFormat').value);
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
const chipTabs=['fm','pcm','psg'].map(id=>document.querySelector('[data-tab='+id+']'));
const chipSamples=new Float32Array(2048), litUntil=[0,0,0];
let songActivity=0, nextMeterRead=0;
function draw() {
  const now=performance.now();
  if (audio && now>=nextMeterRead) {
    nextMeterRead=now+32;
    audio.meters.forEach((meter,i)=>{
      meter.getFloatTimeDomainData(chipSamples);
      if ((songActivity & (1<<i)) || chipSamples.some(v=>Math.abs(v)>0.0001)) litUntil[i]=now+110;
      const sounding=audio.context.state==='running' && Number($('master').value)>0 && now<litUntil[i];
      chipTabs[i].toggleAttribute('data-chip-active',sounding);
    });
  }
  if (dirty && !$('fm').hidden) {
    const state=(songFm ?? inspector).read();
    panel.update(state);
    if (!overview.hidden) renderOverview('ym2151',state);
    syncKeyChannels();
    dirty=false;
  }
  if (!canvas.hidden) scope.draw(canvas,ctx,mode);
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
let pcmKeyboard=false, psgKeyboard=false;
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
  x1.renderOverview();
  const wasPcm=pcmKeyboard;
  pcmKeyboard=!$('pcm').hidden || (!synth && lastCodeChip==='pcm');
  if(wasPcm && !pcmKeyboard) for(const [id,note] of held) if(note?.pcm) release(id);
  psgKeyboard=!$('psg').hidden || (!synth && lastCodeChip==='psg');
  $('keyChannels').hidden=pcmKeyboard || psgKeyboard;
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
    if(['fm','pcm','psg'].includes(synthView.source))lastCodeChip=synthView.source;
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
  if(['fm','pcm','psg'].includes(id))lastCodeChip=id;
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
  if (autoChannel && voicePage==='Voice' && !$('fm').hidden && $('fm').querySelector('[data-voice-section="Noise"]').open) return 7;
  return autoChannel?-1:panel.getSelectedChannel();
}
function syncKeyChannels() {
  const target=autoChannel?-1:panel.getSelectedChannel();
  if (!$('fmOverview').hidden) {
    for (const button of $('fmOverview').querySelectorAll('[data-overview-channel]')) {
      button.setAttribute('aria-pressed',String(Number(button.dataset.overviewChannel)===target));
    }
  }
  const noiseSection=$('fm').querySelector('[data-voice-section="Noise"]');
  noiseSection.hidden=target!==-1 && target!==7;
  if (noiseSection.hidden) noiseSection.open=false;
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
  if (psgKeyboard) {
    const token={psg:true};
    held.set(id,token);
    startAudio().then(()=>{if(held.get(id)===token) x1.press(token,entry.midi);}).catch(error=>{release(id);fail(error);});
    return;
  }
  if (pcmKeyboard) {
    if (songHasPcm && (!songPaused || !pausedSample)) return;
    trigger(id);
    return;
  }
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
  const note=held.get(id);
  if (note?.pcm) {
    if (note.version===triggerVersion) stopSample(note.preview);
  } else if (note?.psg) x1.release(note);
  else if(held.has(id)){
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
  if(!e.target.closest('input,[role="tablist"],dialog') && ['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){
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

let customRate, pausedSample, livePcm, loadedWave, decoderChange, loadVersion=0;
function selectRate(clock,divider) {
  const current=playbackRates[rateSelect.selectedIndex] ?? customRate;
  if (current?.[0]===clock && current[1]===divider) return;
  if (rateSelect.options.length>playbackRates.length) rateSelect.remove(playbackRates.length);
  const index=playbackRates.findIndex(([hz,div])=>hz===clock && div===divider);
  if (index>=0) rateSelect.selectedIndex=index;
  else {
    customRate=[clock,divider];
    rateSelect.add(new Option((clock/divider).toFixed(1)+' Hz · '+clock+' Hz ÷ '+divider));
    rateSelect.selectedIndex=playbackRates.length;
  }
}
function editableSample(sample,id=null,label='Captured sample') {
  return {...sample,id,label,start:0,end:sample.bytes.length};
}
let localSample=editableSample({bytes:encodeOki6258(createKickSample(),15625).bytes,
  clock:8000000,divisor:512,pan:0,flags:12,range:'Built-in kick'},null,'Built-in kick');
function selectedBytes(s) {return s.bytes.subarray(s.start,s.end);}
// Keep the native values as the single source for playback, capture and Code.
function mountPerformanceControl(control,label) {
  const select=control.tagName==='SELECT';
  const container=control.closest('label');
  control.hidden=true;
  if (select) {
    const group=document.createElement('div'), title=document.createElement('span'), choices=document.createElement('div');
    group.className='performance-choice';title.textContent=label;
    choices.setAttribute('role','group');choices.setAttribute('aria-label',label);
    container.replaceWith(group);group.append(title,choices,control);
    return ()=>{
      while (choices.children.length>control.options.length) choices.lastElementChild.remove();
      for (const [i,option] of Array.from(control.options).entries()) {
        let button=choices.children[i];
        if (!button) {
          button=document.createElement('button');button.type='button';
          button.onclick=()=>{control.selectedIndex=i;control.dispatchEvent(new Event('change',{bubbles:true}));};
          choices.append(button);
        }
        const text=option.textContent.split(' · ')[0];
        if (button.textContent!==text) button.textContent=text;
        button.title=option.textContent;button.disabled=control.disabled;
        button.setAttribute('aria-pressed',String(i===control.selectedIndex));
      }
    };
  }
  const view=createParamControl({label,min:Number(control.min),max:Number(control.max || control.min),step:1,value:Number(control.value),
    directEntry:'doubleClick',coarseDragSteps:control.id==='pcmClock'?100000:256,dragPixelsPerStep:2,
    onChange:value=>{control.value=value;control.dispatchEvent(new Event('change',{bubbles:true}));},
  });
  container.replaceWith(view.element);view.element.append(control);
  return ()=>{
    view.updateRange(Number(control.min),Number(control.max || control.min));
    view.updateVisual(Number(control.value));
  };
}
const chipControlViews=new Map();
for (const [id,label] of Object.entries({playbackRate:'Playback rate',pcmClock:'Clock (Hz)',pcmDivider:'Divider',
  pcmPan:'Output',pcmBits:'DAC precision (bits)',pcmStart:'Start byte',pcmEnd:'End byte (exclusive)',
  fmFormat:'FM Save CH format',projectStorage:'Write presets and scripts to localStorage'})) {
  const control=$(id),sync=mountPerformanceControl(control,label);
  chipControlViews.set(id,sync);control.addEventListener('change',sync);sync();
}
for (const id of ['pcm','fm','psg','setting','files']) $(id).addEventListener('pointerdown',event=>{
  if (event.button===0 && event.target.closest('button,summary,input[type="checkbox"]')) event.preventDefault();
});
$('pickWav').onclick=()=>$('file').click();
function renderPcmParameters(s,live=false) {
  selectRate(s.clock,s.divisor);
  if (!live || document.activeElement!==$('pcmClock')) $('pcmClock').value=s.clock;
  $('pcmDivider').value=s.divisor;
  $('pcmPan').value=s.pan;
  $('pcmBits').value=s.flags&8?12:10;
  for (const id of ['playbackRate','pcmClock','pcmDivider','pcmPan','pcmBits']) chipControlViews.get(id)();
}
function renderSample(s) {
  renderPcmParameters(s);
  $('pcmStart').value=s.start;$('pcmStart').max=s.end-1;
  $('pcmEnd').value=s.end;$('pcmEnd').min=s.start+1;$('pcmEnd').max=s.bytes.length;
  for (const id of ['pcmStart','pcmEnd']) chipControlViews.get(id)();
  const label=s.label===s.range?s.label:s.label+' · '+s.range;
  $('material').textContent=label+' · '+(s.end-s.start)+' / '+s.bytes.length+' bytes';
  $('saveSample').textContent=s.id==null?'Save sample':'Save '+sampleName(s.id);
}
renderSample(localSample);
async function changePcm(control) {
  const s=songHasPcm?(pausedSample ?? livePcm):localSample;
  if (!s) return;
  if (control===rateSelect) [s.clock,s.divisor]=playbackRates[rateSelect.selectedIndex] ?? customRate;
  else if (control===$('pcmClock') || control===$('pcmDivider')) {
    if (!$('pcmClock').reportValidity() || !$('pcmClock').value) {renderPcmParameters(s);return;}
    s.clock=Number($('pcmClock').value);s.divisor=Number($('pcmDivider').value);
  } else if (control===$('pcmPan')) s.pan=Number(control.value);
  else if (control===$('pcmBits')) s.flags=(s.flags&~8)|(control.value==='12'?8:0);
  const trim=control===$('pcmStart') || control===$('pcmEnd');
  if (trim) {
    if (!control.value || !control.reportValidity()) {renderSample(s);return;}
    s.start=Number($('pcmStart').value);s.end=Number($('pcmEnd').value);
  }
  s.flags=(s.flags&~3)|[1024,768,512].indexOf(s.divisor);
  if (songHasPcm && !pausedSample) {
    const edit=control===$('pcmPan')?{pan:s.pan}:control===$('pcmClock')?{clock:s.clock}:
      control===$('pcmDivider')?{divisor:s.divisor}:{clock:s.clock,divisor:s.divisor};
    sendPreview({pcmRegisters:edit});
    renderPcmParameters(s);
    return;
  }
  renderSample(s);
  if (songHasPcm) {
    sendPreview({pcmSettings:{clock:s.clock,divisor:s.divisor,pan:s.pan,flags:s.flags,start:s.start,end:s.end}});
    if (trim) showWave(summarizeOki6258(selectedBytes(s),{bins:256}).waveform);
  } else if (control===$('pcmBits') && audio) {
    const pending=installDecoder(s,()=>s===localSample && !songHasPcm);
    decoderChange=pending;
    try {await pending;} finally {if (decoderChange===pending) decoderChange=null;}
  } else if (audio) {
    if (trim) await audio.adpcm.loadMemory(selectedBytes(s));
    else if (control===$('pcmPan')) audio.adpcm.setPan(!(s.pan&2),!(s.pan&1));
    else await applyPlaybackRate(audio.adpcm);
  }
  if (trim && !songHasPcm) {loadedWave=summarizeOki6258(selectedBytes(s),{bins:256}).waveform;showWave(loadedWave);}
}
for (const control of [rateSelect,...['pcmClock','pcmDivider','pcmPan','pcmBits','pcmStart','pcmEnd'].map($)]) {
  control.onchange=()=>changePcm(control).catch(fail);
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
async function loadCapture(id,codeActive,captured) {
  const version=++loadVersion;
  const sample=captured ?? await readSample(id);
  if (!sample) throw Error('Sample not found: /samples/'+sampleName(id));
  await startAudio();
  const current=()=>version===loadVersion && (codeActive ? codeActive() : !songHasPcm);
  if (!current()) throw Error('Sample load superseded');
  const edited=captured?.start!==undefined?captured:editableSample(sample,id,captured?'Captured sample':sampleName(id));
  if (!await installDecoder(edited,current)) return;
  localSample=edited;
  $('sampleChoice').value=id==null?'':String(id);
  loadedWave=summarizeOki6258(selectedBytes(edited),{bins:256}).waveform;
  if (!songHasPcm) {showWave(loadedWave);renderSample(edited);}
  if (!codeActive && !captured) {
    document.querySelector('[data-tab=pcm]').click();
    selectFile('/samples/'+sampleName(id));
    status('Loaded /samples/'+sampleName(id));
  }
}
let decoderVersion=0;
async function installDecoder(s,current) {
  const version=++decoderVersion;
  const synth=audio;
  const endpoint=await createOki6258Audio(synth.context,synth.gains[1],{...sampleWorklet,clock:s.clock,flags:s.flags});
  let adopted=false;
  try {
    const adpcm=createTimedSampleClient(endpoint.port,{clock:s.clock});
    await adpcm.loadMemory(selectedBytes(s));
    if (version!==decoderVersion || !current()) return false;
    await adpcm.setClock(s.clock);
    if (version!==decoderVersion || !current()) return false;
    adpcm.setDivider(s.divisor);adpcm.setPan(!(s.pan&2),!(s.pan&1));
    synth.adpcm.dispose();synth.endpoint.dispose();Object.assign(synth,{adpcm,endpoint});adopted=true;
    return true;
  } finally {if (!adopted) endpoint.dispose();}
}
function loadSamplePreset(value) {
  if (value!=='kick' && value!=='rim') return loadCapture(Number(value));
  const wave=value==='kick'?createKickSample():{
    sampleRate:15625,channels:[Float32Array.from({length:1250},(_,i)=>{
      const t=i/15625;
      return .32*(Math.sin(2*Math.PI*780*t)+Math.sin(2*Math.PI*1840*t))*Math.exp(-85*t);
    })],
  };
  const label=value==='kick'?'Built-in kick':'Built-in rim';
  return loadCapture(null,null,editableSample({bytes:encodeOki6258(wave,wave.sampleRate).bytes,
    clock:8000000,divisor:512,pan:0,flags:12,range:label},null,label));
}
$('samplePreset').onchange=async event=>{
  const select=event.currentTarget, value=select.value;
  select.value='';select.blur();
  if (!value || songHasPcm) return;
  const pending=loadSamplePreset(value);
  decoderChange=pending;
  try {await pending;} catch(error) {if(decoderChange===pending)fail(error);}
  finally {if(decoderChange===pending)decoderChange=null;}
};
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
  $('projectSamples').replaceChildren(...ids.map(id=>new Option(sampleName(id),String(id))));
  const choice=$('sampleChoice'), previous=selected ?? choice.value;
  choice.replaceChildren(...ids.map(id=>new Option(sampleName(id),String(id))));
  if (ids.includes(Number(previous))) choice.value=String(previous);
  $('exportCapture').disabled=!ids.length;
  selectFile(currentFile);
  syncAssetLoop();
}
refreshSamples().catch(fail);
$('saveSample').onclick=async () => {
  const sample=songHasPcm?pausedSample:localSample;
  if (!sample) return;
  try {
    const {clock,divisor,pan,flags,range}=sample;
    const id=await saveSample({bytes:selectedBytes(sample),clock,divisor,pan,flags,range},sample.id);
    sample.id=id;
    sample.label=sampleName(id);
    if (sample===(songHasPcm?pausedSample:localSample)) renderSample(sample);
    await refreshSamples(id);
    setFilesOpen(true);
    $('projectRoot').open=true;
    $('sampleFolder').open=true;
    status('Saved /samples/'+sampleName(id));
  } catch(error) { fail(error); }
};
let triggerVersion = 0;
async function trigger(keyId) {
  const version = ++triggerVersion;
  if (keyId!==undefined) held.set(keyId,{pcm:true,version,preview:songHasPcm});
  if (songHasPcm) {
    if (songPaused) sendPreview({sample:'play'});
    return;
  }
  try { const synth=await startAudio();await decoderChange;if (version===triggerVersion && !songHasPcm) synth.adpcm.play(); } catch (error) { fail(error); }
}
function stopSample(preview) {
  triggerVersion++;
  if (preview) sendPreview({sample:'stop'});
  else audio?.adpcm.stop();
}
$('hitPad').onclick = $('trigger').onclick = () => trigger();
$('stopSample').onclick = () => stopSample(songHasPcm);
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
    localSample=editableSample({...localSample,pan:0,bytes:encoded.bytes,range:'WAV'},null,file.name);
    renderSample(localSample);
  } catch (error) { fail(error); }
  finally {
    $('file').disabled=false;
    $('hitPad').disabled=$('trigger').disabled=songHasPcm && !pausedSample;
  }
};
for (const [index,id] of levelIds.entries()) $(id).oninput = e => {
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
const presetKey='x-fm2151.opm-presets';
let mainSource=localStorage.getItem(storageKey) ?? starterCode;
let presetFiles=JSON.parse(localStorage.getItem(presetKey) ?? '{}');
$('editor').value=mainSource;
const extraKey='x-fm2151.project-files';
let extras=JSON.parse(localStorage.getItem(extraKey) ?? '{}');
const storageMode=$('projectStorage');
const modeKey='x-fm2151.projectStorage';
const storedMode=localStorage.getItem(modeKey);
storageMode.value=['always','never'].includes(storedMode)?storedMode:'deferred';
chipControlViews.get('projectStorage')();
const pendingWrites=new Set();
function flushProject() {
  if (storageMode.value==='never') return;
  try {
    for (const key of pendingWrites) {
      const text=key===storageKey?mainSource:JSON.stringify(key===presetKey?presetFiles:extras);
      localStorage.setItem(key,text);
      pendingWrites.delete(key);
    }
  } catch (error) {fail(error);}
}
function changed(key) {
  pendingWrites.add(key);
  if (storageMode.value==='always') flushProject();
}
storageMode.onchange=()=>{
  localStorage.setItem(modeKey,storageMode.value);
  if (storageMode.value==='always') flushProject();
  updateSaveButtons();
};
function checkpointProject() {
  if (!pendingWrites.size) return;
  flushProject();
  updateSaveButtons();
}
window.addEventListener('blur',checkpointProject);
window.addEventListener('pagehide',checkpointProject);
document.addEventListener('visibilitychange',()=>{if (document.hidden) checkpointProject();});
let scriptPath='/index.js', loadingVoice=false, restoringVoice=false;
const drafts=new Map();
$('autoApply').checked=localStorage.getItem('x-fm2151.autoApply')!=='false';
function savedText(path) {
  if (path==='/index.js') return mainSource;
  if (path.startsWith('/presets/')) return presetFiles[path.slice(9)];
  return extras[path];
}
function projectText(path) {return drafts.get(path) ?? savedText(path);}
function persistExtras() {changed(extraKey);}
function savePath(path) {
  if (!drafts.has(path)) return;
  const text=drafts.get(path);
  if (path==='/index.js') {mainSource=text;changed(storageKey);}
  else if (path.startsWith('/presets/')) {
    presetFiles[path.slice(9)]=text;changed(presetKey);
  } else {extras[path]=text;persistExtras();}
  drafts.delete(path);initialVoices.delete(path);
}
function updateSaveButtons() {
  for (const row of $('fileTree').querySelectorAll('.file-entry')) row.toggleAttribute('data-dirty',drafts.has(row.dataset.path));
  const canFlush=pendingWrites.size>0 && storageMode.value!=='never';
  $('fileDiscard').disabled=!drafts.has(currentFile);
  $('fileSave').disabled=!drafts.has(currentFile) && !canFlush;
  $('fileSaveAll').disabled=!drafts.size && !canFlush;
}
function stage(path,text) {
  if (text===savedText(path)) drafts.delete(path); else drafts.set(path,text);
  if ($('autoApply').checked) savePath(path);
  updateSaveButtons();
}
function saveCode() {stage(scriptPath,$('editor').value);}
function voiceText(name,ch) {
  const state=(songFm ?? inspector).read();
  return encodeVoice(name,state.channels[ch],(songMasks ?? keyMasks)[ch],state.lfo,state.noise);
}
function channelFile(ch) {
  return '/presets/'+(autoChannel?'auto':'ch'+(ch+1))+$('fmFormat').value;
}
const initialVoices=new Map();
function editFile(ch) {
  return !$('protectFm').checked && currentFile.startsWith('/presets/') && !isPsgPreset(currentFile)?currentFile:channelFile(ch);
}
function stageVoiceEdit(ch) {
  if (loadingVoice) return;
  const path=editFile(ch);
  const exists=$('opmFiles').querySelector('[data-path="'+CSS.escape(path)+'"]');
  stage(path,voiceText(path.slice(9),ch));
  if (!exists) showPresets(readPresets(),path.slice(9));
  if (currentFile!==path) selectFile(path);
}
function openScriptPath(path) {
  scriptPath=path;
  $('scriptPath').textContent=path;
  selectFile(path);
  editor.setSource(projectText(path),path);
  codeView='code';
  changeMode('code');
}
function renderExtras() {
  const root=$('projectEntries');
  root.replaceChildren();
  const parents=new Map([['/',root]]);
  for (const path of Object.keys(extras).sort()) {
    const folder=path.endsWith('/'), parts=path.split('/').filter(Boolean);
    const label=parts.pop(), parent=parents.get('/'+(parts.length?parts.join('/')+'/':''));
    if (!parent) continue;
    if (folder) {
      const section=document.createElement('details'), title=document.createElement('summary');
      title.dataset.path=path;title.textContent=label+'/';section.open=true;
      section.append(title);parent.append(section);parents.set(path,section);
    } else {
      const row=document.createElement('button');row.className='file-entry';
      row.dataset.path=path;row.textContent=label;row.onclick=()=>openScriptPath(path);parent.append(row);
    }
  }
  selectFile(currentFile);
}
function newEntry(kind,folder='/') {
  if (kind==='newVoice') folder='/presets/';
  let ext=kind==='newVoice'?$('fmFormat').value:kind==='newJs'?'.js':'';
  const input=window.prompt(kind==='newFolder'?'Folder name':'File name',kind==='newVoice'?'instrument'+ext:kind==='newJs'?'script.js':'folder')?.trim();
  if (!input) return;
  if (/[\\/]/.test(input) || ['.','..'].includes(input)) throw Error('Enter a single file or folder name.');
  if (kind==='newVoice' && /\.(?:opm|fm\.json)$/i.test(input)) ext=voiceExtension(input);
  const name=input+(ext && !input.endsWith(ext)?ext:'');
  if (['/presets/','/samples/','/vgm/'].includes(folder) && kind!=='newVoice') folder='/';
  const path=folder+name+(kind==='newFolder'?'/':'');
  if (savedText(path)!==undefined || ['/presets/','/samples/','/vgm/'].includes(path)) throw Error('Already exists: '+path);
  if (kind==='newVoice') {
    storeVoiceFiles([{stem:name.slice(0,-ext.length),ext,text:voiceText(name,panel.getSelectedChannel())}]);
    $('fileTree').querySelector('[data-path="'+CSS.escape(path)+'"]').click();
  } else {
    extras[path]=kind==='newFolder'?null:starterCode;persistExtras();renderExtras();
    if (kind==='newJs') openScriptPath(path);
  }
}
$('addVoice').onclick=()=>{try {newEntry('newVoice');} catch(e){fail(e);}};
$('addJs').onclick=()=>{try {newEntry('newJs');} catch(e){fail(e);}};
$('fileSave').onclick=()=>{savePath(currentFile);flushProject();updateSaveButtons();};
$('fileSaveAll').onclick=()=>{for (const path of drafts.keys()) savePath(path);flushProject();updateSaveButtons();};
$('autoApply').onchange=()=>{
  localStorage.setItem('x-fm2151.autoApply',$('autoApply').checked);
  if ($('autoApply').checked) $('fileSaveAll').click();
};
$('fileDiscard').onclick=()=>{
  restoringVoice=currentFile.startsWith('/presets/');
  if (currentFile.startsWith('/presets/') && savedText(currentFile)===undefined) {
    if (!initialVoices.has(currentFile)) {
      drafts.delete(currentFile);selectFile('/index.js');showPresets(readPresets());restoringVoice=false;return;
    }
    const path=currentFile;
    drafts.set(path,initialVoices.get(path));
    $('fileTree').querySelector('[data-path="'+CSS.escape(path)+'"]')?.click();
    drafts.delete(path);initialVoices.delete(path);
    restoringVoice=false;selectFile('/index.js');showPresets(readPresets());return;
  }
  drafts.delete(currentFile);
  $('fileTree').querySelector('[data-path="'+CSS.escape(currentFile)+'"]')?.click();
  restoringVoice=false;updateSaveButtons();
};
document.addEventListener('keydown',event=>{
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase()==='s') {
    event.preventDefault();savePath(!$('code').hidden?scriptPath:currentFile);flushProject();updateSaveButtons();
  }
},true);
editor = setupSynthMonacoEditor({
  textarea:$('editor'), editorHost:$('codeEditorHost'), editorNote:$('editorNote'), chip:'x68000',
  transformDeclarations:source=>selectPlaygroundDeclarations(source,'x68000')+
    "\ntype TetoricaSelectedChip = 'x68000';"+
    '\ninterface PlaygroundYm2151 extends X1OpmTiming {loadVoice(channel:number,path:string):Promise<void>}'+
    '\ninterface X1Psg extends Pick<PlaygroundAy8910,"build"|"compile"|"schedule"|"clearSchedule"|"captureState"> {loadPreset(channel:0|1|2,path:string):Promise<void>; noteOn(channel:0|1|2,note:number|string):void; keyOff(channel:0|1|2):void}'+
    '\ndeclare const psg:X1Psg; declare function useSoundChip(name:"ay8910"):Promise<X1Psg>;'+
    '\ninterface XSampleRecorder {atSample(frame:number):XSampleRecorder;atSeconds(seconds:number):XSampleRecorder;play():XSampleRecorder;stop():XSampleRecorder}\ninterface XSamplePlan {readonly chip:"okim6258";readonly version:1;readonly referenceSampleRate:number;readonly operations:readonly unknown[]}\ninterface PlaygroundOki6258 {build(callback:(r:XSampleRecorder)=>void,options?:{referenceSampleRate?:number}):XSamplePlan;compile(plan:XSamplePlan):Promise<{method:"play"|"stop";offsetSeconds:number}[]>;captureState():Promise<{playing:boolean;bytePosition:number;frame:number;clock:number;sampleRate:number;instanceId:string}>;schedule(plan:XSamplePlan,options:PlaygroundAy8910ScheduleOptions):Promise<PlaygroundAy8910ScheduleReceipt>;clearSchedule(name:string):Promise<boolean>;loadSample(path:string):Promise<void>}'+
    '\ntype X1OpmMethods="setAlgo"|"setOperator"|"setPan"|"setNote"|"setFrequency"|"setPitch"|"keyOn"|"keyOff"|"setNoise"|"writeRegister";'+
    '\ntype X1OpmRecorder={ [K in X1OpmMethods]:(...args:Parameters<PlaygroundYm2151[K]>)=>X1OpmRecorder } & {atSample(frame:number):X1OpmRecorder;atSeconds(seconds:number):X1OpmRecorder;noteOn(ch:number,note:number|string,mask?:number):X1OpmRecorder};'+
    '\ninterface X1OpmPlan {readonly chip:"ym2151";readonly version:1;readonly referenceSampleRate:number;readonly operations:readonly unknown[]}'+
    '\ninterface X1OpmSnapshot {readonly format:"tetorica-ym2151-state";readonly registers:readonly number[];readonly clock:number;readonly frame:number;readonly sampleRate:number;readonly instanceId:string}'+
    '\ninterface X1OpmTiming {build(callback:(r:X1OpmRecorder)=>void,options?:{referenceSampleRate?:number}):X1OpmPlan; compile(plan:X1OpmPlan,options?:{initialState?:"reset"|"current"|X1OpmSnapshot}):Promise<PlaygroundAy8910CompiledWrite[]>;captureState():Promise<X1OpmSnapshot>;schedule(plan:X1OpmPlan,options:PlaygroundAy8910ScheduleOptions):Promise<PlaygroundAy8910ScheduleReceipt>;clearSchedule(name:string):Promise<boolean>}',
  getPath:()=>scriptPath, listFiles:()=>['/index.js',...Object.keys(extras).filter(p=>p.endsWith('.js'))].map(path=>({path,type:'text',data:projectText(path)})),
  openFile:openScriptPath, onEdit:saveCode, visible:()=>!$('code').hidden,
  run:apply=>$(apply?'applyCode':'run').click(),
});
$('filesToggle').disabled = false;
let currentFile='/index.js';
function selectFile(path) {
  currentFile=path;
  updateSaveButtons();
  for (const item of $('fileTree').querySelectorAll('.file-entry')) {
    if(item.dataset.path===path)item.setAttribute('aria-current','true');
    else item.removeAttribute('aria-current');
  }
}
$('openScript').onclick=()=>openScriptPath('/index.js');
renderExtras();
function readPresets() {
  return {...presetFiles};
}
function applyFmPreset(name,text) {
  const [voice]=readVoices(name,text), ch=panel.getSelectedChannel();
  loadingVoice=true;
  try {
    editVoice('setVoice',[ch,voice.patch]);
    (songMasks ?? keyMasks)[ch]=voice.mask;
    if ($('opmGlobals').checked || restoringVoice) {
      editVoice('setLFO',[voice.lfo]);editVoice('setNoise',[voice.noise]);
    }
    dirty=true;
  } finally {loadingVoice=false;}
}
$('voicePreset').onchange=event=>{
  const select=event.currentTarget, value=select.value;
  select.value='';select.blur();
  if (!value)return;
  try {
    if(value.startsWith('/presets/')){
      $('opmFiles').querySelector('[data-path="'+CSS.escape(value)+'"]').click();
    } else {
      const ch=panel.getSelectedChannel(), name=value==='bass'?'Pulse Bass.opm':'Initial voice.opm';
      selectFile(channelFile(ch));rememberVoice(ch);
      applyFmPreset(name,value==='bass'?bassPreset:initialPreset);
      stageVoiceEdit(ch);
      status('Loaded '+name+' on CH'+(ch+1));
    }
  } catch(error){fail(error);}
};
$('psgPreset').onchange=event=>{
  const select=event.currentTarget, path=select.value;
  select.value='';select.blur();
  if(path) $('opmFiles').querySelector('[data-path="'+CSS.escape(path)+'"]').click();
};
$('savePsgPreset').onclick=()=>{
  const snapshot=x1.preset();
  const input=window.prompt('PSG preset name','X1 PSG')?.trim();
  if (!input) return;
  try {
    const stem=input.replace(/\.psg\.json$/i,'');
    if (!stem || /[\\/]/.test(stem)) throw Error('Enter a preset name without a folder.');
    const [name]=storeVoiceFiles([{stem,ext:'.psg.json',text:JSON.stringify(snapshot,null,2)}]);
    selectFile('/presets/'+name);
    status('Saved /presets/'+name);
  } catch(error){fail(error);}
};
function showPresets(presets,selected) {
  const list = $('opmFiles');
  list.replaceChildren();
  const names=[...new Set([...Object.keys(presets),...[...drafts.keys()].filter(p=>p.startsWith('/presets/')).map(p=>p.slice(9))])].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
  for (const name of names) {
    const button = document.createElement('button');
    button.className='file-entry';
    button.dataset.path='/presets/'+name;
    button.textContent = name;
    button.title = isPsgPreset(name)?'Load on the selected PSG channel':'Load on the selected FM channel';
    button.onclick = () => {
      try {
        if(isPsgPreset(name)){
          x1.loadPreset(readPsgPreset(projectText(button.dataset.path)));
          selectFile(button.dataset.path);
          document.querySelector('[data-tab=psg]').click();
          status('Loaded '+button.dataset.path);
          return;
        }
        const ch=panel.getSelectedChannel();
        applyFmPreset(name,projectText(button.dataset.path));
        $('voiceChoice').value=name;
        selectFile(button.dataset.path);
        document.querySelector('[data-tab=fm]').click();
        dirty = true;
        status('Loaded /presets/'+name+' on CH'+(ch+1));
      } catch (error) { fail(error); }
    };
    list.append(button);
  }
  const fmNames=names.filter(name=>!isPsgPreset(name)), psgNames=names.filter(isPsgPreset);
  $('psgPreset').replaceChildren(new Option('Load preset…',''),...psgNames.map(name=>new Option(name,'/presets/'+name)));
  $('psgPreset').disabled=!psgNames.length;
  $('psgLoop').disabled=!psgNames.length;
  $('projectVoices').replaceChildren(...fmNames.map(name=>new Option(name,'/presets/'+name)));
  const choice=$('voiceChoice'), previous=fmNames.includes(selected)?selected:choice.value;
  choice.replaceChildren(...fmNames.map(name=>new Option(name,name)));
  if (fmNames.includes(previous)) choice.value=previous;
  $('exportVoice').disabled=!fmNames.length;
  selectFile(currentFile);
  syncAssetLoop();
}
try { showPresets(readPresets()); } catch (error) { fail(error); }
$('saveCh').onclick = () => {
  try {
    const ch = panel.getSelectedChannel();
    const path=channelFile(ch), name=path.slice(9);
    drafts.set(path,voiceText(name,ch));savePath(path);flushProject();
    showPresets(readPresets(),name);selectFile(path);
    status('Saved /presets/'+name);
  } catch (error) { fail(error); }
};
const psgCodeKeys=Array.from({length:3},()=>Symbol('Code PSG note'));
function psgChannel(value){
  if (!Number.isInteger(value) || value<0 || value>2) throw Error('PSG channel must be 0, 1 or 2.');
  return value;
}
// Stop can terminate the Worker before its cleanup runs. Retire its reservations
// on the same AudioWorklet port before a subsequent Run can add new ones.
const scheduleOwners={psg:new Set(),opm:new Set(),pcm:new Set()};
function timedChip(name){
  return {psg:audio?.psg,opm:audio?.timedOpm,pcm:audio?.adpcm}[name];
}
function stopCode() {
  for(const [chip,owners] of Object.entries(scheduleOwners)){
    const client=timedChip(chip);
    for(const owner of owners) client._timedOperations.releaseOwner(owner).catch(fail);
    owners.clear();
  }
  psgCodeKeys.forEach(token=>x1.release(token));
  runId++;
  worker?.terminate();
  worker = null;
  $('applyCode').disabled = true;
  for (let ch=0;ch<8;ch++) opm.keyOff(ch);
  audio?.adpcm.stop();
}
$('stop').onclick = () => {stopCode();flushProject();updateSaveButtons();status('Stopped');};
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
            let value;
            const match=/^(opm|psg|pcm)(Timed|Read)$/.exec(data.method);
            const timedClient=match && timedChip(match[1]);
            const owners=match && scheduleOwners[match[1]];
            if(data.method==='commitGroup'){
              const [names,transaction,owner]=data.args;
              const controllers=names.map(name=>timedChip(name)._timedOperations);
              const context=audio.context;
              const startFrame=Math.ceil((context.currentTime+.05)*context.sampleRate);
              const results=await Promise.allSettled(controllers.map(c=>c.commit(transaction,owner,startFrame)));
              const failed=results.find(r=>r.status==='rejected');
              if(failed){
                await Promise.all(controllers.map(c=>c.cancelOwner(owner)));
                throw failed.reason;
              }
            } else if (match?.[2]==='Read') {
              if (!['compile','captureState'].includes(first)) throw Error('Unknown timed read operation');
              value=await timedClient[first](...data.args.slice(1));
            } else if (match?.[2]==='Timed') {
              const [, ...args]=data.args;
              const controller=timedClient._timedOperations;
              let owner;
              switch(first){
                case 'stage': case 'commit': case 'abort': owner=args[1]; break;
                case 'schedule': case 'clearSchedule': owner=args.at(-1)?.owner; break;
                case 'cancelOwner': case 'releaseOwner': owner=args[0]; break;
                default: throw Error('Unknown scheduling operation');
              }
              if(typeof owner!=='string') throw Error('Missing schedule owner');
              if(first==='stage' || first==='schedule' || first==='clearSchedule') owners.add(owner);
              value=await controller[first](...args);
              if(first==='releaseOwner' || first==='cancelOwner') owners.delete(owner);
            } else if (data.method==='loadVoice') {
              const match=typeof path==='string' && /^\/?presets\/([^/]+(?:\.opm|\.fm\.json))$/i.exec(path);
              const presets=readPresets();
              if (!match || !Object.hasOwn(presets,match[1])) throw Error('Voice not found: '+path);
              const [voice]=readVoices(match[1],presets[match[1]]);
              inspector.invoke('setVoice',[first,voice.patch]);
              keyMasks[first]=voice.mask;value=voice.mask;
            } else if (data.method==='loadPsgPreset') {
              const match=typeof path==='string' && /^\/?presets\/([^/\\]+\.psg\.json)$/i.exec(path);
              const text=match && projectText('/presets/'+match[1]);
              if (typeof text!=='string') throw Error('PSG preset not found: '+path);
              x1.loadPreset(readPsgPreset(text),psgChannel(first)+1);
            } else if (data.method==='loadSample') {
              const match=typeof first==='string' && /^\/?samples\/sample-([1-9]\d*)\.adpcm$/.exec(first);
              if (!match) throw Error('Sample not found: '+first);
              await loadCapture(Number(match[1]),active);
            } else throw Error('Unknown file operation');
            if (current===runId) sender.postMessage({reply:data.request,value});
          } catch(error) {
            if (current===runId) sender.postMessage({reply:data.request,error:error.message});
          }
          return;
        }
        if (data.error) throw Error(data.error);
        if (data.status) {status(data.status); $('applyCode').disabled=false; return;}
        if (data.done && Object.values(scheduleOwners).some(owners=>owners.size)) {
          $('applyCode').disabled=false; status(scheduleOwners.pcm.size?'Sample schedule applied':scheduleOwners.opm.size?'FM schedule applied':'PSG schedule applied'); return;
        }
        if (data.done) {flushProject();updateSaveButtons();worker.terminate(); worker=null; $('applyCode').disabled=true; status('Finished'); return;}
        if(data.chip==='ay8910'){
          const ch=psgChannel(data.args[0]);
          if(data.method==='noteOn') x1.press(psgCodeKeys[ch],data.args[1],ch+1);
          else if(data.method==='keyOff') x1.release(psgCodeKeys[ch]);
          return;
        }
        (data.chip==='ym2151'?opm:audio.adpcm)[data.method](...data.args);
      } catch (error) {stopCode(); fail(error);}
    };
    worker.onerror = e => {stopCode(); fail(e);};
    $('applyCode').onclick=()=>{
      editId++;
      worker?.postMessage({source:$('editor').value,path:scriptPath,keyMasks,apply:true});
    };
    worker.postMessage({source:$('editor').value,path:scriptPath,keyMasks});
  } catch (error) {fail(error);}
};



setupSynthMenu({document,window});
function replaceScript(source) {
  if (projectText('/index.js') !== source && !window.confirm('Replace the current index.js?')) return;
  openScriptPath('/index.js');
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
$('psgLoop').onclick=()=>{
  const path=isPsgPreset(currentFile)?currentFile:$('psgPreset').options[1]?.value;
  if(path) replaceScript(`await psg.loadPreset(0, ${JSON.stringify(path)});
setBpm(120);
liveLoop("x1-psg", async () => {
  for (const note of ["C4", "E4", "G4", "E4"]) {
    psg.noteOn(0, note);
    await beat(0.4);
    psg.keyOff(0);
    await beat(0.1);
  }
});`);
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
const fileActions=$('fileActions');
let contextPath='/';
function openFileActions(event) {
  const row=event.target.closest('.file-entry,summary');
  contextPath=row?.dataset.path ?? (row?.parentElement.id==='presetFolder'?'/presets/':row?.parentElement.id==='sampleFolder'?'/samples/':row?.parentElement.id==='songFolder'?'/vgm/':'/');
  const preset=/\.(?:opm|(?:fm|psg)\.json)$/i.test(contextPath),sample=contextPath.endsWith('.adpcm');
  const actions=contextPath.endsWith('/')?[
    ...(['/', '/presets/'].includes(contextPath)?['voice']:[]), ...(['/', '/samples/'].includes(contextPath)?['sample']:[]), ...(['/', '/vgm/'].includes(contextPath)?['song']:[]),
  ]:['open','export',...(preset || sample?['duplicate','delete']:[]),...(preset?['rename']:[])];
  actions.push('newVoice','newJs','newFolder');
  if (contextPath.endsWith('.js')) actions.push('duplicate',...(contextPath==='/index.js'?[]:['rename','delete']));
  if (contextPath.endsWith('/') && Object.hasOwn(extras,contextPath)) actions.push('duplicate','rename','delete');
  const common=['duplicate','rename','delete','newVoice','newJs','newFolder'];
  for (const button of fileActions.children) {
    button.hidden=!common.includes(button.dataset.action) && !actions.includes(button.dataset.action);
    button.disabled=!actions.includes(button.dataset.action);
  }
  event.preventDefault();
  $('fileTree').querySelector('[data-context]')?.removeAttribute('data-context');
  row?.setAttribute('data-context','');
  fileActions.showPopover();
  const rect=row?.getBoundingClientRect() ?? $('fileTree').getBoundingClientRect();
  fileActions.style.left=Math.max(0,Math.min(event.clientX || rect.left,innerWidth-fileActions.offsetWidth))+'px';
  fileActions.style.top=Math.max(0,Math.min(event.clientY || rect.bottom,innerHeight-fileActions.offsetHeight))+'px';
  fileActions.querySelector('button:not([hidden]):not(:disabled)').focus();
}
document.addEventListener('pointerdown',event=>{
  if (fileActions.matches(':popover-open') && !fileActions.contains(event.target)) fileActions.hidePopover();
});
fileActions.onkeydown=event=>{
  if (event.key==='Escape') {
    event.preventDefault();
    fileActions.hidePopover();
    $('fileTree').querySelector('[data-context]')?.focus();
  }
  event.stopPropagation();
};
fileActions.onfocusout=event=>{
  if (event.relatedTarget && !fileActions.contains(event.relatedTarget)) fileActions.hidePopover();
};
fileActions.ontoggle=event=>{
  if (event.newState==='closed') $('fileTree').querySelector('[data-context]')?.removeAttribute('data-context');
};
$('fileTree').oncontextmenu=openFileActions;
$('fileTree').onkeydown=event=>{
  if (event.key==='ContextMenu' || (event.shiftKey && event.key==='F10')) openFileActions(event);
};
fileActions.onclick=async event=>{
  const action=event.target.closest('button')?.dataset.action;
  if (!action) return;
  fileActions.hidePopover();
  const path=contextPath, name=path.split('/').pop();
  try {
    const folder=path.slice(0,path.lastIndexOf('/')+1);
    if (['newVoice','newJs','newFolder'].includes(action)) return newEntry(action,folder);
    if (action==='song') return $('songFile').click();
    if (action==='voice') return $('voiceFile').click();
    if (action==='sample') return $('captureFile').click();
    if (action==='open') return $('fileTree').querySelector('[data-path="'+CSS.escape(path)+'"]')?.click();
    if (action==='delete' && !window.confirm('Delete '+path+'?')) return;
    if (path.endsWith('/') && Object.hasOwn(extras,path)) {
      const parent=path.slice(0,-1).replace(/[^/]+$/,'');
      const oldName=path.slice(parent.length,-1);
      let target='';
      if (action!=='delete') {
        const label=window.prompt('Folder name',action==='duplicate'?oldName+'-copy':oldName)?.trim();
        if (!label || (label===oldName && action==='rename')) return;
        target=parent+label+'/';
        if (/[\\/]/.test(label) || ['.','..'].includes(label) || ['/vgm/','/samples/','/presets/'].includes(target) || Object.hasOwn(extras,target)) throw Error('Invalid or existing folder name.');
      }
      for (const old of Object.keys(extras).filter(key=>key.startsWith(path))) {
        const next=target+old.slice(path.length);
        if (target) extras[next]=action==='duplicate' ? projectText(old) ?? null : extras[old];
        if (action==='duplicate') continue;
        if (target && drafts.has(old)) drafts.set(next,drafts.get(old));
        drafts.delete(old);delete extras[old];
      }
      persistExtras();renderExtras();
      if (action!=='duplicate' && scriptPath.startsWith(path)) openScriptPath(target?target+scriptPath.slice(path.length):'/index.js');
      return;
    }
    if (path.startsWith('/vgm/')) {
      const file=sourceFile(path.slice(5));
      if (file) download(name,await file.arrayBuffer(),'application/octet-stream');
      return;
    }
    if (path.endsWith('.js')) {
      if (action==='export') return download(name,projectText(path),'text/javascript');
      if (action==='duplicate' || action==='rename') {
        let next=window.prompt('File name',action==='duplicate'?name.slice(0,-3)+'-copy.js':name)?.trim();
        if (!next) return;
        if (!next.endsWith('.js')) next+='.js';
        if (/[\\/]/.test(next) || savedText(folder+next)!==undefined) throw Error('Invalid or existing file name.');
        extras[folder+next]=projectText(path);
        if (action==='rename') {delete extras[path];drafts.delete(path);}
        persistExtras();renderExtras();openScriptPath(folder+next);
      } else if (action==='delete') {
        delete extras[path];drafts.delete(path);persistExtras();renderExtras();openScriptPath('/index.js');
      }
      return;
    }
    if (path.startsWith('/samples/')) {
      const id=Number(/^sample-(\d+)\.adpcm$/.exec(name)[1]);
      if (action==='delete') {
        await deleteSample(id);
        if (currentFile===path) selectFile('/index.js');
        await refreshSamples();
      } else {
        const sample=await readSample(id);
        if (!sample) throw Error('Sample not found: '+path);
        if (action==='export') download('sample-'+id+'.zip',packSample(sample),'application/zip');
        if (action==='duplicate') {
          const copy=await saveSample(sample);
          await refreshSamples(copy);
          selectFile('/samples/'+sampleName(copy));
        }
      }
      return;
    }
    const presets=readPresets();
    if (projectText(path)===undefined) throw Error('Voice not found: '+path);
    if (action==='export') return download(name,projectText(path),'text/plain');
    if (action==='duplicate') {
      const ext=isPsgPreset(name)?'.psg.json':voiceExtension(name);
      const [copy]=storeVoiceFiles([{stem:name.slice(0,-ext.length),ext,text:projectText(path)}]);
      selectFile('/presets/'+copy);
      return;
    }
    let nextName;
    if (action==='rename') {
      nextName=window.prompt('Rename preset',name)?.trim();
      if (!nextName || nextName===name) return;
      if (/[\\/]/.test(nextName)) throw Error('Enter a file name without a folder.');
      const ext=isPsgPreset(name)?'.psg.json':voiceExtension(name);
      if (!nextName.toLowerCase().endsWith(ext)) nextName+=ext;
      if (nextName===name) return;
      if (Object.hasOwn(presets,nextName)) throw Error('File already exists: '+nextName);
      if (Object.hasOwn(presets,name)) presets[nextName]=presets[name];
      if (initialVoices.has(path)) initialVoices.set('/presets/'+nextName,initialVoices.get(path));
    }
    if (nextName && drafts.has(path)) drafts.set('/presets/'+nextName,drafts.get(path));
    drafts.delete(path);
    initialVoices.delete(path);delete presets[name];
    presetFiles=presets;changed(presetKey);
    if (currentFile===path) selectFile(nextName?'/presets/'+nextName:'/index.js');
    showPresets(presets,nextName);
  } catch(error) {fail(error);}
};
function storeVoiceFiles(files) {
  const presets=readPresets(), names=[];
  for (const {stem,text,ext='.opm'} of files) {
    let name=stem+ext;
    for (let n=2; Object.hasOwn(presets,name); n++) name=stem+'-'+n+ext;
    presets[name]=text;
    names.push(name);
  }
  presetFiles=presets;changed(presetKey);
  showPresets(presets,names[0]);
  setFilesOpen(true);
  $('projectRoot').open=true;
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
    const source=projectText('/index.js'), presets=readPresets(), projectFiles={...extras};
    for (const [path,value] of drafts) {
      if (path.startsWith('/presets/')) presets[path.slice(9)]=value;
      else if (path!=='/index.js') projectFiles[path]=value;
    }
    const ids=await listSamples();
    const samples=await Promise.all(ids.map(async id=>[id,await readSample(id)]));
    await songsReady;
    const songs=await exportLibrary();
    checkpointProject();
    download('x-fm2151-cassette.zip',packCassette(source,presets,samples,songs,projectFiles),'application/zip');
  } catch(error) { fail(error); }
};
async function storeCassette({source,presets,samples,library=null,projectFiles={}}) {
  stopCode();
  loadVersion++;
  await songsReady;
  await flushLibrary();
  await replaceSamples(samples,library);
  mainSource=source;presetFiles=presets;extras=projectFiles;
  for (const key of [storageKey,presetKey,extraKey]) pendingWrites.add(key);
  flushProject();
  drafts.clear();initialVoices.clear();scriptPath='/index.js';renderExtras();
}
$('newCassette').onclick=async ()=>{
  if (!window.confirm('Start a new cassette? This replaces index.js and clears all saved FM and PSG presets, ADPCM samples and songs.')) return;
  try {
    const empty={source:starterCode,presets:{},samples:[]};
    if (storageMode.value==='never') return await openCassette(empty);
    await storeCassette(empty);
    // Reinitialize the chip registers, sample decoder and reference player together.
    window.location.reload();
  } catch(error) { fail(error); }
};
async function openCassette(cassette) {
  await storeCassette(cassette);
  restoreLibrary(cassette.library);
  openScriptPath('/index.js');
  showPresets(cassette.presets);
  await refreshSamples();
  setFilesOpen(true);
  changeMode('code');
}
$('demoCassette').onclick=async ()=>{
  if (!window.confirm('Open the FM bass, PSG melody and kick demo? This replaces index.js, saved FM voices, ADPCM samples and songs.')) return;
  try {
    const kick=createKickSample();
    const sample={bytes:encodeOki6258(kick,kick.sampleRate).bytes,clock:8000000,divisor:512,
      pan:0,flags:4,range:'Synthesized kick'};
    const source=`await opm.loadVoice(0, "/presets/bass.opm");
await adpcm.loadSample("/samples/sample-1.adpcm");
const bpm = 112;
const stepSeconds = 60 / bpm / 2;
const bass = ["C2", "C2", "G2", "Eb2", "F2", "Ab2", "G2", "Bb1"];
const melody = ["G4", "Eb4", "F4", "D4"];
const kicks = [0, 3, 4];
const repeatSeconds = bass.length * stepSeconds;

// All three parts start on the same audio frame. Edit the melody and press Apply.
const notes = opm.build(r => {
  bass.forEach((note, step) => {
    r.atSeconds(step * stepSeconds).noteOn(0, note);
    r.atSeconds((step + 0.7) * stepSeconds).keyOff(0);
  });
});
const lead = psg.build(r => {
  r.setVoice(0, {tone:true, noise:false, volume:9, envelope:false});
  melody.forEach((note, beat) => {
    r.atSeconds(beat * 2 * stepSeconds).noteOn(0, note);
    r.atSeconds((beat * 2 + 1) * stepSeconds).keyOff(0);
  });
});
const hits = adpcm.build(r => {
  kicks.forEach(step => r.atSeconds(step * stepSeconds).play());
});
await opm.schedule(notes, {name:"bass", repeatSeconds});
await psg.schedule(lead, {name:"melody", repeatSeconds});
await adpcm.schedule(hits, {name:"kick", repeatSeconds});`;
    await openCassette({source,presets:{'bass.opm':bassPreset},samples:[[1,sample]]});
    status('Bass, melody and kick demo ready');
  } catch(error) { fail(error); }
};
$('importCassette').onclick=()=>$('cassetteFile').click();
$('cassetteFile').onchange=async ({target})=>{
  const [file]=target.files;
  target.value='';
  if (!file) return;
  try {
    const cassette=await unpackCassette(file);
    if (!window.confirm('Replace index.js, saved FM voices, ADPCM samples and songs with this cassette?')) return;
    await openCassette(cassette);
    status('Imported '+file.name);
  } catch(error) { fail(error); }
};
$('exportScript').onclick=()=>download('index.js',projectText('/index.js'),'text/javascript');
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
    const text=await file.text(), voices=readVoices(file.name,text);
    const stem=file.name.replace(/\.(?:opm|fm\.json)$/i,'').replace(/[/\\]/g,'_') || 'voice';
    const files=voices.length===1 ? [{stem,text,ext:voiceExtension(file.name)}] : voices.map((voice,i)=>({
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
    await selectSongs([file]);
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
    $('projectRoot').open=true;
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
    $('projectRoot').open=true;
    $('sampleFolder').open=true;
    status('Imported /samples/'+sampleName(id));
  } catch(error) { fail(error); }
};

const {sendPreview,selectSongs,exportLibrary,flushLibrary,restoreLibrary,sourceFile,ready:songsReady} = setupSongPlayer(startAudio,fail,updateSongMonitor,()=>{
  for (const id of held.keys()) release(id);
  panel.releaseAll();
  $('saveCh').disabled=true;
  $('saveSample').hidden=true;
},activity=>{songActivity=activity;},selectFile,async file=>{
  const bytes=await file.arrayBuffer();
  const stem=file.name.replace(/\.[^.]+$/,'');
  const voices=/\.mdx$/i.test(file.name) ? readMdx(new Uint8Array(bytes)).voices :
    extractOpmPatches(await maybeDecodeVgmFile(bytes,{maxBytes:64*1024*1024})).map(p=>({stem:p.name.slice(0,-4),text:p.text}));
  if (!voices.length) {status('No FM voices in '+file.name);return;}
  storeVoiceFiles(voices.map(v=>({...v,stem:stem+'-'+v.stem})));
  status('Imported '+voices.length+' OPM voices from '+file.name+' into /presets/');
});
let previousSongVoice;
function followSongPresets(data) {
  const previous=previousSongVoice, fm=data.fm, registers=fm.registers;
  const ext=$('fmFormat').value;
  const shared=!previous || previous.ext!==ext || previous.fm.amDepth!==fm.amDepth || previous.fm.pmDepth!==fm.pmDepth ||
    [0x0f,0x18,0x1b].some(reg=>previous.fm.registers[reg]!==registers[reg]);
  let state, added=false, updated=false;
  for (let ch=0;ch<8;ch++) {
    let different=shared || previous.masks[ch]!==data.masks[ch];
    for (let reg=0x20+ch;!different && reg<256;reg+=8) {
      if (reg>=0x28 && reg<0x38) continue; // Note pitch is not part of an instrument.
      different=previous.fm.registers[reg]!==registers[reg];
    }
    if (!different) continue;
    const name='ch'+(ch+1)+ext, path='/presets/'+name;
    state??=songFm.read();
    const text=encodeVoice(name,state.channels[ch],data.masks[ch],state.lfo,state.noise);
    if (text===projectText(path)) continue;
    added ||= projectText(path)===undefined;
    if ($('autoApply').checked) presetFiles[name]=text;
    else drafts.set(path,text);
    updated=true;
  }
  previousSongVoice={fm:{...fm,registers:registers.slice()},masks:data.masks.slice(),ext};
  if (updated && $('autoApply').checked) changed(presetKey);
  if (added) showPresets(readPresets());
  else if (updated) updateSaveButtons();
}
function updateSongMonitor(data) {
  if (!data && songFm) {
    const {registers,amDepth,pmDepth}=songFm;
    for (const reg of [15,24,27]) opm.writeRegister(reg,registers[reg]);
    opm.writeRegister(25,amDepth);
    opm.writeRegister(25,128|pmDepth);
    for (let reg=32;reg<256;reg++) opm.writeRegister(reg,registers[reg]);
    keyMasks.splice(0,8,...songMasks);
  }
  const paused=Boolean(data?.paused);
  if (paused!==songPaused || Boolean(data?.fm)!==Boolean(songFm)) {
    for (const id of held.keys()) release(id);
    panel.releaseAll();
  }
  songPaused=paused;
  x1.monitor(data?.psg,paused || Boolean(data?.ended));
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
    followSongPresets(data);
  } else {songFm=null; songMasks=null;previousSongVoice=null;}
  if (paused || data?.ended || !data) checkpointProject();
  $('saveCh').disabled = false;
  $('opmFiles').inert = $('saveCh').disabled;
  const pcm=data?.pcm;
  const hadPcm=songHasPcm;
  songHasPcm=Boolean(pcm);
  $('sampleFiles').inert=songHasPcm;
  $('samplePreset').disabled=songHasPcm;
  if (pcm?.sample?.length && (paused || data.ended)) {
    if (!(data.ended && paused && pausedSample)) pausedSample=editableSample({
      bytes:pcm.sample,clock:pcm.clock,divisor:pcm.divisor,pan:pcm.pan,flags:pcm.flags,range:pcm.range
    });
  } else if (data) pausedSample=null;
  if (!data && pausedSample && hadPcm) {
    loadCapture(null,()=>!songHasPcm,pausedSample).catch(fail);
  }
  livePcm=pcm;
  $('pcmBits').disabled=Boolean(pcm && !pausedSample);
  if (pcm && !pausedSample) renderPcmParameters(pcm,true);
  else if (pcm && pausedSample) renderSample(pausedSample);
  else if (hadPcm) renderSample(localSample);
  $('pcmRange').hidden=Boolean(pcm && !pausedSample);
  $('saveSample').hidden=Boolean(pcm && !pausedSample);
  $('songPcm').hidden=!pcm;
  if (!pcm) $('pcmSongState').textContent='';
  $('sampleControls').hidden=Boolean(pcm && !pausedSample);
  $('pickWav').hidden=Boolean(pcm);
  $('fmSongState').hidden=!songFm;
  if (songFm) $('fmSongState').textContent=paused?'Song paused · play the selected CH':'Song live';
  // Channel selection stays available while the song owns the parameter values.
  $('fm').querySelector('.voice-pages').inert=false;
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
