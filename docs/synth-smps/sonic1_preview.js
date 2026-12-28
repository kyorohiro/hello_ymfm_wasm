// SPDX-License-Identifier: BSD-3-Clause
import {parseSonic1,hex} from './driver.js';
import {sonic1Banks} from './sonic1_banks.js';
import {audition} from './audio.js';

import {checkSonic1Bank,openCollection} from './collection.js';
import {createProject} from './project.js';
export function mountSonic1Preview({volume,mix,pause,addProject}) {
  const get=id=>document.getElementById(id);
  const dialog=get('s1Preview'), files=get('s1Files'), list=get('s1Songs');
  const play=get('s1Play'), toggle=get('s1Pause'), stop=get('s1Stop'), status=get('s1Status');
  let banks={},session,selection=[],paused=false;
  function reset(message='Ready') {
    session?.audio?.close();
    session=null;
    paused=false;
    play.disabled=false;
    toggle.disabled=stop.disabled=true;
    toggle.textContent='Pause';
    status.textContent=message;
    get('s1Tracks').textContent='';
  }
  get('openSonic1').onclick=()=>files.click();
  const edit=get('s1Edit'), all=get('s1All');
  const folder=get('s1Folder');
  get('openSonic1Folder').onclick=()=>folder.click();
  files.onchange=folder.onchange=async({target})=>{
    if(!target.files.length) return;
    const inputs=Array.from(target.files,f=>[
      (f.webkitRelativePath?.split('/').slice(1).join('/') || f.name).toLowerCase(),f
    ]);
    const paths=new Map(inputs);
    target.value='';
    pause();
    list.replaceChildren();
    reset('Loading…');
    edit.disabled=true;
    all.hidden=true;
    const token=session={};
    play.disabled=true;
    get('s1Banks').textContent='Read-only preview';
    dialog.showModal();
    try {
      selection=inputs.filter(([path])=>!path.startsWith("._")).filter(([path])=>/^[^/]+\.smp$/.test(path))
        .map(([,file])=>file).sort((a,b)=>a.name.localeCompare(b.name));
      if(!selection.length) throw Error('Choose the Sonic 1 folder containing retail .smp files.');
      const loaded=await sonic1Banks(paths);
      if(session!==token) return;
      banks=loaded;
      get('s1Banks').textContent='Read-only · FM'+(banks.psg?' + PSG':'')+(banks.dac?' + DAC':'');
      edit.disabled=false;
      all.hidden=selection.length<2;
      all.textContent='Edit all '+selection.length+' songs';
      list.replaceChildren(...selection.map(file=>new Option(file.name)));
      reset();
    } catch(error) { if(session===token) status.textContent=error.message; }
  };
  list.onchange=()=>reset();
  dialog.onclose=()=>{ if(dialog.open) return; reset(); banks={}; selection=[]; list.replaceChildren(); };
  stop.onclick=()=>reset('Stopped');
  async function open(editing) {
    const index=list.selectedIndex,file=selection[index];
    const active=session={};
    play.disabled=true;
    stop.disabled=false;
    status.textContent='Loading…';
    try {
      async function read(input) {
        if(input.size>65536) throw Error('Choose a Sonic 1 .smp file up to 64 KiB.');
        return new Uint8Array(await input.arrayBuffer());
      }
      if(editing==='all') {
        const entries=selection.map(input=>({path:input.name,...banks,read:()=>read(input)}));
        const group=await openCollection(entries,(n,total)=>{
          if(active!==session) throw Error('Cancelled');
          status.textContent='Opening song '+n+' / '+total;
        },'sonic1');
        if(active!==session) return;
        dialog.close();
        addProject(file.name,group.songs[index].project);
        return;
      }
      const bytes=await read(file);
      if(active!==session) return;
      const song=Object.assign(parseSonic1(bytes),banks);
      if(!song.voice || !song.tracks.some(t=>t.label.startsWith('FM')))
        throw Error('No local FM bank or FM tracks.');
      if(editing) {
        if(song.tracks.some(t=>t.label==='FM6')) delete song.dac;
        checkSonic1Bank(song);
        const project=createProject(song);
        project.selectTrack('Source');
        dialog.close();
        addProject(file.name,project);
        return;
      }
      active.audio=audition(song,volume.value/100,state=>{
        if(active!==session) return;
        status.textContent='Playing · Frame '+state.frame+' · Tempo $'+hex(state.tempo)+' · Countdown '+state.accumulator;
        const dac=song.dac && !song.tracks.some(t=>t.label==='FM6');
        get('s1Tracks').textContent=state.tracks.filter(t=>t.label==='DAC'?dac:t.label.startsWith('FM') || song.psg).map(t=>{
          const id=t.label==='DAC'?t.drum:t.voice;
          const source=t.label==='DAC'?'Drum':t.label.startsWith('PSG')?'Env':'Voice';
          return t.label+'   '+(t.stopped?'End':t.key?'On ':'Off')+'   '+source+' '+(id==null?'—':'$'+hex(id))+
            '   '+(t.last?'$'+hex(t.last.pc,4)+'  '+t.last.name:'—')+(t.skipped?' · skipped pitches '+t.skipped:'');
        }).join('\n');
      },error=>{if(active===session) reset(error?.message??'Ended');},null,mix);
      await active.audio.start();
      if(active===session) toggle.disabled=false;
    } catch(error) { if(active===session) reset(error.message); }
  }
  play.onclick=()=>open(false);
  all.onclick=()=>{ reset(); open('all'); };
  edit.onclick=()=>{ reset(); open(true); };
  toggle.onclick=async()=>{
    const active=session;
    toggle.disabled=true;
    try {
      if(paused) await active.audio.resume();
      else await active.audio.pause();
      if(active!==session) return;
      paused=!paused;
      toggle.textContent=paused?'Resume':'Pause';
      status.textContent=status.textContent.replace(/^(Playing|Paused)/,paused?'Paused':'Playing');
      toggle.disabled=false;
    } catch(error) { if(active===session) reset(error.message); }
  };
}
