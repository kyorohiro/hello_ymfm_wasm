// SPDX-License-Identifier: BSD-3-Clause
import {setupCommandEditor} from './pcm-command-editor.mjs';
import {compileSong} from './pcm-song.mjs';
import {factorySongs,bassSong,hitSong,parseScore,validSongName} from './pcm-song-files.mjs';

import {setupArrangementEditor} from './pcm-arrangement-editor.mjs';
import {setupEventEditor} from './pcm-event-editor.mjs';

export function setupSequencer(files,play,pause,stop,trigger,programLabel,editProgram,programKeys,loadRuntime) {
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
  let currentPrograms=[],programSong;
  function songPrograms(song) {
    const used=new Map();
    for (const {bank,program} of compileSong(song).events) {
      if (program!==undefined) used.set(bank+'/'+program,{bank,program});
    }
    return [...used.values()];
  }
  function voiceText({bank,program,note}) {
    return 'Bank '+bank+' · Program '+program+' — '+(programLabel(bank,program,note) ?? 'Unassigned');
  }
  function refreshPrograms() {
    refreshVoice();
    refreshInitialVoice();
    const panel=el('score-voices');
    panel.hidden=!currentPrograms.length;
    el('score-programs').replaceChildren(...currentPrograms.map(voice=>{
      const button=document.createElement('button');
      button.textContent=voiceText(voice);
      button.onclick=()=>editProgram(voice.bank,voice.program);
      return button;
    }));
  }
  function loadPrograms(song) {
    const previous=currentPrograms;
    currentPrograms=song?songPrograms(song):[];
    const missing=voices=>voices.some(({bank,program})=>!programLabel(bank,program));
    if (programSong!==select.value || !previous.length || (!missing(previous) && missing(currentPrograms)))
      el('score-voices').open=missing(currentPrograms);
    programSong=select.value;
    refreshPrograms();
  }
  function applyEdit(song) {
    const text=JSON.stringify(song,null,2);
    applyText(text);
    editor.value=text;
    loadPrograms(song);
  }
  const showError=error=>message.textContent=error;
  const {load:loadEvents,refreshVoice,refreshInitialVoice}=setupEventEditor(song=>{applyEdit(song);loadArrangement(song);},showError,voiceText,programKeys);
  const loadArrangement=setupArrangementEditor((song,pattern)=>{applyEdit(song);loadEvents(song,pattern);},showError);
  const commands=setupCommandEditor(loadRuntime,applyEdit,bank=>{
    const prefix=bank+'/';
    return programKeys().filter(key=>key.startsWith(prefix)).map(key=>{
      const program=Number(key.slice(prefix.length));
      return {program,name:programLabel(bank,program)};
    });
  });
  function loadEditors(song) {
    const mode=Boolean(song?.commandTracks);
    loadEvents(mode?null:song);loadArrangement(mode?null:song);loadPrograms(song);
    for (const id of ['score-events','arr-fields']) el(id).hidden=mode;
    commands.load(select.value,mode?song:null);
    el('score-play').textContent=mode?'Preview '+(song.previewTicks ?? 384)+' ticks':'Play';
  }
  function readSong(path) {
    const name=path.replace(/^\/songs\//,'');
    if (!validSongName(name) || files.songText(name)===undefined) throw Error('Unknown song '+path);
    const song=parseScore(files.songText(name));
    names.set(song,name);
    return song;
  }
  function showSequencer() {
    document.querySelector('nav:not([hidden]) [data-panel="sequencer"]').click();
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
    if (reset) {commands.reset();buffers.clear();programSong=undefined;}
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
  const dialog=el('song-dialog'),template=el('song-template'),filename=el('song-filename');
  const blank=JSON.stringify({version:1,bpm:120,ppq:24,tracks:[{channel:0,notes:[]}]},null,2);
  for (const name of Object.keys(factorySongs)) template.add(new Option(name,name));
  let suggested='';
  function chooseTemplate() {
    const source=template.value,stem=source?source.slice(0,-5):'song';
    let number=1,name=source;
    while (!name || files.songText(name)!==undefined) {
      name=stem+'-'+number+'.json';
      number++;
    }
    if (!filename.value || filename.value===suggested) filename.value=name;
    suggested=name;
    filename.setCustomValidity('');
    const voices=source?songPrograms(JSON.parse(factorySongs[source])):[];
    el('song-programs').replaceChildren(...voices.map(voice=>{
      const row=document.createElement('li');
      row.textContent=voiceText(voice);
      return row;
    }));
    el('song-programs').hidden=!voices.length;
  }
  template.onchange=chooseTemplate;
  filename.oninput=()=>filename.setCustomValidity('');
  function newSong(source) {
    template.value=source;filename.value='';chooseTemplate();dialog.showModal();
  }
  el('new-song').onclick=()=>newSong('');
  el('new-command-song').onclick=()=>newSong('track-jump.json');
  el('song-cancel').onclick=()=>dialog.close();
  el('song-form').onsubmit=event=>{
    event.preventDefault();
    let name=filename.value.trim();
    if (name && !/\.json$/i.test(name)) name+='.json';
    if (!validSongName(name) || files.songText(name)!==undefined) {
      filename.setCustomValidity('Choose an unused song file name.');filename.reportValidity();return;
    }
    files.createSong(name,template.value?factorySongs[template.value]:blank);
    dialog.close();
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
    commands.transport(active,state);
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
  return {readSong,name:song=>names.get(song),refresh,refreshPrograms,refreshVoice,transport,restore(name){commands.discard(name);buffers.delete(name);open(name);}};
}
