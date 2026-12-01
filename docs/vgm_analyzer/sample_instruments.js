// SPDX-License-Identifier: BSD-3-Clause
export function saveFile(bytes,name,type){
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([bytes],{type}));
  link.download=name;
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}

export function mountSampleInstruments(root,jump,config){
  root.innerHTML='<label>Instrument <select></select></label> <button type="button">Audition</button> <button type="button">Download WAV</button> <button type="button">Go to first use</button><p role="status"></p><audio controls hidden></audio>';
  const select=root.querySelector('select'),[play,download,go]=root.querySelectorAll('button');
  const extraButtons=config.downloads.map(action=>{
    const button=document.createElement('button');
    button.type='button';button.textContent=action.label;go.before(button);
    button.onclick=()=>{
      const item=scan.items[select.selectedIndex];
      try{
        action.save(scan.items,item,select.selectedIndex);
        status.textContent=config.notice?.(item)??'';
      }catch(error){status.textContent=error.message;}
    };
    return button;
  });
  function enableControls(enabled){
    for(const control of [select,play,download,...extraButtons,go])control.disabled=!enabled;
  }
  const audio=root.querySelector('audio'),status=root.querySelector('p');
  let direction;
  if(config.variants){
    const label=document.createElement('label');direction=document.createElement('select');
    label.append('Direction ',direction);select.parentElement.after(label);
    direction.onchange=()=>{stop();selectionChanged();};
  }
  function selected(){
    const item=scan?.items[select.selectedIndex];
    return direction && item ? config.variants(item)[direction.selectedIndex] : item;
  }
  function selectInstrument(){
    if(direction){
      const item=scan?.items[select.selectedIndex];
      const variants=item ? config.variants(item) : [];
      direction.replaceChildren(...variants.map(v=>new Option(v.direction===1?'Forward':'Reverse')));
      direction.disabled=variants.length<2;
    }
    selectionChanged();
  }
  let wave;
  if(config.draw){
    wave=document.createElement('canvas');wave.width=640;wave.height=96;
    wave.style.maxWidth='100%';wave.setAttribute('aria-label',config.name+' instrument waveform');
    root.append(wave);
  }
  function selectionChanged(){
    const item=selected();
    status.textContent=item?(config.notice?.(item)??''):'No instruments found.';
    if(wave)config.draw(wave,item);
    if(config.canPreview)play.disabled=download.disabled=!item || !config.canPreview(item);
  }
  let pendingMatch=null;
  let scan=null,done=false,timer,url=null,token=0;
  function stop(){
    token++;
    if(url){audio.pause();audio.removeAttribute('src');audio.load();URL.revokeObjectURL(url);url=null;}
    audio.hidden=true;
  }
  function reset(){
    if(wave)wave.hidden=true;
    if(direction){direction.replaceChildren();direction.disabled=true;}
    clearTimeout(timer);stop();pendingMatch=null;scan=null;done=false;root.hidden=true;
    select.replaceChildren();enableControls(false);status.textContent='';
  }
  function applyMatch() {
    const index=scan.items.findIndex(pendingMatch);
    pendingMatch=null;
    stop();
    select.selectedIndex=index;
    go.disabled=index<0;
    selectInstrument();
    if(index<0)status.textContent='No recorded instrument matches this waveform.';
  }
  function read(){
    try{
      done=scan.step();
      if(!done){timer=setTimeout(read,0);return;}
      for(const [i,item] of scan.items.entries()){
        select.add(new Option(config.label(item)+' · '+(item.time/44100).toFixed(3)+' s',i));
      }
      enableControls(scan.items.length>0);
      if(pendingMatch)applyMatch();else selectInstrument();
    }catch(error){pendingMatch=null;done=true;status.textContent=error.message;}
  }
  select.onchange=()=>{go.disabled=select.selectedIndex<0;stop();selectInstrument();};
  play.onclick=async()=>{
    stop();const id=token;
    try{
      const wav=config.audition(selected());
      if(!wav){status.textContent='Incomplete ROM data';return;}
      url=URL.createObjectURL(new Blob([wav],{type:'audio/wav'}));
      audio.src=url;audio.hidden=false;await audio.play();
    }catch(error){if(id===token)status.textContent=error.message;}
  };
  download.onclick=()=>{
    const item=selected();
    const wav=config.wav(item);
    if(!wav){status.textContent='Incomplete ROM data';return;}
    saveFile(wav,config.wavName(item,select.selectedIndex),'audio/wav');
  };
  go.onclick=()=>{stop();jump(selected().time);};
  reset();
  return {reset,selectMatching(predicate){
    pendingMatch=predicate;
    if(done && !select.disabled)applyMatch();
    else if(done)pendingMatch=null;
  },show(visible,bytes){
    clearTimeout(timer);root.hidden=!visible;
    if(!visible){stop();return;}
    if(!scan){scan=config.scan(bytes);status.textContent='Reading '+config.name+' instruments…';}
    if(!done)timer=setTimeout(read,0);
  }};
}
