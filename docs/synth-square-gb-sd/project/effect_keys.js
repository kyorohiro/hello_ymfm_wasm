// SPDX-License-Identifier: BSD-3-Clause
import {savedEffect,playEffect} from './effect_player.js';

const keys='asdfghjklqwertyuiopzxcvbnm1234567890';
export function bindEffectKeys(root,{project,send,audio}){
  const mode=document.createElement('button'),panel=document.createElement('div');
  mode.textContent='SFX';
  root.querySelector('.modeSwitch').append(mode);
  panel.className='effectPads';
  panel.innerHTML='<p></p><div class="row"></div><button>Stop SFX</button><span role="status"></span>';
  root.append(panel);
  const pads=panel.querySelector('.row'),status=panel.querySelector('span'),stop=panel.querySelector('button');
  let active,state;
  function cancel(){
    const old=active;
    active=null;
    old?.stop?.();
    old?.pad.removeAttribute('aria-pressed');
    stop.disabled=true;
    status.textContent='';
  }
  function transport(value){
    state=value;
    cancel();
    panel.querySelector('p').textContent=!pads.children.length?'Save an effect in Project → SFX first.':
      state==='Code'?'Stop Code to audition effects.':
      state==='Playing'?'Trigger over the sequence. The driver restores BGM control at the end.':
      'Tap a key to play the whole effect. Another key replaces it.';
    for(const pad of pads.children)pad.disabled=state==='Loading'||state==='Code';
  }
  async function press(path,pad){
    cancel();
    const ticket=active={pad};
    try{
      const {fs,profile}=project();
      const input=savedEffect(fs,profile,path);
      if(state==='Playing'){
        send(input);
        status.textContent='Requested · '+path;
        return;
      }
      pad.setAttribute('aria-pressed','true');
      const ready=await audio(()=>active===ticket,2);
      if(active!==ticket||!ready)return;
      const sound=playEffect(ready,profile,input);
      ticket.stop=sound.stop;
      stop.disabled=false;
      status.textContent=path;
      await sound.ended;
      if(active===ticket)cancel();
    }catch(error){
      if(active===ticket){cancel();status.textContent=error.message;}
    }
  }
  function show(){
    const paths=project().fs.list().map(f=>f.path).filter(p=>p.endsWith('.sfx')).sort();
    pads.replaceChildren();
    for(const [i,path] of paths.entries()){
      const pad=document.createElement('button');
      pad.textContent=(keys[i]?keys[i].toUpperCase()+' · ':'')+path.slice(5);
      pad.onclick=()=>press(path,pad);
      pads.append(pad);
    }
    transport(state);
  }
  stop.onclick=cancel;
  function key(char){
    const pad=pads.children[keys.indexOf(char)];
    if(!pad||pad.disabled)return false;
    pad.click();
    return true;
  }
  return {mode,show,cancel,transport,key};
}
