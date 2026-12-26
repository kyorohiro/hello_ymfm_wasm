// SPDX-License-Identifier: BSD-3-Clause
import {compileSong,decodeSequence,encodeSequence,maxBytes} from './file.js';
import {bindAudition} from './audition.js';
import {bindTables} from './table_panel.js';
import {reference} from './tables.js';
import {copySong} from './draft.js';
import {modelWindow} from '../driver/apu.js';
import {extractChannel} from './extract.js';

const hex=n=>'$'+n.toString(16).toUpperCase().padStart(4,'0');
export function bindSequenceView(stop,updateTrace,audio,shortcuts){
  const $=id=>document.getElementById(id);
  const root=$('sequenceView'),source=$('sourceLines'),info=$('sourceInfo');
  const buttons=Array.from(root.querySelectorAll(':scope > .row > button:nth-child(-n+3)'));
  const follow=$('sourceFollow');
  let input,channel,events,call=null,active;
  const lines=new Map(),copies=new WeakMap();
  const edit=$('editCopy'),host=$('draftHost');
  const open=$('openSeq'),save=$('saveSeq'),file=$('seqFile');
  let editor,loading,parts,result;
  let refresh;
  const tables=bindTables(changed);
  const audition=bindAudition(audio,shortcuts);
  $('sdPick').onclick=()=>{
    try{
      preview();
      const line=editor.lineNumber();
      const program=result.programs[channel];
      pick(result.notes.filter(n=>n.ch===channel&&program.lines.get(n.address)===line));
    }catch(error){audition.close();info.textContent=error.message;}
  };
  function pick(occurrences){
    tables.open();
    audition.select(occurrences,call,input,parts);
  }
  $('showTables').addEventListener('click',()=>audition.release());
  function changed(part){
    if(!parts)return;
    part.dirty=true;
    info.textContent="Edited · Save .seq to keep changes";
    stop();
    if(result)mode(parts);
    events=[];active=null;editor.highlight(null);
  }
  function loadTables(text){
    tables.load(input,parts,channel,text,result?.reads??input.reads);
  }
  save.onclick=()=>{
    try{
      const bytes=encodeSequence(input,parts);
      const link=document.createElement('a');
      link.download=input.sequence.profile+'-track-'+input.track+'.seq';
      link.href=URL.createObjectURL(new Blob([bytes],{type:'text/plain;charset=utf-8'}));
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),30000);
      for(const ch of [1,2,3])parts[ch].dirty=false;
      info.textContent='Download · '+link.download;
    }catch(error){info.textContent=error.message;}
  };
  open.onclick=()=>file.click();
  file.onchange=()=>{
    const chosen=file.files[0];
    file.value='';
    if(chosen)openCopy(chosen);
  };
  function mode(copy){
    parts=copy;result=null;
    $('sdPick').hidden=!parts;
    edit.textContent=parts?'Original':'Edit copy';
    save.hidden=host.hidden=$('draftLabel').hidden=!parts;
    source.hidden=!!parts;
    if(input){
      $('driverChoice').hidden=!!parts||!input.hasModel;
      for(const id of ['verification','channels'])document.querySelector('[aria-controls='+id+']').hidden=!!parts;
      updateTrace(parts?{...input.sequence,title:'Copy · Press Play or Step',events:[]}:input.sequence,input.bytes,input.frames);
    }
  }
  edit.onclick=()=>{
    if(!parts)return openCopy();
    stop();mode(null);select(channel);
  };
  async function openCopy(chosen){
    const data=input;
    edit.disabled=open.disabled=true;
    try{
      if(!copies.has(data.bytes))copies.set(data.bytes,new Map());
      const songs=copies.get(data.bytes);
      let copy=songs.get(data.track);
      if(chosen){
        if(chosen.size>maxBytes)throw Error('Sequence exceeds 1 MiB');
        const bytes=new Uint8Array(await chosen.arrayBuffer());
        if(input!==data)return;
        const imported=decodeSequence(data,bytes);
        if(copy&&[1,2,3].some(ch=>copy[ch].dirty)&&!confirm('Replace unsaved changes in all three channels?'))return;
        copy=imported;
      }else copy??=copySong(data);
      info.textContent='Loading editor…';
      loading??=import('./editor.js').then(m=>m.createEditor(host,part=>{
        audition.close();
        changed(part);
        if(parts){
          clearTimeout(refresh);
          refresh=setTimeout(()=>{refresh=null;if(parts?.[channel]===part)loadTables(part.text);},180);
        }
      },line=>tables.focus(line,false)));
      editor=await loading;
      if(input!==data)return;
      stop();
      if(chosen)editor.clear();
      songs.set(data.track,copy);
      mode(copy);
      select(channel);
    }catch(error){
      if(!editor)loading=null;
      if(input===data)info.textContent=error.message;
    }finally{edit.disabled=open.disabled=false;}
  }
  function preview(){
    if(!parts)return null;
    if(result)return result.trace;
    const programs=compileSong(parts);
    const {bytes,track,sequence,seconds}=input;
    const {trace,events:steps,reads,notes}=modelWindow(bytes,track,sequence.profile,seconds,programs);
    result={trace,programs,steps,reads,notes};
    if(refresh){clearTimeout(refresh);refresh=null;loadTables(parts[channel].text);}
    else tables.refresh(reads);
    events=steps.filter(e=>e.channel===channel);
    updateTrace({...sequence,title:'Edited copy',events:steps},bytes,trace.frames);
    return trace;
  }
  function position(next,force=false){
    call=next;
    if(root.hidden||!input)return;
    tables.position(call,force);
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
    audition.close();
    clearTimeout(refresh);refresh=null;
    channel=ch;
    buttons.forEach((button,i)=>button.setAttribute('aria-pressed',String(i+1===ch)));
    source.replaceChildren();
    source.scrollTop=0;
    active=null;
    lines.clear();
    if(parts){
      events=result?.steps.filter(e=>e.channel===ch)??[];
      info.textContent='Play or Step runs all three channels';
      editor.select(parts[ch],ch);
      loadTables(parts[ch].text);
      position(call,true);
      return;
    }
    events=input.sequence.events.filter(e=>e.channel===ch&&e.call<input.end);
    try{
      const {blocks,boundaries,count,size,entry}=extractChannel(input.bytes,input.track,input.sequence.profile,ch);
      info.textContent=hex(entry)+' · '+count+' commands · '+size+' bytes verified';
      if(boundaries.length)info.textContent+=' · Repeat exit outside this copy at '+boundaries.map(hex).join(', ');
      loadTables(blocks.map(block=>block.text).join('\n'));
      const fragment=document.createDocumentFragment();
      for(const block of blocks){
        const addresses=new Map(Array.from(block.lines,([pc,n])=>[n,pc]));
        block.text.split('\n').forEach((text,index)=>{
          const line=document.createElement('div'),pc=addresses.get(index+1);
          if(pc!==undefined){
            lines.set(pc,line);
            line.dataset.pc=hex(pc);
          }else line.className='sourceLabel';
          if(text.startsWith('NOTE ')&&input.notes){
            line.dataset.note='';
            line.title='Audition this note on the keyboard';
            line.onclick=()=>pick(input.notes.filter(n=>n.ch===ch&&n.address===pc));
          }else if(reference(text,ch)){
            line.dataset.table='';
            line.onclick=()=>tables.focus(text,true);
            line.title='Show driver data';
          }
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
    channel:()=>channel,selected:audition.selected,
    attacks(){if(parts)preview();return result?.notes;},
    preview,programs:()=>result?.programs,release:audition.release,
    load(data){audition.close();editor?.clear();input=null;mode(null);input=data;channel=null;call=null;active=null;source.replaceChildren();lines.clear();events=[];},
    show(){if(channel===null)select(1);else position(call,true);},
    position
  };
}
