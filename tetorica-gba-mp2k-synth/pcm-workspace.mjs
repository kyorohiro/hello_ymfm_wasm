// SPDX-License-Identifier: BSD-3-Clause
export function setupWorkspace(chooseTrack) {
  const el=id=>document.getElementById(id);
  const names={pcm:'PCM',adsr:'ADSR',group:'Voice Group',keyboard:'Keyboard',code:'Code'};
  let codeMode=false,editor='pcm',performance='keyboard',single='code';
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
    for (const id of ['pcm','group','keyboard','code']) {
      const visible=id===editing || (id==='pcm' && editing==='adsr') || (!codeMode && id===performance);
      el(id+'-panel').hidden=!visible;
    }
    el('pcm-panel').classList.toggle('adsr-only',editing==='adsr');
    el('bottom-tabs').hidden=codeMode;
    if (codeMode) tabBar(el('top-tabs'),['code','pcm','adsr','group','keyboard'],single,id=>single=id);
    else {
      tabBar(el('top-tabs'),['pcm','adsr','group'],editor,id=>editor=id);
      tabBar(el('bottom-tabs'),['keyboard','code'],performance,id=>performance=id);
    }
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
}
