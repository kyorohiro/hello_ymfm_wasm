// SPDX-License-Identifier: BSD-3-Clause
import {firstScore,bassSong,hitSong,parseScore,validSongName} from './pcm-song-files.mjs';

import {setupArrangementEditor} from './pcm-arrangement-editor.mjs';
import {setupEventEditor} from './pcm-event-editor.mjs';

export function setupSequencer(files,play,pause,stop,trigger) {
  const el=id=>document.getElementById(id);
  const select=el('score-select'),editor=el('score-json'),message=el('score-message');
  const effects=el('score-effect'),triggerButton=el('score-trigger');
  effects.onchange=()=>{triggerButton.disabled=!effects.value;};
  triggerButton.onclick=async()=>{
    try {await trigger(readSong(effects.value));}
    catch(error) {if (error.message!=='Stopped') message.textContent=error.message;}
  };
  const names=new WeakMap(),buffers=new Map();
  let starting=false,previousRows;
  function applyText(text) {
    const data=parseScore(text);
    files.stage(':song:'+select.value,text);
    buffers.delete(select.value);
    message.textContent='Applied';
    return data;
  }
  function applyEdit(song) {
    const text=JSON.stringify(song,null,2);
    applyText(text);
    editor.value=text;
  }
  const showError=error=>message.textContent=error;
  const loadEvents=setupEventEditor(song=>{applyEdit(song);loadArrangement(song);},showError);
  const loadArrangement=setupArrangementEditor((song,pattern)=>{applyEdit(song);loadEvents(song,pattern);},showError);
  function loadEditors(song) {loadEvents(song);loadArrangement(song);}
  function readSong(path) {
    const name=path.replace(/^\/songs\//,'');
    if (!validSongName(name) || files.songText(name)===undefined) throw Error('Unknown song '+path);
    const song=parseScore(files.songText(name));
    names.set(song,name);
    return song;
  }
  function showSequencer() {
    document.querySelector('#top-tabs [data-panel="mp2k"]').click();
    document.querySelector('#mp2k-tabs [data-panel="sequencer"]').click();
  }
  function open(name,user=false) {
    select.value=name;
    for (const button of el('song-files').children) button.setAttribute('aria-pressed',button.textContent===name);
    editor.value=buffers.get(name) ?? files.songText(name);
    message.textContent='';
    loadEditors(buffers.has(name)?null:JSON.parse(editor.value));
    if (user) {
      files.selectSong(name);
      if (name===bassSong && !effects.value && files.songText(hitSong)!==undefined) {
        effects.value=hitSong; effects.onchange();
      }
    }
  }
  function refresh(reset=true) {
    if (reset) buffers.clear();
    const previousEffect=effects.value;
    effects.replaceChildren(new Option('None',''));
    select.replaceChildren();
    const tree=el('song-files');
    tree.replaceChildren();
    for (const [name,saved] of files.songs()) {
      select.add(new Option(name,name));
      effects.add(new Option(name,name));
      const button=document.createElement('button');
      button.textContent=name;button.dataset.path=':song:'+name;
      button.toggleAttribute('data-dirty',files.songText(name)!==saved);
      button.onclick=()=>{open(name,true);showSequencer();};
      tree.append(button);
    }
    if (!reset && files.songText(previousEffect)!==undefined) effects.value=previousEffect;
    effects.onchange();
    open(files.selectedSong());
    el('new-song').disabled=false;
  }
  select.onchange=()=>open(select.value,true);
  editor.oninput=()=>{buffers.set(select.value,editor.value);loadEditors(null);};
  el('score-apply').onclick=()=>{
    try {
      loadEditors(applyText(editor.value));
    } catch(error) {message.textContent=error.message;}
  };
  el('new-song').onclick=()=>{
    let number=1;
    while (files.songText('song-'+number+'.json')!==undefined) number++;
    let name=prompt('Song file name','song-'+number+'.json')?.trim();
    if (!name) return;
    if (!/\.json$/i.test(name)) name+='.json';
    if (!validSongName(name) || files.songText(name)!==undefined) {el('file-status').textContent='Choose an unused song file name.';return;}
    files.createSong(name,firstScore);
    refresh(false);
    open(name,true);
    showSequencer();
  };
  el('score-play').onclick=async()=>{
    if (starting) return;
    starting=true;el('score-play').disabled=true;
    try {const song=readSong(select.value);await play(song);}
    catch(error) {if(error.message!=='Stopped') message.textContent=error.message;}
    finally {starting=false;el('score-play').disabled=!!current;}
  };
  el('score-pause').onclick=pause;
  el('score-stop').onclick=stop;
  let current;
  function transport(active,state) {
    current=active;
    el('score-play').disabled=starting || !!active;
    el('score-pause').disabled=el('score-stop').disabled=!active;
    el('score-pause').textContent=active?.paused?'Resume':'Pause';
    if (!state && active) return;
    el('score-position').textContent=state ? [active.label,state.position+' / '+(state.end ?? '∞')+' updates',state.bpm && state.bpm+' BPM'].filter(Boolean).join(' · ') : 'Idle';
    const rows=state?.tracks ?? [];
    const signature=JSON.stringify(rows);
    if (signature===previousRows) return;
    previousRows=signature;
    el('score-tracks').replaceChildren(...rows.map(({track,voice,volume,pan,notes})=>{
      const row=document.createElement('tr');
      for (const value of ['CH'+(track+1),voice.join(' / '),volume,pan,notes.map(([key,release])=>key+(release?' (release)':'')).join(', ') || '—']) row.insertCell().textContent=value;
      return row;
    }));
  }
  return {readSong,name:song=>names.get(song),refresh,transport,restore(name){buffers.delete(name);open(name);}};
}
