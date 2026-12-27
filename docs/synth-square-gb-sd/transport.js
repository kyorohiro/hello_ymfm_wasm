// SPDX-License-Identifier: BSD-3-Clause
// Analyzer and Project share the same INIT / PLAY clock and button states.
export function bindTransport(bar,prefix,chip,keyboard){
  const control=name=>document.getElementById(prefix+name);
  const play=control('Play'),pause=control('Pause'),stop=control('Stop'),step=control('Step');
  const status=control('Status');
  return (state,message=state)=>{
    chip?.transport(state);
    if(bar.dataset.state!==state){
      keyboard?.transport(state);
      bar.dataset.state=state;
      const loading=state==='Loading',playing=state==='Playing',paused=state==='Paused';
      play.disabled=loading||playing||paused;
      pause.disabled=!playing&&!paused;
      pause.textContent=paused?'Resume':'Pause';
      pause.classList.toggle('primary',paused);
      stop.disabled=!loading&&!playing&&!paused&&state!=='Code';
      step.disabled=loading||playing;
    }
    status.textContent=message;
  };
}

export function tickLabel(frames,i){
  return i===0?'INIT':i===frames.length-1?'Window end':'PLAY '+i;
}

export function positionLabel({frames,offsets},state,i){
  const time=(frames[i]/44100).toFixed(3)+' s';
  const writes=state==='Paused'?offsets[i+1]-offsets[i]:0;
  const detail=state==='Paused'?' · '+writes+' APU write'+(writes===1?'':'s'):'';
  return state+' · '+time+' · '+tickLabel(frames,i)+detail;
}
