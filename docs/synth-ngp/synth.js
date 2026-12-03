import {createSynthOutputVisualizer} from '../synth/synth_output_visualizer.js';
import {createSamplePreview} from './sample-preview.js';
import {attachRegisterTimedClient} from '../js/register_timed_client.js';
import {pocketPlanTools} from './timed.js';
import {registerFile,selectFile} from './files.js';
import {setupKeyboard} from './keyboard.js';
// SPDX-License-Identifier: BSD-3-Clause
import {SegaPSGSynth} from '../js/segapsgsynth.js';
import {channelPaths,capturePreset,validatePreset,setupPresetFiles} from './presets.js';
import {readPocketVgm} from './vgm.js';
import {setupCassette} from './cassette.js';
import {installSpuFileContextMenu} from '../synth-spu/file_context_menu.js';
import {createParamControl} from '../synth/synth_controls.js';
import {setupCode,entryScript} from './code.js';
import {CLOCK,T6W28} from './t6w28.js';
import {setupSamples,isSamplePath} from './samples.js';
const el=id=>document.getElementById(id);
const channels=['AUTO','CH1','CH2','CH3','Noise'];
const registerRows=channels.slice(1).map(name=>{
  const row=el('voice-registers').tBodies[0].insertRow();
  const heading=document.createElement('th');
  heading.scope='row';heading.textContent=name;row.append(heading);
  return Array.from({length:4},()=>row.insertCell());
});
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
const sideMutes=[0,0];
let latestRegisters;
function displayRegisters(regs){
  latestRegisters=regs;
  const [right,left]=regs;
  const noise=right[6],clock=noise&3;
  registerRows.forEach((cells,ch)=>{
    const period=ch<3?left[ch*2]:clock===3?right[4]:'CLK / '+(512<<clock);
    const mode=ch<3?'—':noise&4?'White':'Periodic';
    const values=[period,mode,(sideMutes[0] & (1<<ch))?15:left[ch*2+1],(sideMutes[1] & (1<<ch))?15:right[ch*2+1]];
    cells.forEach((cell,i)=>{
      const value=String(values[i]);
      if(cell.textContent===value)return;
      if(cell.textContent&&!reducedMotion.matches){
        for(const animation of cell.getAnimations())animation.cancel();
        cell.animate([{backgroundColor:'#52636b'},{backgroundColor:'transparent'}],220);
      }
      cell.textContent=value;
    });
  });
}
displayRegisters(new T6W28(44100).reg);

const levels=channels.map(()=>[5,5]);
let noisePeriod=null,mode=0,clock=3;
const targets=[...channelPaths],protect=el('protect-presets');
const protectionKey='tetorica-ngp-t6w28:protect-presets';
try{protect.checked=localStorage.getItem(protectionKey)!=='false';}catch{}
function target(ch){return protect.checked?channelPaths[ch]:targets[ch];}
protect.onchange=()=>{
  try{localStorage.setItem(protectionKey,String(protect.checked));}catch{}
  updateSave();
};
function currentPreset(ch){
  const attenuation=[...levels[ch+1]];
  return ch<3?{version:1,kind:'tone',period:tonePeriods[ch]??256,attenuation}:
    {version:1,kind:'noise',mode:mode===0?'white':'periodic',clock,period:noisePeriod??32,attenuation};
}
function saveEdit(ch,focus=true){
  const path=target(ch);presetFiles.edit(path,currentPreset(ch));
  if(focus)selectFile(path);
}
const tonePeriods=[null,null,null];
function updateSave(){
  el('save-preset').disabled=selected===0;
  el('edit-target').textContent=selected?'Edit target · '+target(selected-1):'';
}
let autoChannels=[0,1,2];
const active=new Map(), owners=Array(4).fill(null);
let selected=0, next=0, ctx, ready, node, ports, scopes=[];
const canvas=document.querySelector('canvas'), pen=canvas.getContext('2d');
const trace=new Float32Array(512);
const spectrumView=createSynthOutputVisualizer({
  background:'#aaa99a',grid:'#8c8e80',labels:'#363a31',trace:'#272c23'
});
function stereoAnalysers(split){
  return [0,1].map(side=>{
    const analyser=ctx.createAnalyser();
    analyser.fftSize=2048;
    analyser.smoothingTimeConstant=.75;
    split.connect(analyser,side);
    return analyser;
  });
}
let spectrum=false;
for(const id of ['waveform','spectrum']){
  el(id).onclick=()=>{
    spectrum=id==='spectrum';
    el('waveform').setAttribute('aria-pressed',!spectrum);
    el('spectrum').setAttribute('aria-pressed',spectrum);
    syncScope();
  };
}
const waveSetting=el('dac-wave');
const waveKey='tetorica-ngp-t6w28:dac-wave';
try{waveSetting.checked=localStorage.getItem(waveKey)!=='off';}catch{}
let dacSplit=null,dacScopes=[];
function syncScope(){
  const dedicated=waveSetting.checked&&!el('dac-panel').hidden;
  if(dedicated&&node&&!dacSplit){
    dacSplit=ctx.createChannelSplitter(2);node.connect(dacSplit,1);
    dacScopes=stereoAnalysers(dacSplit);
  }else if(!dedicated&&dacSplit){
    node.disconnect(dacSplit,1);dacSplit.disconnect();dacSplit=null;dacScopes=[];
  }
  canvas.setAttribute('aria-label','Left and right '+(dedicated?'DAC':'output')+(spectrum?' spectra':' waveforms'));
  draw();
}
waveSetting.onchange=()=>{
  try{localStorage.setItem(waveKey,waveSetting.checked?'on':'off');}catch{}
  syncScope();
};
new MutationObserver(syncScope).observe(el('dac-panel'),{attributes:true,attributeFilter:['hidden']});
function draw(){
  if(!canvas.clientWidth)return;
  const dedicated=waveSetting.checked&&!el('dac-panel').hidden;
  const sources=dedicated?dacScopes:scopes;
  const w=Math.round(canvas.clientWidth*devicePixelRatio), h=Math.round(canvas.clientHeight*devicePixelRatio);
  if(canvas.width!==w)canvas.width=w;
  if(canvas.height!==h)canvas.height=h;
  pen.fillStyle='#aaa99a';pen.fillRect(0,0,w,h);
  if(spectrum){
    const stacked=canvas.clientWidth<520;
    const width=canvas.clientWidth/(stacked?1:2),height=canvas.clientHeight/(stacked?2:1);
    let aboveFloor=false;
    for(let side=0;side<2;side++){
      pen.save();
      pen.scale(devicePixelRatio,devicePixelRatio);
      pen.translate(stacked?0:width*side,stacked?height*side:0);
      pen.beginPath();pen.rect(0,0,width,height);pen.clip();
      const visible=spectrumView.draw({width,height},pen,'spectrum',[],sources[side]);
      aboveFloor ||= visible;
      pen.fillText((dedicated?'DAC ':'')+(side?'R':'L')+' · dB',38,11);
      pen.restore();
    }
    return aboveFloor;
  }
  const inset=(dedicated?48:22)*devicePixelRatio;
  for(let side=0;side<2;side++){
    const mid=h*(side+.5)/2;
    pen.fillStyle=pen.strokeStyle='#30342e';pen.font='bold '+12*devicePixelRatio+'px monospace';
    pen.fillText((dedicated?'DAC ':'')+(side?'R':'L'),6*devicePixelRatio,mid);
    if(sources[side])sources[side].getFloatTimeDomainData(trace);else trace.fill(0);
    pen.beginPath();
    for(let i=0;i<trace.length;i++){
      const x=inset+i*(w-inset)/(trace.length-1);
      const y=mid-trace[i]*h*.7;
      if(i)pen.lineTo(x,y);else pen.moveTo(x,y);
    }
    pen.stroke();
  }
}
const observer=new ResizeObserver(draw);observer.observe(canvas);
let mutedVoices=0;
channels.slice(1).forEach((name,ch)=>{
  const button=document.createElement('button');
  button.textContent=name;
  button.setAttribute('aria-label','Mute '+name);
  button.setAttribute('aria-pressed','false');
  button.onclick=()=>{
    mutedVoices^=1<<ch;
    button.setAttribute('aria-pressed',Boolean(mutedVoices & (1<<ch)));
    node?.port.postMessage({type:'mute-voices',mask:mutedVoices});
  };
  el('voice-mutes').append(button);
});
const gainNodes={};
function gainValue(name){
  const muted=el(name+'-mute')?.getAttribute('aria-pressed')==='true';
  return muted?0:el(name+'-gain').valueAsNumber/100;
}
for(const name of ['master','psg','dac']){
  const slider=el(name+'-gain'), mute=el(name+'-mute');
  function update(){
    el(name+'-value').value=slider.value+'%';
    gainNodes[name]?.gain.setTargetAtTime(gainValue(name),ctx.currentTime,.004);
  }
  slider.oninput=update;
  if(mute)mute.onclick=()=>{
    mute.setAttribute('aria-pressed',mute.getAttribute('aria-pressed')!=='true');
    update();
  };
}
async function audio(){
  ctx??=new AudioContext();
  ready??=ctx.audioWorklet.addModule('./worklet.js').then(()=>{
    node=new AudioWorkletNode(ctx,'tetorica-t6w28',{numberOfOutputs:2,outputChannelCount:[2,2]});
    node.port.postMessage({type:'mute-voices',mask:mutedVoices});
    node.port.postMessage({type:'side-mutes',masks:sideMutes});
    ports=[0,1].map(port=>new SegaPSGSynth({transport:{clock:CLOCK,write:byte=>node.port.postMessage([port,byte])}}));
    node.port.onmessage=({data})=>{
      if(data.type==='timed-reply'){
        const call=pendingTimed.get(data.id);
        if(call){pendingTimed.delete(data.id);if(data.error)call.reject(Error(data.error));else call.resolve(data.value);}
        return;
      }
      if(data.type==='timed-error'){el('code-log').textContent=data.error;return;}
      if(data.type==='registers'){displayRegisters(data.regs);scheduledActive=data.scheduled;if(!timer)refreshScope();return;}
      if(data.type==='vgm'){receiveTrack(data);return;}
      if(data.type==='dac-rate'){
        if(dacIds[data.side]===data.id)previews[data.side].rateChanged(data);
        return;
      }
      if(data.type==='dac-started'){
        if(dacIds[data.side]===data.id)previews[data.side].started(data.time);
        return;
      }
      const {side,finished}=data;
      if(dacIds[side]===finished) {
        previews[side].finish();
        dacIds[side]=null;
        dacPads[side].setAttribute('aria-pressed','false');
      }
    };
    const split=ctx.createChannelSplitter(2);
    for(const name of ['master','psg','dac']){
      gainNodes[name]=ctx.createGain();
      gainNodes[name].gain.value=gainValue(name);
    }
    node.connect(gainNodes.psg,0);
    node.connect(gainNodes.dac,1);
    gainNodes.psg.connect(gainNodes.master);
    gainNodes.dac.connect(gainNodes.master);
    gainNodes.master.connect(split);
    gainNodes.master.connect(ctx.destination);
    scopes=stereoAnalysers(split);
    syncScope();
  }).catch(error=>{ready=undefined;throw error;});
  await Promise.all([ready,ctx.resume()]);
}
const dacPads=[el('dac-left'),el('dac-right')];
const dacIds=[null,null];
let nextHit=0;
const previews=['left','right'].map(side=>createSamplePreview(el('preview-'+side)));
const samples=setupSamples(previews,(side,rate)=>{
  if(dacIds[side])node?.port.postMessage({type:'pcm-rate',side,rate,id:dacIds[side]});
});
function triggerDac(side,sample,id){
  const voice=samples.voice(side,sample);
  const {rate,pcm}=voice;
  previews[side].start(voice);
  node.port.postMessage({type:'pcm',side,id,rate,samples:pcm});
  dacPads[side].setAttribute('aria-pressed','true');
  if(!timer)refreshScope();
}
async function hit(side){
  const id=++nextHit;
  dacIds[side]=id;
  try{
    await Promise.all([audio(),samples.idle()]);
    if(dacIds[side]!==id)return;
    const sample=samples.voice(side).path;
    triggerDac(side,sample,id);
    el('status').textContent=(side?'Right':'Left')+' DAC · '+sample;
    if(!timer)refreshScope();
  }catch(error){dacIds[side]=null;el('status').textContent=error.message;}
}
dacPads.forEach((pad,side)=>{pad.onclick=()=>hit(side);});
function volume(ch,pair){
  ports[1].setAttenuation(ch,pair[0]);ports[0].setAttenuation(ch,pair[1]);
}
function noiseMode(){
  ports[0].write(0xe0 | (mode===0?4:0) | clock);
}
function release(id){
  const press=active.get(id);if(!press)return;
  active.delete(id);
  if(owners[press.ch]===press){
    owners[press.ch]=null;
    if(ports) volume(press.ch,[15,15]);
  }
  highlight();
}
function highlight(){
  for(const button of el('keys').querySelectorAll('[data-key]'))
    button.setAttribute('aria-pressed',owners.some(press=>press?.key===button.dataset.key));
}
let timer,scheduledActive=false;
function scopeActive(dacOnly){
  return dacIds.some(Boolean)||(!dacOnly&&(trackState==='Playing'||scheduledActive||owners.some(Boolean)));
}
function refreshScope(){
  const spectrumDecaying=draw();
  if(ctx&&!el('dac-panel').hidden)for(const preview of previews)preview.update(ctx.currentTime);
  if(scopeActive(false)||spectrumDecaying) timer=setTimeout(refreshScope,40);
  else timer=undefined;
}
async function play(id,entry){
  if(active.has(id))return;
  const ch=selected?selected-1:autoChannels[next];
  if(!selected)next=(next+1)%autoChannels.length;
  const press={key:entry.key,ch,source:selected};
  active.set(id,press);owners[ch]=press;
  try{
    await audio();
    if(owners[ch]!==press)return;
    if(ch===3){if(noisePeriod!==null&&el('use-period').checked)ports[0].setPeriod(2,noisePeriod);
      else noisePeriod=ports[0].setNote(2,entry.noteName);
      noiseMode();syncNoise();
    }else{
      tonePeriods[ch]=ports[1].setNote(ch,entry.noteName);
      if(selected===ch+1)toneControl.updateVisual(tonePeriods[ch]);
    }
    volume(ch,levels[press.source]);highlight();
    el('status').textContent=channels[ch+1]+' · '+entry.noteName;
    if(!timer)refreshScope();
  }catch(error){release(id);el('status').textContent=error.message;}
}
function select(i){
  selected=i;updateSave();
  [...el('channels').children].forEach((b,j)=>b.setAttribute('aria-pressed',j===i));
  el('noise').hidden=i!==4;
  toneControl.element.hidden=i===0||i===4;
  if(i>0&&i<4)toneControl.updateVisual(tonePeriods[i-1]??256);
  syncListenSides();
  [...el('levels').querySelectorAll('label')].forEach((label,j)=>{
    label.querySelector('input').value=levels[i][j];
    label.querySelector('output').value=levels[i][j];
  });
}
channels.forEach((name,i)=>{
  const b=document.createElement('button');b.textContent=name;b.onclick=()=>select(i);el('channels').append(b);
});
['L attenuation','R attenuation'].forEach((name,side)=>{
  const label=document.createElement('label'), input=document.createElement('input'), out=document.createElement('output');
  label.append(name,input,out);el('listen-sides').before(label);
  input.type='range';input.min=0;input.max=15;
  input.oninput=()=>{
    levels[selected][side]=input.valueAsNumber;out.value=input.value;
    if(selected)saveEdit(selected-1);
    owners.forEach((p,ch)=>{if(ports && p && (selected===ch+1 || (!selected && !p.source)))volume(ch,levels[selected]);});
  };
});
const listenSides=el('listen-sides');
function syncListenSides(){
  listenSides.hidden=selected===0;
  if(!selected)return;
  const bit=1<<(selected-1);
  const side=(sideMutes[0]&bit)?'R':(sideMutes[1]&bit)?'L':'both';
  for(const button of listenSides.children)button.setAttribute('aria-pressed',String(button.dataset.side===side));
}
for(const button of listenSides.children)button.onclick=()=>{
  if(!selected)return;
  const bit=1<<(selected-1);
  sideMutes[0]=(sideMutes[0]&~bit)|(button.dataset.side==='R'?bit:0);
  sideMutes[1]=(sideMutes[1]&~bit)|(button.dataset.side==='L'?bit:0);
  node?.port.postMessage({type:'side-mutes',masks:sideMutes});
  syncListenSides();
  displayRegisters(latestRegisters);
};
function field(label,min,max,value,formatValue,onChange,host=el('noise-controls')){
  const control=createParamControl({label,min,max,step:1,value,formatValue,wheelAdjust:false,
    dragPixelsPerStep:8,directEntry:max>10,onChange});
  for(const btn of control.element.querySelectorAll('.param-button'))btn.setAttribute('aria-label',label+' '+btn.textContent);
  host.append(control.element);
  return control;
}
function editNoise(){
  syncNoise();
  if(ports){
    if(clock===3&&noisePeriod!==null)ports[0].setPeriod(2,noisePeriod);
    noiseMode();
  }
  saveEdit(3);
}
const toneControl=field('Tone period',0,1023,256,String,v=>{
  const ch=selected-1;
  tonePeriods[ch]=v;ports?.[1].setPeriod(ch,v);saveEdit(ch);
},el('tone-controls'));
const modeControl=field('Noise mode',0,1,mode,v=>['White','Periodic'][v],v=>{mode=v;editNoise();});
const clockControl=field('Clock',0,3,clock,v=>['CLK / 512','CLK / 1024','CLK / 2048','Variable'][v],v=>{clock=v;editNoise();});
const periodSlider=el('noise-period');
periodSlider.oninput=()=>{
  noisePeriod=periodSlider.valueAsNumber;
  el('use-period').checked=true;
  el('period-lock').hidden=false;
  el('preset-period').value=periodSlider.value;
  displayNoiseClock();
  // A noise-control write would restart the shift register on every drag step.
  ports?.[0].setPeriod(2,noisePeriod);
};
periodSlider.onchange=()=>saveEdit(3);
function displayNoiseClock(){
  const divider=clock===3?32*Math.max(1,noisePeriod??32):512<<clock;
  const hz=(CLOCK/divider).toLocaleString('en-US',{maximumFractionDigits:1});
  el('noise-clock-hz').textContent='Noise clock · '+hz+' Hz';
}
function syncNoise(){
  displayNoiseClock();
  modeControl.updateVisual(mode);clockControl.updateVisual(clock);
  periodSlider.value=String(noisePeriod??32);
  el('noise-period-control').hidden=clock!==3;
  el('period-lock').hidden=clock!==3||noisePeriod===null;
  el('preset-period').value=String(noisePeriod??32);
}
setupKeyboard(play,id=>{
  if(id===undefined){for(const held of active.keys())release(held);}
  else release(id);
},hit);
let track=null, trackId=0, trackState='Empty', sentTrack=null, dragging=false;
const seek=el('seek');
const files=el('files'),filesToggle=el('files-toggle');
filesToggle.onclick=()=>{
  const show=files.hidden;
  files.hidden=!show;
  filesToggle.setAttribute('aria-expanded',show);
};

el('pick-vgm').onclick=()=>el('vgm-file').click();
el('import-vgm').onclick=()=>{el('menu').open=false;el('vgm-file').click();};

function snapshotAt(tick){
  const state=new T6W28(44100),events=track.events;
  let cursor=0;
  while(cursor<events.length&&events[cursor]<=tick){
    const word=events[cursor+1];
    state.write(word>>8,word&255);cursor+=2;
  }
  return {tick,cursor,regs:state.reg,latch:state.latch};
}
let repeatRange=null;
const loopPointSetting=el('vgm-loop-point');
const loopPointKey='tetorica-ngp-t6w28:vgm-loop-point';
try{loopPointSetting.checked=localStorage.getItem(loopPointKey)!=='off';}catch{}
loopPointSetting.onchange=()=>{
  try{localStorage.setItem(loopPointKey,loopPointSetting.checked?'on':'off');}catch{}
  updateRange(Boolean(repeatRange));
};
function updateRange(enabled=false){
  repeatRange=enabled&&track?.ticks>0?{start:loopPointSetting.checked&&track.loop?track.loop:snapshotAt(0)}:null;
  el('repeat').disabled=!track?.ticks;
  el('repeat').setAttribute('aria-pressed',Boolean(repeatRange));
  node?.port.postMessage({type:'vgm-range',range:repeatRange});
}
el('repeat').onclick=()=>updateRange(!repeatRange);

function showPosition(seconds){
  el('vgm-status').textContent=trackState+(track?' · '+seconds.toFixed(2)+' / '+(track.ticks/44100).toFixed(2)+' s':'');
}
function transport(state,seconds=0){
  trackState=state;
  seek.closest('.vgm-controls').classList.toggle('empty',!track);
  seek.disabled=!track||state==='Starting';
  seek.max=String(track?.ticks??0);
  if(!dragging)seek.value=String(Math.round(seconds*44100));
  seek.setAttribute('aria-valuetext',(Number(seek.value)/44100).toFixed(2)+' seconds');

  el('vgm-play').disabled=!track||!['Ready','Paused','Stopped','Ended'].includes(state);
  el('vgm-pause').disabled=!['Playing','Paused'].includes(state);
  el('vgm-pause').textContent=state==='Paused'?'Resume':'Pause';
  el('vgm-stop').disabled=!track||['Ready','Stopped'].includes(state);
  showPosition(dragging?seek.valueAsNumber/44100:seconds);
}
function receiveTrack({id,state,seconds,regs}){
  if(id!==trackId)return;
  scheduledActive=false;
  for(let ch=0;ch<3;ch++)tonePeriods[ch]=regs[1][ch*2];
  noisePeriod=regs[0][4];
  el('period-lock').hidden=true;
  updateSave();
  const [right,left]=regs;
  for(let ch=0;ch<4;ch++)levels[ch+1]=[left[2*ch+1],right[2*ch+1]];
  const noise=right[6];
  mode=(noise&4)?0:1;
  clock=noise&3;
  syncNoise();
  if(state==='Paused'){
    el('use-period').checked=true;
    for(let ch=0;ch<4;ch++)presetFiles.edit(channelPaths[ch],capturePreset(regs,ch));
    targets.splice(0,4,...channelPaths);
  }
  displayRegisters(regs);
  if(selected)select(selected);
  transport(state,seconds);
  if(!timer)refreshScope();
}
const trackFiles=new Map();
let currentFile=null;
async function selectTrack(entry){
  if(currentFile&&track){
    currentFile.repeat=Boolean(repeatRange);
  }

  currentFile=entry;
  selectFile('/vgm/'+entry.name);
  el('track-name').textContent=entry.name;
  const id=++trackId;
  node?.port.postMessage({type:'clear-vgm'});
  track=null;sentTrack=null;dragging=false;updateRange();
  transport('Loading');
  try{
    const result=await readPocketVgm(entry.file);
    if(id!==trackId)return;
    track=result;
    transport('Ready');updateRange(entry.repeat);
  }catch(error){if(id===trackId)transport(error.message);}
}
el('vgm-file').onchange=event=>{
  const imported=Array.from(event.target.files);
  event.target.value='';
  if(!imported.length)return;
  let first;
  for(const file of imported){
    let name=file.name;
    for(let n=2;trackFiles.has(name);n++){
      const dot=file.name.lastIndexOf('.');
      const stem=dot>0?file.name.slice(0,dot):file.name;
      name=stem+' ('+n+')'+(dot>0?file.name.slice(dot):'');
    }
    const entry={name,file,repeat:false};
    trackFiles.set(name,entry);
    registerFile('/vgm/'+name,()=>selectTrack(entry));
    first??=entry;
  }
  selectTrack(first);
};
async function startPlayback(resume){
  const id=++trackId;
  transport('Starting');
  try{
    await audio();
    if(id!==trackId)return;
    sentTrack=track;
    node.port.postMessage(resume?{type:'resume-vgm',id}:{type:'start-vgm',track,id,range:repeatRange});
  }catch(error){
    if(id===trackId){transport(resume?'Paused':'Ready');el('vgm-status').textContent=error.message;}
  }
}
el('vgm-play').onclick=()=>startPlayback(false);
seek.oninput=()=>{
  dragging=true;
  const seconds=seek.valueAsNumber/44100;
  seek.setAttribute('aria-valuetext',seconds.toFixed(2)+' seconds');
  showPosition(seconds);
};
seek.onpointercancel=()=>{dragging=false;};
seek.onchange=async()=>{
  if(!track)return;
  const tick=seek.valueAsNumber,id=++trackId;
  dragging=false;
  transport('Seeking',tick/44100);
  try{
    await audio();
    if(id!==trackId)return;
    node.port.postMessage({type:'seek-vgm',track:sentTrack===track?null:track,id,...snapshotAt(tick)});
    node.port.postMessage({type:'vgm-range',range:repeatRange});
    sentTrack=track;
  }catch(error){if(id===trackId){transport('Ready');el('vgm-status').textContent=error.message;}}
};
el('vgm-pause').onclick=()=>{
  if(trackState==='Paused')return startPlayback(true);
  el('vgm-pause').disabled=true;node.port.postMessage({type:'pause-vgm'});
};
el('vgm-stop').onclick=()=>{
  ++trackId;
  node?.port.postMessage({type:'clear-vgm'});
  sentTrack=null;dragging=false;transport('Stopped');
};
select(0);highlight();

function setKeyboardChannels(channels){
  if(!Array.isArray(channels)||!channels.length||new Set(channels).size!==channels.length||
     !channels.every(ch=>[0,1,2].includes(ch)))throw Error('Choose distinct tone channels CH1–CH3.');
  if(autoChannels.join()!==channels.join())next=0;
  autoChannels=[...channels];
  el('channels').firstChild.textContent=channels.length===3?'AUTO':'AUTO · '+channels.map(ch=>ch+1).join('/');
}
function checkChannel(ch,max=3){
  if(!Number.isInteger(ch)||ch<0||ch>max)throw RangeError('Invalid channel');
}
function codeKeyOn(ch){
  checkChannel(ch);
  owners[ch]={ch,source:ch+1,code:true};
  volume(ch,levels[ch+1]);
  highlight();
  if(!timer)refreshScope();
}
function applyPreset(ch,p){
  validatePreset(p);checkChannel(ch);
  if((ch===3)!==(p.kind==='noise'))throw Error('Use CH4 for Noise and CH1–CH3 for Tone.');
  levels[ch+1]=[...p.attenuation];
  if(ch===3){
    noisePeriod=p.period;
    clock=p.clock;
    mode=p.mode==='white'?0:1;
    el('period-lock').hidden=p.clock!==3;
    el('preset-period').value=String(p.period);
    el('use-period').checked=true;
    syncNoise();
    if(ports){ports[0].setPeriod(2,p.period);noiseMode();}
  }else{
    tonePeriods[ch]=p.period;
    ports?.[1].setPeriod(ch,p.period);
  }
  if(ports&&owners[ch])volume(ch,levels[ch+1]);
  if(selected===ch+1)select(selected);
}
const presetFiles=setupPresetFiles({
  restore(preset,path){
    for(let ch=0;ch<4;ch++)if(target(ch)===path)applyPreset(ch,preset);
  },
  capture(){
    if(!selected)throw Error('Choose a channel.');
    const name=currentFile?.name.replace(/\.vg[zm]$/i,'').replace(/[^\p{L}\p{N}_-]+/gu,'-')??'Pocket';
    return {preset:currentPreset(selected-1),name:name+'-'+channels[selected]};
  },
  apply(p,path){
    const fixed=channelPaths.indexOf(path);
    const ch=fixed>=0?fixed:p.kind==='noise'?3:selected>=1&&selected<=3?selected-1:0;
    targets[ch]=path;select(ch+1);applyPreset(ch,p);
    if(protect.checked)saveEdit(ch,false);
  }
});
channelPaths.forEach((path,ch)=>applyPreset(ch,presetFiles.read(path)));
el('use-period').checked=presetFiles.restoredNoise;
const chip={
  readPreset:path=>presetFiles.read(path,false),setPreset:applyPreset,
  setKeyboardChannels,
  setPeriod(ch,period){
    checkChannel(ch,2);
    ports[1].setPeriod(ch,period);
    tonePeriods[ch]=period;
  },
  setAttenuation(ch,left,right){
    checkChannel(ch);
    if(![left,right].every(v=>Number.isInteger(v)&&v>=0&&v<=15))throw RangeError('Attenuation must be 0–15');
    levels[ch+1]=[left,right];
    if(owners[ch])volume(ch,levels[ch+1]);
    if(selected===ch+1)select(selected);
  },
  setNoise(type,period){
    if(!['white','periodic'].includes(type)||!Number.isInteger(period)||period<1||period>1023)throw RangeError('Choose white or periodic noise and period 1–1023');
    mode=type==='white'?0:1;
    clock=3;
    noisePeriod=period;syncNoise();
    ports[0].setPeriod(2,period);
    noiseMode();
  },
  noteOn(ch,note){checkChannel(ch,2);ports[1].setNote(ch,note);codeKeyOn(ch);},
  keyOn(ch){
    checkChannel(ch);
    if(ch<3&&tonePeriods[ch]!==null)ports[1].setPeriod(ch,tonePeriods[ch]);
    if(ch===3&&noisePeriod!==null){ports[0].setPeriod(2,noisePeriod);noiseMode();}
    codeKeyOn(ch);
  },
  keyOff(ch){chip.noteOff(ch);},
  noteOff(ch){
    checkChannel(ch);
    if(owners[ch]?.code){owners[ch]=null;volume(ch,[15,15]);highlight();}
  }
};
let nextRequest=0;
const pendingTimed=new Map();
attachRegisterTimedClient(chip,payload=>new Promise((resolve,reject)=>{
  const id=++nextRequest;
  pendingTimed.set(id,{resolve,reject});
  node.port.postMessage({type:'timed',id,payload});
}),pocketPlanTools(()=>levels.slice(1)));
const codeDacIds=[null,null];
function dacSide(side){
  if(!['left','right'].includes(side))throw Error('Choose left or right');
  return side==='left'?0:1;
}
const dac={
  play(side,sample){
    const index=dacSide(side);
    const id=++nextHit;
    codeDacIds[index]=dacIds[index]=id;
    triggerDac(index,sample,id);
  },
  setRate(side,hz){samples.setRate(dacSide(side),hz);}
};
const scripts=setupCode({audio:()=>Promise.all([audio(),samples.idle()]),now:()=>ctx?.currentTime??0,chip,dac,stop(){
  owners.forEach((_,ch)=>chip.noteOff(ch));
  codeDacIds.forEach((id,side)=>{
    if(id!==null&&dacIds[side]===id)node.port.postMessage({type:'stop-pcm',side,id});
  });
  setKeyboardChannels([0,1,2]);
}});

setupCassette(scripts.listScripts,presetFiles.list,samples);
installSpuFileContextMenu({
  root:files,onError:error=>{el('script-status').textContent=error.message;},
  getActions(path){
    if(path==='/')return [{id:'new',label:'New script…'}];
    if(['/samples','/vgm','/presets','/presets/dac','/examples'].includes(path))return [{id:'open',label:'Toggle folder'}];
    if(isSamplePath(path))return [{id:'open',label:'Open'}];
    const fixed=path===entryScript||channelPaths.includes(path)||path.startsWith('/examples/');
    return [{id:'open',label:'Open'},...path.startsWith('/vgm/')?[]:[
      {id:'duplicate',label:'Duplicate…'},{id:'rename',label:'Rename…',disabled:fixed},{id:'delete',label:'Delete…',disabled:fixed}]];
  },
  async onAction(action,path){
    if(action==='new')return el('new-script').click();
    if(action==='open')return [...files.querySelectorAll('[data-file-path]')].find(b=>b.dataset.filePath===path)?.click();
    const preset=path.startsWith('/presets/');
    let dest=null;
    if(action==='delete'){
      if(!confirm('Delete '+path+'?'))return;
    }else{
      const ext=preset?'.json':'.js',base=path.split('/').pop().slice(0,-ext.length);
      let leaf=prompt('Filename',base+(action==='duplicate'?' copy':'')+ext)?.trim();
      if(!leaf)return;
      if(!leaf.endsWith(ext))leaf+=ext;
      dest=(preset?'/presets/':'/')+leaf;
    }
    if(!preset)return scripts.editFile(action,path,dest);
    presetFiles.editFile(action,path,dest);
    targets.forEach((value,ch)=>{if(value===path&&action!=='duplicate')targets[ch]=dest??channelPaths[ch];});
    updateSave();
  }
});
