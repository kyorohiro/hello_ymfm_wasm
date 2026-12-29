// SPDX-License-Identifier: BSD-3-Clause
import {mountSounds} from './sonic3_sound_view.js';
import {soundTarget} from './sonic3_sounds.js';
import {decodeSonic3} from './sonic3.js';
import {headerFields,mountHeader} from './header_editor.js';
import {hex} from './driver.js';

const get=id=>document.getElementById(id);
const dump=bytes=>Array.from(bytes,b=>hex(b)).join(' ');

export function mountSonic3(song,select,show,edit,mark,reset,options) {
  const files=get('files'),nav=get('s3Tracks'),path=get('s3Path'),view=get('s3Data');
  const folder=song.folder;
  let label=song.tracks.find(t=>t.label==='FM1')?.label??song.tracks[0].label;
  let last;
  const area=get('s3Hex'),header=get('s3Header'),message=get('s3Message');
  const apply=get('s3Apply'),discard=get('s3Discard'),restore=get('s3Restore');
  const track=get('s3Track'),text=get('s3SourceText');
  track.replaceChildren(...song.tracks.map(t=>new Option(t.label,t.label)));
  track.value=edit.source?.label??label;
  const modes={s3Sounds:get('s3SoundPanel'),s3Follow:get('s3Listing'),s3Source:get('s3SourcePanel'),s3Settings:header,s3Bytes:area};
  get('s3Sound').replaceChildren();
  const sounds=mountSounds(song,edit,options,refresh);
  let mode;
  const drumButtons=new Map();
  function refresh(error) {
    if(sounds.shared?.files) {
      const id=Number(get('s3Sound').value.split(':')[1])&127;
      const b=drumButtons.get(id);
      if(b) b.textContent='$'+hex(id|128)+' · '+folder.drums.get(id).file.slice(4);
    }
    const current=sounds.shared??edit;
    apply.disabled=discard.disabled=!current.dirty;
    apply.textContent=sounds.shared?'Apply shared':'Apply';
    restore.textContent=sounds.shared?.runs?'Restore modulation table':sounds.shared?'Restore shared sound':'Restore original';
    get('download').disabled=edit.dirty;
    restore.disabled=!current.changed;
    mark(edit.dirty || edit.changed);
    message.textContent=error?.message ?? (sounds.shared?
      current.dirty?'Shared draft':current.changed?'Applied · Save Project ZIP':'Original':edit.dirty?'Draft · Apply before playback or export':
      edit.changed?'Applied · Export S3K to save':'Original · Fixed song size');
  }
  function change(text) {
    edit.text=text;
    refresh();
  }
  function switchTo(id,key) {
    try {
      if(id==='s3Sounds') sounds.select(key);
      if(id==='s3Source') {
        const source=edit.openTrack(track.value);
        text.value=source.draft;
        text.oninput=()=>{source.draft=text.value;refresh();};
      }
      if(id==='s3Settings' || id==='s3Bytes') edit.flushTrack();
      if(id==='s3Settings') mountHeader(header,headerFields(edit.parse(),edit.text),change);
    } catch(error) {
      if(edit.source) track.value=edit.source.label;
      refresh(error);
      return;
    }
    if(mode==='s3Sounds' && id!==mode) sounds.close();
    mode=id;
    for(const [key,panel] of Object.entries(modes)) {
      panel.hidden=key!==id;
      get(key).setAttribute('aria-pressed',String(key===id));
    }
    if(id==='s3Bytes') area.value=edit.text;
    refresh();
  }
  for(const id of Object.keys(modes)) get(id).onclick=()=>{
    switchTo(id);
    if(id==='s3Follow') {label??=song.tracks[0].label;last=null;show();}
  };
  get('s3JumpSound').onclick=()=>{
    try {
      const line=text.value.slice(0,text.selectionStart).split('\n').at(-1);
      const full=text.value.slice(text.selectionStart-line.length).split('\n')[0];
      const match=/^\s*\$([\da-f]{4})\s/i.exec(full);
      if(!match || edit.source?.draft!==edit.source?.text) throw Error('Apply your edits and select a VOICE, PSG_ENV, MOD_ENV or DRUM line.');
      const draft={...edit.parse(),folder,musicId:song.musicId};
      const key=soundTarget(draft,decodeSonic3(draft,parseInt(match[1],16),track.value),track.value);
      if(!key) throw Error('Select a VOICE, PSG_ENV, MOD_ENV or DRUM line.');
      if(key.musicId!==undefined) return select(key.musicId,key.key);
      switchTo('s3Sounds',key);
    } catch(e) {refresh(e);}
  };
  track.onchange=()=>switchTo('s3Source');
  area.oninput=()=>change(area.value);
  discard.onclick=()=>{(sounds.shared??edit).discard();switchTo(mode);};
  restore.onclick=()=>{
    if((sounds.shared??edit).dirty && !confirm(sounds.shared?'Restore this shared sound?':'Replace this draft with the original song?')) return;
    (sounds.shared??edit).restore();
    switchTo(mode);
  };
  apply.onclick=()=>{
    try {
      if(sounds.shared) sounds.shared.apply();
      else Object.assign(song,edit.apply());
      last=null;
      label??=song.tracks[0].label;
      reset();
      switchTo(mode);
    } catch(error) { refresh(error); }
  };
  switchTo(edit.source?'s3Source':edit.dirty?'s3Bytes':'s3Follow');
  function group(name,open=false) {
    const node=document.createElement('details'),title=document.createElement('summary');
    title.textContent=name+'/';
    node.open=open;
    node.append(title);
    files.append(node);
    return node;
  }
  function button(parent,name,click) {
    const b=document.createElement('button');
    b.textContent=name;
    b.onclick=click;
    parent.append(b);
    return b;
  }
  const sequences=group('sequences',true);
  for(const [id,item] of [...folder.songs].sort(([a],[b])=>a-b)) {
    const origin=item.bankId&64?'S3':id===0x98?'SK ($18 / $2E)':'SK';
    button(sequences,folder.lockOn?item.path+' · '+origin:item.path,()=>{
      if(id!==song.musicId) return select(id);
      switchTo('s3Follow');
      label??=song.tracks[0].label;
      last=null;
      show();
    }).setAttribute('aria-current',String(id===song.musicId));
  }
  const tables=group('tables');
  function inspect(parent,name,content) {
    button(parent,name,()=>{
      switchTo('s3Follow');
      label=null;
      show();
      path.textContent=name;
      view.textContent=content();
    });
  }
  function soundFile(parent,name,key) {
    return button(parent,name,()=>{show();switchTo('s3Sounds',key);});
  }
  soundFile(tables,'InsSet.17D8.bin','fm:0');
  if(!song.global) soundFile(tables,'FM · '+song.path,'local:0');
  soundFile(tables,'PSG envelopes','psg:1');
  soundFile(tables,'Modulat.lst','mod:1');
  inspect(tables,'DAC.ini',()=>Array.from(folder.drums,([id,d])=>'$'+hex(id|128)+'   '+d.file+'   Rate '+d.rate).join('\n'));
  const samples=group('DAC');
  for(const [id,d] of folder.drums) drumButtons.set(id,soundFile(samples,'$'+hex(id|128)+' · '+d.file.replace('DAC/',''),'dac:'+(id|128)));
  nav.replaceChildren();
  for(const t of song.tracks) {
    if(t.label==='FM6' && song.tracks.some(p=>p.label==='PSG1')) continue;
    button(nav,t.label,()=>{label=t.label;if(!edit.source) track.value=label;last=null;show();});
  }
  return {openSound:key=>switchTo('s3Sounds',key),dispose:Object.assign(sounds.close,{stop:sounds.stop}),update(clock) {
    if(!clock || clock.oneUp || mode!=='s3Follow' || get('s3View').hidden) return;
    for(const b of nav.children) b.setAttribute('aria-pressed',String(b.textContent===label));
    if(!label) return;
    const t=clock.tracks.find(t=>t.label===label);
    if(!t) return;
    const key=label+' '+t.pc+' '+t.stopped;
    if(last===key) return;
    last=key;
    path.textContent=song.path+' · '+label+' · '+(t.stopped?'End':'Next PC $'+hex(t.pc,4));
    let pc=t.stopped?t.last?.pc:t.pc;
    const lines=[];
    try {
      for(let i=0;i<24 && pc!=null;i++) {
        const row=decodeSonic3(song,pc,label);
        lines.push('$'+hex(pc,4)+'   '+dump(row.raw).padEnd(20)+'  '+row.name+' '+(row.note??''));
        if(row.target!=null || [0xf2,0xf9,0xe3,0xfd].includes(row.op)) break;
        pc=row.next;
      }
    } catch(e) { lines.push(e.message); }
    view.textContent=lines.join('\n');
  }};
}
