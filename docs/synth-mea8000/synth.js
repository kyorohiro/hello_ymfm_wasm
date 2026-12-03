// SPDX-License-Identifier: BSD-3-Clause
import { frequencies, bandwidths, levels, durations, pack, unpack, editableFrame } from './frames.js';
import { setupKeyboard } from './keyboard.js';
import { setupByteEditor } from './byte-editor.js';
import { setupCode } from './code.js';
import { factoryWorkspace, loadProject, starter, validatePreset } from './project.js';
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
let gain;
let volume=project.volume;
function setVolume(value) {
  volume=value;
  el('volume').value=value;
  el('volume-value').textContent=value+'%';
  if(gain) gain.gain.setTargetAtTime(value/100,context.currentTime,0.01);
}
setVolume(volume);
el('volume').oninput=()=>{setVolume(el('volume').valueAsNumber);persist();};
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
    node.connect(gain).connect(context.destination);
    node.port.onmessage = ({data}) => { playing = data; indicate(); };
  }).catch(error => { loading = undefined; throw error; });
  return Promise.all([loading, context.resume()]);
}
function startVoice(owner,pitch,raw,button) {
  activeButton?.removeAttribute('aria-pressed');
  held=owner;
  activeButton=button;
  button?.setAttribute('aria-pressed','true');
  node.port.postMessage({frames:raw,pitch});
}
async function press(id,pitch,label,button) {
  held=id;
  try {
    await audio();
    if (held!==id) return;
    startVoice(id,pitch,bytes(),button);
    current.pitch=pitch;
    showPitch();
    draw();
    writePreset();
    el('status').textContent=label+' · Initial pitch '+pitch*2+' Hz';
  } catch(error) { el('status').textContent=error.message; }
}
function release(owner=held) {
  if (owner!==held) return;
  held=undefined;
  node?.port.postMessage({stop:true});
  activeButton?.removeAttribute('aria-pressed');
  activeButton=undefined;
}
function updateVoice() {
  if (held!=='code') node?.port.postMessage({frames:bytes()});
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
function refresh() {
  const f = frames[selected];
  el('timeline').replaceChildren(...frames.map((frame,i) => {
    const button = document.createElement('button');
    button.textContent = (frame.noise?'Noise':'Voice')+' · '+durations[frame.duration]+' ms';
    button.style.flexGrow = durations[frame.duration];
    button.setAttribute('aria-pressed',i===selected);
    button.onclick = () => { selected=i; render(); };
    return button;
  }));
  indicate();
  draw();
  const pad = el('pad');
  const ctx = pad.getContext('2d');
  ctx.clearRect(0,0,pad.width,pad.height);
  const x = 5+f.f2/31*(pad.width-10);
  const y = 5+(1-f.f1/31)*(pad.height-10);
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
  function field(name, options, index, set) {
    const label = document.createElement('label');
    label.textContent = name;
    const select = document.createElement('select');
    for (const text of options) select.add(new Option(text));
    select.selectedIndex = index;
    select.onchange = () => {
      const before=structuredClone(f);
      set(select.selectedIndex);
      byteEditor.remember(f,before);
      changed();
      select.blur();
    };
    label.append(select);
    el('fields').append(label);
    return select;
  }
  field('Duration (ms)', durations,f.duration,v=>f.duration=v);
  field('Excitation',['Voiced','Noise'],Number(f.noise),v=>{ f.noise=Boolean(v); delta.disabled=f.noise; });
  const delta = field('Pitch Δ (Hz / 8 ms)',Array.from({length:31},(_,i)=>i-15),f.delta+15,v=>f.delta=v-15);
  delta.disabled=f.noise;
  field('Amplitude (code)',levels.map((_,i)=>i),f.amp,v=>f.amp=v);
  for (let i=0;i<4;i++) {
    const key = 'f'+(i+1);
    field('F'+(i+1)+' (Hz)',frequencies[i],f[key]??0,v=>f[key]=v).disabled=i===3;
    field('BW'+(i+1)+' (Hz)',bandwidths,f.bw[i],v=>f.bw[i]=v);
  }
}
let gesture;
function movePad(event) {
  const bounds = el('pad').getBoundingClientRect();
  const quantize = value => Math.max(0,Math.min(31,Math.round(value*31)));
  const f = frames[selected];
  if (gesture?.frame!==f || gesture.pointer!==event.pointerId) return;
  f.f2 = quantize((event.clientX-bounds.left)/bounds.width);
  f.f1 = quantize(1-(event.clientY-bounds.top)/bounds.height);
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
function writePreset() {
  fs.writeText(activeFile,JSON.stringify(currentPreset()));
}
function report(message) { el('file-status').textContent=message; }
function persist() {
  try { project.persist(activeFile,volume); } catch(error) { report('Browser storage: '+error.message); }
}
function selectPreset(path,saveSelection=true) {
  const data=validatePreset(JSON.parse(fs.get(path).data));
  release();
  current={pitch:data.pitch};
  activeFile=path;
  frames=data.frames.map(editableFrame);
  selected=0;
  showPitch();
  render();
  if(saveSelection) persist();
}
const expanded=new Map([['/presets',true]]);
let mode='synth', upper='instrument', lower='keyboard', single='code', fileKind='instrument';
function selection() { return fileKind==='code'?code.path:activeFile; }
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
  el('presets').value=activeFile;
  el('auto').checked=workspace.autoSave;
  el('save').disabled=!dirty.has(selection());
  el('save-all').disabled=!dirty.size;
  el('discard').disabled=!dirty.has(selection());
}
function toggleFiles(show) {
  el('sidebar').hidden=!show;
  el('toggle-files').setAttribute('aria-pressed',show);
}
const labels={instrument:'MEA8000',mixer:'Mixer',keyboard:'Keyboard',code:'Code'};
function tabs(root,panels,selected,choose) {
  root.hidden=!panels.length;
  root.replaceChildren(...panels.map(id=>{
    const button=document.createElement('button');
    button.textContent=labels[id];
    button.setAttribute('aria-controls',id);
    button.setAttribute('aria-pressed',id===selected);
    button.onclick=()=>{choose(id);if(id==='code'||id==='instrument') fileKind=id;renderLayout();};
    return button;
  }));
}
function renderLayout() {
  const one=mode==='code';
  document.querySelector('article').dataset.mode=mode;
  tabs(el('top-tabs'),one?['code','instrument','mixer','keyboard']:['instrument','mixer'],
    one?single:upper,id=>{if(one) single=id; else upper=id;});
  tabs(el('bottom-tabs'),one?[]:['keyboard','code'],lower,id=>{lower=id;});
  for(const id of Object.keys(labels)) el(id).hidden=one?id!==single:id!==upper&&id!==lower;
  el('synth-mode').setAttribute('aria-pressed',!one);
  el('code-mode').setAttribute('aria-pressed',one);
  if(!el('code').hidden) code.show();
  listFiles();
}
function setMode(isCode) {
  mode=isCode?'code':'synth';
  if(isCode) {single='code';toggleFiles(true);}
  fileKind=isCode?'code':upper==='instrument'?'instrument':fileKind;
  renderLayout();
}
function openFile(path) {
  try {
    if (path.endsWith('.js')) {
      code.open(path);
      el('code-path').textContent=path;
      fileKind='code';
      if(mode==='code') single='code'; else lower='code';
    } else {
      selectPreset(path);
      fileKind='instrument';
      if(mode==='code') single='instrument'; else upper='instrument';
    }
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
  start:(pitch,raw)=>{startVoice('code',pitch,raw);el('status').textContent='Code · '+pitch*2+' Hz';},
  stop:()=>release('code'),openFile});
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
      if(path===activeFile) openFile(fs.list().find(f=>f.path.endsWith('.json')&&f.path!==path).path);
      fs.delete(path);
      if(workspace.saved.has(path)) workspace.save(path);
      return;
    }
    if(action==='open') return openFile(path);
    const slash=path.lastIndexOf('/')+1;
    const ext=path.endsWith('.js')?'.js':'.json';
    const leaf=path.slice(slash,-ext.length);
    const dest=requestPath(path.slice(0,slash),leaf+(action==='duplicate'?' copy':'')+ext,ext);
    if(!dest) return;
    transferVirtualFiles(fs,path,dest,{copy:action==='duplicate'});
    if(action==='rename' && workspace.saved.has(path)) workspace.saveMany([path,dest]);
    else workspace.save(dest);
    if(action==='rename' && activeFile===path) selectPreset(dest);
    openFile(dest);
  }});
el('original-pitch').onclick=()=>{
  release();
  press('preview',current.pitch,'Preset');
  clearTimeout(savedPitchTimer);
  savedPitchTimer=setTimeout(()=>release('preview'),frames.reduce((sum,f)=>sum+durations[f.duration],0)+400);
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
    project.persist(record.instrument,record.volume,record.snapshot);
    restoring=true;
    workspace.restore(record.snapshot);
    setVolume(record.volume);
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
  instrument:'/presets/あ.json',script:'/index.js',volume:100}).catch(cassetteError);
el('export-cassette').onclick=()=>{
  try {
    const zip=exportCassette(workspace,activeFile,code.path,volume);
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
