// SPDX-License-Identifier: BSD-3-Clause
import { buildKeyboard, createFretboardLayout, createFretboardState, findLayoutEntry,
  renderFretboardControls, setFretPosition, setInstrument, setStringWindowIndex,
  shiftStringWindowIndex } from '../synth/synth_keyboard.js';
import { createParamControl } from '../synth/synth_controls.js';

export function setupKeyboard(press, release, hit) {
  const el = id => document.getElementById(id);
  const state = createFretboardState();
  let octave = 0, layout;
  const keys = el('keys');
  const down = (id,entry) => {
    if(entry.key==='1'||entry.key==='2')hit(Number(entry.key)-1);
    else press(id,entry);
  };
  function render() {
    release();
    layout = createFretboardLayout({state,octave});
    renderFretboardControls({state, instrumentRoot:el('instruments'), positionRoot:el('positions'),
      fretDisplayRoot:el('fret'), stringWindowRoot:el('strings'),
      onInstrumentChange:value=>{setInstrument(state,value);render();},
      onPositionPresetSelect:value=>{setFretPosition(state,value);render();},
      onStringWindowChange:value=>{setStringWindowIndex(state,value);render();}});
    buildKeyboard({root:keys,rowDefs:layout.rowDefs,layoutEntries:layout.entries,showPitch:false,
      onPointerDown:(e,entry)=>down('ptr'+e.pointerId,entry),
      onPointerUp:e=>release('ptr'+e.pointerId),onPointerCancel:e=>release('ptr'+e.pointerId)});
    for (const entry of layout.entries) {
      const button=keys.querySelector('[data-key="'+entry.key+'"]');
      const dac=entry.key==='1'?'DAC L':entry.key==='2'?'DAC R':null;
      if(dac)button.querySelector('span').textContent=dac;
      button.setAttribute('aria-label',(dac??entry.noteName)+' ('+entry.label+')');
    }
  }
  el('octave').append(createParamControl({label:'Octave',min:-2,max:2,step:1,value:0,
    onChange:value=>{octave=value;render();}}).element);
  const rangeControls='#master-gain, #psg-gain, #dac-gain, #noise-period, #sweep-left, #sweep-right';
  for(const bar of document.querySelectorAll(rangeControls)) {
    // Let native range dragging finish, then return arrow keys to the fretboard.
    const releaseFocus=()=>bar.blur();
    bar.addEventListener('pointerup',releaseFocus);
    bar.addEventListener('pointercancel',releaseFocus);
    bar.addEventListener('click',event=>{if(event.detail>0) releaseFocus();});
  }
  window.addEventListener('keydown',e=>{
    if (e.defaultPrevented || e.isComposing || e.altKey || e.ctrlKey || e.metaKey ||
        e.target.closest?.('select,textarea,.monaco-editor,[contenteditable],dialog[open]')) return;
    const rangeControl=e.target.matches?.(rangeControls);
    if(e.target.closest?.('input') && !rangeControl) return;
    const key=e.key.toLowerCase();
    if (key.startsWith('arrow')) {
      if (rangeControl || e.target.closest?.('button,[role=slider]')) return;
      e.preventDefault();
      if (key==='arrowup'||key==='arrowdown') shiftStringWindowIndex(state,key==='arrowup'?1:-1);
      else setFretPosition(state,Math.min(24,state.horizontalFretPosition+(key==='arrowright'?1:-1)));
      render(); return;
    }
    const entry=findLayoutEntry(layout.entries,(key===' '||key==='enter') ? e.target.closest?.('#keys button')?.dataset.key : key);
    if (entry) { e.preventDefault(); if (!e.repeat) down(e.code,entry); }
  });
  window.addEventListener('keyup',e=>release(e.code));
  window.addEventListener('blur',()=>release());
  render();
}
