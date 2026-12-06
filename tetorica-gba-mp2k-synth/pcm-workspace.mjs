// SPDX-License-Identifier: BSD-3-Clause
export function setupWorkspace(chooseTrack,onPanel) {
  const el=id=>document.getElementById(id);
  const names={sequencer:'Sequencer',mp2k:'MP2K',soundchip:'SoundChip',dmgapu:'DMG APU',direct:'GBA Direct Sound',setting:'Setting',mixer:'Mixer',pcm:'PCM',psg:'PSG',adsr:'ADSR',lfo:'LFO',group:'Voice Group',keyboard:'Keyboard',code:'Code'};
  let codeMode=false,editor='mp2k',instrument='pcm',chip='direct',performance='keyboard',single='code';
  function tabBar(bar,ids,selected,change) {
    bar.replaceChildren();
    for (const id of ids) {
      const b=document.createElement('button');
      b.textContent=names[id];b.dataset.panel=id;b.setAttribute('aria-pressed',id===selected);
      b.onclick=()=>{change(id);render();};bar.append(b);
    }
  }
  function render() {
    document.querySelector('main').classList.toggle('code-mode',codeMode);
    el('synth-mode').setAttribute('aria-pressed',!codeMode);
    el('code-mode').setAttribute('aria-pressed',codeMode);
    const editing=codeMode ? single : editor;
    const panel=editing==='soundchip' ? chip : editing;
    const score=editing==='mp2k' && instrument==='sequencer';
    el('track-panel').hidden=score || ['soundchip','setting','mixer','code'].includes(editing);
    el('synth-preset-field').hidden=score || editing!=='mp2k';
    el('chip-tabs').hidden=editing!=='soundchip';
    tabBar(el('chip-tabs'),['direct','dmgapu'],chip,id=>chip=id);
    const children=['pcm','psg','adsr','lfo','group','sequencer'];
    el('mp2k-tabs').hidden=editing!=='mp2k';
    tabBar(el('mp2k-tabs'),children,instrument,id=>instrument=id);
    for (const id of children) el(id+'-panel').hidden=editing!=='mp2k' || id!==instrument;
    for (const id of ['dmgapu','direct','mixer','setting','keyboard','code']) {
      el(id+'-panel').hidden=id!==panel && (codeMode || id!==performance);
    }
    el('bottom-tabs').hidden=codeMode;
    if (codeMode) tabBar(el('top-tabs'),['code','mp2k','soundchip','mixer','setting','keyboard'],single,id=>single=id);
    else {
      tabBar(el('top-tabs'),['mp2k','soundchip','mixer','setting'],editor,id=>editor=id);
      tabBar(el('bottom-tabs'),['keyboard','code'],performance,id=>performance=id);
    }
    onPanel(panel);
  }
  el('code-mode').onclick=()=>{codeMode=true;single='code';render();};
  el('synth-mode').onclick=()=>{codeMode=false;render();};
  el('files-toggle').onclick=()=>{
    el('files-pane').hidden=!el('files-pane').hidden;
    el('files-toggle').setAttribute('aria-pressed',!el('files-pane').hidden);
  };
  for (let track=-1;track<16;track++) {
    const b=document.createElement('button');b.textContent=track<0?'AUTO':'CH'+(track+1);
    b.onclick=()=>chooseTrack(track);el('tracks').append(b);
  }
  render();
  return ()=>{
    const panel=codeMode ? single : editor;
    if (panel==='soundchip') return chip==='direct' ? 'pcm' : 'psg';
    return panel==='mp2k' && ['pcm','psg'].includes(instrument) ? instrument : undefined;
  };
}
