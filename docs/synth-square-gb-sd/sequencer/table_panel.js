// SPDX-License-Identifier: BSD-3-Clause
import {reference,tableView,hex} from './tables.js';
import {editValue} from '../table_editor.js';

export function bindTables(change){
  const $=id=>document.getElementById(id);
  const panel=$('sdTables'),toggle=$('showTables'),buttons=[...panel.querySelectorAll('[data-kind]')];
  const address=$('sdAddress'),entry=$('sdEntry'),value=$('sdValue'),duration=$('sdDuration');
  const graph=$('sdGraph'),ctx=graph.getContext('2d'),hint=$('sdHint'),read=$('sdRead');
  let data,parts,ch,refs=[],ref,reads,entries=[],visits=[],index=0,last,call,edges=[];
  const key=r=>r.kind+':'+r.address;
  function visible(show){
    panel.hidden=!show;
    toggle.setAttribute('aria-expanded',String(show));
  }
  toggle.onclick=()=>{visible(panel.hidden);if(!panel.hidden)position(call,true);};
  function draw(){
    const total=entries.reduce((n,e)=>n+(e.duration||1),0);
    const limit=Math.max(8,...entries.map(e=>Math.abs(e.value)));
    const y=v=>ref.kind==='vibrato'?118-104*v/limit:222-208*v/15;
    ctx.clearRect(0,0,800,236);
    ctx.fillStyle='#658782';ctx.fillRect(0,y(0),800,2);
    edges=[];
    let x=0;
    entries.forEach((e,i)=>{
      const width=800*(e.duration||1)/total,top=y(e.value);
      if(i===index){ctx.fillStyle='#ffffff20';ctx.fillRect(x,0,width,236);}
      ctx.fillStyle='#38665f';
      ctx.fillRect(x,Math.min(top,y(0)),width-1,Math.abs(top-y(0)));
      ctx.fillStyle=i===index?'#ffbd73':'#91d5bb';
      ctx.fillRect(x,top-3,Math.max(1,width-1),6);
      if(last&&(last.index===i||ref.kind==='wave')){
        ctx.fillStyle='#acf2ff';ctx.fillRect(x,230,width,6);
      }
      edges.push(x+=width);
    });
  }
  function position(next,force=false){
    call=next;
    if(panel.hidden||!entries.length)return;
    let lo=0,hi=visits.length;
    while(lo<hi){
      const mid=(lo+hi)>>1;
      if(call!==null&&visits[mid].call<=call)lo=mid+1;
      else hi=mid;
    }
    const hit=visits[lo-1];
    if(!force&&hit===last)return;
    last=hit;
    read.textContent=hit?'Last '+hit.kind+' · PLAY '+hit.call+' · '+hex(entries[hit.index].pc):
      visits.length+' model reads · CH'+ch;
    draw();
  }
  function select(n){
    index=n;entry.selectedIndex=n;
    const e=entries[n],wave=ref.kind==='wave',pitch=ref.kind==='vibrato';
    value.min=pitch?-128:0;value.max=pitch?127:15;value.value=e.value;
    $('sdValueName').textContent=wave?'Sample':pitch?'Period Δ':'Level';
    $('sdDurationLabel').hidden=wave;
    duration.value=e.duration??'';
    value.disabled=duration.disabled=!parts;
    $('sdReset').hidden=!parts;
    hint.textContent=hex(e.pc)+' · '+hex(e.raw,2)+' · '+(wave?'32 samples · 4 bits':
      'Width = duration × 3 PLAY · first read order')+
      (parts?' · Shared addresses change together.':' · Edit copy to change values.');
    position(call,true);
  }
  function render(next,keep=false){
    ref=next;
    entries=[];visits=[];last=null;read.textContent='';
    const kind=ref?.kind;
    const group=refs.filter(r=>r.kind===kind);
    for(const b of buttons){
      b.disabled=!refs.some(r=>r.kind===b.dataset.kind);
      b.setAttribute('aria-pressed',String(b.dataset.kind===kind));
    }
    address.replaceChildren(...group.map(r=>new Option(hex(r.address),key(r))));
    address.hidden=!group.length;
    if(group.length)address.value=key(ref);
    $('sdOrigin').textContent=ref?.line?'Line '+ref.line:ref?'Driver default':'';
    hint.textContent=kind==='level'?'CH3 VOLUME writes '+hex(ref.value,2)+' directly to NR32. No table.':
      'No reads for this pointer in the current window.';
    if(ref&&kind!=='level'){
      try{({entries,visits}=tableView(data.bytes,parts?.patches,ch,ref,reads));}
      catch(error){hint.textContent=error.message;}
    }
    graph.hidden=$('sdFields').hidden=!entries.length;
    if(!entries.length)return;
    entry.replaceChildren(...entries.map((e,i)=>new Option(String(i+1),i)));
    select(keep?Math.min(index,entries.length-1):0);
  }
  for(const b of buttons)b.onclick=()=>render(refs.find(r=>r.kind===b.dataset.kind));
  address.onchange=()=>render(refs.find(r=>key(r)===address.value));
  entry.onchange=()=>select(entry.selectedIndex);
  graph.onclick=e=>{
    const rect=graph.getBoundingClientRect();
    const i=edges.findIndex(end=>end>=(e.clientX-rect.left)*800/rect.width);
    if(i>=0)select(i);
  };
  function update(reset){
    const e=entries[index];
    if(!parts||!e)return;
    if(!reset&&(!value.value||!value.checkValidity()||(e.duration!==undefined&&(!duration.value||!duration.checkValidity())))){
      select(index);return;
    }
    const patches=parts.patches??=new Map();
    const load=data.bytes[6]|data.bytes[7]<<8;
    const original=pc=>data.bytes[112+pc-load];
    function set(pc,v){
      if(original(pc)===v)patches.delete(pc);
      else patches.set(pc,v);
    }
    if(ref.kind==='wave'){
      const shift=index%2?0:4;
      const v=reset?(original(e.pc)>>shift)&15:Number(value.value);
      const raw=(e.raw&~(15<<shift))|(v<<shift);
      set(e.pc,raw);
    }else{
      set(e.pc,reset?original(e.pc):Number(duration.value));
      set(e.pc+1,reset?original(e.pc+1):editValue(e.raw,Number(value.value),ref.kind==='volume'));
    }
    change(parts[ch]);
    render(ref,true);
  }
  value.onchange=duration.onchange=()=>update(false);
  $('sdReset').onclick=()=>update(true);
  function load(input,copy,channel,text,modelReads){
    const previous=data===input&&ch===channel&&ref?key(ref):null;
    data=input;parts=copy;ch=channel;reads=modelReads;
    const unique=new Map();
    text.split('\n').forEach((line,i)=>{
      const r=reference(line,ch);
      if(r&&r.kind!=='level'&&!unique.has(key(r)))unique.set(key(r),{...r,line:i+1});
    });
    const initial={kind:'vibrato',address:data.sequence.profile==='ffa'?0x4192:0x418c};
    if(!unique.has(key(initial))&&reads?.some(r=>r.ch===ch&&r.kind==='vibrato'&&r.base===initial.address))
      unique.set(key(initial),initial);
    refs=[...unique.values()];
    render(unique.get(previous)??refs.find(r=>r.kind===(ch===3?'wave':'volume'))??refs[0]);
  }
  return {load,position,open:()=>visible(true),
    refresh(next){reads=next;render(ref,true);},
    focus(line,open){
      const r=reference(line,ch);
      if(!r)return;
      if(open)visible(true);
      const target=refs.find(t=>key(t)===key(r));
      if(target||r.kind==='level')render(target??r);
    }
  };
}
