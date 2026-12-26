// SPDX-License-Identifier: BSD-3-Clause
import {readGbsHeader} from '../../vgm_analyzer/gbs/driver.js';
import {describeInstruction,linkFetches} from './gbs_sequence.js';

const hex=(n,size=2)=>n.toString(16).toUpperCase().padStart(size,'0');
export function bindGbsListing(play){
  const $=id=>document.getElementById(id);
  const root=$('gbsListing'),body=$('gbsRows'),scroll=$('gbsScroll');
  const channel=$('gbsChannel'),follow=$('gbsFollow');
  const pageSize=128;
  let events=[],current=null,page=0,source,active=-1;
  function draw(next){
    page=next;
    active=-1;
    body.replaceChildren();
    scroll.scrollTop=0;
    $('gbsPrev').disabled=page===0;
    $('gbsNext').disabled=(page+1)*pageSize>=events.length;
    $('gbsPage').textContent=(page+1)+' / '+Math.max(1,Math.ceil(events.length/pageSize));
    for(const event of events.slice(page*pageSize,(page+1)*pageSize)){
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
      try{op=describeInstruction(bytes,load,profile,event);}catch{/* Truncated operand. */}
      row.insertCell().textContent=op?Array.from(op.data,n=>hex(n)).join(' '):'—';
      row.insertCell().textContent=op?.name??'Unknown';
      row.insertCell().textContent=op?.args.map(n=>'$'+hex(n)).join(', ')??'';
      const next=row.insertCell();
      next.textContent='—';
      if(event.next!==undefined){
        const branch=op&&[0xe1,0xe2,0xe9,0xeb].includes(op.data[0]);
        const target=branch&&event.next===op.args.at(-1);
        next.textContent=(target?'↪ ':'')+'$'+hex(event.next,4);
        if(target)next.className='branchTarget';
      }
    }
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
    if(index>=0&&follow.checked&&Math.floor(index/pageSize)!==page)draw(Math.floor(index/pageSize));
    active=index;
    for(const row of body.querySelectorAll('[aria-current]'))row.removeAttribute('aria-current');
    const row=body.rows[index-page*pageSize];
    if(!row)return;
    for(let i=index;i>=page*pageSize&&events[i].call===events[index].call;i--)
      body.rows[i-page*pageSize].setAttribute('aria-current','step');
    if(follow.checked){
      const top=row.getBoundingClientRect().top-scroll.getBoundingClientRect().top;
      if(top<30||top+row.offsetHeight>scroll.clientHeight)scroll.scrollTop+=top-scroll.clientHeight/2;
    }
  }
  channel.onchange=()=>{
    events=source.events.filter(e=>!Number(channel.value)||e.channel===Number(channel.value));
    draw(0);position(current);
  };
  follow.onchange=()=>{active=-1;position(current);};
  for(const [id,delta] of [['gbsPrev',-1],['gbsNext',1]])$(id).onclick=()=>{
    follow.checked=false;
    draw(page+delta);position(current);
  };
  function clear(){
    root.hidden=true;body.replaceChildren();source=null;events=[];current=null;
  }
  return {clear,position,load(sequence,bytes,frames){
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
    channel.value='0';follow.checked=true;channel.onchange();
  }};
}
