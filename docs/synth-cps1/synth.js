import {setupReference} from './reference-panel.js';
import {postEffect5,postFmSequence,postSequence,sequenceClock,endOkiSequence} from './timed-audio.js';
import {setupSequencer} from './sequencer/panel.js';
import {arrangeVoiceSections} from './voice-tabs.js';
import {setupSynthMenu} from '../synth/synth_menu.js';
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
import {decodeSongSample} from './song-samples.js';
import {displaySample,inspectBank} from './sample-view.js';
import {createSynthProjectStore} from '../synth/synth_project_store.js';
import {fetchSample,setupSampleRomCreator} from '../synth/sample_rom_creator.js';
import {makeAudioBank} from './audio-bank.js';
import {setupFiles} from './files.js';
import {createKit,samples} from './kit.js';

const $ = id => document.getElementById(id);
const example = `// Edit the riff and press Apply to change the next cycle.
setBpm(132);
liveLoop('round', async () => {
  for (const note of ['C3', 'G3', 'Bb3', 'C4']) {
    opm.noteOn(0, note);
    oki.play(0, 0, 2);
    await beat(0.5);
    opm.keyOff(0);
    oki.play(1, 1, 4);
    await beat(0.5);
  }
});`;
const startupStatus=$('startupStatus');
const scripts=Array.from($('codeFile').options).slice(1).map(option=>option.value);
const scores=['duet','bass-and-drums','fm-bend','oki-hit','fm-hit','mixed-hit'];
let loaded=0;
function showLoadCount(){
  startupStatus.textContent='Loading examples… '+loaded+' / '+(scripts.length+scores.length);
}
async function loadExample(url,path) {
  const response=await fetch(new URL(url,import.meta.url));
  if(!response.ok)throw Error('Could not load '+path);
  const text=await response.text();
  loaded++;
  if(startupStatus.isConnected && $('startupMeter'))showLoadCount();
  return [path,text];
}
showLoadCount();
const [codeEntries,scoreEntries]=await Promise.all([
  Promise.all(scripts.map(path=>loadExample('.'+path,path))),
  Promise.all(scores.map(name=>loadExample('./sequencer/'+name+'.seq','/sequences/'+name+'.seq')))
]);
const defaults=new Map([['/index.js',example],...codeEntries]);
const sequences=new Map(scoreEntries);
startupStatus.textContent='Opening project…';
let initialCode=new Map(defaults);
try{
  const saved=localStorage.getItem('cps1.scripts.v2');
  if(saved){
    const code=new Map(JSON.parse(saved));
    if(code.has('/index.js')&&[...code].every(([p,v])=>/^\/.*\.m?js$/i.test(p)&&typeof v==='string'))initialCode=code;
  }else for(const path of defaults.keys()){
    const key=path==='/index.js'?'cps1.code':'cps1.'+path.split('/').pop().replace(/\.js$/,'');
    const text=localStorage.getItem(key);if(text!==null)initialCode.set(path,text);
  }
}catch{}
const store=createSynthProjectStore({name:'tetorica-cps1-synth-files'});
const draft=await store.read().catch(()=>null);
startupStatus.textContent='Preparing instruments…';
setupSynthMenu({document,window});
$('chooseCassette').onclick = () => $('importCassette').click();
const status = message => { $('status').textContent = message; };
const fail = error => status(error.message ?? String(error));
const scope = createSynthOutputVisualizer({trace:'#a5df69',waveformMinRange:.04});
let audio, context, dirty = true, mode = 'waveform', worker, runId = 0;
let sampleRom = createKit(), rawOki = [];
const voiceMutes = Array(4).fill(false);
const muteButtons = [], mixerVoiceButtons = [];
const fmMutes = Array(8).fill(false);
const mix = {fm:{level:88,muted:false},pcm:{level:32,muted:false}};

// Mask only the stereo output enables. Preserve the patch, phase and envelopes.
function audibleRegister(register,value) {
  return [register,register >= 0x20 && register <= 0x27 && fmMutes[register-0x20] ? value & 0x3f : value];
}
function gainFor(source) {return source.muted ? 0 : source.level/100;}
const keyMasks = Array(8).fill(15);
const inspector = new Ym2151VoiceInspector({dispatch({method,args}) {
  if (method === 'writeRegister') opm.writeRegister(...args);
  if (method === 'forceKeyOff') opm.keyOff(args[0]);
  if (method === 'auditionKeyOn') opm.keyOn(args[0]);
}});
const opm = createYm2151RegisterClient((method,args) => {
  if (method !== 'writeRegister') throw Error('Unsupported OPM command');
  inspector.observeWrite(...args);
  audio?.fm.port.postMessage({method,args:audibleRegister(...args)});
  dirty = true;
});
const keyOn = opm.keyOn;
opm.keyOn = (ch,mask=keyMasks[ch]) => keyOn(ch,mask);
let autoChannel=true, nextChannel=0;
let observation=null, seqView=null, seqDirty=false;
let voicePage='Voice';
const autoHeld=new Map();
function editVoice(method,args,before) {
  if(seqView)return;
  if(observation){
    if(!observation.fm || !method.startsWith('set'))return;
    observation.fm.invoke(method,args);
    songNode.port.postMessage({fmEdit:{method,args}});
    dirty=true;return;
  }
  const editsPatch=method==='setVoice'||method==='setOperator'||method==='setLFO';
  const target=method==='setLFO'?panel.getSelectedChannel():args[0];
  if(editsPatch)before??=files.voiceBeforeEdit(target);
  const result=inspector.invoke(method,args);
  if(method==='setLFO')files.editLfo(target);
  if(editsPatch)files.recordEdit(target,before);
  if (autoChannel && ['setVoice','setOperator'].includes(method)) {
    for (const ch of new Set(autoHeld.values())) if (ch!==args[0]) inspector.invoke(method,[ch,...args.slice(1)]);
  }
  return result;
}
const panel = createPlaygroundYm2151VoicePanel({root:$('fm'),arrangeSections:sections=>arrangeVoiceSections(sections,{
  read:()=>(seqView?.monitors.masks ?? observation?.masks ?? keyMasks)[panel.getSelectedChannel()],
  toggle(bit) {
    if(seqView)return;
    const ch=panel.getSelectedChannel();
    if(observation){
      if(observation.fm){
        observation.masks[ch]^=bit;
        songNode.port.postMessage({keyMask:[ch,observation.masks[ch]]});
      }
      return;
    }
    const before=files.voiceBeforeEdit(ch);
    keyMasks[ch]^=bit;
    files.recordEdit(ch,before);
  },
},(ch,op,patch)=>editVoice('setOperator',[ch,op,patch]),page=>{
  voicePage=page;
  syncKeyChannels();
}),onChannelChange:()=>{autoChannel=false;dirty=true;syncKeyChannels();},createOperatorControl:createParamControl,invoke(method,args) {
  if (method === 'auditionOn') startAudio().catch(fail);
  return editVoice(method,args);
},onError:fail});
panel.setConnected(true);
$('opm-page-0').prepend($('fmPresetField'),$('fmDriver'));
$('fm').querySelector('.chip-channel-list').after($('showAllFmField'),$('fmOverview'));
for (let ch=0;ch<8;ch++) {
  opm.setPan(ch,true,true);
  opm.setAlgo(ch,4,2);
  for (let op=0;op<4;op++) opm.setOperator(ch,op,{
    mul:[2,1,3,1][op],tl:[38,26,32,17][op],ar:31,d1r:8,d1l:5,d2r:2,rr:9,
  });
}

function createFmBusEndpoint(bus) {
  return createYm2151Audio(context, bus, {processorName:'cps1-fm', workletUrl:new URL('./fm-worklet.js',import.meta.url)});
}
async function startAudio() {
  // Autoplay policies may require a gesture. Keep network and setup off this path.
  if (context.state !== 'running') await context.resume();
  if (!$('power').disabled) {
    $('power').disabled = true; $('power').textContent = 'Audio on'; status('Audio ready');
  }
}
async function prepareAudio() {
  context = new AudioContext();
  let fm;
  try {
    const master = context.createGain();
    master.gain.value = Number($('master').value)/100;
    const buses = {fm:context.createGain(),pcm:context.createGain()};
    [fm] = await Promise.all([
      createFmBusEndpoint(buses.fm),
      context.audioWorklet.addModule(new URL('./oki-worklet.js',import.meta.url)),
    ]);
    fm.port.postMessage({fmMutes});
    fm.port.onmessage=({data})=>{
      if(timedReply(data))return;
      if(data.timedWrites){
        for(const [r,v] of data.timedWrites)inspector.observeWrite(r,v);
        opm._adoptState({registers:inspector.registers});
        dirty=true;
      }
    };
    for (const [id,bus] of Object.entries(buses)) {
      bus.gain.value = gainFor(mix[id]); bus.connect(master);
    }
    const pcm = new AudioWorkletNode(context,'cps1-oki',{numberOfInputs:0,outputChannelCount:[2]});
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(new Error('MSM6295 initialization timed out')),15000);
      pcm.onprocessorerror=()=>{clearTimeout(timer);reject(new Error('MSM6295 worklet failed'));};
      pcm.port.onmessage=({data})=>{
        if(!data.romReady)return;
        clearTimeout(timer);
        pcm.onprocessorerror=null;
        resolve();
      };
      pcm.port.postMessage({rom:sampleRom,notifyReady:true});
    });
    pcm.port.onmessage = ({data}) => {
      if(timedReply(data)||observation)return;
      if(data.commands){if(worker)$('command').value=data.commands.map(hex).join(' ');}
      else showBusy(data.status,data.samples);
    };
    pcm.connect(buses.pcm); master.connect(context.destination);
    scope.connect(context,[master]);
    const meters=Object.values(buses).map(bus=>{
      const meter=context.createAnalyser();meter.fftSize=2048;
      bus.connect(meter);
      return meter;
    });
    audio = {fm,pcm,master,buses,meters};
    const state = inspector.read();
    const writes = [];
    state.registers.forEach((value,r) => {
      if (r >= 0x0f && r !== 0x19) writes.push(audibleRegister(r,value));
    });
    writes.push([0x19,state.lfo.amDepth],[0x19,128|state.lfo.pmDepth]);
    state.channels.forEach(({channel,keyMask}) => {if (keyMask) writes.push([8,channel|(keyMask<<3)]);});
    fm.port.postMessage(writes.map(args => ({method:'writeRegister',args})));
    pcm.port.postMessage({voiceMutes});
    if (rawOki.length) pcm.port.postMessage({commands:rawOki});
    rawOki = [];
  } catch (error) {
    fm?.dispose(); audio = null;
    await context.close(); throw error;
  }
}
$('power').onclick = () => startAudio().catch(fail);
$('master').oninput = () => {
  $('volume').value = $('master').value+'%';
  if (audio) audio.master.gain.setTargetAtTime(Number($('master').value)/100,context.currentTime,.01);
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
const overview=$('fmOverview');
const showAllControls=[$('showAllFm'),$('settingShowAllFm')];
const renderOverview=createChannelOverview(overview,Array.from({length:8},(_,i)=>ym2151Routing(i)),ch=>panel.selectChannel(ch));
function showAllChannels(on){
  for(const input of showAllControls)input.checked=on;
  overview.hidden=!on;
  dirty=true;
}
try {showAllChannels(localStorage.getItem('cps1.showAllFm')==='true');} catch {}
for(const input of showAllControls)input.onchange=()=>{
  showAllChannels(input.checked);
  try {localStorage.setItem('cps1.showAllFm',String(input.checked));} catch {}
  input.blur();
};
const chipTabs=['fm','pcm'].map(id=>document.querySelector('[data-tab="'+id+'"]'));
const meterSamples=new Float32Array(2048), litUntil=[0,0];
let nextMeterRead=0;
let files;
function draw() {
  const now=performance.now();
  if(audio && now>=nextMeterRead){
    nextMeterRead=now+32;
    audio.meters.forEach((meter,i)=>{
      meter.getFloatTimeDomainData(meterSamples);
      if (meterSamples.some(value=>Math.abs(value)>0.0001)) litUntil[i]=now+110;
      chipTabs[i].toggleAttribute('data-chip-active',context.state==='running' && Number($('master').value)>0 && now<litUntil[i]);
    });
  }
  if(seqDirty) {seqDirty=false;updateSequenceView();}
  if (dirty && (!observation || !$('fm').hidden)) {
    const source=observation ? observation.fm ?? observation.idleFm : seqView?.monitors.inspector ?? inspector;
    if (source) {
      const state=source.read();
      panel.update(state);
      if(!overview.hidden && !$('fm').hidden)renderOverview('ym2151',state);
    }
    $('fmDriver').hidden=!!(seqView||observation);
    files?.refreshDriver();
    syncKeyChannels();dirty=false;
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
let pcmKeyboard=false;
function sequenceAudio(positions) {
  let seqFm, seqStarting, seqPcm, seqRom, seqEpoch = 0, clock;
  const frame=(ms,writes,okiIdleGap)=>Number.isFinite(ms) ? (clock??=sequenceClock(context)).frame(ms,writes,okiIdleGap) : undefined;
  return {
    frame,
    planned:ms=>clock?.planned(ms),
    renderFrame:()=>Math.round(context.currentTime*context.sampleRate),
    leadMs(ms){
      const target=clock?.planned(ms);
      return Number.isFinite(target) && context.state==='running' ? target*1000/context.sampleRate-context.currentTime*1000 : 0;
    },
    async prepare() {
      await startAudio();
      if (!seqFm) {
        seqStarting ??= createFmBusEndpoint(audio.buses.fm)
          .then(endpoint => {
            seqFm=endpoint;
            endpoint.port.onmessage=({data})=>{
              if(data.fmEffects5)positions?.([],data.ticket,{fmEffects5:data.fmEffects5});
            };
          }).finally(() => { seqStarting = null; });
        await seqStarting;
      }
      return seqFm.port;
    },
    async prepareOki(rom) {
      await startAudio();
      if (!seqPcm) {
        seqPcm = new AudioWorkletNode(context,'cps1-oki',{numberOfInputs:0,outputChannelCount:[2]});
        seqPcm.port.onmessage = ({data}) => {
          if(data.retired!==undefined && data.epoch===seqEpoch)
            seqFm?.port.postMessage({commands:[],fmEffect5:{retired:data.retired}});
          if (data.voices && data.epoch === seqEpoch) positions?.(data.voices,data.ticket,data.local);
        };
        seqPcm.connect(audio.buses.pcm);
      }
      if (seqRom !== rom) {
        seqPcm.port.postMessage({rom,epoch:++seqEpoch});
        seqRom = rom;
      }
      return seqPcm.port;
    },
    pause(paused) {
      const sequenceShift=clock?.pause(paused);
      seqPcm?.port.postMessage({auditionPaused:paused,sequenceShift});
      seqFm?.port.postMessage({auditionPaused:paused,sequenceShift});
      return sequenceShift;
    },
    stopOki(byte) {
      if (!seqPcm) return false;
      seqPcm.port.postMessage({commands:[byte]});
      return true;
    },
    finishFm(ms) {
      if(seqFm)postSequence(seqFm.port,{method:'allNotesOff'},frame(ms));
    },
    stop(ms) {
      const at=clock?.frame(ms);
      if(seqFm)postSequence(seqFm.port,{method:'allNotesOff'},at);
      if(seqPcm){
        if(!Number.isFinite(at))seqEpoch++;
        endOkiSequence(seqPcm.port,at,seqEpoch);
      }
      clock?.reset();
    }
  };
}
const sequencer = setupSequencer($,sequenceAudio((voices,ticket,local)=>sequencer.positions(voices,ticket,local)),()=>{seqDirty=true;});
const codeAudio = sequenceAudio((voices,ticket,local)=>{
  if (ticket && codePorts) {
    const busy=voices.reduce((mask,v,i)=>v.playing ? mask|(1<<i) : mask,0);
    worker?.postMessage({okiReport:{ticket,busy,local}});
  }
});
let codePorts, sequencePoll=0;
// After a UI stall the worker request can overtake queued OKI reports.
// Wait for the same port to forward current status before replying.
function pollSequenceOki(port) {
  const poll=++sequencePoll;
  return new Promise(resolve=>{
    const timeout=setTimeout(done,32);
    function done(){
      clearTimeout(timeout);
      port.removeEventListener('message',receive);
      resolve();
    }
    function receive({data}){
      if(data.sequencePolled===poll)done();
    }
    port.addEventListener('message',receive);
    port.postMessage({sequencePoll:poll});
  });
}
function stopCodeSequence(ms) {
  codePorts = null;
  codeAudio.pause(false);
  codeAudio.stop(ms);
}
async function handleSequence(id, data) {
  const {action,request} = data;
  try {
    let value;
    if (action === 'read') value = files.readSequenceFile(data.path,data.kind);
    else if (action === 'leadMs') {
      if(codePorts && codeAudio.leadMs(data.at)<=0)await pollSequenceOki(codePorts.oki);
      value=codeAudio.leadMs(data.at);
    }
    else if (action === 'prepare') {
      const [fm,oki] = await Promise.all([codeAudio.prepare(),codeAudio.prepareOki(data.bank)]);
      if (id !== runId) return;
      codePorts = {fm,oki};
    } else if (action === 'stop') stopCodeSequence(data.at);
    else if (action === 'finishFm') codeAudio.finishFm(data.at);
    else if (action === 'pause') codeAudio.pause(data.paused);
    else if (action === 'effect5' && codePorts) {
      postEffect5(codePorts.fm,codePorts.oki,data.effect5);
    }
    else if (action === 'write' && codePorts) {
      const at=codeAudio.frame(data.at,data.writes,data.okiIdleGap);
      if (data.writes.length) postFmSequence(codePorts.fm,data.writes,at,data.commands,data.at,data.tiedLead);
      if (data.commands.length || data.loops) postSequence(codePorts.oki,{commands:data.commands,ticket:data.ticket,loops:data.loops,retries:data.retries,groupStop:data.groupStop,oneShot:data.oneShot,requests5:data.requests5,passTiming5:data.passTiming5},at);
    }
    if (request && id === runId) worker?.postMessage({sequenceReply:request,value});
  } catch (error) {
    if (id !== runId) return;
    if (request) worker?.postMessage({sequenceReply:request,failure:error.message});
    else { stopRun(); fail(error); }
  }
}
// The score owns its registers and sample bank. Never apply them to Files.
let shownRom, shownPhrase, seqVoice;
const pcmKeys='fghj';
const seqKeys=[...pcmKeys].map((key,voice)=>{
  const button=document.createElement('button');
  button.textContent='V'+(voice+1)+' · '+key.toUpperCase();
  button.onclick=()=>{seqVoice=voice;seqDirty=true;};
  $('seqVoiceKeys').append(button);
  return button;
});
$('seqFmView').querySelector('details').ontoggle=()=>{seqDirty=true;};
function updateSequenceView(){
  const follow=main.dataset.mode==='sequencer' || !$('sequence').hidden;
  const next=follow && !observation ? sequencer.chipView() : null;
  if(!next && !seqView)return;
  if(!next || next.playing)for(const [id,note] of held)if(note.preview)release(id);
  if(Boolean(next)!==Boolean(seqView)){
    $('seqFmView').hidden=$('seqPcmView').hidden=!next;
    $('pcmEditor').hidden=Boolean(next);
    $('fmPresetField').hidden=Boolean(next);
    for(const item of $('fm').querySelectorAll('.param-control,table button,.chip-section input,.chip-section select,.opm-envelope-editor canvas,.voice-tools > button:nth-of-type(2),[data-key-channel="-1"]'))
      item.inert=Boolean(next);
    if(observation)setSongView(true);
    shownRom=null;seqVoice=undefined;
    dirty=true;
  }
  seqView=next;
  if(!next)return;
  const {monitors,rom,playing,paused}=next;
  const label='Sequencer · '+(playing?'Playing':paused?'Paused':next.ended?'End':'Step');
  for(const el of document.querySelectorAll('.seqChipLabel')){
    const text=label+(playing?' · Read only':' · Keyboard audition');
    if(el.textContent!==text)el.textContent=text;
  }
  monitors.refreshChips();
  if(!$('fm').hidden)dirty=true;
  if($('pcm').hidden)return;
  const voices=monitors.voices;
  if(seqVoice===undefined){
    const first=voices.findIndex(v=>v.playing);
    const last=first>=0 ? first : voices.findIndex(v=>v.count);
    if(last>=0)seqVoice=last;
  }
  seqKeys.forEach((button,i)=>{
    button.setAttribute('aria-pressed',String(i===seqVoice));
    button.dataset.sounding=String(!!voices[i]?.playing);
  });
  const current=voices[seqVoice];
  const sample=current?.count ? current.sample : null;
  if(shownRom!==rom || shownPhrase!==sample){
    shownRom=rom;shownPhrase=sample;
    if(sample!=null)displaySample($('seqWave'),$('seqRange'),rom,sample);
    else {$('seqWave').hidden=true;$('seqRange').textContent='No sample on this voice';}
  }
}
function renderWorkspace() {
  const synth = main.dataset.mode === 'synth';
  const sequence = main.dataset.mode === 'sequencer';

  $('seqMode').setAttribute('aria-pressed', String(sequence));
  $('performanceTabs').hidden = !synth;
  $('sourceTabs').setAttribute('aria-label',synth ? 'Sound chips' : sequence ? 'Sequencer workspace' : 'Code workspace');
  $('synthMode').setAttribute('aria-pressed',String(synth));
  $('codeMode').setAttribute('aria-pressed',String(!synth && !sequence));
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
  updateSequenceView();
  const wasPcm=pcmKeyboard;
  pcmKeyboard=!$('pcm').hidden || (!synth && lastCodeChip==='pcm');
  if(wasPcm !== pcmKeyboard) for(const id of held.keys()) release(id);
  $('keyboardPanel').classList.toggle('pcm-keys',pcmKeyboard);
  $('pcmKeysHint').hidden=!pcmKeyboard;
  $('keyChannels').hidden=$('fretboardControls').hidden=pcmKeyboard;
  dirty=true;
  panel.setVisible(!$('fm').hidden);
  if (!$('sequence').hidden) sequencer.open();
  files?.layoutCode();
  syncKeyChannels();
}
function changeMode(mode) {
  main.dataset.mode = mode;
  const tab = id => tabs.find(button => button.dataset.tab === id);
  const keyboard = tab('keyboardPanel'), sequence = tab('sequence'), code = tab('code');
  if (mode === 'synth') {
    synthView.performance = 'keyboardPanel';
    $('performanceTabs').append(keyboard,sequence,code);
  } else {
    if (mode === 'code') setFilesOpen(true);
    if (['fm','pcm'].includes(synthView.source)) lastCodeChip = synthView.source;
    $('sourceTabs').prepend(sequence);
    if (mode === 'code') $('sourceTabs').prepend(code);
    else $('performanceTabs').append(code);
    $('sourceTabs').append(keyboard);
    codeView = mode === 'code' ? 'code' : 'sequence';
  }
  renderWorkspace();
}
$('seqMode').onclick = () => changeMode('sequencer');
$('synthMode').onclick = () => changeMode('synth');
$('codeMode').onclick = () => changeMode('code');
for (const tab of tabs) tab.onclick = () => {
  const id = tab.dataset.tab;
  if (main.dataset.mode === 'sequencer' && id === 'code') return changeMode('code');
  if(id==='pcm' || id==='fm')lastCodeChip=id;
  if (main.dataset.mode !== 'synth') codeView=id;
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

const hex = n => '0x'+n.toString(16).toUpperCase().padStart(2,'0');
function limit(value,max,name) {
  if (!Number.isInteger(value) || value<0 || value>max) throw RangeError(name+' must be 0–'+max);
  return value;
}
let writingCode=false;
function write(...bytes) {
  bytes.forEach(b => limit(b,255,'Command'));
  if (audio) audio.pcm.port.postMessage({commands:bytes,code:writingCode}); else rawOki.push(...bytes);
  if(!writingCode)$('command').value = bytes.map(hex).join(' ');
}
const oki = {
  write:byte => write(byte),
  play(voice,sample,attenuation=2) {
    write(128|limit(sample,127,'Sample'), (16<<limit(voice,3,'Voice'))|limit(attenuation,15,'Attenuation'));
  },
  stop(voice) {write(8<<limit(voice,3,'Voice'));},
  setVoiceMuted(voice,muted) {
    limit(voice,3,'Voice');
    if (typeof muted !== 'boolean') throw TypeError('Muted must be true or false');
    voiceMutes[voice] = muted;
    muteButtons[voice].setAttribute('aria-pressed',String(muted));
    mixerVoiceButtons[voice].setAttribute('aria-pressed',String(!muted));
    audio?.pcm.port.postMessage({voiceMutes});syncSongMutes();
  },
};
function showBusy(value,ids=[]) {
  let playing=0;
  $('busy').value = hex(value);
  $('hitPad').dataset.sounding=String(Boolean(value & 8));
  $('hitPad').textContent='Hit · Voice 4'+(value & 8 ? ' ●' : '');
  document.querySelectorAll('.lamp').forEach((lamp,i) => {
    const active = Boolean(value & (1<<i));
    if(active)playing++;
    const sample=ids[i],name=sample==null?'':slotName(sample);
    lamp.title='Voice '+(i+1)+(name?' · '+(active?'Playing ':'Last ')+name:'');
    lamp.classList.toggle('on',active);
  });
  $('voiceCount').textContent=playing+' / 4 voices playing';
}
let sampleNames=[],selectedSlot=0;
const voicePickers=[],voiceIds=[];

function slotName(id){return !observation && sampleNames[id]?id+' · '+sampleNames[id]:String(id);}
function voiceSample(voice){return voiceIds[voice]<0?selectedSlot:voiceIds[voice];}
let sampleAttenuation=2;
let codeSamples=[];
function syncCodeSamples(){
  audio?.pcm.port.postMessage({codeSamples:Array.from(codeSamples,id=>id===-1?selectedSlot:id)});
}
const attenuationControl=createParamControl({label:'Attenuation',min:0,max:15,step:1,value:sampleAttenuation,
  onChange:value=>{
    if(observation)setSongAttenuation(value);
    else {
      sampleAttenuation=value;
      if(worker){audio.pcm.port.postMessage({codeAttenuation:value});}
    }
  },
});
$('attenuation').append(attenuationControl.element);
function setSongAttenuation(value){
  observation.attenuation=value;
  songNode.port.postMessage({attenuation:value});
  $('followAttenuation').hidden=value==null;
  attenuationControl.updateVisual(value??observation.oki?.sourceAttenuation??0);
}
$('followAttenuation').onclick=()=>setSongAttenuation(null);
const slotControl=createParamControl({label:'Sample slot',min:0,max:127,step:1,value:0,onChange:selectSlot});
$('slotControl').append(slotControl.element);
const slotButtons=Array.from({length:128},(_,id)=>{
  const button=document.createElement('button');
  button.textContent=id;button.setAttribute('aria-pressed','false');button.onclick=()=>selectSlot(id);
  $('sampleSlots').append(button);return button;
});
function selectSlot(id){
  slotButtons[selectedSlot].setAttribute('aria-pressed','false');
  selectedSlot=id;
  slotButtons[id].setAttribute('aria-pressed','true');
  slotControl.updateVisual(id);
  const filled=slotButtons[id].dataset.filled==='true';
  $('deleteSlot').disabled=!filled;
  $('selectedSample').textContent=filled?slotName(id):id+' · Empty';
  displaySample($('sampleWave'),$('sampleRange'),observation ? observation.rom : sampleRom,id,observation?.rate);
  if(observation){stopPreview();syncPreview();syncSongAssignments();}
  else if(worker && codeSamples.includes(-1))syncCodeSamples();
}
$('deleteSlot').onclick=()=>{try{files.deleteSample(selectedSlot);}catch(error){fail(error);}};
$('writeSlot').onclick=()=>$('slotAudio').click();
$('slotAudio').onchange=async()=>{
  const input=$('slotAudio'),file=input.files[0];input.value='';
  if(file)try {await files.loadSampleFile(file,selectedSlot);} catch(error){fail(error);}
};
function showSlots(rom,selected,rate=1000000/132) {
  const {ids,usedBytes}=inspectBank(rom);
  const occupied=new Set(ids);
  for(const [id,button] of slotButtons.entries()){
    button.dataset.filled=String(occupied.has(id));
    button.title=occupied.has(id)?slotName(id):id+' · Empty';
    button.setAttribute('aria-label',button.title);
  }
  $('bankInfo').textContent=ids.length+' / 128 samples · ROM '+usedBytes.toLocaleString('en-US')+' / 262,144 bytes · '+(rate/1000).toFixed(2)+' kHz';
  selectSlot(selected);
}
function chooseSamples(names,assignments=[],selected=0) {
  sampleNames=names;showSlots(sampleRom,selected);
  $('hitPad').disabled=names[3]!=='Arcade hit';
  for(const [voice,picker] of voicePickers.entries()){
    voiceIds[voice]=assignments[voice]??-1;
    picker.updateVisual(voiceIds[voice]);
  }
}
$('hitPad').onclick=()=>{
  oki.play(3,3,sampleAttenuation);startAudio().catch(fail);
};
for (let i=0;i<4;i++) {
  const row = document.createElement('div'); row.className = 'bar';
  const lamp=document.createElement('button');
  lamp.className='lamp';lamp.textContent='Voice '+(i+1);
  lamp.setAttribute('aria-label','Mute Voice '+(i+1));lamp.setAttribute('aria-pressed','false');
  lamp.onclick=()=>oki.setVoiceMuted(i,!voiceMutes[i]);muteButtons.push(lamp);
  const picker=createParamControl({label:'Voice '+(i+1)+' sample',min:-1,max:127,step:1,value:0,showLabel:false,
    formatValue:id=>id<0?'Follow':String(id),onChange:id=>{
      if(observation){
        observation.assignments[i]=id;
        syncSongAssignments();
      }else {files.assignSample(i,id);voiceIds[i]=id;
        if(worker){codeSamples[i]=id;syncCodeSamples();}}
    },
  });
  voicePickers.push(picker);
  row.append(lamp,picker.element);$('voices').append(row);
}
chooseSamples(samples,[0,1,2,3]);
function toggleButton(text,label,pressed,click) {
  const button = document.createElement('button');
  button.textContent=text; button.setAttribute('aria-label',label);
  button.setAttribute('aria-pressed',String(pressed)); button.onclick=click;
  return button;
}
for (const [id,name,mutes] of [['fm','YM2151',fmMutes],['pcm','MSM6295',voiceMutes]]) {
  const group = document.createElement('fieldset'), legend = document.createElement('legend');
  legend.textContent=name;
  const row = document.createElement('div'), channels = document.createElement('div');
  row.className=channels.className='bar';
  const source = mix[id], slider=document.createElement('input'), value=document.createElement('output');
  Object.assign(slider,{type:'range',min:'0',max:'480',value:String(source.level)});
  slider.setAttribute('aria-label',name+' volume'); value.value=source.level+'%';
  function apply() {
    if (audio) audio.buses[id].gain.setTargetAtTime(gainFor(source),context.currentTime,.01);
  }
  slider.oninput=()=>{source.level=Number(slider.value);value.value=slider.value+'%';apply();};
  const mute=toggleButton('Mute','Mute '+name,false,()=>{
    source.muted=!source.muted; mute.setAttribute('aria-pressed',String(source.muted));apply();
  });
  row.append(slider,value,mute);
  mutes.forEach((_,i)=>{
    const label=(id==='fm'?'CH':'Voice ')+(i+1);
    const button=toggleButton(label,name+' '+label+' on',true,()=>{
      if (id==='pcm') return oki.setVoiceMuted(i,!mutes[i]);
      mutes[i]=!mutes[i];syncSongMutes();
      button.setAttribute('aria-pressed',String(!mutes[i]));
      audio?.fm.port.postMessage({fmMutes});
      const register=0x20+i;
      audio?.fm.port.postMessage({method:'writeRegister',args:audibleRegister(register,inspector.read().registers[register])});
    });
    if (id==='pcm') mixerVoiceButtons.push(button);
    channels.append(button);
  });
  group.append(legend,row,channels); $('mixer').append(group);
}
showBusy(0xf0);
let romRevision = 0, synthRomLabel=$('romName').textContent;
function installRom(bytes,names,label,assignments,extended=false,slot=null) {
  synthRomLabel=label;
  romRevision++; sampleRom = bytes; rawOki = [];
  audio?.pcm.port.postMessage({rom:bytes,extended}); audio?.pcm.port.postMessage({voiceMutes}); chooseSamples(names,assignments,slot??(extended?selectedSlot:0)); $('romName').textContent = label;
}
$('importRom').onclick=()=>$('rom').click();
$('rom').onchange = async () => {
  const file = $('rom').files[0], revision = ++romRevision;
  if (!file) return;
  try {
    if (file.size < 8 || file.size > 0x40000) throw Error('Choose a single MSM6295 ROM bank (8 bytes to 256 KiB).');
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (revision === romRevision) files.addBank(bytes,Array(128).fill('ROM sample'),file.name);
  } catch (error) {fail(error);}
};
$('restore').onclick = () => {romRevision++; $('rom').value=''; files.restoreKit();};

function keyboardChannel() {
  if (autoChannel && voicePage==='Noise' && !$('fm').hidden && !observation) return 7;
  return autoChannel?-1:panel.getSelectedChannel();
}
function syncKeyChannels() {
  const target=autoChannel && !seqView?-1:panel.getSelectedChannel();
  if(!overview.hidden) for(const button of overview.querySelectorAll('[data-overview-channel]'))
    button.setAttribute('aria-pressed',String(Number(button.dataset.overviewChannel)===target));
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
let repeatMode='normal';
const repeatTimes={on:125,off:10};
function keyGate(note,on){
  if(note.song){
    note.song.port.postMessage({keyboardFm:on ? {channel:note.ch,midi:note.midi,id:note.id} : {channel:note.ch,id:note.id}});
  } else if(on) inspector.invoke('auditionOn',[note.ch,note.midi,note.id]);
  else inspector.invoke('auditionOff',[note.ch,note.id]);
  note.sounding=on;
}
function scheduleRepeat(note){
  clearTimeout(note.timer);
  if(!note.sounding && (repeatMode!=='on-off' || !repeatTimes.off)) keyGate(note,true);
  if(repeatMode==='normal') return;
  note.timer=setTimeout(()=>{
    if(held.get(note.id)!==note)return;
    try {
      keyGate(note,!(note.sounding && repeatMode==='on-off' && repeatTimes.off>0));
      scheduleRepeat(note);
    } catch(error){release(note.id);fail(error);}
  },note.sounding?repeatTimes.on:repeatTimes.off);
}
function holdFm(id,ch,midi,song=null){
  for(const previous of held.values()){
    if(previous.ch===ch)release(previous.id);
  }
  const note={id,ch,midi,song,sounding:false,timer:null};
  keyGate(note,true);
  held.set(id,note);
  scheduleRepeat(note);
}
function refreshRepeat(){
  for(const note of held.values())if(!note.preview && note.voice===undefined)scheduleRepeat(note);
  for(const button of $('fmTremolo').querySelectorAll('[data-repeat]'))
    button.setAttribute('aria-pressed',String(button.dataset.repeat===repeatMode));
  for(const phase of ['on','off']){
    const root=$(phase==='on'?'repeatOn':'repeatOff');
    for(const button of root.querySelectorAll('button'))
      button.disabled=repeatMode==='normal' || (phase==='off' && repeatMode!=='on-off');
  }
}
for(const phase of ['on','off']){
  const control=createParamControl({label:'Key '+phase+' time in milliseconds',showLabel:false,
    min:phase==='on'?20:0,max:2000,step:1,value:repeatTimes[phase],dragPixelsPerStep:1,wheelAdjust:false,
    onChange:value=>{repeatTimes[phase]=value;refreshRepeat();}});
  $(phase==='on'?'repeatOn':'repeatOff').append(control.element);
}
$('fmTremolo').addEventListener('mousedown',event=>event.preventDefault());
for(const button of $('fmTremolo').querySelectorAll('[data-repeat]'))
  button.onclick=()=>{repeatMode=button.dataset.repeat;refreshRepeat();};
refreshRepeat();
// Separate preview ports keep paused envelopes, ROM cursors and the user's patch intact.
const previewAudio=sequenceAudio();
async function auditionSequence(id,entry){
  const {monitors,rom}=seqView;
  const voice=pcmKeyboard ? pcmKeys.indexOf(entry.key) : undefined;
  const ch=pcmKeyboard ? undefined : panel.getSelectedChannel();
  const sample=monitors.voices[voice];
  if(pcmKeyboard && !sample?.count)return;
  if(!pcmKeyboard && !monitors.masks[ch])return;
  for(const old of held.values())if(pcmKeyboard ? old.voice===voice : old.ch===ch)release(old.id);
  const note={id,ch,voice,preview:true};
  held.set(id,note);
  try{
    if(voice!==undefined){
      seqVoice=voice;seqDirty=true;
      const port=await previewAudio.prepareOki(rom);
      if(held.get(id)!==note)return;
      note.stop=()=>port.postMessage({commands:[8<<voice]});
      port.postMessage({voiceMutes});
      port.postMessage({commands:[8<<voice,128|sample.sample,(16<<voice)|sample.attenuation]});
    }else{
      const port=await previewAudio.prepare();
      if(held.get(id)!==note)return;
      const chip=createYm2151RegisterClient((method,args)=>port.postMessage({method,args:audibleRegister(...args)}));
      const {registers,lfo}=monitors.inspector.read();
      note.stop=()=>chip.keyOff(ch);
      for(const r of [15,24,27])chip.writeRegister(r,registers[r]);
      chip.writeRegister(25,lfo.amDepth);
      chip.writeRegister(25,128|lfo.pmDepth);
      for(let r=32+ch;r<256;r+=8)chip.writeRegister(r,registers[r]);
      chip.setNote(ch,entry.midi);
      chip.keyOn(ch,monitors.masks[ch]);
    }
  }catch(error){if(held.get(id)===note)release(id);fail(error);}
}
function press(id,entry) {
  if (held.has(id)) return;
  if(seqView){
    if(!seqView.playing)auditionSequence(id,entry).catch(fail);
    return;
  }
  if (pcmKeyboard) {
    try {
      const voice=pcmKeys.indexOf(entry.key);
      if(voice<0)return;
      for(const previous of held.values()){
        if(previous.voice===voice)release(previous.id);
      }
      if(observation?.oki){
        const seen=observation.oki.voices[voice];
        const assigned=observation.assignments[voice]??seen.sample??seen.requestedSample;
        const sample=assigned==null || assigned<0 ? selectedSlot : assigned;
        const level=observation.attenuation??observation.oki.sourceAttenuation??sampleAttenuation;
        songNode.port.postMessage({keyboardPcm:{voice,sample,level}});
        held.set(id,{id,voice,song:songNode});
        return;
      }
      oki.stop(voice);
      oki.play(voice,voiceSample(voice),sampleAttenuation);
      held.set(id,{id,voice});
      startAudio().catch(fail);
    } catch (error) {fail(error);}
    return;
  }
  try {opmPitchFromHz(noteToHz(entry.midi),observation?.fm?.clock()??opm.clock);}
  catch(error){fail(error);return;}
  if(observation?.fm){
    const channel=panel.getSelectedChannel();
    holdFm(id,channel,entry.midi,songNode);
    return;
  }
  let ch=keyboardChannel();
  if (ch<0) {
    ch=panel.getSelectedChannel();
    const channels=inspector.read().channels;
    const reserved=new Set([...held.values()].map(note=>note.ch));
    const free=Array.from({length:8},(_,i)=>(nextChannel+i)%8).find(i=>!channels[i].active&&!reserved.has(i));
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
  holdFm(id,ch,entry.midi);startAudio().catch(fail);
}
function release(id) {
  const note=held.get(id);
  if(note?.preview){note.stop?.();held.delete(id);return;}
  if(note?.voice!==undefined){
    if(note.song)note.song.port.postMessage({keyboardPcm:{voice:note.voice}});
    else oki.stop(note.voice);
  } else if(note){
    clearTimeout(note.timer);
    if(note.sounding)keyGate(note,false);
  }
  held.delete(id);autoHeld.delete(id);
}
buildKeyboard({root:$('keys'),rowDefs:layout.rowDefs,layoutEntries:layout.entries,showPitch:false,
  onPointerDown:(e,key) => press('pointer'+e.pointerId,layout.entries.find(entry => entry.key === key.key)),
  onPointerUp:e => release('pointer'+e.pointerId),onPointerCancel:e => release('pointer'+e.pointerId)});
Array.from(pcmKeys).forEach((key,voice)=>{
  const button=$('keys').querySelector('[data-key="'+key+'"]');
  const label=document.createElement('small');
  label.className='pcm-voice-label';label.textContent='Voice '+(voice+1);
  button.append(label);
});
refreshFretboard();
window.addEventListener('keydown',e => {
  if (main.inert || !$('sequence').hidden) return;
  if (e.defaultPrevented || e.isComposing || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target.closest('dialog,.monaco-editor,textarea,input:not([type=range]),select,[contenteditable=true]')) return;
  if(!pcmKeyboard && !e.target.closest('input,[role="tablist"],dialog') && ['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){
    e.preventDefault();
    if(e.key==='ArrowLeft'||e.key==='ArrowRight')shiftFretPosition(fretboard,e.key==='ArrowRight'?1:-1);
    else shiftStringWindowIndex(fretboard,e.key==='ArrowUp'?1:-1);
    refreshFretboard();return;
  }
  const entry = layout.entries.find(v => v.key === e.key.toLowerCase());
  if (entry && (!pcmKeyboard || pcmKeys.includes(entry.key))) {e.preventDefault();press(e.code,entry);}
});
window.addEventListener('keyup',e => release(e.code));
window.addEventListener('blur',() => {for (const id of held.keys()) release(id);});

let songNode, songRequest=0;
let pausedSong=null;
let previewNode, previewGain, selectedOkiVoice=0, sampleBuffer;
function stopPreview() {
  if (previewNode) {
    previewNode.onended=null;previewNode.stop();previewNode.disconnect();previewGain.disconnect();
    previewNode=null;
  }
  $('previewSongSample').textContent='Preview';
}
function syncPreview(){
  const index=pausedSong?.oki?.voices.findIndex(v=>v.sample===selectedSlot && v.bytes);
  selectedOkiVoice=index>=0?index:0;
  $('previewSongSample').hidden=!(index>=0);
}
const emptyRom=new Uint8Array();
function syncSongAssignments(){
  if(!observation.assignments.some(id=>id!=null))return;
  songNode?.port.postMessage({samples:observation.assignments.map(id=>id===-1?selectedSlot:id)});
  $('followVoices').hidden=false;
}
$('followVoices').onclick=()=>{
  observation.assignments.fill(null);
  songNode.port.postMessage({samples:observation.assignments});
  $('followVoices').hidden=true;
  showSongPcm(observation.song,observation.oki);
};
function showSongPcm(song,state){
  const bank=!state?.nmk && song.banks.find(b=>b.index===state?.bank);
  const rom=bank?.bytes ?? emptyRom;
  if(observation.rom!==rom || observation.rate!==state?.rate){
    observation.rom=rom;observation.rate=state?.rate;
    const path=song.bankPaths?.[bank?.index];
    const label=path?.split('/').pop() ?? (state?'No standalone ROM':'No MSM6295 in this VGM');
    $('romName').textContent=label;
    const list=$('romList');
    list.querySelector('[data-song-bank]')?.remove();
    if(!path || !Array.from(list.options).some(o=>o.value===path)){
      const option=new Option(label,'');option.dataset.songBank='';list.add(option);option.selected=true;
    }else list.value=path;
    showSlots(rom,selectedSlot,state?.rate);
  }
  const voices=state?.voices ?? [];
  const ids=voices.map(v=>v.sample ?? v.requestedSample);
  voicePickers.forEach((picker,i)=>picker.updateVisual(observation.assignments[i]??ids[i]??-1));
  const busy=voices.reduce((v,ch,i)=>v|(Number(ch.busy)<<i),0xf0);
  showBusy(busy,ids);
  $('command').value=state?.command==null?'—':hex(state.command);
  attenuationControl.updateVisual(observation.attenuation??state?.sourceAttenuation??0);
  voices.forEach((voice,i)=>{
    const detail=voice.requestedSample==null?'No request':'Last request '+voice.requestedSample+' · Attenuation '+voice.requestedAttenuation;
    muteButtons[i].title+=' · '+detail;
  });
  syncPreview();
}
$('previewSongSample').onclick=()=>{
  if (previewNode) {stopPreview();return;}
  const voice=pausedSong?.oki?.voices[selectedOkiVoice];
  if(!voice?.bytes)return;
  const {pcm}=decodeSongSample({...voice,attenuation:observation.attenuation??voice.attenuation},1);
  sampleBuffer=context.createBuffer(1,pcm.length,context.sampleRate);
  sampleBuffer.copyToChannel(pcm,0);
  previewNode=context.createBufferSource();previewGain=context.createGain();
  previewNode.buffer=sampleBuffer;
  previewNode.playbackRate.value=pausedSong.oki.rate/context.sampleRate;
  previewGain.gain.value=voiceMutes[selectedOkiVoice]?0:1;
  previewNode.connect(previewGain).connect(audio.buses.pcm);
  previewNode.onended=()=>{
    previewNode.disconnect();previewGain.disconnect();previewNode=null;
    $('previewSongSample').textContent='Preview';
  };
  $('previewSongSample').textContent='Stop preview';
  previewNode.start();
};
for (let ch=0;ch<8;ch++) $('songTarget').add(new Option('CH'+(ch+1),ch));
$('useSongVoice').onclick=()=>{
  const target=Number($('songTarget').value), ch=panel.getSelectedChannel();
  observation.copied.add(target);
  files.copySongVoice(target,observation.fm.read().channels[ch],observation.masks[ch]);
  status('Copied VGM CH'+(ch+1)+' to YM2151 CH'+(target+1));
};
function setSongView(active) {
  seqDirty=true;
  for(const node of $('pcmEditor').querySelectorAll('#romList,#importRom,#writeSlot,#deleteSlot,#chooseSamples,#restore'))node.inert=active;
  for(const picker of voicePickers)picker.element.inert=active && !observation?.oki;
  $('fmPreset').disabled=active && !observation?.fm;
  $('attenuation').inert=active && !observation?.oki;
  $('followAttenuation').hidden=true;
  $('followVoices').hidden=true;

  for(const node of $('fm').querySelectorAll('.param-control,table button,input,.opm-envelope-editor canvas'))node.inert=active && !observation?.fm;
  for(const node of $('fm').querySelectorAll('.voice-tools > button:nth-of-type(2),[data-key-channel="-1"]'))node.inert=active;
  dirty=true;
}
$('pauseSong').onclick=()=>{
  files?.flush();
  $('pauseSong').disabled=true;
  songNode?.port.postMessage({pause:true});
};
function syncSongMutes() {
  if (previewNode) previewGain.gain.value=voiceMutes[selectedOkiVoice]?0:1;
  songNode?.port.postMessage({fm:fmMutes,pcm:voiceMutes});}
function stopSong(keepSettings=false) {
  stopPreview();$('previewSongSample').hidden=true;sampleBuffer=null;
  if (observation) {
    for(const id of held.keys())release(id);
    const state=observation, currentSlot=selectedSlot;
    const keep=keepSettings===true;
    const {channel,auto,slot,bankPath,command}=state;
    observation=null;
    $('romList').querySelector('[data-song-bank]')?.remove();
    const pcm=keep && state.oki;
    const bankKept=pcm && !pcm.nmk && files.keepSongBank(state.bankPaths[pcm.bank],state.rom,
      pcm.voices.map((v,i)=>state.assignments[i]??v.sample??v.requestedSample??-1));
    if(bankKept)selectSlot(currentSlot);
    else {
      $('romList').value=bankPath;
      $('romName').textContent=synthRomLabel;
      chooseSamples(sampleNames,[...voiceIds],slot);
    }
    if(pcm)sampleAttenuation=state.attenuation??pcm.sourceAttenuation??sampleAttenuation;
    attenuationControl.updateVisual(sampleAttenuation);showBusy(0xf0);
    if(!pcm)$('command').value=command;
    if(keep && state.fm){
      const {channels,lfo,noise}=state.fm.read();
      for(const ch of channels){
        if(state.copied.has(ch.channel))continue;
        files.copySongVoice(ch.channel,ch,state.masks[ch.channel]);
        inspector.invoke('setPitch',[ch.channel,ch.keyCode,ch.keyFraction]);
      }
      inspector.invoke('setLFO',[lfo]);inspector.invoke('setNoise',[noise]);
    }else {panel.selectChannel(channel);autoChannel=auto;}
    if(keep)files.persist();
    setSongView(false);syncKeyChannels();
  }
  files?.flush();
  songRequest++;
  if (songNode) {
    songNode.port.onmessage=null;songNode.port.postMessage({stop:true});songNode.disconnect();
    songNode=null;
  }
  if (!$('stopSong').disabled) status('Stopped');
  $('stopSong').disabled=true;
  $('pauseSong').disabled=true;
  $('playSong').disabled=!$('songs').options.length;
  $('playSong').textContent='Play';
  $('songVoice').hidden=true;$('songTime').textContent='';pausedSong=null;
}
async function playSong(song) {
  if (pausedSong && songNode) {
    stopPreview();
    $('playSong').disabled=true;
    songNode.port.postMessage({pause:false});
    return;
  }
  stopRun();
  $('playSong').disabled=true;
  const request=songRequest;
  $('stopSong').disabled=false;
  try {
    await startAudio();
    if (request!==songRequest) return;
    const response=await fetch(new URL('../generated/ym2151_wasm.wasm',import.meta.url));
    if (!response.ok) throw Error('Could not load YM2151.');
    const [wasmBinary]=await Promise.all([response.arrayBuffer(),context.audioWorklet.addModule(new URL('./song-worklet.js',import.meta.url))]);
    if (request!==songRequest) return;
    songNode=new AudioWorkletNode(context,'cps1-song',{numberOfInputs:0,numberOfOutputs:2,outputChannelCount:[2,2],
      processorOptions:{bytes:song.bytes,wasmBinary}});
    songNode.connect(audio.buses.fm,0);songNode.connect(audio.buses.pcm,1);
    syncSongMutes();
    songNode.port.onmessage=({data})=>{
      if (request!==songRequest) return;
      if(data.editedFm){Object.assign(observation.fm,data.editedFm);dirty=true;return;}
      if (data.done) {stopSong(!data.error);status(data.error ?? 'Finished');return;}
      if (data.ready) {
        for(const id of held.keys())release(id);
        observation={song,assignments:Array(4).fill(null),bankPaths:song.bankPaths,copied:new Set(),channel:panel.getSelectedChannel(),auto:autoChannel,slot:selectedSlot,bankPath:$('romList').value,command:$('command').value,
          idleFm:data.fm ? null : new Ym2151VoiceInspector({}),
          fm:data.fm ? new Ym2151VoiceInspector({clock:data.clock,sampleRate:context.sampleRate,
            dispatch:({args})=>observation.fm.observeWrite(...args)}) : null,oki:data.oki};
        autoChannel=false;
        selectedOkiVoice=0;
        setSongView(true);
      }
      if (!observation) return;
      if(data.masks)observation.masks=data.masks;
      if (data.fm) {Object.assign(observation.fm,data.fm);dirty=true;}
      observation.oki=data.oki;
      if ('paused' in data){
        pausedSong=data.paused?data:null;
      }
      showSongPcm(song,data.oki);
      if (data.ready) {$('pauseSong').disabled=false;return;}
      if (data.playing) return;
      $('songVoice').hidden=!data.paused || !observation.fm;
      if (data.paused) $('songTarget').value=String(observation.channel);
      $('songTime').textContent=data.paused?data.seconds.toFixed(2)+' s':'';
      $('playSong').textContent=data.paused?'Resume':'Play';
      $('playSong').disabled=!data.paused;$('pauseSong').disabled=data.paused;
      status((data.paused?'Paused ':'Playing ')+song.name);
    };
    songNode.onprocessorerror=()=>{if (request===songRequest) {stopSong();status('VGM playback failed');}};
    status('Playing '+song.name);
  } catch(error) {if (request===songRequest) {stopSong();fail(error);}}
}
function timedReply(data){
  if(data.scheduleFailure){fail(data.scheduleFailure);return true;}
  if(!data.timedReply)return false;
  if(data.timedReply.run===runId)worker?.postMessage(data);
  return true;
}
function stopRun(keepSettings=false) {
  stopSong(keepSettings);
  $('applyCode').disabled=true;
  stopCodeSequence();
  runId++; worker?.terminate(); worker = null;
  audio?.fm.port.postMessage({clearTimeline:true});audio?.pcm.port.postMessage({clearTimeline:true});
  for(const id of held.keys())release(id);
  panel.releaseAll();autoHeld.clear();
  for (let ch=0;ch<8;ch++) opm.keyOff(ch);
  write(0x78);
}
$('stop').onclick = () => {stopRun(true);status('Stopped');};
$('run').onclick = async () => {
  if(!document.activeElement.closest('.monaco-editor,textarea'))$('run').focus({preventScroll:true});
  stopRun(true); const id = runId;
  try {
    const source = $('editor').value;
    await startAudio(); if (id !== runId) return;
    codeSamples=[];audio.pcm.port.postMessage({codeSamples:[],codeAttenuation:null});
    worker = new Worker(new URL('./code-worker.js',import.meta.url),{type:'module'});
    status('Running');
    worker.onmessage = ({data}) => {
      if (id !== runId) return;
      try {
        if(data.sequenceAction){handleSequence(id,data.sequenceAction);return;}
        if(data.timedRequest){
          const port=data.chip==='ym2151'?audio.fm.port:audio.pcm.port;
          port.postMessage({timedRequest:{run:id,seq:data.timedRequest},payload:data.payload});
          return;
        }
        if (data.error) throw Error(data.error);
        if(data.status){$('applyCode').disabled=false;status(data.status);return;}
        if(data.done){worker.terminate();worker=null;$('applyCode').disabled=true;status('Finished');return;}
        if(data.chip==='opm' && data.method==='loadVoice'){files.loadOpmVoice(...data.args);return;}
        const api = data.chip === 'opm' ? opm : oki;
        writingCode=true;
        try{api[data.method](...data.args);}finally{writingCode=false;}
      } catch (error) {stopRun();fail(error);}
    };
    worker.onerror = event => {stopRun();fail(event.message);};
    worker.postMessage({source,path:$('codeFile').value,voiceState:files.codeVoiceState()});
  } catch (error) {stopRun();fail(error);}
};

$('applyCode').onclick=()=>worker?.postMessage({source:$('editor').value,path:$('codeFile').value,apply:true,voiceState:files.codeVoiceState()});

const romCreator=setupSampleRomCreator({
  defaultName:()=>'samples.rom',
  build(entries,progress){
    return makeAudioBank(entries.map(({name,file})=>file??{
      name,arrayBuffer:async()=>(await fetchSample(name)).arrayBuffer()
    }),progress);
  },
  save(name,bank){
    if(/[/\\]/.test(name))throw Error('Enter a filename without a folder.');
    files.addBank(bank.bytes,bank.names,/\.rom$/i.test(name)?name:name+'.rom');
  }
});
files = setupFiles({showSnippet:setupReference($),sequencer,sequences,onBanksChanged:sequencer.setBanks,resetCreator:romCreator.reset,inspector,panel,keyMasks,loadPreset(voice){
  if(seqView)return;
  const {keyMask=15,cps1,lfo,...patch}=voice;
  const ch=panel.getSelectedChannel();
  const before=files.voiceBeforeEdit(ch);
  if(observation){
    if(!observation.fm)return;
    observation.masks[ch]=keyMask;
    songNode.port.postMessage({keyMask:[ch,keyMask]});
  }else {
    keyMasks[ch]=keyMask;
    files.rememberPreset(ch,voice);
    if(cps1?.loadLfo)inspector.invoke('setLFO',[lfo]);
  }
  if(observation && cps1?.loadLfo)editVoice('setLFO',[lfo]);
  editVoice('setVoice',[ch,patch],before);
},defaults,initialCode,store,draft,playSong,stopSong,openFiles:()=>setFilesOpen(true),
  defaultBank:{bytes:sampleRom,names:samples,name:'Original kit',voiceSamples:[0,1,2,3]},applyBank:installRom,stop:()=>{stopRun();status('Stopped');}});
files.layoutCode();
startupStatus.textContent='Preparing YM2151 and MSM6295 audio…';
await prepareAudio();
$('filesToggle').disabled=false;
