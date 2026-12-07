// SPDX-License-Identifier: BSD-3-Clause
import {trackControlLimits,trackNoteVoices} from './pcm-song.mjs';

const limits={...trackControlLimits,bank:[0,127],program:[0,127],velocity:[0,127],priority:[0,255]};
const pairs={pitchLfo:['speed','depth',127],pseudoEcho:['level','frames',255]};

export function setupEventEditor(commit,showError,voiceText) {
  const el=name=>document.getElementById('event-'+name);
  const pattern=el('pattern'),channel=el('track'),kind=el('kind'),index=el('index'),control=el('control');
  let song;
  const voices=new WeakMap();
  function options(select,items,preferred) {
    select.replaceChildren(...items.map(([value,label])=>new Option(label,value)));
    if (Array.from(select.options).some(o=>o.value===String(preferred))) select.value=preferred;
  }
  options(control,Object.keys({...limits,...pairs}).map(key=>[key,key]),'volume');
  const phrase=()=>song.order ? song.patterns[pattern.value] : song;
  const track=()=>phrase()?.tracks.find(t=>t.channel===Number(channel.value));
  const events=()=>track()?.[kind.value] ?? [];
  function controlFields(value) {
    const pair=pairs[control.value];
    const [min,max]=limits[control.value] ?? [0,pair[2]];
    el('value-name').textContent=pair?.[0] ?? 'Value';
    Object.assign(el('value'),{min,max,value:(pair ? value?.[pair[0]] : value) ?? 0});
    el('second-label').hidden=!pair;
    Object.assign(el('second'),{min,max,disabled:!pair || kind.value==='notes',value:value?.[pair?.[1]] ?? 0});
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
  function fields() {
    refreshVoice();
    const entry=events()[index.value],note=kind.value==='notes';
    const empty=!track();
    el('data').hidden=empty;
    if (empty) return;
    el('tick').value=entry?.tick ?? 0;
    el('note-fields').hidden=!note;el('control-fields').hidden=note;
    for (const id of ['duration','pitch','velocity']) el(id).disabled=!note;
    for (const id of ['control','value']) el(id).disabled=note;
    el('duration').value=entry?.duration ?? song.ppq ?? 24;
    el('pitch').value=entry?.note ?? 'C4';
    el('velocity').value=entry?.velocity ?? '';
    el('velocity').disabled=!note || entry?.tie===true;
    control.value=entry?.control ?? 'volume';
    controlFields(entry?.value);
    el('apply').textContent=entry?'Update':'Add';
    el('delete').disabled=!entry;
  }
  function list(selected='') {
    options(index,[['','New event…'],...events().map((event,i)=>[i,event.tick+' · '+(event.note ?? event.control)+(event.tie?' (tie)':'')])],selected);
    fields();
  }
  function tracks(previous) {
    options(channel,(phrase()?.tracks ?? []).map(t=>[t.channel,'CH'+(t.channel+1)]),previous);
    list();
  }
  function load(data,preferred=pattern.value) {
    song=data;
    el('fields').disabled=!data;
    if (!data) {refreshVoice();return;}
    el('pattern-label').hidden=!song.order;
    options(pattern,Object.keys(song.patterns ?? {}).map(key=>[key,key]),preferred);
    tracks(channel.value);
  }
  pattern.onchange=()=>tracks(channel.value);
  channel.onchange=kind.onchange=()=>list();
  index.onchange=fields;
  control.onchange=()=>controlFields();
  function edit(remove) {
    const draft=structuredClone(song);
    const target=(song.order ? draft.patterns[pattern.value] : draft).tracks.find(t=>t.channel===Number(channel.value));
    if (!target) return;
    const rows=target[kind.value] ??= [];
    const i=index.value==='' ? rows.length : Number(index.value);
    if (remove) rows.splice(i,1);
    else {
      const entry={...rows[i],tick:el('tick').valueAsNumber};
      if (kind.value==='notes') {
        const pitch=el('pitch').value.trim();
        entry.note=/^\d+$/.test(pitch)?Number(pitch):pitch;
        entry.duration=el('duration').valueAsNumber;
        if (el('velocity').value==='') delete entry.velocity;
        else entry.velocity=el('velocity').valueAsNumber;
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
  return {load,refreshVoice};
}
