// SPDX-License-Identifier: BSD-3-Clause
import {convertEffect} from './effect_js.js';
import {bindEffectInspector} from './effect_inspector.js';
import {playEffect} from './effect_player.js';
import {destination,parentPath} from './paths.js';
import {compileEffect,exampleEffect} from './effects.js';

export function bindEffects({audio,save,trigger,convert}){
  const $=id=>document.getElementById(id);
  const picker=$('effectFile'),text=$('effectText'),fire=$('effectTrigger'),status=$('effectStatus');
  const preview=$('effectPreview'),repeat=$('effectRepeat');
  const inspect=bindEffectInspector($('effectInspector'),text,changed);
  let profile,files,input,playing=false,draft,shown,queued=false,session,blocked=false;
  function stopPreview(){
    if(!session)return;
    const old=session;
    session=null;
    clearTimeout(old.timer);
    old.sound?.stop();
    preview.textContent='Preview';
    preview.disabled=blocked||!input;
  }
  async function audition(token){
    try{
      const ready=await audio(()=>session===token,2);
      if(session!==token)return;
      if(!ready)return stopPreview();
      token.sound=playEffect(ready,profile,input);
      await token.sound.ended;
      if(session!==token)return;
      if(repeat.checked)token.timer=setTimeout(()=>audition(token),120);
      else stopPreview();
    }catch(error){
      if(session===token){status.textContent=error.message;stopPreview();}
    }
  }
  function startPreview(delay=0){
    const token=session={};
    preview.textContent='Stop preview';
    if(delay)token.timer=setTimeout(()=>audition(token),delay);
    else audition(token);
  }
  preview.onclick=()=>session?stopPreview():startPreview();
  repeat.onchange=()=>{if(!repeat.checked&&session)stopPreview();};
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
    $('effectRepeatLabel').hidden=playing;
    inspect(profile);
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
      status.textContent=queued?'Queued':playing?'Trigger over the sequence':'Select a row to edit its registers';
    }catch(e){status.textContent=e.message;}
    $('effectConvert').disabled=!input;
    fire.disabled=queued||!input||!playing;
    preview.disabled=blocked||!input;
  }
  function select(path){
    stopPreview();
    picker.value=path;
    text.value=path?files.get(path).data:draft;
    const first=text.value.search(/^([ \t]*)CH[14]\s+\d/m);
    text.setSelectionRange(Math.max(0,first),Math.max(0,first));
    text.scrollTop=0;
    update();
  }
  function list(path){
    picker.replaceChildren(new Option('Unsaved draft',''));
    for(const p of files.list().map(f=>f.path).filter(p=>p.endsWith('.sfx')).sort())
      picker.add(new Option(p,p));
    select(path);
  }
  picker.onchange=()=>select(picker.value);
  text.oninput=changed;
  function changed(){
    const restart=session&&repeat.checked;
    stopPreview();
    if(picker.value)save(picker.value,text.value);
    else draft=text.value;
    update();
    // Debounce a drag, including edits to an effect that never ends.
    if(restart&&input&&!blocked)startPreview(100);
  }
  $('effectConvert').onclick=()=>{
    try{convert(convertEffect(files,profile,picker.value,text.value));}
    catch(error){status.textContent=error.message;}
  };
  $('effectNew').onclick=()=>{
    const dir=picker.value?parentPath(picker.value):'/sfx/';
    const name=prompt('Save a copy in '+dir+' or enter /path','effect');
    if(name===null)return;
    let path;
    try{path=destination(dir,name,'.sfx');}catch(error){status.textContent=error.message;return;}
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
    refresh(fs,path){files=fs;list(path);},
    select,
    stopPreview,
    transport(state,available){
      const active=state==='Playing'&&available;
      const locked=state==='Code'||state==='Loading'||state==='Playing';
      if(locked||state==='Stopped')stopPreview();
      if(active!==playing||locked!==blocked){playing=active;blocked=locked;update();}
    },
    display
  };
}
