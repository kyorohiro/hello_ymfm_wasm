// SPDX-License-Identifier: BSD-3-Clause
import {SegaPSGSynth} from '../js/segapsgsynth.js';
import {CLOCK} from './t6w28.js';
const el=id=>document.getElementById(id);
const channels=['AUTO','CH1','CH2','CH3','Noise'];
const keys='awsedftgyhujk';
const notes=['C4','C#4','D4','D#4','E4','F4','F#4','G4','G#4','A4','A#4','B4','C5'];
const levels=channels.map(()=>[5,5]);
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
async function audio(){
  ctx??=new AudioContext();
  ready??=ctx.audioWorklet.addModule('./worklet.js').then(()=>{
    node=new AudioWorkletNode(ctx,'tetorica-t6w28',{outputChannelCount:[2]});
    ports=[0,1].map(port=>new SegaPSGSynth({transport:{clock:CLOCK,write:byte=>node.port.postMessage([port,byte])}}));
    const split=ctx.createChannelSplitter(2);
    node.connect(split);node.connect(ctx.destination);
    scopes=[0,1].map(side=>{const a=ctx.createAnalyser();a.fftSize=trace.length;split.connect(a,side);return a;});
  }).catch(error=>{ready=undefined;throw error;});
  await Promise.all([ready,ctx.resume()]);
}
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
  if(owners.some(Boolean)) timer=setTimeout(refreshScope,40);
  else timer=undefined;
}
async function play(id,i){
  if(active.has(id))return;
  const ch=selected?selected-1:next;
  if(!selected)next=(next+1)%3;
  const press={i,ch,source:selected};
  active.set(id,press);owners[ch]=press;
  try{
    await audio();
    if(owners[ch]!==press)return;
    if(ch===3){ports[0].setNote(2,notes[i]);noiseMode();}
    else ports[1].setNote(ch,notes[i]);
    volume(ch,levels[press.source]);highlight();
    el('status').textContent=channels[ch+1]+' · '+notes[i];
    if(!timer)refreshScope();
  }catch(error){release(id);el('status').textContent=error.message;}
}
function select(i){
  selected=i;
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
for(const id of ['mode','clock'])el(id).onchange=()=>{if(ports && owners[3])noiseMode();};
notes.forEach((note,i)=>{
  const b=document.createElement('button'),small=document.createElement('small');small.textContent=keys[i].toUpperCase();
  b.append(note,small);el('keys').append(b);
  b.onpointerdown=e=>{b.setPointerCapture(e.pointerId);play('p'+e.pointerId,i);};
  b.onlostpointercapture=e=>release('p'+e.pointerId);
  b.onclick=e=>{if(e.detail===0){const id='click'+i;play(id,i);setTimeout(()=>release(id),250);}};
});
window.addEventListener('keydown',e=>{
  if(e.ctrlKey||e.altKey||e.metaKey)return;
  const i=keys.indexOf(e.key.toLowerCase());if(i<0)return;
  e.preventDefault();if(!e.repeat)play(e.code,i);
});
window.addEventListener('keyup',e=>release(e.code));
window.addEventListener('blur',()=>{for(const id of active.keys())release(id);});
select(0);highlight();
