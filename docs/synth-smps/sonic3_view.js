// SPDX-License-Identifier: BSD-3-Clause
import {decodeSonic3} from './sonic3.js';
import {headerFields,mountHeader} from './header_editor.js';
import {hex} from './driver.js';

const get=id=>document.getElementById(id);
const dump=bytes=>Array.from(bytes,b=>hex(b)).join(' ');

export function mountSonic3(song,select,show,edit,mark,reset) {
  const files=get('files'),nav=get('s3Tracks'),path=get('s3Path'),view=get('s3Data');
  const folder=song.folder;
  let label=song.tracks.find(t=>t.label==='FM1')?.label??song.tracks[0].label;
  let last;
  const area=get('s3Hex'),header=get('s3Header'),message=get('s3Message');
  const apply=get('s3Apply'),discard=get('s3Discard'),restore=get('s3Restore');
  const track=get('s3Track'),text=get('s3SourceText');
  track.replaceChildren(...song.tracks.map(t=>new Option(t.label,t.label)));
  track.value=edit.source?.label??label;
  const modes={s3Follow:get('s3Listing'),s3Source:get('s3SourcePanel'),s3Settings:header,s3Bytes:area};
  let mode;
  function refresh(error) {
    apply.disabled=discard.disabled=!edit.dirty;
    get('download').disabled=edit.dirty;
    restore.disabled=!edit.changed;
    mark(edit.dirty || edit.changed);
    message.textContent=error?.message ?? (edit.dirty?'Draft · Apply before playback or export':
      edit.changed?'Applied · Export S3K to save':'Original · Keep byte count and addresses fixed');
  }
  function change(text) {
    edit.text=text;
    refresh();
  }
  function switchTo(id) {
    try {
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
  track.onchange=()=>switchTo('s3Source');
  area.oninput=()=>change(area.value);
  discard.onclick=()=>{edit.discard();switchTo(mode);};
  restore.onclick=()=>{
    if(edit.dirty && !confirm('Replace this draft with the original song?')) return;
    edit.restore();
    switchTo(mode);
  };
  apply.onclick=()=>{
    try {
      Object.assign(song,edit.apply());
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
  for(const [id,item] of [...folder.songs].sort(([a],[b])=>a-b))
    button(sequences,item.path,()=>{
      if(id!==song.musicId) return select(id);
      switchTo('s3Follow');
      label??=song.tracks[0].label;
      last=null;
      show();
    }).setAttribute('aria-current',String(id===song.musicId));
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
  const voices=bytes=>Array.from({length:Math.floor(bytes.length/25)},(_,i)=>
    '$'+hex(i)+'   '+dump(bytes.subarray(i*25,i*25+25))).join('\n');
  inspect(tables,'InsSet.17D8.bin',()=>voices(folder.shared));
  if(!song.global) inspect(tables,'FM · '+song.path,()=>voices(song.bytes.subarray(song.offset(song.voice))));
  inspect(tables,'Modulat.lst',()=>Array.from(folder.bank,([id,data])=>'$'+hex(id)+'   '+dump(data)).join('\n'));
  inspect(tables,'DAC.ini',()=>Array.from(folder.drums,([id,d])=>'$'+hex(id|128)+'   '+d.file+'   Rate '+d.rate).join('\n'));
  const samples=group('DAC');
  for(const [name,data] of new Map(Array.from(folder.drums.values(),d=>[d.file,d.bytes])))
    inspect(samples,name.slice(4),()=>data.length+' bytes · DPCM\n'+Array.from({length:Math.ceil(data.length/16)},(_,i)=>
      hex(i*16,4)+'   '+dump(data.subarray(i*16,i*16+16))).join('\n'));
  nav.replaceChildren();
  for(const t of song.tracks) {
    if(t.label==='FM6' && song.tracks.some(p=>p.label==='PSG1')) continue;
    button(nav,t.label,()=>{label=t.label;if(!edit.source) track.value=label;last=null;show();});
  }
  return {update(clock) {
    if(!clock || mode!=='s3Follow' || get('s3View').hidden) return;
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
