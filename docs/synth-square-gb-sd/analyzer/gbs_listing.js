// SPDX-License-Identifier: BSD-3-Clause
import {controlOpcode} from '../sequence.js';
import {readGbsHeader} from '../../vgm_analyzer/gbs/driver.js';
import {describeInstruction,linkFetches} from './gbs_sequence.js';

const hex=(n,size=2)=>n.toString(16).toUpperCase().padStart(size,'0');
export function bindGbsListing(play){
  const $=id=>document.getElementById(id);
  const root=$('gbsListing'),body=$('gbsRows'),scroll=$('gbsScroll');
  const channel=$('gbsChannel'),follow=$('gbsFollow');
  // Match the fixed row height in style.css. Keep a buffer above and below
  // the viewport so a page boundary never changes the scroll position.
  const height=24,buffer=48;
  const spacer=id=>{
    const cell=$(id).insertRow().insertCell();
    cell.colSpan=7;
    return cell;
  };
  const before=spacer('beforeRows'),after=spacer('afterRows');
  let events=[],current=null,source,active=-1,start=0,end=0;
  function highlight(){
    for(const row of body.querySelectorAll('[aria-current]'))row.removeAttribute('aria-current');
    if(active<0)return;
    for(let i=Math.min(active,end-1);i>=start&&events[i].call===events[active].call;i--)
      body.rows[i-start].setAttribute('aria-current','step');
  }
  function draw(){
    if(!source||root.hidden)return;
    const top=Math.floor(scroll.scrollTop/height);
    const bottom=top+Math.ceil(scroll.clientHeight/height);
    if(end&&(start===0||top>=start+12)&&(end===events.length||bottom<=end-12))return;
    start=Math.max(0,top-buffer);
    end=Math.min(events.length,bottom+buffer);
    before.style.height=start*height+'px';
    after.style.height=(events.length-end)*height+'px';
    body.replaceChildren();
    for(const event of events.slice(start,end)){
      const {bytes,load,profile,frames}=source;
      const row=body.insertRow();
      const button=document.createElement('button');
      button.textContent='▶ '+(frames[event.call]/44100).toFixed(3)+' s';
      button.title='Play from '+(event.call?'PLAY '+event.call:'INIT');
      button.onclick=()=>play(event.call);
      row.insertCell().append(button);
      row.insertCell().textContent=event.channel;
      row.insertCell().textContent='$'+hex(event.address,4);
      let op;
      try{op=event.instruction??describeInstruction(bytes,load,profile,event);}catch{/* Truncated operand. */}
      row.insertCell().textContent=op?Array.from(op.data,n=>hex(n)).join(' '):'—';
      const opcode=row.insertCell();
      opcode.textContent=opcode.title=op?.name??'Unknown';
      row.insertCell().textContent=op?.args.map(n=>'$'+hex(n)).join(', ')??'';
      const next=row.insertCell();
      next.textContent='—';
      if(event.next!==undefined){
        const branch=op?.branch??(op&&[0xe1,0xe2,0xe9,0xeb].includes(controlOpcode(op.data[0],event.channel,profile)));
        const target=branch&&event.next===op.args.at(-1);
        next.textContent=(target?'↪ ':'')+'$'+hex(event.next,4);
        if(target)next.className='branchTarget';
      }
    }
    highlight();
  }
  function refresh(){
    if(!source||root.hidden)return;
    highlight();
    if(follow.checked&&active>=0){
      // Keep a fixed reading line, with room to see upcoming commands.
      const target=Math.max(0,(active-Math.floor(scroll.clientHeight*.48/height))*height);
      const nearby=Math.abs(scroll.scrollTop-target)<scroll.clientHeight;
      scroll.scrollTo({top:target,behavior:nearby&&!matchMedia('(prefers-reduced-motion: reduce)').matches?'smooth':'instant'});
    }
    draw();
  }
  function position(call){
    current=call;
    if(!source)return;
    let lo=0,hi=events.length;
    while(lo<hi){
      const mid=(lo+hi)>>1;
      if(call!==null&&events[mid].call<=call)lo=mid+1;
      else hi=mid;
    }
    const index=lo-1;
    if(index===active)return;
    active=index;
    $('gbsPosition').textContent=(active+1)+' / '+events.length;
    if(!root.hidden){
      if(follow.checked)refresh();
      else highlight();
    }
  }
  channel.onchange=()=>{
    events=source.events.filter(e=>!Number(channel.value)||e.channel===Number(channel.value));
    start=end=0;
    active=-2;
    scroll.scrollTop=0;
    draw();
    position(current);
  };
  follow.onchange=refresh;
  scroll.onscroll=draw;
  new ResizeObserver(refresh).observe(scroll);
  function clear(){
    root.hidden=true;body.replaceChildren();source=null;events=[];current=null;
  }
  return {clear,position,refresh,load(sequence,bytes,frames){
    clear();
    if(!sequence){
      $('report').textContent+=' · Unverified driver revision. Register playback only.';
      return;
    }
    source={...sequence,bytes,frames,load:readGbsHeader(bytes).load,
      events:linkFetches(sequence.events,frames.length-1)};
    $('gbsTitle').textContent=sequence.title+' · Table #'+sequence.slot+' · '+source.events.length+
      (sequence.events.length===50000?' (limit)':'')+' executed commands';
    root.hidden=false;
    channel.querySelector('[value="4"]').hidden=sequence.channels!==4;
    channel.value='0';follow.checked=true;channel.onchange();
  }};
}
