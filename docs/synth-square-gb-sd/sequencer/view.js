// SPDX-License-Identifier: BSD-3-Clause
import {extractChannel} from './extract.js';

const hex=n=>'$'+n.toString(16).toUpperCase().padStart(4,'0');
export function bindSequenceView(){
  const $=id=>document.getElementById(id);
  const root=$('sequenceView'),source=$('sourceLines'),info=$('sourceInfo');
  const buttons=Array.from(root.querySelectorAll('button'));
  const follow=$('sourceFollow');
  let input,channel,events,call=null,active;
  const lines=new Map();
  function position(next,force=false){
    call=next;
    if(root.hidden||!input)return;
    let lo=0,hi=events.length;
    while(lo<hi){
      const mid=(lo+hi)>>1;
      if(call!==null&&events[mid].call<=call)lo=mid+1;
      else hi=mid;
    }
    const line=lo?lines.get(events[lo-1].address):null;
    if(!force&&line===active)return;
    active?.removeAttribute('aria-current');
    active=line;
    if(!line)return;
    line.setAttribute('aria-current','step');
    if(follow.checked){
      const top=line.getBoundingClientRect().top-source.getBoundingClientRect().top;
      if(top<0||top+line.offsetHeight>source.clientHeight)source.scrollTop+=top-source.clientHeight/2;
    }
  }
  function select(ch){
    channel=ch;
    buttons.forEach((button,i)=>button.setAttribute('aria-pressed',String(i+1===ch)));
    source.replaceChildren();
    source.scrollTop=0;
    lines.clear();
    events=input.sequence.events.filter(e=>e.channel===ch&&e.call<input.end);
    try{
      const {blocks,boundaries,count,size,entry}=extractChannel(input.bytes,input.track,input.sequence.profile,ch);
      info.textContent=hex(entry)+' · '+count+' commands · '+size+' bytes verified';
      if(boundaries.length)info.textContent+=' · Repeat exit not decoded at '+boundaries.map(hex).join(', ');
      const fragment=document.createDocumentFragment();
      for(const block of blocks){
        const addresses=new Map(Array.from(block.lines,([pc,n])=>[n,pc]));
        block.text.split('\n').forEach((text,index)=>{
          const line=document.createElement('div'),pc=addresses.get(index+1);
          if(pc!==undefined){
            lines.set(pc,line);
            line.dataset.pc=hex(pc);
          }else line.className='sourceLabel';
          line.textContent=text;
          fragment.append(line);
        });
      }
      source.append(fragment);
      position(call,true);
    }catch(error){info.textContent=error.message;}
  }
  buttons.forEach((button,i)=>button.onclick=()=>select(i+1));
  follow.onchange=()=>position(call,true);
  return {
    load(data){input=data;channel=null;call=null;active=null;source.replaceChildren();lines.clear();events=[];},
    show(){if(channel===null)select(1);else position(call,true);},
    position
  };
}
