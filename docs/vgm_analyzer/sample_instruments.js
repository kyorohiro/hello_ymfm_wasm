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

// One address range can hold multiple instruments over a song. Compare the
// captured bytes only when a new card appears or the playback ROM changes.
export function createLivePcmCardIndex(){
  const ranges=new Map();
  return {
    add(key,entry){
      const group=ranges.get(key)??{entries:[]};
      group.entries.push(entry);group.revision=undefined;ranges.set(key,group);
    },
    find(key,start,end,rom,coverage,revision){
      const group=ranges.get(key);
      if(!group)return null;
      if(group.revision!==revision){
        const covered=coverage.ranges.some(([a,b])=>a<=start && end<=b);
        const bytes=covered?rom.subarray(start,end):null;
        group.current=group.entries.find(({item})=>item.bytes===bytes ||
          (item.bytes && bytes && item.bytes.length===bytes.length && item.bytes.every((v,i)=>v===bytes[i])));
        group.revision=revision;
      }
      return group.current;
    },
  };
}

// Scan only on demand. A plot may yield between blocks when a codec needs
// sequential decoding (ADPCM); hiding the list suspends the unfinished work.
export function mountUsedPcmList(root,config){
  const label=document.createElement('label'),toggle=document.createElement('input');
  toggle.type='checkbox';label.append(toggle,' Show all PCM waveforms');
  const panel=document.createElement('section'),heading=document.createElement('h4');
  heading.textContent=config.name+' PCM · Used';
  const status=document.createElement('p'),grid=document.createElement('div');
  status.setAttribute('role','status');grid.className='used-pcm-list '+config.className;
  panel.hidden=true;panel.append(heading,status,grid);root.append(label,panel);

  config.setupPanel?.(panel,grid);
  const audio=config.audition ? document.createElement('audio') : null;
  let url,scan,timer,count=0,scanned=false,finished=false,plotWork;
  if(audio){audio.controls=true;audio.hidden=true;grid.before(audio);}
  function stopAudio(){
    if(!url)return;
    audio.pause();audio.removeAttribute('src');audio.load();audio.hidden=true;
    URL.revokeObjectURL(url);url=null;
  }
  function appendSample(item){
    const card=document.createElement('figure'),caption=document.createElement('figcaption');
    caption.textContent=config.label(item,count);
    card.append(caption);grid.append(card);
    config.onCard?.(card,item);
    const problem=config.problem ? config.problem(item) : (!item.bytes && 'Incomplete ROM data');
    if(problem){card.append(problem);return;}
    if(!config.variants)return appendPlot(card,item,'Audition',caption.textContent);
    return (function*(){
      for(const variant of config.variants(item)){
        const work=appendPlot(card,variant,config.variantLabel(variant),caption.textContent);
        if(work)yield* work;
        yield;
      }
    })();
  }
  function appendPlot(card,item,label,caption){
    const plot=document.createElement('canvas');
    plot.width=240;plot.height=40;plot.setAttribute('aria-label',caption+' '+label);
    if(audio){
      const play=document.createElement('button');
      play.type='button';play.textContent=label;play.setAttribute('aria-label',label+' '+caption);
      play.append(plot);card.append(play);
      play.onclick=async()=>{
        stopAudio();
        let source;
        try{
          source=URL.createObjectURL(new Blob([config.audition(item)],{type:'audio/wav'}));
          url=source;audio.src=source;audio.hidden=false;
          await audio.play();
        }catch(error){if(source===url){stopAudio();status.textContent=error.message;}}
      };
    }else card.append(plot);
    return config.draw(plot,item);
  }
  function read(){
    if(!toggle.checked || !root.isConnected)return;
    try{
      if(!scanned)scanned=scan.step();
      const deadline=performance.now()+5;
      do{
        if(plotWork){
          if(!plotWork.next().done)break;
          plotWork=null;
        }
        if(count===scan.items.length)break;
        plotWork=appendSample(scan.items[count]);count++;
      }while(performance.now()<deadline);
      finished=scanned && count===scan.items.length && !plotWork;
      if(finished){status.textContent=count?'':'No PCM samples used in this track.';scan=null;}
      else timer=setTimeout(read,0);
    }catch(error){finished=true;scan=null;status.textContent=error.message;}
  }
  toggle.onchange=()=>{
    clearTimeout(timer);panel.hidden=!toggle.checked;
    if(!toggle.checked){stopAudio();return;}
    if(finished)return;
    scan??=config.scan();status.textContent='Reading PCM samples…';timer=setTimeout(read,0);
  };
  return ()=>{clearTimeout(timer);stopAudio();};
}
