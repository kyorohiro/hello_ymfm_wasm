// SPDX-License-Identifier: BSD-3-Clause
import {setupCommandEditor} from './pcm-command-editor.mjs';
import {factorySongs,parseScore,validSongName} from './pcm-song-files.mjs';

export function setupSequencer(files,play,pause,stop,bankVoices,loadRuntime) {
  const el=id=>document.getElementById(id);
  const select=el('score-select'),message=el('score-message');
  const names=new WeakMap();
  let starting=false;
  const commands=setupCommandEditor(loadRuntime,song=>{
    const text=JSON.stringify(song,null,2);
    parseScore(text);
    files.stage(':song:'+select.value,text);
  },bankVoices);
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
    message.textContent='';
    const song=readSong(name);
    commands.load(name,song);
    if (user) files.selectSong(name);
  }
  function refresh(reset=true) {
    if (reset) commands.reset();
    select.replaceChildren();
    const tree=el('song-files');
    tree.replaceChildren();
    for (const [name,saved] of files.songs()) {
      select.add(new Option('/songs/'+name,name));

      const button=document.createElement('button');
      button.dataset.filePath='/songs/'+name;button.textContent=name;button.dataset.path=':song:'+name;
      button.toggleAttribute('data-dirty',files.songText(name)!==saved);
      button.onclick=()=>{open(name,true);showSequencer();};
      tree.append(button);
    }

    open(files.selectedSong());
    el('new-song').disabled=false;
  }
  select.onchange=()=>open(select.value,true);
  const dialog=el('song-dialog'),template=el('song-template'),filename=el('song-filename');
  for (const name of Object.keys(factorySongs)) template.add(new Option(name,name));
  let suggested='';
  function chooseTemplate() {
    const source=template.value,stem=factorySongs[source]?source.slice(0,-5):'song';
    let number=1,name=factorySongs[source]?source:'';
    while (!name || files.songText(name)!==undefined) {
      name=stem+'-'+number+'.json';
      number++;
    }
    if (!filename.value || filename.value===suggested) filename.value=name;
    suggested=name;
    filename.setCustomValidity('');

  }
  template.onchange=chooseTemplate;
  filename.oninput=()=>filename.setCustomValidity('');
  function newSong(source) {
    template.value=source;filename.value='';chooseTemplate();dialog.showModal();
  }
  el('new-song').onclick=()=>newSong(':track');
  el('new-command-song').onclick=()=>newSong(':track');
  el('song-cancel').onclick=()=>dialog.close();
  el('song-form').onsubmit=event=>{
    event.preventDefault();
    let name=filename.value.trim();
    if (name && !/\.json$/i.test(name)) name+='.json';
    if (!validSongName(name) || files.songText(name)!==undefined) {
      filename.setCustomValidity('Choose an unused song file name.');filename.reportValidity();return;
    }
    const blankTrack={version:1,bpm:120,commandTracks:['FINE']};
    files.createSong(name,template.value===':track'?JSON.stringify(blankTrack,null,2):factorySongs[template.value]);
    dialog.close();
    refresh(false);
    open(name,true);
    showSequencer();
  };
  el('score-play').onclick=async()=>{
    if (starting) return;
    starting=true;el('score-play').disabled=true;
    message.textContent='';
    try {
      commands.applyEdits();
      await play(readSong(select.value));
    }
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
    el('score-position').hidden=!active;
    if (!state && active) return;
    el('score-position').textContent=state ? [active.label,state.position+' / '+(state.end ?? '∞')+' updates',state.bpm && state.bpm+' BPM'].filter(Boolean).join(' · ') : 'Idle';

  }
  function editFile(action,from,to) {
    if (action==='delete' && files.songs().length===1) throw Error('Keep at least one sequence in the cassette');
    if (to) commands.copyDraft(from,to);
    if (action!=='duplicate') commands.discard(from);
    files.updateWorkspace(to?[[ ':song:'+to,files.songText(from) ]]:[],action==='duplicate'?[]:[':song:'+from]);
    files.selectSong(to ?? files.songs()[0][0]);
    refresh(false);
  }
  return {readSong,editFile,name:song=>names.get(song),refresh,transport,restore(name){commands.discard(name);open(name);}};
}
