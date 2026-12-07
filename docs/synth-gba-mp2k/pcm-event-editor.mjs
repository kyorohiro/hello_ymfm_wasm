// SPDX-License-Identifier: BSD-3-Clause
import {midi,trackControlLimits,trackNoteVoices} from './pcm-song.mjs';

const limits={...trackControlLimits,bank:[0,127],program:[0,127],velocity:[0,127],priority:[0,255]};
const pairs={pitchLfo:['speed','depth',127],pseudoEcho:['level','frames',255]};

export function setupEventEditor(commit,showError,voiceText,programKeys) {
  const el=name=>document.getElementById('event-'+name);
  const pattern=el('pattern'),channel=el('track'),kind=el('kind'),index=el('index'),control=el('control');
  let song;
  const voices=new WeakMap();
  function options(select,items,preferred) {
    select.replaceChildren(...items.map(([value,label])=>new Option(label,value)));
    if (Array.from(select.options).some(o=>o.value===String(preferred))) select.value=preferred;
  }
  options(control,Object.keys({...limits,...pairs}).map(key=>[key,key]),'volume');
  const phrase=(data=song)=>data?.order ? data.patterns[pattern.value] : data;
  const track=()=>phrase()?.tracks.find(t=>t.channel===Number(channel.value));
  const isVoiceChange=e=>e.control==='bank' || e.control==='program';
  function voiceChanges(part) {
    const byTick=new Map();
    let bank=part.bank ?? 0,program=part.program ?? 0;
    for (const e of (part.changes ?? []).filter(isVoiceChange).sort((a,b)=>a.tick-b.tick)) {
      if (e.control==='bank') bank=e.value;
      else program=e.value;
      byTick.set(e.tick,{tick:e.tick,bank,program});
    }
    return [...byTick.values()];
  }
  const events=()=>kind.value==='voices' && track() ? voiceChanges(track()) : track()?.[kind.value] ?? [];
  function controlFields(value) {
    const pair=pairs[control.value];
    const [min,max]=limits[control.value] ?? [0,pair[2]];
    el('value-name').textContent=pair?.[0] ?? 'Value';
    Object.assign(el('value'),{min,max,value:(pair ? value?.[pair[0]] : value) ?? 0});
    el('second-label').hidden=!pair;
    Object.assign(el('second'),{min,max,disabled:!pair || kind.value!=='changes',value:value?.[pair?.[1]] ?? 0});
    el('second-name').textContent=pair?.[1] ?? '';
  }
  function refreshVoice() {
    const selected=song && kind.value==='notes' && index.value!=='' && track();
    const output=el('voice');
    output.hidden=!selected;
    output.textContent='';
    if (!selected) return;
    if (!voices.has(selected)) voices.set(selected,trackNoteVoices(selected,song,phrase().tempos));
    output.textContent=voiceText(voices.get(selected)[Number(index.value)]);
  }
  function updateTie() {
    const tie=el('tie'),at=el('tick').valueAsNumber;
    const value=el('pitch').value.trim();
    let key;
    try {key=midi(/^\d+$/.test(value)?Number(value):value);} catch { /* Incomplete pitch input. */ }
    const notes=track()?.notes ?? [];
    const others=notes.filter((n,i)=>String(i)!==index.value && midi(n.note)===key);
    const available=others.filter(n=>n.tick+n.duration===at).length===1 &&
      !others.some(n=>n.tie && n.tick===at);
    tie.disabled=kind.value!=='notes' || (!available && !tie.checked);
    for (const field of ['velocity','priority']) el(field).disabled=kind.value!=='notes' || tie.checked;
  }
  function fields() {
    refreshVoice();
    const entry=events()[index.value],note=kind.value==='notes';
    const empty=!track();
    el('data').hidden=empty;
    if (empty) return;
    el('tick').value=entry?.tick ?? 0;
    el('note-fields').hidden=!note;el('control-fields').hidden=kind.value!=='changes';
    el('change-label').hidden=kind.value!=='voices';
    if (kind.value==='voices') voiceOptions(el('change-voice'),entry ?? track());
    for (const id of ['duration','pitch','velocity']) el(id).disabled=!note;
    for (const id of ['control','value']) el(id).disabled=kind.value!=='changes';
    el('duration').value=entry?.duration ?? song.ppq ?? 24;
    el('pitch').value=entry?.note ?? 'C4';
    el('velocity').value=entry?.velocity ?? '';
    el('priority').value=entry?.priority ?? '';
    el('tie').checked=!!entry?.tie;
    updateTie();
    el('duplicate').hidden=!note || !entry;
    control.value=entry?.control ?? 'volume';
    controlFields(entry?.value);
    el('apply').textContent=entry?'Update':'Add';
    el('delete').disabled=!entry;
  }
  function list(selected='') {
    options(index,[['','New event…'],...events().map((event,i)=>[i,event.tick+' · '+(kind.value==='voices'?voiceText(event):event.note ?? event.control)+(event.tie?' (tie)':'')])],selected);
    fields();
  }
  const initialVoice=el('initial-voice'),addTrack=el('add-track');
  function refreshInitialVoice() {
    const selected=track();
    initialVoice.disabled=!selected;
    if (!selected) {initialVoice.replaceChildren();return;}
    voiceOptions(initialVoice,selected);
    if (kind.value==='voices') {
      const picker=el('change-voice');
      const [bank,program]=picker.value.split('/').map(Number);
      voiceOptions(picker,program===undefined ? selected : {bank,program});
    }
  }
  function voiceOptions(select,voice) {
    const current=(voice.bank ?? 0)+'/'+(voice.program ?? 0);
    const keys=new Set(programKeys());
    keys.add(current);
    const voices=[...keys].map(key=>key.split('/').map(Number))
      .sort(([a,b],[c,d])=>a-c || b-d);
    options(select,voices.map(([bank,program])=>[bank+'/'+program,voiceText({bank,program})]),current);
  }
  function tracks(previous) {
    addTrack.disabled=!phrase() || phrase().tracks.length>=16;

    options(channel,(phrase()?.tracks ?? []).map(t=>[t.channel,'CH'+(t.channel+1)]),previous);
    refreshInitialVoice();
    list();
  }
  function load(data,preferred=pattern.value) {
    song=data;
    el('fields').disabled=!data;
    if (!data) {refreshVoice();refreshInitialVoice();return;}
    el('pattern-label').hidden=!song.order;
    options(pattern,Object.keys(song.patterns ?? {}).map(key=>[key,key]),preferred);
    tracks(channel.value);
  }
  pattern.onchange=()=>tracks(channel.value);
  channel.onchange=()=>{refreshInitialVoice();list();};
  kind.onchange=()=>list();
  addTrack.onclick=()=>{
    const draft=structuredClone(song),parts=phrase(draft).tracks;
    const used=new Set(parts.map(t=>t.channel));
    let free=0;
    while (used.has(free)) free++;
    if (free>=16) return;
    parts.push({channel:free,notes:[]});
    try {commit(draft);song=draft;tracks(free);}
    catch(error) {showError(error.message);}
  };
  initialVoice.onchange=()=>{
    const draft=structuredClone(song);
    const target=phrase(draft).tracks.find(t=>t.channel===Number(channel.value));
    const [bank,program]=initialVoice.value.split('/').map(Number);
    Object.assign(target,{bank,program});
    try {commit(draft);song=draft;refreshInitialVoice();fields();}
    catch(error) {refreshInitialVoice();showError(error.message);}
  };
  el('pitch').oninput=el('tick').oninput=el('tie').onchange=updateTie;
  el('duplicate').onclick=()=>{
    const original=events()[index.value];
    index.value='';
    fields();
    el('tick').value=original.tick+original.duration;
    el('duration').value=original.duration;
    el('pitch').value=original.note;
    el('velocity').value=original.velocity ?? '';
    el('priority').value=original.priority ?? '';
    updateTie();
    el('pitch').focus();
  };
  index.onchange=fields;
  control.onchange=()=>controlFields();
  function editVoiceChange(draft,target,remove) {
    const oldTick=events()[index.value]?.tick;
    const tick=el('tick').valueAsNumber;
    const changes=target.changes ?? [];
    if (!remove && tick!==oldTick && changes.some(e=>e.tick===tick && isVoiceChange(e))) {
      showError('A voice change already exists at tick '+tick+'. Select it to edit.');
      return;
    }
    target.changes=changes.filter(e=>e.tick!==oldTick || !isVoiceChange(e));
    if (!remove) {
      const [bank,program]=el('change-voice').value.split('/').map(Number);
      target.changes.push({tick,control:'bank',value:bank},{tick,control:'program',value:program});
    }
    try {
      commit(draft);
      song=draft;
      list(remove?'':voiceChanges(target).findIndex(e=>e.tick===tick));
    } catch(error) {showError(error.message);}
  }
  function edit(remove) {
    const draft=structuredClone(song);
    const target=(song.order ? draft.patterns[pattern.value] : draft).tracks.find(t=>t.channel===Number(channel.value));
    if (!target) return;
    if (kind.value==='voices') return editVoiceChange(draft,target,remove);
    const rows=target[kind.value] ??= [];
    const i=index.value==='' ? rows.length : Number(index.value);
    if (remove) rows.splice(i,1);
    else {
      const entry={...rows[i],tick:el('tick').valueAsNumber};
      if (kind.value==='notes') {
        const pitch=el('pitch').value.trim();
        entry.note=/^\d+$/.test(pitch)?Number(pitch):pitch;
        entry.duration=el('duration').valueAsNumber;
        if (el('tie').checked) entry.tie=true;
        else delete entry.tie;
        for (const field of ['velocity','priority']) {
          if (entry.tie || el(field).value==='') delete entry[field];
          else entry[field]=el(field).valueAsNumber;
        }
      } else {
        entry.control=control.value;
        const pair=pairs[control.value],value=el('value').valueAsNumber;
        entry.value=pair ? {[pair[0]]:value,[pair[1]]:el('second').valueAsNumber} : value;
      }
      rows[i]=entry;
    }
    try {
      commit(draft);
      song=draft;
      list(remove?'':i);
    } catch(error) {showError(error.message);}
  }
  document.getElementById('score-events').onsubmit=event=>{event.preventDefault();edit(false);};
  el('delete').onclick=()=>edit(true);
  return {load,refreshVoice,refreshInitialVoice};
}
