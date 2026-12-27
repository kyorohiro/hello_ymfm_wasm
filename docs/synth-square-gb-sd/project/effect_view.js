// SPDX-License-Identifier: BSD-3-Clause
import {compileEffect,exampleEffect} from './effects.js';

export function bindEffects({save,trigger}){
  const $=id=>document.getElementById(id);
  const picker=$('effectFile'),text=$('effectText'),fire=$('effectTrigger'),status=$('effectStatus');
  let profile,files,input,playing=false,draft,shown,queued=false;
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
    input=null;
    try{
      input=compileEffect(text.value,profile,picker.value||'Scratch');
      status.textContent=queued?'Queued':playing?'Ready':'Press Play to enable Trigger';
    }catch(e){status.textContent=e.message;}
    fire.disabled=queued||!input||!playing;
  }
  function select(path){
    picker.value=path;
    text.value=path?files.get(path).data:draft;
    update();
  }
  function list(path){
    picker.replaceChildren(new Option('Scratch · + New to save',''));
    for(const p of files.list().map(f=>f.path).filter(p=>p.endsWith('.sfx')).sort())
      picker.add(new Option(p,p));
    select(path);
  }
  picker.onchange=()=>select(picker.value);
  text.oninput=()=>{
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
    transport(active){
      if(active!==playing){playing=active;update();}
    },
    display
  };
}
