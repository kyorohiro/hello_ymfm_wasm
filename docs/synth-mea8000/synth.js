// SPDX-License-Identifier: BSD-3-Clause
import { frequencies, bandwidths, levels, durations, presets, pack, unpack } from './frames.js';
const el = id => document.getElementById(id);
const keyboard = 'asdfghjk';
const notes = [48,50,52,53,55,57,59,60];
const names = ['C3','D3','E3','F3','G3','A3','B3','C4'];
const patches = structuredClone(presets);
let frames, selected, context, loading, node, held;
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
    node.connect(context.destination);
    node.port.onmessage = ({data}) => { playing = data; indicate(); };
  }).catch(error => { loading = undefined; throw error; });
  return Promise.all([loading, context.resume()]);
}
async function press(i) {
  held = i;
  try {
    await audio();
    if (held !== i) return;
    const pitch = Math.round(440 * 2**((notes[i]-69)/12)/2);
    node.port.postMessage({frames:bytes(),pitch});
    for (const [index,button] of Array.from(el('keys').children).entries()) button.setAttribute('aria-pressed',index===i);
    initialPitch = pitch*2;
    draw();
    el('status').textContent = names[i] + ' · Initial pitch ' + pitch*2 + ' Hz';
  } catch(error) { el('status').textContent = error.message; }
}
function release(i) {
  if (i !== held) return;
  held = undefined;
  node?.port.postMessage({stop:true});
  for (const button of el('keys').children) button.setAttribute('aria-pressed','false');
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
  el('bytes').textContent = pack(f).map(n=>n.toString(16).toUpperCase().padStart(2,'0')).join(' ');
  el('del').disabled = frames.length===1;
}
function changed() {
  node?.port.postMessage({frames:bytes()});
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
    select.onchange = () => { set(select.selectedIndex); changed(); select.blur(); };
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
function movePad(event) {
  const bounds = el('pad').getBoundingClientRect();
  const quantize = value => Math.max(0,Math.min(31,Math.round(value*31)));
  const f = frames[selected];
  f.f2 = quantize((event.clientX-bounds.left)/bounds.width);
  f.f1 = quantize(1-(event.clientY-bounds.top)/bounds.height);
  node?.port.postMessage({frames:bytes()});
  render();
}
el('pad').onpointerdown = event => {
  el('pad').setPointerCapture(event.pointerId);
  movePad(event);
};
el('pad').onpointermove = event => {
  if (el('pad').hasPointerCapture(event.pointerId)) movePad(event);
};
for (const key of Object.keys(patches)) el('presets').add(new Option(key));
function switchPreset() {
  release(held);
  frames = patches[el('presets').value];
  selected = 0;
  render();
}
el('presets').onchange = () => { switchPreset(); el('presets').blur(); };
el('add').onclick = () => {
  const copy = structuredClone(frames[selected]);
  frames.splice(++selected,0,copy);
  changed(); render();
};
el('del').onclick = () => {
  frames.splice(selected,1);
  selected=Math.min(selected,frames.length-1);
  changed(); render();
};
for (let i=0;i<notes.length;i++) {
  const button = document.createElement('button');
  button.textContent = names[i]+' · '+keyboard[i].toUpperCase();
  button.onpointerdown = event => { button.setPointerCapture(event.pointerId); press(i); };
  button.onlostpointercapture = () => release(i);
  button.onclick = event => {
    if (event.detail===0) { press(i); setTimeout(()=>release(i),400); }
  };
  el('keys').append(button);
}
window.addEventListener('keydown',event => {
  if (event.ctrlKey||event.metaKey||event.altKey||event.target.closest('select,input,textarea')) return;
  const i = keyboard.indexOf(event.key.toLowerCase());
  if (i>=0 && !event.repeat) { release(held); press(i); }
});
window.addEventListener('keyup',event=>release(keyboard.indexOf(event.key.toLowerCase())));
window.addEventListener('blur',()=>release(held));
switchPreset();
