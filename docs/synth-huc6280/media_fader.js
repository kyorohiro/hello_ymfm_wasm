// SPDX-License-Identifier: BSD-3-Clause
// The audio clock drives the gain. UI polling only reads it, even when hidden.
export const noFade=Object.freeze({state:'off',seconds:0,gain:1});

export function createMediaFader(context,parameter){
  let ramp=null;
  parameter.value=1;
  function read(now=context.currentTime){
    if(!ramp)return noFade;
    const {seconds,from,start}=ramp;
    const gain=from*Math.max(0,1-(now-start)/seconds);
    return {state:gain>0?'fading':'silent',seconds,gain};
  }
  function fadeOut(seconds){
    if(seconds!==2.5&&seconds!==6)throw RangeError('Choose a 2.5 or 6 second fade');
    const start=context.currentTime,from=read(start).gain;
    parameter.cancelScheduledValues(start);
    parameter.setValueAtTime(from,start);
    parameter.linearRampToValueAtTime(0,start+seconds);
    ramp={start,from,seconds};
  }
  function cancelFade(){
    if(!ramp)return;
    const now=context.currentTime;
    parameter.cancelScheduledValues(now);
    parameter.setValueAtTime(1,now);
    ramp=null;
  }
  return {read,fadeOut,cancelFade};
}

export function mediaFadeApi(checkLease,endpoint,emit,lease){
  return {
    async fadeOut(seconds){
      checkLease(lease);
      const fader=endpoint()?.output.fader;
      if(!fader)throw Error('Start playback before fading');
      fader.fadeOut(seconds);
      emit();
    },
    async cancelFade(){
      checkLease(lease);
      endpoint()?.output.fader.cancelFade();
      emit();
    },
  };
}

export function setupFadeControls(root,source,report){
  const group=root.querySelector('[data-media-fade]');
  if(!group)return ()=>{};
  const meter=group.querySelector('meter'),level=group.querySelector('output');
  const buttons=group.querySelectorAll('button');
  let timer=null;
  function render(value=source.read()){
    const {fade,state,busy}=value;
    for(const button of buttons){
      button.disabled=button.dataset.seconds?busy||state!=='playing'||fade.state==='silent':fade.state==='off';
    }
    meter.value=fade.gain;
    level.textContent=fade.state==='silent'?'Silent':Math.ceil(fade.gain*100)+'%';
    if(fade.state==='fading'&&timer===null){
      timer=setTimeout(()=>{timer=null;render();},80);
    }
  }
  function click(event){
    const button=event.target.closest('button');
    if(!button||button.disabled)return;
    button.blur();
    const seconds=button.dataset.seconds;
    (seconds?source.fadeOut(Number(seconds)):source.cancelFade()).catch(report);
  }
  const unsubscribe=source.subscribe(render);
  group.addEventListener('click',click);render();
  return ()=>{unsubscribe();clearTimeout(timer);group.removeEventListener('click',click);};
}
