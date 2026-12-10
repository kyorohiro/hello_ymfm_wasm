// SPDX-License-Identifier: BSD-3-Clause
import {squareLimits} from './pcm-square.mjs';
import {waveShapes} from './pcm-wave.mjs';
import {setupWaveEditor} from './pcm-wave-editor.mjs';
import {defaultAdsr} from './pcm-envelope.mjs';

export function renderVoiceEditor(panel,item,resolved,save) {
  panel.replaceChildren();
  const root=item.owned ?? resolved;
  let sound=root,section=panel;
  const tabs=document.createElement('nav');
  tabs.setAttribute('aria-label','Voice settings');
  panel.append(tabs);
  const sections=new Map();
  function tab(title) {
    section=document.createElement('div');
    panel.append(section);
    const button=document.createElement('button');
    button.textContent=title;
    button.onclick=()=>{
      panel.dataset.tab=title;
      for (const [name,[body,control]] of sections) {
        body.hidden=name!==title;
        control.setAttribute('aria-pressed',name===title);
      }
    };
    tabs.append(button);
    sections.set(title,[section,button]);
  }
  function field(title,input) {
    const label=document.createElement('label');
    label.append(title+' ',input);section.append(label,' ');
    return input;
  }
  function number(title,value,min,max,change) {
    const input=document.createElement('input');
    Object.assign(input,{type:'number',min,max,value,required:true});
    field(title,input).onchange=()=>{
      if (!input.reportValidity()) return;
      change(input.valueAsNumber);save();
    };
  }
  function select(title,choices,value,change) {
    const input=document.createElement('select');
    for (const choice of choices) input.add(new Option(choice,choice));
    input.value=value;
    field(title,input).onchange=()=>change(input.value);
  }
  if (root.keys) {
    tab('Key mapping');
    const keys=Object.keys(root.keys);
    if (!keys.length) return;
    const key=keys.includes(panel.dataset.key)?panel.dataset.key:keys[0];
    select('Input key',keys,key,next=>{panel.dataset.key=next;renderVoiceEditor(panel,item,resolved,save);});
    const entry=root.keys[key];
    number('Play key',entry.playKey,0,127,n=>entry.playKey=n);
    sound=entry.sample;
  }
  tab(sound.samples?'PCM':'PSG');
  if (sound.samples) {
    const canvas=document.createElement('canvas');
    canvas.width=720;canvas.height=82;
    canvas.style.cssText='display:block;width:100%;height:82px;background:#45415e;margin:.4rem 0';
    canvas.setAttribute('aria-label','Voice PCM waveform');
    section.append(canvas);
    const ctx=canvas.getContext('2d'),length=sound.samples.length-1;
    ctx.strokeStyle='#a6e2db';ctx.beginPath();
    for (let x=0;x<canvas.width;x++) {
      const start=Math.floor(x*length/canvas.width),end=Math.floor((x+1)*length/canvas.width);
      let low=sound.samples[start],high=low;
      for (let i=start+1;i<end;i++) {low=Math.min(low,sound.samples[i]);high=Math.max(high,sound.samples[i]);}
      const y=41-high*0.31;
      if (x) ctx.lineTo(x,y);else ctx.moveTo(x,y);
      ctx.lineTo(x,41-low*0.31);
    }
    ctx.stroke();
    number('Drum pan',sound.drumPan ?? 64,0,127,n=>sound.drumPan=n);
    select('Playback rate',['pitched','fixed'],sound.playbackRate ?? 'pitched',v=>{sound.playbackRate=v;save();});
    number('Root key',sound.rootKey,0,127,n=>sound.rootKey=n);
    const loop=document.createElement('input');loop.type='checkbox';loop.checked=sound.loop;
    field('Loop',loop).onchange=()=>{sound.loop=loop.checked;save();};
    number('Loop start',sound.loopStart,0,(sound.loopEnd ?? length)-1,n=>sound.loopStart=n);
    number('Loop end',sound.loopEnd ?? length,sound.loopStart+1,length,n=>sound.loopEnd=n);
  } else if (sound.type?.startsWith('square')) {
    number('Duty',sound.duty,0,3,n=>{if (item.owned) sound.duty=n;else item.squareDuty=n;});
    if (sound.type==='square1') number('Sweep',sound.sweep ?? 0,0,127,n=>{if (item.owned) sound.sweep=n;else item.squareSweep=n;});
  } else if (sound.type==='noise') {
    select('Noise width',['7','15'],sound.width,v=>{if (item.owned) sound.width=Number(v);else item.noiseWidth=Number(v);save();});
  } else if (sound.type==='wave') {
    const canvas=document.createElement('canvas'),label=document.createElement('output');
    canvas.className='voice-wave';canvas.tabIndex=0;canvas.width=640;canvas.height=80;
    canvas.setAttribute('aria-label','Edit next Wave note');
    const hint=document.createElement('small');
    hint.textContent='Drag to draw · ←/→ point · ↑/↓ level';
    const shapes=new Map();
    const points=()=>item.owned?sound.points:item.wave;
    let dirty=false;
    function commit() {
      if (dirty) {dirty=false;save(false);}
    }
    function change(values) {
      if (item.owned) sound.points=values;else item.wave=values;
      dirty=true;
      redraw();
      if (!dragging) commit();
    }
    let dragging=false;
    const render=setupWaveEditor(canvas,label,{identity:()=>item,read:points,write:change});
    function redraw() {
      render();
      for (const [shape,button] of shapes)
        button.setAttribute('aria-pressed',waveShapes[shape].every((v,i)=>v===points()[i]));
    }
    canvas.addEventListener('pointerdown',e=>{if (e.button===0) dragging=true;},true);
    canvas.addEventListener('lostpointercapture',()=>{dragging=false;commit();});
    section.append('Next note ');
    for (const [shape,values] of Object.entries(waveShapes)) {
      const button=document.createElement('button');
      button.textContent=shape[0].toUpperCase()+shape.slice(1);
      button.onclick=()=>change([...values]);shapes.set(shape,button);
      section.append(button,' ');
    }
    section.append(hint,' ',label,canvas);redraw();
  }
  tab('ADSR');
  for (const [key,value] of Object.entries(sound.adsr ?? defaultAdsr)) {
    number(key[0].toUpperCase()+key.slice(1),value,0,sound.samples?255:squareLimits[key],n=>{
      const adsr={...(sound.adsr ?? defaultAdsr),[key]:n};
      if (item.owned) sound.adsr=adsr;
      else item[sound.type==='wave'?'waveAdsr':sound.type==='noise'?'noiseAdsr':'squareAdsr']=adsr;
    });
  }
  (sections.get(panel.dataset.tab) ?? sections.get(sound.samples?'PCM':'PSG'))[1].click();
}
