// SPDX-License-Identifier: BSD-3-Clause
import {cursor,decode,hex,step} from './driver.js';
import {prepareBank} from './sfx.js';

export function mountEffects(root,getMusic,trigger,onImport,preview,stopPreview) {
  const find=id=>root.querySelector('#'+id);
  const input=find('sfxFiles'), select=find('effect'), status=find('effectStatus');
  const body=root.querySelector('tbody');
  const emptyHeader=find('effectHeader').textContent;
  let effects=[],bank;
  let requestVersion=0;
  function render() {
    stopPreview();
    requestVersion++;
    const effect=effects[select.selectedIndex];
    body.replaceChildren();
    status.textContent='';
    if(!effect) { find('effectHeader').textContent=emptyHeader; return; }
    const where=pc=>{
      try {return bank.regionAt(pc).name;}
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
        const r=decode(bank,state.pc,t.label);
        cell.textContent='$'+hex(state.pc,4)+' · '+r.name+' '+r.detail;
      }
      function update(run) {
        try {
          if(run) {
            const r=step(bank,state);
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
  async function prepare(files) {
    if(files.length>256 || files.some(f=>f.size>65536 || !/\.sfx$/i.test(f.name)))
      throw Error('Select up to 256 .sfx files of at most 64 KiB each.');
    return prepareBank(await Promise.all(files.map(async f=>({
      name:f.name,bytes:new Uint8Array(await f.arrayBuffer())
    }))));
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
  input.onchange=async()=>{
    const files=Array.from(input.files);
    input.value='';
    if(!files.length) return;
    find('openEffects').disabled=true;
    try {
      const next=await prepare(files);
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
    find('effectSlots').textContent=oneUp?'1UP · SFX disabled':fadeFrames?'BGM fade-in · SFX disabled':slots?.length?'SFX · '+slots.join(' + '):'';
  }
  return {render,sync,prepare,bind,open(index){select.selectedIndex=index;render();}};
}
