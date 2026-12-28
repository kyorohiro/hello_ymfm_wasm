// SPDX-License-Identifier: BSD-3-Clause
import {cursor,decode,hex,step} from './driver.js';
import {readSonic1Effects} from './sonic1_sfx_rom.js';
import {fmProbe} from './demo.js';
import {prepareBank} from './sfx.js';

export function mountEffects(root,getMusic,trigger,onImport,preview,stopPreview) {
  const find=id=>root.querySelector('#'+id);
  const input=find('sfxFiles'), select=find('effect'), status=find('effectStatus');
  const body=root.querySelector('tbody');
  const emptyHeader=find('effectHeader').textContent,help=find('effectHelp').textContent;
  const rom=find('effectROM'),openROM=find('openEffectROM');
  const owners=find('effectOwners');
  const channels=['FM3','FM4','FM5','PSG1','PSG2','PSG3'];
  const cells=channels.map(()=>owners.appendChild(document.createElement('span')));
  let effects=[],bank;
  let requestVersion=0;
  function render() {
    stopPreview();
    requestVersion++;
    const effect=effects[select.selectedIndex];
    body.replaceChildren();
    status.textContent='';
    const sonic1=getMusic()?.profile==='sonic1';
    document.getElementById('menuSonic1Effects').hidden=openROM.hidden=!sonic1;
    owners.hidden=!sonic1;
    find('exampleEffect').hidden=!sonic1 || !!bank;
    find('effectHelp').textContent=sonic1
      ? 'Step reads one channel silently. Play SFX previews it with the other channels. Trigger over BGM temporarily takes their slots. PSG requires PSG.lst. A0.sfx–CF.sfx use driver priorities. D0.sfx uses the special FM4 slot.'
      : help;
    if(!effect) {
      find('effectHeader').textContent=sonic1?'Open .sfx files or import 49 effects from a Japanese Sonic 1 ROM (512 KiB, CRC32 AFE05EEE) or its ZIP.':emptyHeader;
      return;
    }
    const scope=sonic1?effect:bank;
    const where=pc=>{
      try {return sonic1?effect.name:bank.regionAt(pc).name;}
      catch {return 'not loaded';}
    };
    const fm=effect.tracks.some(t=>t.label.startsWith('FM'));
    find('effectHeader').textContent='Base $'+hex(effect.base,4)+(effect.estimated?' (estimated)':'')+
      ' · Divider '+effect.divider+' · '+effect.tracks.length+' tracks'+
      (fm?' · FM bank '+(effect.voice?'$'+hex(effect.voice,4)+' · '+where(effect.voice):'—'):'');
    for(const t of effect.tracks) {
      const row=body.insertRow();
      const bgm=getMusic()?.tracks.some(track=>track.label===t.label);
      for(const value of [t.label,'$'+hex(t.channel),bgm?'Yes':'—','$'+hex(t.pc,4),where(t.pc),t.transpose,'$'+hex(t.volume)])
        row.insertCell().textContent=value;
      const state=cursor(t);
      const cell=row.insertCell(), button=document.createElement('button');
      button.textContent='Step';
      button.setAttribute('aria-label','Step '+t.label);
      row.insertCell().append(button);
      function draw() {
        if(state.stopped) {
          cell.textContent='Halted';
          button.disabled=true;
          return;
        }
        const r=decode(scope,state.pc,t.label);
        cell.textContent='$'+hex(state.pc,4)+' · '+r.name+' '+r.detail;
      }
      function update(run) {
        try {
          if(run) {
            const r=step(scope,state);
            status.textContent=t.label+' · $'+hex(r.pc,4)+' · '+r.name+' '+r.detail;
          }
          draw();
        } catch(error) {
          cell.textContent=error.message;
          button.disabled=true;
        }
      }
      button.onclick=()=>update(true);
      update(false);
    }
  }
  select.onchange=find('resetEffect').onclick=render;
  find('openEffects').onclick=()=>input.click();
  const solo=find('previewEffect');
  solo.onclick=()=>preview(effects[select.selectedIndex],bank);
  const fire=find('triggerEffect');
  fire.onclick=()=>{
    try {
      const version=++requestVersion;
      const effect=effects[select.selectedIndex];
      const slot=trigger(effect,bank,(name,error)=>{
        if(version!==requestVersion) return;
        status.textContent=error ? error.message : name ? 'Triggered '+name :
          'Skipped by driver priority or repeat rule. '+effect.name;
      });
      status.textContent='Queued '+effect.name+' · Slot '+slot;
    } catch(error) { status.textContent=error.message; }
  };
  // Parse first so cancelling project replacement leaves the current bank intact.
  async function prepare(files,profile) {
    if(files.length>256 || files.some(f=>f.size>65536 || !/\.sfx$/i.test(f.name)))
      throw Error('Select up to 256 .sfx files of at most 64 KiB each.');
    return prepareBank(await Promise.all(files.map(async f=>({
      name:f.name,bytes:new Uint8Array(await f.arrayBuffer())
    }))),profile);
  }
  let group;
  function bind(next) {
    if(group===next) return;
    group=next;
    effects=group?.effects??[];
    bank=group?.bank;
    select.replaceChildren(...effects.map(e=>new Option(e.name)));
    select.disabled=find('resetEffect').disabled=!bank;
    solo.disabled=!bank;
    fire.disabled=!playing || !bank;
    document.getElementById('effectCount').textContent=bank?' ('+effects.length+')':'';
    render();
  }
  find('exampleEffect').onclick=()=>{
    if(bank || getMusic()?.profile!=='sonic1') return;
    const bytes=Uint8Array.of(0,15,1,1,128,2,0,10,0,4,239,0,165,24,242,...fmProbe().slice(-25));
    const next=prepareBank([{name:'FM3-test.sfx',bytes}],'sonic1');
    bind(next);
    onImport(next);
  };
  openROM.onclick=()=>rom.click();
  rom.onchange=async()=>{
    const file=rom.files[0],music=getMusic();
    rom.value='';
    if(!file || music?.profile!=='sonic1') return;
    openROM.disabled=find('openEffects').disabled=true;
    status.textContent='Reading effects…';
    try {
      const next=await readSonic1Effects(file);
      if(getMusic()!==music) return;
      if(bank && !confirm('Replace all sound effects in this project with the 49 ROM effects?')) {
        status.textContent='Import cancelled.';
        return;
      }
      bind(next);
      onImport(next);
      status.textContent='Imported 49 effects into sfx/.'+(music.psg?'':' Open the Sonic 1 folder with PSG.lst for PSG playback.');
    } catch(error) {
      if(getMusic()===music) status.textContent=error.message;
    } finally { openROM.disabled=find('openEffects').disabled=false; }
  };
  input.onchange=async()=>{
    const files=Array.from(input.files);
    input.value='';
    if(!files.length) return;
    find('openEffects').disabled=true;
    try {
      const music=getMusic();
      const next=await prepare(files,music?.profile);
      if(getMusic()!==music) return;
      bind(next);
      onImport(next);
    } catch(error) { status.textContent=error.message; }
    finally { find('openEffects').disabled=false; }
  };
  let playing=false;
  function sync(enabled,slots,oneUp,fadeFrames) {
    playing=enabled && !oneUp && !fadeFrames;
    solo.disabled=!bank;
    fire.disabled=!playing || !bank;
    const active=Object.keys(slots??{});
    if(getMusic()?.profile==="sonic1") channels.forEach((label,i)=>{
      const owner=slots?.[label];
      const text=label+'\n'+(owner || (slots && getMusic()?.tracks.some(t=>t.label===label)?'BGM':'—'));
      const cell=cells[i];
      if(cell.textContent===text) return;
      cell.textContent=text;
      cell.title=text;
      cell.classList.toggle('active',!!owner);
    });
    find('effectSlots').textContent=oneUp?'1UP · SFX disabled':fadeFrames?'BGM fade-in · SFX disabled':active.length?'SFX · '+active.join(' + '):'';
  }
  return {render,sync,prepare,bind,open(index){select.selectedIndex=index;render();}};
}
