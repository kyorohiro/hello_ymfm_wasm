// SPDX-License-Identifier: BSD-3-Clause
import {decodeSonic3} from './sonic3.js';
import {hex} from './driver.js';

const get=id=>document.getElementById(id);
const dump=bytes=>Array.from(bytes,b=>hex(b)).join(' ');

export function mountSonic3(song,select,show) {
  const files=get('files'),nav=get('s3Tracks'),path=get('s3Path'),view=get('s3Data');
  const folder=song.folder;
  let label=song.tracks.find(t=>t.label==='FM1')?.label??song.tracks[0].label;
  let last;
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
      label??=song.tracks[0].label;
      last=null;
      show();
    }).setAttribute('aria-current',String(id===song.musicId));
  const tables=group('tables');
  function inspect(parent,name,content) {
    button(parent,name,()=>{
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
    button(nav,t.label,()=>{label=t.label;last=null;show();});
  }
  return {update(clock) {
    if(!clock || get('s3View').hidden) return;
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
