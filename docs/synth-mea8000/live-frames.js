// SPDX-License-Identifier: BSD-3-Clause
import {createBitMap} from './byte-editor.js';
import {unpack} from './frames.js';

export function setupLiveFrames(editPreset) {
  const el=id=>document.getElementById(id);
  const rows=el('live-frames');
  const showBits=createBitMap(el('live-bits'));
  let current, previous, selected=0, active=-1;
  let live=false, dirty=false, pending=false;
  function select(index) {
    if (!current?.frames[index]) return;
    selected=index;
    for(let i=0;i<rows.children.length;i++) rows.children[i].setAttribute('aria-pressed',i===index);
    showBits(current.frames[index],previous?.frames[index]);
  }
  function draw() {
    pending=false;
    if(!live || el('instrument').hidden || !current) return;
    if(dirty) {
      const buttons=current.frames.map((bytes,index)=>{
        const frame=unpack(bytes), button=document.createElement('button');
        button.textContent=(index+1)+' · '+(frame.noise?'Noise':'Voice')+' · '+frame.ms+' ms';
        const hex=document.createElement('code');
        hex.textContent=bytes.map(n=>n.toString(16).toUpperCase().padStart(2,'0')).join(' ');
        button.append(hex);
        button.onclick=()=>select(index);
        return button;
      });
      rows.replaceChildren(...buttons);
      el('live-bits').hidden=false;
      select(Math.min(selected,buttons.length-1));
      dirty=false;
    }
    el('live-source').textContent=current.source+' · '+current.pitch*2+' Hz · '+(active<0?'Last sent':'Frame '+(active+1));
    for(let i=0;i<rows.children.length;i++) rows.children[i].classList.toggle('playing',i===active);
  }
  function schedule() {
    if(!pending && live && !el('instrument').hidden) {
      pending=true;
      requestAnimationFrame(draw);
    }
  }
  function switchView(on) {
    live=on;
    el('bytes-edit').setAttribute('aria-pressed',!on);
    el('bytes-live').setAttribute('aria-pressed',on);
    el('edit-inspector').hidden=on;
    el('live-inspector').hidden=!on;
    schedule();
  }
  el('bytes-edit').onclick=()=>switchView(false);
  el('bytes-live').onclick=()=>switchView(true);
  const capture=el('capture-preset');
  capture.onclick=()=>{
    if (!current) return;
    const preset={version:1,pitch:current.pitch,frames:current.frames.map(bytes=>Array.from(bytes))};
    const index=Math.min(selected,preset.frames.length-1);
    if(editPreset(preset,index)) switchView(false);
  };
  return {
    sent(sequence,frames,pitch,source) {
      capture.disabled=false;
      previous=current;
      current={sequence,frames,pitch,source};
      active=-1;
      dirty=true;
      schedule();
    },
    position(sequence,index) {
      if(sequence!==current?.sequence) return;
      active=index;
      schedule();
    },
    schedule,
    clear() {
      capture.disabled=true;
      current=previous=undefined;
      active=-1;selected=0;dirty=false;
      rows.replaceChildren();
      el('live-bits').hidden=true;
      el('live-source').textContent='Waiting for a note.';
    }
  };
}
