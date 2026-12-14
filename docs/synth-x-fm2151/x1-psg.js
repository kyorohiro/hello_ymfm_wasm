// SPDX-License-Identifier: BSD-3-Clause
import {createParamControl} from '../synth/synth_controls.js';

export function setupX1Psg($, chip) {
  const buttons=[...$('psgChannels').querySelectorAll('button')];
  const patches=buttons.map(()=>({tone:true,noise:false,volume:12,envelope:false}));
  const owners=Array(3).fill(null);
  let selected=0, next=0;
  function numberControl(id,label,max,value,onChange){
    const view=createParamControl({label,min:0,max,step:1,value,onChange,
      coarseDragSteps:max>255?256:1,dragPixelsPerStep:2});
    $(id).append(view.element);
    return view;
  }
  const toggles={tone:$('psgTone'),noise:$('psgNoise'),envelope:$('psgEnv')};
  const volume=numberControl('psgVolume','Volume',15,12,value=>editPatch('volume',value));
  function editPatch(name,value){
    patches[selected][name]=value;
    refreshControls();
    owners.forEach((owner,ch)=>{
      if(owner?.patch===selected) chip().setVoice(ch,patches[selected]);
    });
  }
  for(const [name,button] of Object.entries(toggles))
    button.onclick=()=>editPatch(name,!patches[selected][name]);
  function refreshControls(){
    for(const [name,button] of Object.entries(toggles)){
      const on=patches[selected][name];
      button.setAttribute('aria-checked',String(on));
      const state=button.querySelector('.switch-state');
      const label=on?'On':'Off';
      if(state.textContent!==label) state.textContent=label;
    }
    volume.updateVisual(patches[selected].volume);
  }
  function light(ch,active){buttons[ch+1].toggleAttribute('data-sounding',active);}
  for(const [i,button] of buttons.entries()) {
    button.onclick=()=>{
      selected=i;
      buttons.forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)));
      refreshControls();
    };
  }
  function sharedControl(id,label,max,initial,apply){
    let value=initial;
    const view=numberControl(id,label,max,value,v=>{value=v;apply(v);});
    return {
      get value(){return value;},
      sync(v,capture){value=v;view.updateVisual(v);if(capture) apply(v);},
      initialize(){apply(value);},
    };
  }
  const envelopeShape=sharedControl('psgShape','Envelope shape',15,10,v=>chip()?.setEnvelope({shape:v}));
  const shared=[
    sharedControl('psgNoisePeriod','Noise period',31,8,v=>chip()?.setNoisePeriod(v)),
    sharedControl('psgEnvPeriod','Envelope period',65535,512,v=>chip()?.setEnvelope({period:v})),
    envelopeShape,
  ];
  return {
    preset(){
      const [noisePeriod,envelopePeriod,envelopeShape]=shared.map(control=>control.value);
      return {format:'tetorica-x1-psg',version:1,channel:{...patches[selected]},shared:{noisePeriod,envelopePeriod,envelopeShape}};
    },
    loadPreset({channel,shared:{noisePeriod,envelopePeriod,envelopeShape}}){
      patches[selected]={...channel};
      refreshControls();
      [noisePeriod,envelopePeriod,envelopeShape].forEach((v,i)=>shared[i].sync(v,true));
      owners.forEach((owner,ch)=>{if(owner?.patch===selected) chip().setVoice(ch,patches[selected]);});
    },
    monitor(regs,capture){
      for(let ch=0;ch<3;ch++){
        const level=regs?.[8+ch]??0;
        const tone=Boolean(regs && !(regs[7] & (1<<ch)));
        const noise=Boolean(regs && !(regs[7] & (8<<ch)));
        light(ch,Boolean(owners[ch] || (!capture && level && (tone || noise))));
        if(regs && level && (tone || noise)) {
          patches[ch+1]={tone,noise,volume:level&15,envelope:Boolean(level&16)};
          if(!selected) patches[0]={...patches[ch+1]};
        }
      }
      if(!regs) return;
      refreshControls();
      const values=[regs[6]&31,regs[11]|(regs[12]<<8),regs[13]&15];
      shared.forEach((control,i)=>control.sync(values[i],capture));
    },
    initialize(){shared.forEach(control=>control.initialize());},
    press(token,note){
      const free=[next,(next+1)%3,(next+2)%3].find(i=>!owners[i]);
      const ch=selected?selected-1:(free??next);
      next=(ch+1)%3;
      // A one-shot shape may have finished while the transport was paused.
      // Retrigger the audition envelope unless another held key is using it.
      if(patches[selected].envelope && !owners.some((owner,i)=>i!==ch && owner && patches[owner.patch].envelope))
        envelopeShape.initialize();
      owners[ch]={token,patch:selected};
      light(ch,true);
      chip().setVoice(ch,patches[selected]);
      chip().noteOn(ch,note);
    },
    release(token){
      const ch=owners.findIndex(owner=>owner?.token===token);
      if(ch>=0){ owners[ch]=null;chip().keyOff(ch);light(ch,false); }
    },
  };
}
