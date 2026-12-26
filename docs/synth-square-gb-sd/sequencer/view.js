// SPDX-License-Identifier: BSD-3-Clause
import {copySong,compilePart} from './draft.js';
import {modelWindow} from '../driver/apu.js';
import {extractChannel} from './extract.js';

const hex=n=>'$'+n.toString(16).toUpperCase().padStart(4,'0');
export function bindSequenceView(stop,updateTrace){
  const $=id=>document.getElementById(id);
  const root=$('sequenceView'),source=$('sourceLines'),info=$('sourceInfo');
  const buttons=Array.from(root.querySelectorAll('button:not(#editCopy)'));
  const follow=$('sourceFollow');
  let input,channel,events,call=null,active;
  const lines=new Map(),copies=new WeakMap();
  const edit=$('editCopy'),host=$('draftHost');
  let editor,loading,parts,result;
  function mode(copy){
    parts=copy;result=null;
    edit.textContent=parts?'Original':'Edit copy';
    host.hidden=$('draftLabel').hidden=!parts;
    source.hidden=!!parts;
    if(input){
      $('driverChoice').hidden=!!parts||!input.hasModel;
      for(const id of ['verification','channels'])document.querySelector('[aria-controls='+id+']').hidden=!!parts;
      updateTrace(parts?{...input.sequence,title:'Copy · Press Play or Step',events:[]}:input.sequence,input.bytes,input.frames);
    }
  }
  edit.onclick=async()=>{
    const data=input;
    stop();
    if(parts)mode(null);
    else{
      edit.disabled=true;
      info.textContent='Loading editor…';
      try{
        if(!copies.has(data.bytes))copies.set(data.bytes,new Map());
        const songs=copies.get(data.bytes);
        if(!songs.has(data.track))songs.set(data.track,copySong(data));
        loading??=import('./editor.js').then(m=>m.createEditor(host,()=>{
          if(!parts)return;
          stop();
          if(result)mode(parts);
          events=[];active=null;editor.highlight(null);
        }));
        editor=await loading;
        if(input!==data)return;
        stop();
        mode(songs.get(data.track));
      }catch(error){
        loading=null;
        if(input===data)info.textContent=error.message;
        return;
      }finally{edit.disabled=false;}
    }
    select(channel);
  };
  function preview(){
    if(!parts)return null;
    if(result)return result.trace;
    const programs={};
    for(const ch of [1,2,3]){
      try{programs[ch]=compilePart(parts[ch],ch);}
      catch(error){throw Error('CH'+ch+' · '+error.message);}
    }
    const {bytes,track,sequence,seconds}=input;
    const {trace,events:steps}=modelWindow(bytes,track,sequence.profile,seconds,programs);
    result={trace,programs,steps};
    events=steps.filter(e=>e.channel===channel);
    updateTrace({...sequence,title:'Edited copy',events:steps},bytes,trace.frames);
    return trace;
  }
  function position(next,force=false){
    call=next;
    if(root.hidden||!input)return;
    let lo=0,hi=events.length;
    while(lo<hi){
      const mid=(lo+hi)>>1;
      if(call!==null&&events[mid].call<=call)lo=mid+1;
      else hi=mid;
    }
    if(parts){
      const n=lo?result?.programs[channel].lines.get(events[lo-1].address):null;
      if(force||active!==n)editor.highlight(n,follow.checked);
      active=n;
      return;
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
    active=null;
    lines.clear();
    if(parts){
      events=result?.steps.filter(e=>e.channel===ch)??[];
      info.textContent='Session only · Play or Step runs all three channels';
      editor.select(parts[ch],ch);
      position(call,true);
      return;
    }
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
    preview,
    load(data){editor?.clear();input=null;mode(null);input=data;channel=null;call=null;active=null;source.replaceChildren();lines.clear();events=[];},
    show(){if(channel===null)select(1);else position(call,true);},
    position
  };
}
