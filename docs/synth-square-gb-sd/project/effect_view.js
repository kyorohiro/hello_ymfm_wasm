// SPDX-License-Identifier: BSD-3-Clause
import {playEffect} from './effect_player.js';
import {compileEffect,exampleEffect} from './effects.js';

export function bindEffects({audio,save,trigger}){
  const $=id=>document.getElementById(id);
  const picker=$('effectFile'),text=$('effectText'),fire=$('effectTrigger'),status=$('effectStatus');
  const preview=$('effectPreview');
  let profile,files,input,playing=false,draft,shown,queued=false,session,blocked=false;
  function stopPreview(){
    if(!session)return;
    const old=session;
    session=null;
    old.sound?.stop();
    preview.textContent='Preview';
    preview.disabled=blocked||!input;
  }
  preview.onclick=async()=>{
    if(session)return stopPreview();
    const token=session={},sample=input;
    preview.textContent='Stop preview';
    try{
      const ready=await audio(()=>session===token,2);
      if(!ready||session!==token)return;
      token.sound=playEffect(ready,profile,sample);
      await token.sound.ended;
    }catch(error){
      if(session===token)status.textContent=error.message;
    }finally{
      if(session===token)stopPreview();
    }
  };
  function renderChannel(node,state){
    const active=state&&state.end==null;
    node.classList.toggle('active',!!active);
    const label=node.querySelector('span'),detail=node.querySelector('code');
    label.textContent=active?'SFX · Line '+state.source.line+' · PLAY '+state.start:
      state?'BGM · returned PLAY '+state.end:'BGM';
    const source=state?.source;
    detail.title=detail.textContent=source?
      source.file+' · '+(active?'':'Line '+source.line+' · ')+source.row:'';
  }
  function display(snapshot){
    if(snapshot===null)queued=false;
    if(snapshot===shown)return;
    if(snapshot&&snapshot.trigger!==shown?.trigger){
      queued=false;
      if(input)status.textContent='Triggered · PLAY '+snapshot.trigger;
      fire.disabled=!input||!playing;
    }
    shown=snapshot;
    renderChannel($('effectPulse'),snapshot?.[1]);
    renderChannel($('effectNoise'),snapshot?.[4]);
  }
  function update(){
    fire.hidden=!playing;
    preview.hidden=playing;
    $('effectGuide').textContent=picker.value?
      'Edits update this file. Play it from Keyboard → SFX or Code.':
      'Save as… adds this draft to Files → sfx/ for Keyboard and Code.';
    input=null;
    try{
      input=compileEffect(text.value,profile,picker.value||'Unsaved draft');
      if(!input.pulse?.sources.size&&!input.noise?.sources.size)
        $('effectGuide').textContent='Stop request only. This ID has no sound.';
      else if(/LOOP FOREVER/.test(text.value))
        $('effectGuide').textContent='Repeats until stopped or replaced.';
      status.textContent=queued?'Queued':playing?'Trigger over the sequence':'Play the sequence to layer this effect';
    }catch(e){status.textContent=e.message;}
    fire.disabled=queued||!input||!playing;
    preview.disabled=blocked||!input;
  }
  function select(path){
    stopPreview();
    picker.value=path;
    text.value=path?files.get(path).data:draft;
    update();
  }
  function list(path){
    picker.replaceChildren(new Option('Unsaved draft',''));
    for(const p of files.list().map(f=>f.path).filter(p=>p.endsWith('.sfx')).sort())
      picker.add(new Option(p,p));
    select(path);
  }
  picker.onchange=()=>select(picker.value);
  text.oninput=()=>{
    stopPreview();
    if(picker.value)save(picker.value,text.value);
    else draft=text.value;
    update();
  };
  $('effectNew').onclick=()=>{
    const name=prompt('Save a copy in /sfx/ as','effect');
    if(name===null)return;
    if(!/^[\w-]{1,40}$/.test(name)){status.textContent='Use letters, numbers, _ or -';return;}
    const path='/sfx/'+name+'.sfx';
    if(files.get(path)){status.textContent='Name already in use';return;}
    save(path,text.value,true);
    list(path);
  };
  fire.onclick=()=>{
    try{trigger(input);queued=true;status.textContent='Queued';fire.disabled=true;}
    catch(e){status.textContent=e.message;}
  };
  return {
    open(fs,driver){
      files=fs;profile=driver;draft=exampleEffect;
      for(const node of document.querySelectorAll('.effectRange'))node.textContent=profile==='ffl1'?'1–223':'1–238';
      $('effectHint').textContent=profile==='ffl3'?'An omitted channel continues its previous effect.':
        'An omitted channel ends its previous effect.';
      list(files.list().find(f=>f.path.endsWith('.sfx'))?.path??'');
    },
    select,
    stopPreview,
    transport(state,available){
      const active=state==='Playing'&&available;
      const locked=state==='Loading'||state==='Playing';
      if(locked||state==='Stopped')stopPreview();
      if(active!==playing||locked!==blocked){playing=active;blocked=locked;update();}
    },
    display
  };
}
