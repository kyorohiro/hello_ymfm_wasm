// SPDX-License-Identifier: BSD-3-Clause
import {editableFrame, pack} from './frames.js';

// High to low bits within each byte. Amplitude straddles bytes 3 and 4.
const fields = [
  [['BW1',2],['BW2',2],['BW3',2],['BW4',2]],
  [['F3',3],['F2',5]],
  [['F1',5],['Amp high',3]],
  [['Amp low',1],['Duration',2],['Pitch / noise',5]]
];

export function parseFrameHex(text) {
  const value=text.trim();
  if (!/^(?:[0-9a-f]{2}\s*){3}[0-9a-f]{2}$/i.test(value)) throw Error('Enter four hex bytes, for example AA 91 CC 60.');
  return value.match(/[0-9a-f]{2}/gi).map(byte=>parseInt(byte,16));
}

export function createBitMap(root) {
  const bits=fields.map((groups,index)=>{
    const byte=document.createElement('div');
    const heading=document.createElement('strong');
    heading.textContent='Byte '+(index+1);
    byte.append(heading);
    const digits=[];
    for(const [name,width] of groups) {
      const group=document.createElement('div');
      const label=document.createElement('small');
      label.textContent=name;
      const binary=document.createElement('span');
      for(let n=0;n<width;n++) {
        const digit=document.createElement('b');
        digits.push(digit);
        binary.append(digit);
      }
      group.append(label,binary);
      byte.append(group);
    }
    root.append(byte);
    return digits;
  });
  return (bytes,before)=>{
    bytes.forEach((value,i)=>bits[i].forEach((digit,j)=>{
      const mask=1<<(7-j);
      digit.textContent=value & mask?'1':'0';
      digit.classList.toggle('flipped',Boolean(before && ((value^before[i]) & mask)));
    }));
  };
}

export function setupByteEditor(getFrame,onChange) {
  const el=id=>document.getElementById(id);
  const controls=el('frame-hex');
  const histories=new WeakMap();
  let shown, lastHex;
  const showBits=createBitMap(el('bit-map'));
  function render(frame) {
    const bytes=pack(frame);
    const hex=bytes.map(n=>n.toString(16).toUpperCase().padStart(2,'0')).join(' ');
    if(frame!==shown || hex!==lastHex) {
      controls.value=hex;
      el('hex-error').textContent='';
    }
    shown=frame;
    lastHex=hex;
    const state=histories.get(frame);
    showBits(bytes,state?.before);
    el('undo-frame').disabled=!state?.undo.length;
  }
  function remember(frame,before) {
    const raw=pack(before);
    if(pack(frame).every((byte,i)=>byte===raw[i])) return;
    const state=histories.get(frame) ?? {undo:[]};
    // Pointer moves share the snapshot taken on pointerdown.
    if(state.undo.at(-1)!==before) {
      state.undo.push(before);
      if(state.undo.length>64) state.undo.shift();
    }
    state.before=raw;
    histories.set(frame,state);
  }
  el('hex-form').onsubmit=event=>{
    event.preventDefault();
    const frame=getFrame();
    let raw;
    try { raw=parseFrameHex(controls.value); }
    catch(error) { el('hex-error').textContent=error.message; return; }
    const before=structuredClone(frame);
    if(pack(frame).some((byte,i)=>byte!==raw[i])) {
      Object.assign(frame,editableFrame(raw));
      remember(frame,before);
      onChange();
    }
    lastHex=undefined;
    render(frame);
  };
  el('undo-frame').onclick=()=>{
    const frame=getFrame(),state=histories.get(frame);
    if(!state?.undo.length) return;
    state.before=pack(frame);
    Object.assign(frame,state.undo.pop());
    onChange();
  };
  return {render,remember};
}
