// SPDX-License-Identifier: BSD-3-Clause
import { frequencies, bandwidths, levels, durations, pack, unpack, editableFrame } from './frames.js';
import { createSynthOutputVisualizer } from '../synth/synth_output_visualizer.js';
import { createParamControl } from '../synth/synth_controls.js';
import { setupKeyboard } from './keyboard.js';
import { setupByteEditor } from './byte-editor.js';
import { setupLiveFrames } from './live-frames.js';
import { setupCode } from './code.js';
import { channelPreset, defaultMixerVolume, factoryWorkspace, loadProject, starter, validatePreset } from './project.js';
import { renderFileTree } from '../playground/playground_file_tree.js';
import { installSpuFileContextMenu } from '../synth-spu/file_context_menu.js';
import { transferVirtualFiles } from '../js/tetorica_virtual_files/filesystem.js';

import { setupSynthMenu } from '../synth/synth_menu.js';
import { exportCassette, importCassette } from './cassette.js';

const el = id => document.getElementById(id);
let project;
try {
  project=loadProject(localStorage);
} catch(error) {
  report('Could not open browser storage. Edits are temporary. '+error.message);
  const temporary=new Map();
  project=loadProject({getItem:key=>temporary.get(key)??null,setItem:(key,value)=>temporary.set(key,value)});
}
const workspace = project.workspace;
const fs = workspace.working;
let current, activeFile, frames, selected, context, loading, node, held, activeButton;
let gain, masterGain;
let codeVoice=false, panelDirty=false, panelRequest;
function schedulePanel() {
  panelDirty=true;
  if(panelRequest || el('instrument').hidden) return;
  panelRequest=requestAnimationFrame(()=>{
    panelRequest=undefined;
    if(!panelDirty || el('instrument').hidden) return;
    panelDirty=false;
    showPitch();
    render();
  });
}
function reflectCodeVoice(pitch,raw) {
  current.pitch=pitch;
  frames=raw.map(editableFrame);
  selected=Math.min(selected,frames.length-1);
  if(!codeVoice) {
    codeVoice=true;
    showPresetSelection();
  }
  schedulePanel();
}
let masterVolume=project.masterVolume;
function setMaster(value) {
  masterVolume=value;
  el('master-volume').value=value;
  el('master-value').textContent=value+'%';
  masterGain?.gain.setTargetAtTime(value/100,context.currentTime,0.01);
}
setMaster(masterVolume);
el('master-volume').oninput=()=>{setMaster(el('master-volume').valueAsNumber);persist();};
let volume=project.volume;
function setVolume(value) {
  volume=value;
  el('volume').value=value;
  el('volume-value').textContent=value+'%';
  if(gain) gain.gain.setTargetAtTime(value/100,context.currentTime,0.01);
}
setVolume(volume);
el('volume').oninput=()=>{setVolume(el('volume').valueAsNumber);persist();};
const liveFrames=setupLiveFrames(editLivePreset);
let sequence=0, sentPitch, sentSource, frameOffset=0;
let frameOnly=false;
const auditionBytes=()=>frameOnly?[pack(frames[selected])]:bytes();
const monitor=createSynthOutputVisualizer({spectrumMaxHz:4000});
const scope=el('output-plot');
const scopeContext=scope.getContext('2d');
let scopeMode='waveform', transmitted=[], activeFormants, scopeTimer;
function drawScope() {
  clearTimeout(scopeTimer);
  const width=scope.clientWidth, height=scope.clientHeight;
  if(!width || !height || document.hidden) return;
  const scale=window.devicePixelRatio || 1;
  if(scope.width!==Math.round(width*scale) || scope.height!==Math.round(height*scale)) {
    scope.width=Math.round(width*scale);
    scope.height=Math.round(height*scale);
  }
  scopeContext.setTransform(scale,0,0,scale,0,0);
  const markers=activeFormants ?? (frames?.[selected]?unpack(pack(frames[selected])).hz:[]);
  monitor.draw({width,height},scopeContext,scopeMode,markers);
  if(activeFormants) scopeTimer=setTimeout(drawScope,40);
}
new ResizeObserver(drawScope).observe(scope);
document.addEventListener('visibilitychange',drawScope);
for(const view of ['waveform','spectrum']) el(view).onclick=()=>{
  scopeMode=view;
  el('waveform').setAttribute('aria-pressed',view==='waveform');
  el('spectrum').setAttribute('aria-pressed',view==='spectrum');
  scope.setAttribute('aria-label',view==='spectrum'?'Output spectrum with frame formant targets':'Output waveform');
  drawScope();
};
function sendFrames(raw,pitch,source) {
  frameOffset=held!=='code' && frameOnly ? selected : 0;
  if(pitch!==undefined) { sentPitch=pitch; sentSource=source; }
  transmitted=raw;
  node.port.postMessage({sequence:++sequence,frames:raw,pitch});
  liveFrames.sent(sequence,raw,sentPitch,sentSource);
}
let playing = -1;
let initialPitch = 130;
const bytes = () => frames.map(pack);
function indicate() {
  Array.from(el('timeline').children).forEach((button,i) => button.classList.toggle('playing',i===playing));
}
function audio() {
  context ??= new AudioContext();
  loading ??= context.audioWorklet.addModule('./worklet.js').then(() => {
    node = new AudioWorkletNode(context,'mea-voice',{outputChannelCount:[1]});
    gain=context.createGain();
    gain.gain.value=volume/100;
    masterGain=context.createGain();
    masterGain.gain.value=masterVolume/100;
    node.connect(gain).connect(masterGain).connect(context.destination);
    monitor.connect(context,[masterGain]);
    node.port.onmessage = ({data}) => {
      if(data.timedError) { el('code-log').textContent=data.timedError; return; }
      if(data.sequence!==sequence) return;
      if(data.timedState) {
        const {action,preset,held:sounding}=data.timedState;
        if(action==='start' || !sounding) {
          activeButton?.removeAttribute('aria-pressed');
          activeButton=undefined;
          held=sounding?'code':undefined;
        }
        if(preset) {
          reflectCodeVoice(preset.pitch,preset.frames);
          if(sounding && action!=='preset') {
            transmitted=preset.frames;
            frameOffset=0;
            if(action==='start') sentPitch=preset.pitch;
            sentSource='Code';
            liveFrames.sent(sequence,transmitted,sentPitch,sentSource);
          }
        }
        return;
      }
      playing=data.index<0?-1:frameOffset+data.index;
      if(held==='code' && playing>=0 && playing<frames.length && selected!==playing) {
        selected=playing;
        schedulePanel();
      }
      indicate();
      liveFrames.position(sequence,data.index);
      activeFormants=transmitted[data.index]?unpack(transmitted[data.index]).hz:undefined;
      drawScope();
    };
  }).catch(error => { loading = undefined; throw error; });
  return Promise.all([loading, context.resume()]);
}
function startVoice(owner,pitch,raw,button) {
  activeButton?.removeAttribute('aria-pressed');
  held=owner;
  activeButton=button;
  button?.setAttribute('aria-pressed','true');
  sendFrames(raw,pitch,owner==='code'?'Code':owner==='preview'?'Preset':'Keyboard');
}
async function press(id,pitch,label,button) {
  held=id;
  try {
    await audio();
    if (held!==id) return;
    startVoice(id,pitch,auditionBytes(),button);
    const pitchChanged=current.pitch!==pitch;
    current.pitch=pitch;
    showPitch();
    draw();
    if(pitchChanged) writePreset();
    el('status').textContent=label+' · Initial pitch '+pitch*2+' Hz';
  } catch(error) { el('status').textContent=error.message; }
}
function release(owner=held,immediate=false) {
  if (owner!==held) return;
  held=undefined;
  node?.port.postMessage({stop:true,immediate:immediate===true});
  activeButton?.removeAttribute('aria-pressed');
  activeButton=undefined;
}
function updateVoice() {
  if (node && held!==undefined) sendFrames(held==='code'?bytes():auditionBytes());
}
function draw() {
  const decoded = bytes().map(unpack);
  const total = decoded.reduce((sum,f) => sum+f.ms,0);
  let pitch = initialPitch;
  for (const frame of decoded) {
    pitch = Math.max(0,pitch + frame.delta*frame.ms/8);
    frame.pitch = pitch;
  }
  const pitchMax = Math.max(initialPitch,...decoded.map(f=>f.pitch),510);
  const curves = [[f=>f.pitch/pitchMax,'#da9eca',initialPitch/pitchMax],[f=>f.amp,'#ffc879',0],[f=>f.hz[0]/1100,'#61deae'],[f=>f.hz[1]/3500,'#a0b7ff']];
  el('plot').replaceChildren(...curves.map(([value,color,start]) => {
    const line = document.createElementNS('http://www.w3.org/2000/svg','polyline');
    let time = 0;
    const points = [[0,92-88*(start ?? value(decoded[0]))]];
    for (const frame of decoded) {
      time += frame.ms;
      points.push([700*time/total,92-88*value(frame)]);
    }
    line.setAttribute('points',points.map(p=>p.join(',')).join(' '));
    line.setAttribute('stroke',color);
    line.setAttribute('stroke-width',2);
    line.setAttribute('fill','none');
    return line;
  }));
}
const byteEditor=setupByteEditor(()=>frames[selected],()=>{ updateVoice(); writePreset(); render(); });
const padOrigins=new WeakMap();
function refresh() {
  const f = frames[selected];
  if(!activeFormants) drawScope();
  el('timeline').replaceChildren(...frames.map((frame,i) => {
    const button = document.createElement('button');
    button.textContent = (i+1)+' · '+(frame.noise?'Noise':'Voice')+' · '+durations[frame.duration]+' ms';
    button.style.flexGrow = durations[frame.duration];
    button.setAttribute('aria-pressed',i===selected);
    button.onclick = () => { selected=i; if(frameOnly) updateVoice(); render(); };
    return button;
  }));
  indicate();
  draw();
  const pad = el('pad');
  const ctx = pad.getContext('2d');
  ctx.clearRect(0,0,pad.width,pad.height);
  const padX=frame=>5+frame.f2/31*(pad.width-10);
  const padY=frame=>5+(1-frame.f1/31)*(pad.height-10);
  const x=padX(f), y=padY(f);
  const markers=new Map();
  frames.forEach((frame,index)=>{
    if(!padOrigins.has(frame)) padOrigins.set(frame,{f1:frame.f1,f2:frame.f2});
    const origin=padOrigins.get(frame);
    const key=origin.f1*32+origin.f2;
    if(!markers.has(key)) markers.set(key,{reference:origin,numbers:[]});
    markers.get(key).numbers.push(index+1);
  });
  for(const {reference,numbers} of markers.values()) {
    const px=padX(reference), py=padY(reference);
    ctx.strokeStyle='#a1b9b0';
    ctx.fillStyle='#c2d5cd';
    ctx.beginPath(); ctx.arc(px,py,8,0,2*Math.PI); ctx.stroke();
    ctx.font='14px sans-serif';
    const label=numbers.join('/');
    const width=ctx.measureText(label).width;
    ctx.fillText(label,px+11+width<=pad.width?px+11:Math.max(2,px-11-width),Math.max(14,Math.min(pad.height-2,py+5)));
  }
  ctx.strokeStyle = '#629284';
  ctx.beginPath();
  ctx.moveTo(x,0); ctx.lineTo(x,pad.height);
  ctx.moveTo(0,y); ctx.lineTo(pad.width,y);
  ctx.stroke();
  ctx.fillStyle = '#f7b362';
  ctx.beginPath(); ctx.arc(x,y,4,0,2*Math.PI); ctx.fill();
  byteEditor.render(f);
  el('earlier').disabled = selected === 0;
  el('later').disabled = selected === frames.length - 1;
  el('del').disabled = frames.length===1;
}
function changed() {
  updateVoice();
  writePreset();
  refresh();
}
function render() {
  refresh();
  const f = frames[selected];
  el('fields').replaceChildren();
  function field(name, options, index, set, disabled=false) {
    // Use the displayed step index: the chip's frequency table is non-linear.
    let value=index, dragBefore;
    const control=createParamControl({
      label:name, min:0, max:options.length-1, step:1, value,
      formatValue:i=>String(options[i]), dragPixelsPerStep:9, wheelAdjust:false,
      onChange:next=>{
        if (next===value || disabled) return;
        const before=dragBefore ?? structuredClone(f);
        value=next;
        set(next);
        byteEditor.remember(f,before);
        changed();
      }
    });
    const root=control.element;
    root.addEventListener('pointerdown',event=>{
      if(event.target.closest('.param-value')) dragBefore=structuredClone(f);
    },true);
    root.addEventListener('lostpointercapture',()=>{dragBefore=undefined;});
    for(const button of root.querySelectorAll('button')) {
      button.disabled=disabled;
      if(button.classList.contains('param-button')) {
        button.setAttribute('aria-label',name+' '+button.textContent);
      }
    }
    el('fields').append(root);
    return root;
  }
  field('Duration (ms)',durations,f.duration,v=>f.duration=v);
  const excitation=document.createElement('button');
  excitation.type='button';
  excitation.setAttribute('aria-label','Excitation');
  excitation.textContent=f.noise?'Noise':'Voiced';
  excitation.onclick=()=>{
    const before=structuredClone(f);
    f.noise=!f.noise;
    byteEditor.remember(f,before);
    updateVoice();
    writePreset();
    render();
  };
  const label=document.createElement('div');
  label.className='param-control excitation';
  const title=document.createElement('span');
  title.className='param-label';
  title.textContent='Excitation';
  label.append(title,excitation);
  el('fields').append(label);
  field('Pitch Δ (Hz / 8 ms)',f.noise?['—']:Array.from({length:31},(_,i)=>i-15),
    f.noise?0:f.delta+15,v=>f.delta=v-15,f.noise);
  field('Amplitude (code)',levels.map((_,i)=>i),f.amp,v=>f.amp=v);
  for (let i=0;i<4;i++) {
    const key='f'+(i+1);
    if(i===3) {
      const fixed=document.createElement('div');
      fixed.className='param-control';
      const caption=document.createElement('span');
      caption.className='param-label';
      caption.textContent='F4 (fixed)';
      const value=document.createElement('span');
      value.className='fixed-value';
      value.textContent=frequencies[i][0]+' Hz';
      fixed.append(caption,value);
      el('fields').append(fixed);
    } else {
      field('F'+(i+1)+' (Hz)',frequencies[i],f[key],v=>f[key]=v);
    }
    field('BW'+(i+1)+' (Hz)',bandwidths.slice().reverse(),3-f.bw[i],v=>f.bw[i]=3-v);
  }
}
let gesture;
function movePad(event) {
  const bounds = el('pad').getBoundingClientRect();
  const quantize = value => Math.max(0,Math.min(31,Math.round(value*31)));
  const f = frames[selected];
  if (gesture?.frame!==f || gesture.pointer!==event.pointerId) return;
  const pad=el('pad');
  const x=(event.clientX-bounds.left)*pad.width/bounds.width;
  const y=(event.clientY-bounds.top)*pad.height/bounds.height;
  f.f2 = quantize((x-5)/(pad.width-10));
  f.f1 = quantize(1-(y-5)/(pad.height-10));
  byteEditor.remember(f,gesture.before);
  updateVoice();
  writePreset();
  render();
}
el('pad').onpointerdown = event => {
  if (gesture) return;
  gesture={pointer:event.pointerId,frame:frames[selected],before:structuredClone(frames[selected])};
  el('pad').setPointerCapture(event.pointerId);
  movePad(event);
};
el('pad').onpointermove = event => {
  if (el('pad').hasPointerCapture(event.pointerId)) movePad(event);
};
el('pad').onlostpointercapture = event => { if(gesture?.pointer===event.pointerId) gesture=undefined; };
function showPitch() {
  initialPitch = current.pitch*2;
  el('pitch').textContent = initialPitch + ' Hz';
}
function currentPreset() { return {version:1,pitch:current.pitch,frames:bytes()}; }
function editTarget() { return project.protectPresets||codeVoice?channelPreset:activeFile; }
function writePreset() {
  const path=editTarget();
  codeVoice=false;
  const switched=path!==activeFile;
  if(switched && !fs.has(path) && !workspace.saved.has(path) && !workspace.autoSave) {
    // Older cassettes can lack CH1. Give its first draft a baseline for Discard.
    fs.writeText(path,fs.get(activeFile).data);
    workspace.save(path);
  }
  activeFile=path;
  if(switched) {
    pickedPath=path;
    if(previewPath && !el('code').hidden) previewPath=path;
  }
  fs.writeText(path,JSON.stringify(currentPreset()));
  showPresetSelection();
  if(switched) {persist();renderLayout();}

}
function report(message) { el('file-status').textContent=message; }
function persist() {
  try { project.persist(activeFile,volume,undefined,masterVolume); } catch(error) { report('Browser storage: '+error.message); }
}
function selectPreset(path,saveSelection=true,frameIndex=0) {
  const data=validatePreset(JSON.parse(fs.get(path).data));
  release();
  codeVoice=false;
  panelDirty=false;
  current={pitch:data.pitch};
  activeFile=path;
  frames=data.frames.map(editableFrame);
  selected=frameIndex;
  showPitch();
  render();
  if(saveSelection) persist();
}
const expanded=new Map([['/presets',true]]);
let mode='synth', upper='instrument', lower='keyboard', single='code', fileKind='instrument';
let previewPath, pickedPath;
function selection() { return pickedPath ?? (fileKind==='code'?(previewPath??code.path):activeFile); }
function showPresetSelection() {
  el('edit-target').textContent=editTarget();
  const menu=el('presets');
  if(codeVoice && !menu.querySelector('option[value=""]')) {
    const option=new Option('Code · CH1','');
    option.disabled=true;
    menu.prepend(option);
  } else if(!codeVoice) menu.querySelector('option[value=""]')?.remove();
  menu.value=codeVoice?'':activeFile;
}
function listFiles() {
  const entries=fs.list();
  renderFileTree(el('files'),entries,{expanded,selectedPath:selection(),onOpen:openFile});
  const dirty=new Set(workspace.getDirtyPaths());
  for(const row of el('files').querySelectorAll('[data-file-path]')) {
    const path=row.dataset.filePath;
    if ([...dirty].some(p=>p===path || p.startsWith(path+'/'))) row.textContent+=' *';
  }
  const options=entries.filter(e=>e.path.endsWith('.json'));
  el('presets').replaceChildren(...options.map(e=>new Option(e.path.replace(/^\/presets\//,'').replace(/\.json$/,''),e.path)));
  showPresetSelection();
  el('auto').checked=workspace.autoSave;
  el('save').disabled=!dirty.has(selection());
  el('save-all').disabled=!dirty.size;
  el('discard').disabled=!dirty.has(selection());
}
function toggleFiles(show) {
  el('sidebar').hidden=!show;
  el('toggle-files').setAttribute('aria-pressed',show);
}
const labels={instrument:'MEA8000',mixer:'Mixer',keyboard:'Keyboard',code:'Code',setting:'Setting'};
function tabs(root,panels,selected,choose) {
  root.hidden=!panels.length;
  root.replaceChildren(...panels.map(id=>{
    const button=document.createElement('button');
    button.textContent=labels[id];
    button.setAttribute('aria-controls',id);
    button.setAttribute('aria-pressed',id===selected);
    button.onclick=()=>{pickedPath=undefined;choose(id);if(id==='code'||id==='instrument') fileKind=id;renderLayout();};
    return button;
  }));
}
function renderLayout() {
  const one=mode==='code';
  document.querySelector('article').dataset.mode=mode;
  document.documentElement.classList.toggle('code-mode',one);
  tabs(el('top-tabs'),one?['code','instrument','mixer','keyboard','setting']:['instrument','mixer','setting'],
    one?single:upper,id=>{if(one) single=id; else upper=id;});
  tabs(el('bottom-tabs'),one?[]:['keyboard','code'],lower,id=>{lower=id;});
  for(const id of Object.keys(labels)) el(id).hidden=one?id!==single:id!==upper&&id!==lower;
  el('synth-mode').setAttribute('aria-pressed',!one);
  el('code-mode').setAttribute('aria-pressed',one);
  if(previewPath && !fs.has(previewPath)) previewPath=undefined;
  el('script-body').hidden=!!previewPath;
  el('file-preview').hidden=!previewPath;
  el('run').hidden=el('apply').hidden=!!previewPath;
  el('code-path').title=el('code-path').textContent=previewPath??code.path;
  if(previewPath) {
    const text=fs.get(previewPath).data;
    el('file-preview').textContent=previewPath.endsWith('.json')?JSON.stringify(JSON.parse(text),null,2):text;
  } else if(!el('code').hidden) code.show();
  if(panelDirty) schedulePanel();
  liveFrames.schedule();
  listFiles();
}
function setMode(isCode) {
  mode=isCode?'code':'synth';
  pickedPath=undefined;
  if(isCode) {single='code';toggleFiles(true);}
  fileKind=isCode?'code':upper==='instrument'?'instrument':fileKind;
  renderLayout();
}
function openFile(path,frameIndex=0) {
  try {
    if(path.endsWith('.md') && el('code').hidden) {
      const dialog=el('readme');
      const body=dialog.querySelector('pre');
      body.replaceChildren();
      const text=fs.get(path).data;
      let from=0;
      for(const match of text.matchAll(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g)) {
        const link=document.createElement('a');
        link.textContent=match[1];
        link.href=match[2];
        link.target='_blank';
        link.rel='noopener noreferrer';
        body.append(text.slice(from,match.index),link);
        from=match.index+match[0].length;
      }
      body.append(text.slice(from));
      dialog.showModal();
      return;
    }
    if (path.endsWith('.js')) {
      previewPath=undefined;
      code.open(path);
      el('code-path').textContent=path;
      fileKind='code';
      if(mode==='code') single='code'; else lower='code';
    } else {
      if(path.endsWith('.json') && !el('instrument').hidden) {
        selectPreset(path,true,frameIndex);
        fileKind='instrument';
      }
      if(!el('code').hidden) previewPath=path;
    }
    pickedPath=path;
    renderLayout();
  } catch(error) { report(error.message); }
}
function requestPath(folder,name,extension) {
  const answer=window.prompt('File name',name);
  if(!answer?.trim()) return;
  const leaf=answer.trim();
  if(leaf.includes('/') || leaf==='.' || leaf==='..') throw Error('Enter a file name without slashes.');
  const path=folder+leaf+(leaf.endsWith(extension)?'':extension);
  if(fs.has(path)) throw Error('Name already in use.');
  return path;
}
function editLivePreset(preset,index) {
  try {
    const path=requestPath('/presets/','live-phrase.json','.json');
    if(!path) return false;
    if(workspace.saved.has(path)) throw Error('Name already in use.');
    fs.writeText(path,JSON.stringify(preset));
    workspace.save(path);
    openFile(path,index);
    return true;
  } catch(error) { report(error.message); return false; }
}
function newFile(script,folder=script?'/':'/presets/') {
  try {
    const path=requestPath(folder,script?'untitled.js':'voice.json',script?'.js':'.json');
    if(!path) return;
    fs.writeText(path,script?starter:JSON.stringify(currentPreset()));
    workspace.save(path);
    openFile(path);
  } catch(error) { report(error.message); }
}
const code=setupCode({workspace,audio,now:()=>context?.currentTime??0,currentPreset,
  async requestTimed(payload) {
    await audio();
    const {port1,port2}=new MessageChannel();
    return new Promise((resolve,reject)=>{
      port1.onmessage=({data})=>{
        port1.close();
        if(data.error) reject(Error(data.error)); else resolve(data.value);
      };
      node.port.postMessage({timedRequest:payload},[port2]);
    });
  },
  start:(pitch,raw)=>{reflectCodeVoice(pitch,raw);startVoice('code',pitch,raw);el('status').textContent='Code · '+pitch*2+' Hz';},
  update:(preset,framesChanged)=>{
    reflectCodeVoice(preset.pitch,preset.frames);
    if(framesChanged) updateVoice();
  },
  stop:immediate=>release('code',immediate),openFile});
el('protect-presets').checked=project.protectPresets;
el('protect-presets').onchange=()=>{
  project.protectPresets=el('protect-presets').checked;
  showPresetSelection();
  persist();
};
el('auto').onchange=()=>workspace.setAutoSave(el('auto').checked);
el('save').onclick=()=>workspace.save(selection());
el('save-all').onclick=()=>workspace.saveAll();
el('discard').onclick=()=>{const path=selection();workspace.discard(path);openFile(path);};
el('new-js').onclick=()=>newFile(true);
el('save-as').onclick=()=>newFile(false);
el('toggle-files').onclick=()=>toggleFiles(el('sidebar').hidden);
el('synth-mode').onclick=()=>setMode(false);
el('code-mode').onclick=()=>setMode(true);
el('presets').onchange=()=>{openFile(el('presets').value);el('presets').blur();};
installSpuFileContextMenu({root:el('files'),onError:error=>report(error.message),
  getActions:path=>fs.has(path)?[{id:'open',label:'Open'},{id:'duplicate',label:'Duplicate…'},
    {id:'rename',label:'Rename…',disabled:path==='/index.js'},
    {id:'delete',label:'Delete…',disabled:path==='/index.js'||(path.endsWith('.json') && fs.list().filter(f=>f.path.endsWith('.json')).length===1)}]:
    [{id:'new',label:'New script…'},{id:'preset',label:'Save preset here…'}],
  onAction:(action,path)=>{
    if(action==='new'||action==='preset') return newFile(action==='new',path==='/'?'/':path+'/');
    if(action==='delete') {
      if(!confirm('Delete '+path+'?')) return;
      if(path===code.path) openFile('/index.js');
      if(path===activeFile) selectPreset(fs.list().find(f=>f.path.endsWith('.json')&&f.path!==path).path);
      if(path===previewPath) previewPath=undefined;
      if(path===pickedPath) pickedPath=undefined;
      fs.delete(path);
      renderLayout();
      if(workspace.saved.has(path)) workspace.save(path);
      return;
    }
    if(action==='open') return openFile(path);
    const slash=path.lastIndexOf('/')+1;
    const ext=path.slice(path.lastIndexOf('.'));
    const leaf=path.slice(slash,-ext.length);
    const dest=requestPath(path.slice(0,slash),leaf+(action==='duplicate'?' copy':'')+ext,ext);
    if(!dest) return;
    transferVirtualFiles(fs,path,dest,{copy:action==='duplicate'});
    if(action==='rename' && workspace.saved.has(path)) workspace.saveMany([path,dest]);
    else workspace.save(dest);
    if(action==='rename' && activeFile===path) selectPreset(dest);
    openFile(dest);
  }});
for(const mode of ['phrase','frame']) {
  el('audition-'+mode).onclick=()=>{
    if(frameOnly===(mode==='frame')) return;
    frameOnly=mode==='frame';
    el('audition-phrase').setAttribute('aria-pressed',!frameOnly);
    el('audition-frame').setAttribute('aria-pressed',frameOnly);
    if(node && held!==undefined && held!=='code') sendFrames(auditionBytes(),sentPitch,sentSource);
  };
}
el('original-pitch').onclick=()=>{
  release();
  press('preview',current.pitch,'Preset');
  clearTimeout(savedPitchTimer);
  savedPitchTimer=setTimeout(()=>release('preview'),(frameOnly?durations[frames[selected].duration]:frames.reduce((sum,f)=>sum+durations[f.duration],0))+400);
};
let savedPitchTimer;
function moveFrame(step) {
  const to = selected + step;
  if (to < 0 || to >= frames.length) return;
  const [frame] = frames.splice(selected, 1);
  frames.splice(to, 0, frame);
  selected = to;
  frameListChanged();
}
function frameListChanged() {
  updateVoice();
  writePreset();
  render();
}
el('earlier').onclick = () => moveFrame(-1);
el('later').onclick = () => moveFrame(1);
el('add').onclick = () => {
  const copy = structuredClone(frames[selected]);
  frames.splice(++selected,0,copy);
  frameListChanged();
};
el('del').onclick = () => {
  frames.splice(selected,1);
  selected=Math.min(selected,frames.length-1);
  frameListChanged();
};
code.open('/index.js');
el('code-path').textContent='/index.js';
try {
  selectPreset(project.instrument);
} catch(error) {
  report('Could not restore the selected voice. '+error.message);
  const valid=fs.list().find(file=>{
    if (!file.path.endsWith('.json')) return false;
    try { validatePreset(JSON.parse(file.data)); return true; } catch { return false; }
  });
  if (!valid) throw error;
  selectPreset(valid.path);
}
let restoring=false;
workspace.onDidChange(()=>{if(!restoring){persist();listFiles();}});
renderLayout();
setupKeyboard(press,release);
setupSynthMenu({document,window});

async function replaceCassette(record) {
  if(!confirm('Replace the current cassette, including its drafts?')) return;
  document.querySelector('main').inert=true;
  try {
    await code.stop();
    release();
    clearTimeout(savedPitchTimer);
    project.persist(record.instrument,record.volume,record.snapshot,record.masterVolume);
    restoring=true;
    workspace.restore(record.snapshot);
    liveFrames.clear();
    setVolume(record.volume);
    setMaster(record.masterVolume);
    previewPath=undefined;
    selectPreset(record.instrument,false);
    code.open(record.script);
    el('code-path').textContent=record.script;
    el('code-log').textContent='';
    upper='instrument'; lower='keyboard'; single='code';
    setMode(false);
    report('Cassette loaded.');
  } finally {
    restoring=false;
    document.querySelector('main').inert=false;
  }
}
function cassetteError(error) { toggleFiles(true); report(error.message); }
el('new-cassette').onclick=()=>replaceCassette({snapshot:factoryWorkspace().snapshot(),
  instrument:'/presets/あ.json',script:'/index.js',volume:defaultMixerVolume,masterVolume:100}).catch(cassetteError);
el('export-cassette').onclick=()=>{
  try {
    const zip=exportCassette(workspace,activeFile,code.path,volume,masterVolume);
    const url=URL.createObjectURL(new Blob([zip],{type:'application/zip'}));
    const a=document.createElement('a');
    a.href=url;a.download='tetorica-mea8000.cassette.zip';a.click();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
  } catch(error) { cassetteError(error); }
};
el('import-cassette').onclick=()=>el('cassette-file').click();
el('cassette-file').onchange=async event=>{
  const [file]=event.target.files;
  event.target.value='';
  if(!file) return;
  try {
    if(file.size>16*1024*1024) throw Error('Cassette exceeds 16 MiB.');
    await replaceCassette(await importCassette(await file.arrayBuffer()));
  } catch(error) { cassetteError(error); }
};
