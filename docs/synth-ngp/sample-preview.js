// SPDX-License-Identifier: BSD-3-Clause
const paths=new WeakMap();
function waveform(pcm){
  if(paths.has(pcm))return paths.get(pcm);
  const columns=Math.min(pcm.length,512);
  const top=[],bottom=[];
  for(let i=0;i<columns;i++){
    const start=Math.floor(i*pcm.length/columns),end=Math.floor((i+1)*pcm.length/columns);
    let low=255,high=0;
    for(let j=start;j<end;j++){
      low=Math.min(low,pcm[j]);high=Math.max(high,pcm[j]);
    }
    const x=columns===1?256:Math.round(i*512/(columns-1));
    top.push(x+','+(255-high));
    bottom.push(x+','+(255-low));
  }
  const path='M'+top.join(' L')+' L'+bottom.reverse().join(' L')+' Z';
  paths.set(pcm,path);
  return path;
}

export function createSamplePreview(root){
  const shape=root.querySelector('path'),cursor=root.querySelector('i'),caption=root.querySelector('figcaption');
  let assigned,playing,currentPcm,onDisplay;
  function display(){
    const voice=playing?.voice??assigned;
    if(!voice)return;
    if(currentPcm!==voice.pcm){
      shape.setAttribute('d',waveform(voice.pcm));
      currentPcm=voice.pcm;
    }
    onDisplay?.(voice);
    caption.textContent=voice.path.split('/').pop()+' · '+(voice.pcm.length/voice.rate).toFixed(3)+' s';
  }
  return {
    observeVoice(listener){onDisplay=listener;display();},
    get sourceRate(){return (playing?.voice??assigned)?.sourceRate;},
    assign(voice){assigned=voice;if(!playing)display();},
    start(voice){playing={voice,position:0};cursor.hidden=true;display();},
    started(time){if(playing)playing.time=time;},
    rateChanged({time,position,rate}){
      if(!playing)return;
      playing={time,position,voice:{...playing.voice,rate}};
      display();
    },
    update(now){
      if(playing?.time===undefined)return;
      const fraction=Math.min(1,Math.max(0,(playing.position+Math.max(0,now-playing.time)*playing.voice.rate)/playing.voice.pcm.length));
      cursor.style.left=(fraction*100)+'%';
      cursor.hidden=false;
    },
    finish(){playing=null;cursor.hidden=true;display();}
  };
}
