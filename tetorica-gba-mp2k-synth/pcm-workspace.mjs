// SPDX-License-Identifier: BSD-3-Clause
export function setupWorkspace(chooseTrack,onPanel,assignedFamily) {
  const el=id=>document.getElementById(id);
  const names={sequencer:'Sequencer',mp2k:'MP2K',soundchip:'SoundChip',dmgapu:'DMG APU',direct:'GBA Direct Sound',setting:'Setting',mixer:'Mixer',pcm:'PCM',psg:'PSG',adsr:'ADSR',lfo:'LFO',group:'Voice Group',mapping:'Key mapping',voice:'Voice',track:'Track',controls:'Volume / Pan / Pitch',keyboard:'Keyboard',code:'Code'};
  let mode='synth',editor='mp2k',section='track',trackTab='pcm',chip='direct',performance='keyboard',single='code';
  function tabBar(bar,ids,selected,change) {
    bar.replaceChildren();
    for (const id of ids) {
      const b=document.createElement('button');
      b.textContent=names[id];b.dataset.panel=id;b.setAttribute('aria-pressed',id===selected);
      b.onclick=()=>{change(id);render();};bar.append(b);
    }
  }
  function render() {
    const codeMode=mode!=='synth';
    document.querySelector('main').classList.toggle('code-mode',codeMode);
    el('synth-mode').setAttribute('aria-pressed',!codeMode);
    const sequenceMode=mode==='sequencer';
    el('sequencer-mode').setAttribute('aria-pressed',sequenceMode);
    el('code-mode').setAttribute('aria-pressed',codeMode && !sequenceMode);
    const editing=codeMode ? single : editor;
    const panel=editing==='soundchip' ? chip : editing;
    el('track-panel').hidden=['soundchip','setting','mixer','code','sequencer'].includes(editing) || (editing==='mp2k' && section==='group');
    el('synth-preset-field').hidden=editing!=='mp2k' || section!=='track' || !['pcm','psg','adsr','mapping'].includes(trackTab);
    el('chip-tabs').hidden=editing!=='soundchip';
    tabBar(el('chip-tabs'),['direct','dmgapu'],chip,id=>chip=id);
    const instrument=section==='track' ? trackTab : 'group';
    el('mp2k-tabs').hidden=editing!=='mp2k';
    tabBar(el('mp2k-tabs'),['track','group'],section,id=>section=id);
    el('mp2k-detail-tabs').hidden=editing!=='mp2k' || section==='group';
    if (section==='track') {
      const bar=el('mp2k-detail-tabs');
      tabBar(bar,['adsr','mapping','controls','lfo'],trackTab,id=>trackTab=id);
      const source=document.createElement('span');
      source.className='mode-switch audition-source';
      source.setAttribute('role','group');
      source.setAttribute('aria-label','Edit and audition sound source');
      tabBar(source,['pcm','psg'],trackTab,id=>trackTab=id);
      const label=document.createElement('span');
      label.textContent='Edit & audition';
      label.className='audition-label';
      source.prepend(label);
      bar.prepend(source);
    }
    for (const id of ['pcm','psg','adsr','mapping','controls','lfo','group']) el(id+'-panel').hidden=editing!=='mp2k' || id!==instrument;
    for (const id of ['dmgapu','direct','mixer','setting','keyboard','code','sequencer']) {
      el(id+'-panel').hidden=id!==panel && (codeMode || id!==performance);
    }
    el('bottom-tabs').hidden=codeMode;
    if (codeMode) tabBar(el('top-tabs'),['code','sequencer','mp2k','soundchip','mixer','setting','keyboard'],single,id=>{single=id;if (id==='sequencer' || id==='code') mode=id;});
    else {
      tabBar(el('top-tabs'),['mp2k','soundchip','mixer','setting'],editor,id=>editor=id);
      tabBar(el('bottom-tabs'),['keyboard','code','sequencer'],performance,id=>performance=id);
    }
    onPanel(panel);
  }
  el('sequencer-mode').onclick=()=>{mode=single='sequencer';render();};
  el('code-mode').onclick=()=>{mode=single='code';render();};
  el('synth-mode').onclick=()=>{mode='synth';render();};
  el('files-toggle').onclick=()=>{
    el('files-pane').hidden=!el('files-pane').hidden;
    el('files-toggle').setAttribute('aria-pressed',!el('files-pane').hidden);
  };
  for (let track=-1;track<16;track++) {
    const b=document.createElement('button');b.textContent=track<0?'AUTO':'CH'+(track+1);
    b.onclick=()=>chooseTrack(track);el('tracks').append(b);
  }
  render();
  function keyboardFamily() {
    const panel=mode==='synth' ? editor : single;
    if (panel==='soundchip') return chip==='direct' ? 'pcm' : 'psg';
    return panel==='mp2k' && section==='track' && ['pcm','psg'].includes(trackTab) ? trackTab : undefined;
  }
  function followVoice() {
    if (section==='track' && ['pcm','psg'].includes(trackTab) && trackTab!==assignedFamily()) {trackTab=assignedFamily();render();}
  }
  return {keyboardFamily,followVoice};
}
