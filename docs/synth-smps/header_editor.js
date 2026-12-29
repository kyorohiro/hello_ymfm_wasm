// SPDX-License-Identifier: BSD-3-Clause
import {createParamControl} from '../synth/synth_controls.js';
import {headerSize} from './source.js';
import {hex} from './driver.js';
import {readHex} from './project.js';

export function headerDraft(project) {
  const file=project.files.get('sequence.hex');
  let text=file.draft;
  const song=file.update(project.song,readHex(text));
  return headerFields(song,text);
}

export function headerFields(song,text) {
  const offsets=[];
  for(const match of text.matchAll(/;[^\n]*|[0-9a-f]{2}/gi)) {
    if(match[0].startsWith(';')) continue;
    offsets.push(match.index);
    if(offsets.length===headerSize(song)) break;
  }
  // Each byte always occupies two characters. Preserve comments and formatting.
  function field(index,value,min=0,max=255) {
    return {value,min,max,set(next) {
      if(!Number.isInteger(next) || next<min || next>max) throw Error('Invalid header value.');
      if(next!==this.value) {
        const pos=offsets[index];
        text=text.slice(0,pos)+hex(next&255)+text.slice(pos+2);
        this.value=next;
      }
      return text;
    }};
  }
  let pos=6;
  const tracks=song.tracks.map(t=>{
    const offset=pos;
    pos+=t.envelope===null?4:6;
    const row={label:t.label,pc:t.pc};
    if(t.label!=='DAC') {
      row.transpose=field(offset+2,t.transpose,-128,127);
      row.volume=field(offset+3,t.volume);
      if(t.envelope!==null) row.envelope=field(offset+5,t.envelope,0,song.profile==='sonic3'?39:song.profile==='sonic1'?9:13);
    }
    return row;
  });
  return {profile:song.profile,tempo:field(5,song.tempo),divider:field(4,song.divider),tracks};
}

export function mountHeader(root,{profile,tempo,divider,tracks},onDraft) {
  const rows=root.querySelector('[data-headers]');
  const timing=root.querySelector('[data-timing]');
  rows.replaceChildren();
  function describe() {
    if(profile==='sonic3') {
      timing.textContent=(60*(256-tempo.value)/256).toFixed(2)+' ticks/s · duration × '+divider.value+' (8-bit)';
      return;
    }
    if(profile==='sonic1') {
      const interval=tempo.value || 256;
      timing.textContent=(60*(interval-1)/interval).toFixed(2)+' ticks/s · skip every '+interval+' frames · duration × '+divider.value;
      return;
    }
    timing.textContent=tempo.value
      ? (60*tempo.value/256).toFixed(2)+' ticks/s · duration × '+divider.value+' (8-bit)'
      : 'Tempo 0 · no ticks';
  }
  function row(label,detail) {
    const line=document.createElement('div');
    const name=document.createElement('strong');
    name.textContent=label;
    const note=document.createElement('small');
    note.textContent=detail;
    name.append(note);
    line.append(name);
    rows.append(line);
    return line;
  }
  function control(line,label,field) {
    const param=createParamControl({
      label,min:field.min,max:field.max,step:1,value:field.value,
      wheelAdjust:false,directEntry:true,
      onChange:value=>{onDraft(field.set(value));describe();}
    });
    const el=param.element;
    el.querySelector('.param-label').textContent=label.split(' ').slice(1).join(' ');
    el.querySelectorAll('.param-button').forEach((button,i)=>
      button.setAttribute('aria-label',(i?'Increase ':'Decrease ')+label));
    line.append(el);
  }
  const song=row('Song','Initial');
  control(song,'Song Tempo',tempo);
  control(song,'Song Divider',divider);
  describe();
  for(const t of tracks) {
    const line=row(t.label,'$'+hex(t.pc,4));
    if(t.label==='DAC') {
      const hint=document.createElement('span');
      hint.textContent=profile==='sonic3'?'Rates and samples in DAC.ini':'Sample and speed in dac/ when loaded';
      line.append(hint);
      continue;
    }
    control(line,t.label+' Transpose',t.transpose);
    control(line,t.label+' Attenuation',t.volume);
    if(t.envelope) {
      const select=document.createElement('select');
      select.setAttribute('aria-label',t.label+' Envelope');
      select.add(new Option('Off',0));
      const max=profile==='sonic3'?39:13;
      for(let i=1;i<=max;i++) select.add(new Option(profile==='sonic3'?'$'+hex(i):'psg/'+hex(i)+'.hex',i));
      if(t.envelope.value>max) select.add(new Option('Unknown $'+hex(t.envelope.value),t.envelope.value));
      select.value=t.envelope.value;
      select.onchange=()=>{
        onDraft(t.envelope.set(Number(select.value)));
        if(select.options.length>max+1) select.remove(max+1);
      };
      const label=document.createElement('label');
      label.append('Envelope',select);
      line.append(label);
    }
  }
}
