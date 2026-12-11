// SPDX-License-Identifier: BSD-3-Clause


export function setupReferenceTransport({getAudio,onSnapshot,wantsFifos,workerUrl,allowVgm=false,onImport}) {
  const el=id=>document.getElementById(id);
  const picker=el('reference-files'),tracks=el('reference-track'),status=el('reference-status');
  const play=el('reference-play'),stopButton=el('reference-stop');
  let files=[],generation=0,worker,timer,phase='Idle';
  const sources=new Set();
  const seek=el('reference-seek'),position=el('reference-position');
  let duration=0,offset=0,clock=null,draft=null;
  const format=seconds=>Math.floor(seconds/60)+':'+String(Math.floor(seconds%60)).padStart(2,'0');
  function elapsed(){
    return clock ? Math.min(clock.end,clock.offset+Math.max(0,clock.context.currentTime-clock.start)) : offset;
  }
  function displayPosition(){
    if (!seek) return;
    const value=draft??elapsed();
    seek.max=String(duration);seek.value=String(value);
    seek.disabled=!duration || phase==='Loading…';
    position.textContent=format(value)+' / '+format(duration);
  }
  function isVgm() {return /\.vg[mz]$/i.test(tracks.value);}
  function show(value,message) {
    phase=value;
    status.textContent=message || value;
    play.disabled=!tracks.value || !['Ready','Stopped','Ended','stopped','ended','error'].includes(value);
    if (seek && (value==='Playing'||value==='Paused')) play.disabled=false;
    if (seek) play.textContent=value==='Playing'?'Pause':value==='Paused'?'Resume':'Play';
    stopButton.disabled=!tracks.value || (seek ? !['Loading…','Playing','Paused'].includes(value) : !play.disabled);
    displayPosition();
  }
  function stop(holdSnapshot=false) {
    generation++;clock=null;offset=0;draft=null;
    clearTimeout(timer);
    worker?.terminate();worker=null;
    for (const source of sources) {source.onended=null;source.stop();source.disconnect();}
    sources.clear();onSnapshot?.(null,{paused:holdSnapshot===true});show('Stopped');
  }
  async function start(from=0) {
    stop();offset=from;
    const ticket=generation;
    show('Loading…');
    try {
      const host=await getAudio(()=>ticket===generation);
      if (ticket!==generation) return;
      const gb=isVgm(),file=files.find(item=>item.name===tracks.value);
      if (gb && file.size>64*1024*1024) throw Error('VGM/VGZ exceeds 64 MiB');
      const thread=worker=new Worker(workerUrl(gb),{type:'module'});
      let next=0,ended=false,scheduled=from;
      function fail(message) {
        if (ticket===generation) {stop();status.textContent=message;}
      }
      thread.onerror=event=>fail(event.message || 'Reference renderer failed');
      thread.onmessage=({data})=>{
        if (ticket!==generation) return;
        if (data.error) {fail(data.error);return;}
        if (seek && data.id===1) {
          duration=data.value.totalFrames/48000;
          if (from>0) {
            thread.postMessage({id:3,method:'skip',frames:Math.round(from*48000),muteMask:0});
            return;
          }
        }
        ended=!!data.value.ended;
        if (data.value.left?.length) {
          const {left,right}=data.value;
          const buffer=host.context.createBuffer(2,left.length,gb?host.context.sampleRate:48000);
          buffer.copyToChannel(left,0);buffer.copyToChannel(right,1);
          const source=host.context.createBufferSource();
          source.buffer=buffer;source.connect(gb ? host.apuGain : host.masterGain);sources.add(source);
          if (next<=host.context.currentTime) next=host.context.currentTime+.12;
          const {registers,levels,waves,waveRam,mp2k}=data.value;
          source.onended=()=>{
            sources.delete(source);source.disconnect();
            if (ticket===generation) onSnapshot?.({gb,registers,levels,waves,waveRam,mp2k});
            if (ended && !sources.size && ticket===generation) {stop();offset=duration;show('Ended');}
          };
          source.start(next);
          if (seek) {
            if (!clock || next>clock.start+clock.end-clock.offset+.001)
              clock={start:next,offset:scheduled,end:scheduled,context:host.context};
            scheduled+=buffer.duration;clock.end=scheduled;
            displayPosition();
          }
          next+=buffer.duration;
          if (phase!=='Playing') show('Playing');
        }
        if (ended && !sources.size) {stop();offset=duration;show('Ended');return;}
        if (!ended) timer=setTimeout(()=>thread.postMessage({id:2,method:'render',muteMask:host.referenceMuteMask?.()??0,mix:host.referenceMix(),captureRegisters:!!onSnapshot,captureWaves:wantsFifos?.() ?? false}),
          Math.max(0,(next-host.context.currentTime-.32)*1000));
      };
      thread.postMessage(gb?{method:'open',file,sampleRate:host.context.sampleRate}:{id:1,method:'open',path:tracks.value,files:files.filter(f=>/\.(?:gsf|minigsf|gsflib)$/i.test(f.name)).map(file=>({file,path:file.name}))});
    } catch(error) {
      if (ticket===generation) {stop();status.textContent=error.message;}
    }
  }
  el('import-reference').onclick=()=>picker.click();
  picker.onchange=()=>{
    const incoming=Array.from(picker.files);picker.value='';
    if (!incoming.length) return;
    stop();
    const set=new Map(files.map(f=>[f.name,f]));
    for (const file of incoming) set.set(file.name,file);
    files=[...set.values()];
    const songs=files.filter(f=>/\.(?:gsf|minigsf)$/i.test(f.name) || (allowVgm && /\.vg[mz]$/i.test(f.name)));
    const previous=tracks.value;
    tracks.replaceChildren(...songs.map(f=>new Option(f.name,f.name)));
    const first=incoming.find(f=>songs.includes(f));
    if (first) tracks.value=first.name;
    else if (songs.some(song=>song.name===previous)) tracks.value=previous;
    if (el('reference-panel')) el('reference-panel').hidden=false;
    duration=0;onImport?.();
    show(tracks.value?'Ready':'Select a GSF or miniGSF track');
  };
  tracks.onchange=()=>{duration=0;stop();show('Ready');};
  play.onclick=()=>{
    if (seek && phase==='Playing') {
      const at=elapsed();stop(true);offset=at;show('Paused');
    } else void start(phase==='Paused'?offset:0);
  };
  if (seek) {
    seek.oninput=()=>{draft=seek.valueAsNumber;displayPosition();};
    seek.onchange=()=>{
      const at=seek.valueAsNumber;
      if (phase==='Playing') void start(at);
      else {stop();offset=at;show('Paused');}
    };
  }
  stopButton.onclick=stop;
  return {stop,reset(){stop();files=[];tracks.replaceChildren();if(el('reference-panel')) el('reference-panel').hidden=true;}};
}
