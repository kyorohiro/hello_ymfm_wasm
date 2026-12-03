// SPDX-License-Identifier: BSD-3-Clause
import {SegaPSGSynth} from '../js/segapsgsynth.js';
import {capturePreset,validatePreset,setupPresetFiles} from './presets.js';
import {readPocketVgm} from './vgm.js';
import {setupCassette} from './cassette.js';
import {setupCode} from './code.js';
import {CLOCK,T6W28} from './t6w28.js';
import {makePercussion,PCM_RATE} from './dac.js';
const el=id=>document.getElementById(id);
const channels=['AUTO','CH1','CH2','CH3','Noise'];
const registerRows=channels.slice(1).map(name=>{
  const row=el('voice-registers').tBodies[0].insertRow();
  const heading=document.createElement('th');
  heading.scope='row';heading.textContent=name;row.append(heading);
  return Array.from({length:4},()=>row.insertCell());
});
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
function displayRegisters([right,left]){
  const noise=right[6],clock=noise&3;
  registerRows.forEach((cells,ch)=>{
    const period=ch<3?left[ch*2]:clock===3?right[4]:'CLK / '+(512<<clock);
    const mode=ch<3?'—':noise&4?'White':'Periodic';
    const values=[period,mode,left[ch*2+1],right[ch*2+1]];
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
const keys='awsedftgyhujk';
const notes=['C4','C#4','D4','D#4','E4','F4','F#4','G4','G#4','A4','A#4','B4','C5'];
const levels=channels.map(()=>[5,5]);
let pausedRegs=null, noisePeriod=null;
const tonePeriods=[null,null,null];
function updateSave(){
  el('save-preset').disabled=!pausedRegs||selected===0;
}
let autoChannels=[0,1,2];
const active=new Map(), owners=Array(4).fill(null);
let selected=0, next=0, ctx, ready, node, ports, scopes=[];
const canvas=document.querySelector('canvas'), pen=canvas.getContext('2d');
const trace=new Float32Array(512);
function draw(){
  const w=Math.round(canvas.clientWidth*devicePixelRatio), h=Math.round(canvas.clientHeight*devicePixelRatio);
  if(canvas.width!==w)canvas.width=w;
  if(canvas.height!==h)canvas.height=h;
  pen.fillStyle='#aaa99a';pen.fillRect(0,0,w,h);
  for(let side=0;side<2;side++){
    const mid=h*(side+.5)/2;
    if(scopes[side]) scopes[side].getFloatTimeDomainData(trace);
    pen.fillStyle=pen.strokeStyle='#30342e';pen.font='bold '+12*devicePixelRatio+'px monospace';
    pen.fillText(side?'R':'L',6*devicePixelRatio,mid);
    pen.beginPath();
    for(let i=0;i<trace.length;i++){
      const x=22*devicePixelRatio+i*(w-22*devicePixelRatio)/(trace.length-1);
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
    ports=[0,1].map(port=>new SegaPSGSynth({transport:{clock:CLOCK,write:byte=>node.port.postMessage([port,byte])}}));
    node.port.onmessage=({data})=>{
      if(data.type==='registers'){displayRegisters(data.regs);return;}
      if(data.type==='vgm'){receiveTrack(data);return;}
      const {side,finished}=data;
      if(dacIds[side]===finished) {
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
    scopes=[0,1].map(side=>{const a=ctx.createAnalyser();a.fftSize=trace.length;split.connect(a,side);return a;});
  }).catch(error=>{ready=undefined;throw error;});
  await Promise.all([ready,ctx.resume()]);
}
const dacPads=[el('dac-left'),el('dac-right')];
const dacIds=[null,null];
let nextHit=0;
const percussion=makePercussion();
function triggerDac(side,sample,id){
  node.port.postMessage({type:'pcm',side,id,rate:PCM_RATE,samples:percussion[sample]});
  dacPads[side].setAttribute('aria-pressed','true');
  if(!timer)refreshScope();
}
async function hit(side){
  const id=++nextHit, sample=el('sample').value;
  dacIds[side]=id;
  try{
    await audio();
    if(dacIds[side]!==id)return;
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
  ports[0].write(0xe0 | (el('mode').selectedIndex===0?4:0) | el('clock').selectedIndex);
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
  [...el('keys').children].forEach((button,i)=>button.setAttribute('aria-pressed',owners.some(press=>press?.i===i)));
}
let timer;
function refreshScope(){
  draw();
  if(trackState==='Playing' || owners.some(Boolean) || dacIds.some(Boolean)) timer=setTimeout(refreshScope,40);
  else timer=undefined;
}
async function play(id,i){
  if(active.has(id))return;
  const ch=selected?selected-1:autoChannels[next];
  if(!selected)next=(next+1)%autoChannels.length;
  const press={i,ch,source:selected};
  active.set(id,press);owners[ch]=press;
  try{
    await audio();
    if(owners[ch]!==press)return;
    if(ch===3){if(noisePeriod!==null&&el('use-period').checked)ports[0].setPeriod(2,noisePeriod);
      else ports[0].setNote(2,notes[i]);
      noiseMode();}
    else ports[1].setNote(ch,notes[i]);
    volume(ch,levels[press.source]);highlight();
    el('status').textContent=channels[ch+1]+' · '+notes[i];
    if(!timer)refreshScope();
  }catch(error){release(id);el('status').textContent=error.message;}
}
function select(i){
  selected=i;updateSave();
  [...el('channels').children].forEach((b,j)=>b.setAttribute('aria-pressed',j===i));
  el('noise').hidden=i!==4;
  [...el('levels').children].forEach((label,j)=>{
    label.querySelector('input').value=levels[i][j];
    label.querySelector('output').value=levels[i][j];
  });
}
channels.forEach((name,i)=>{
  const b=document.createElement('button');b.textContent=name;b.onclick=()=>select(i);el('channels').append(b);
});
['L attenuation','R attenuation'].forEach((name,side)=>{
  const label=document.createElement('label'), input=document.createElement('input'), out=document.createElement('output');
  label.append(name,input,out);el('levels').append(label);
  input.type='range';input.min=0;input.max=15;
  input.oninput=()=>{
    levels[selected][side]=input.valueAsNumber;out.value=input.value;
    owners.forEach((p,ch)=>{if(ports && p && (selected===ch+1 || (!selected && !p.source)))volume(ch,levels[selected]);});
  };
});
for(const id of ['mode','clock'])el(id).onchange=()=>{
  el('period-lock').hidden=noisePeriod===null||el('clock').selectedIndex!==3;
  if(ports && owners[3])noiseMode();
};
notes.forEach((note,i)=>{
  const b=document.createElement('button'),small=document.createElement('small');small.textContent=keys[i].toUpperCase();
  b.append(note,small);el('keys').append(b);
  b.onpointerdown=e=>{b.setPointerCapture(e.pointerId);play('p'+e.pointerId,i);};
  b.onlostpointercapture=e=>release('p'+e.pointerId);
  b.onclick=e=>{if(e.detail===0){const id='click'+i;play(id,i);setTimeout(()=>release(id),250);}};
});
window.addEventListener('keydown',e=>{
  if(e.ctrlKey||e.altKey||e.metaKey||e.target.closest?.('#editor, textarea, [contenteditable=true]'))return;
  if(e.key==='1'||e.key==='2'){
    e.preventDefault();
    if(!e.repeat)hit(Number(e.key)-1);
    return;
  }
  const i=keys.indexOf(e.key.toLowerCase());if(i<0)return;
  e.preventDefault();if(!e.repeat)play(e.code,i);
});
window.addEventListener('keyup',e=>release(e.code));
window.addEventListener('blur',()=>{for(const id of active.keys())release(id);});
let track=null, trackId=0, trackState='Empty', sentTrack=null, dragging=false;
const seek=el('seek');
const files=el('files'),filesToggle=el('files-toggle');
filesToggle.onclick=()=>{
  const show=files.hidden||!files.open;
  files.hidden=!show;files.open=show;
  filesToggle.setAttribute('aria-expanded',show);
};
files.ontoggle=()=>filesToggle.setAttribute('aria-expanded',!files.hidden&&files.open);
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
let markA=null,markB=null,repeatRange=null;
function updateRange(enabled=false){
  const valid=markA!==null&&markB!==null&&markB>markA;
  repeatRange=enabled&&valid?{start:snapshotAt(markA),end:markB}:null;
  for(const [id,tick] of [['a',markA],['b',markB]]){
    const button=el('mark-'+id);
    button.textContent=id.toUpperCase()+(tick===null?'':' '+(tick/44100).toFixed(2));
    button.disabled=!track;
  }
  el('repeat').disabled=!valid;
  el('repeat').setAttribute('aria-pressed',Boolean(repeatRange));
  node?.port.postMessage({type:'vgm-range',range:repeatRange});
}
el('mark-a').onclick=()=>{markA=seek.valueAsNumber;updateRange(Boolean(repeatRange));};
el('mark-b').onclick=()=>{markB=seek.valueAsNumber;updateRange(Boolean(repeatRange));};
el('repeat').onclick=()=>updateRange(!repeatRange);

function showPosition(seconds){
  el('vgm-status').textContent=trackState+(track?' · '+seconds.toFixed(2)+' / '+(track.ticks/44100).toFixed(2)+' s':'');
}
function transport(state,seconds=0){
  trackState=state;
  seek.disabled=!track||state==='Starting';
  seek.max=String(track?.ticks??0);
  if(!dragging)seek.value=String(Math.round(seconds*44100));
  seek.setAttribute('aria-valuetext',(Number(seek.value)/44100).toFixed(2)+' seconds');
  if(state!=='Paused'){pausedRegs=null;updateSave();}
  el('vgm-play').disabled=!track||!['Ready','Paused','Stopped','Ended'].includes(state);
  el('vgm-pause').disabled=!['Playing','Paused'].includes(state);
  el('vgm-pause').textContent=state==='Paused'?'Resume':'Pause';
  el('vgm-stop').disabled=!track||['Ready','Stopped'].includes(state);
  showPosition(dragging?seek.valueAsNumber/44100:seconds);
}
function receiveTrack({id,state,seconds,regs}){
  if(id!==trackId)return;
  pausedRegs=state==='Paused'?regs:null;
  tonePeriods.fill(null);noisePeriod=null;
  el('period-lock').hidden=true;
  updateSave();
  const [right,left]=regs;
  for(let ch=0;ch<4;ch++)levels[ch+1]=[left[2*ch+1],right[2*ch+1]];
  const noise=right[6];
  el('mode').selectedIndex=(noise&4)?0:1;
  el('clock').selectedIndex=noise&3;
  displayRegisters(regs);
  if(selected)select(selected);
  transport(state,seconds);
  if(!timer)refreshScope();
}
const trackFiles=new Map();
let currentFile=null;
async function selectTrack(entry){
  if(currentFile&&track){
    currentFile.a=markA;currentFile.b=markB;currentFile.repeat=Boolean(repeatRange);
  }
  currentFile?.button.setAttribute('aria-pressed','false');
  currentFile=entry;
  entry.button.setAttribute('aria-pressed','true');
  el('track-name').textContent=entry.name;
  const id=++trackId;
  node?.port.postMessage({type:'clear-vgm'});
  track=null;sentTrack=null;dragging=false;markA=markB=null;updateRange();
  transport('Loading');
  try{
    const result=await readPocketVgm(entry.file);
    if(id!==trackId)return;
    track=result;markA=entry.a;markB=entry.b;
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
    const button=document.createElement('button');
    const entry={name,file,button,a:null,b:null,repeat:false};
    button.textContent='/vgm/'+name;button.setAttribute('aria-pressed','false');
    button.onclick=()=>selectTrack(entry);
    trackFiles.set(name,entry);el('vgm-files').append(button);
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
    el('clock').selectedIndex=p.clock;
    el('mode').selectedIndex=p.mode==='white'?0:1;
    el('period-lock').hidden=p.clock!==3;
    el('preset-period').value=String(p.period);
    el('use-period').checked=true;
    if(ports){ports[0].setPeriod(2,p.period);noiseMode();}
  }else{
    tonePeriods[ch]=p.period;
    ports?.[1].setPeriod(ch,p.period);
  }
  if(ports&&owners[ch])volume(ch,levels[ch+1]);
  if(selected===ch+1)select(selected);
}
const presetFiles=setupPresetFiles({
  capture(){
    if(!pausedRegs||!selected)throw Error('Pause playback and select a voice.');
    const name=currentFile.name.replace(/\.vg[zm]$/i,'').replace(/[^\p{L}\p{N}_-]+/gu,'-');
    return {preset:capturePreset(pausedRegs,selected-1),name:name+'-'+channels[selected]};
  },
  apply(p){
    const ch=p.kind==='noise'?3:selected>=1&&selected<=3?selected-1:0;
    select(ch+1);applyPreset(ch,p);
  }
});
const chip={
  readPreset:presetFiles.read,setPreset:applyPreset,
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
    el('mode').selectedIndex=type==='white'?0:1;
    el('clock').selectedIndex=3;
    noisePeriod=null;el('period-lock').hidden=true;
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
  noteOff(ch){
    checkChannel(ch);
    if(owners[ch]?.code){owners[ch]=null;volume(ch,[15,15]);highlight();}
  }
};
const codeDacIds=[null,null];
const dac={play(side,sample){
  if(!['left','right'].includes(side)||!Object.hasOwn(percussion,sample))throw Error('Choose left/right and kick/rim');
  const index=side==='left'?0:1;
  const id=++nextHit;
  codeDacIds[index]=dacIds[index]=id;
  triggerDac(index,sample,id);
}};
const listScripts=setupCode({audio,now:()=>ctx?.currentTime??0,chip,dac,stop(){
  owners.forEach((_,ch)=>chip.noteOff(ch));
  codeDacIds.forEach((id,side)=>{
    if(id!==null&&dacIds[side]===id)node.port.postMessage({type:'stop-pcm',side,id});
  });
  setKeyboardChannels([0,1,2]);
}});

setupCassette(listScripts,presetFiles.list);
