// SPDX-License-Identifier: BSD-3-Clause
import {createGameboySongPreview,MAX_DMG_SONG_BYTES} from '../docs/synth-dmg/song_preview.js';

export function setupReferencePlayer(getAudio) {
  const el=id=>document.getElementById(id);
  const picker=el('reference-files'),tracks=el('reference-track'),status=el('reference-status');
  const play=el('reference-play'),stopButton=el('reference-stop');
  let files=[],generation=0,worker,timer,phase='Idle';
  const sources=new Set();
  const dmg=createGameboySongPreview({getAudio,onState:state=>{
    if (isVgm()) show(state.loading ? 'Loading…' : state.playback,state.errorMessage);
  }});
  function isVgm() {return /\.vg[mz]$/i.test(tracks.value);}
  function show(value,message) {
    phase=value;
    status.textContent=message || value;
    play.disabled=!tracks.value || !['Ready','Stopped','Ended','stopped','ended','error'].includes(value);
    stopButton.disabled=!tracks.value || !play.disabled;
  }
  function stop() {
    generation++;
    clearTimeout(timer);
    worker?.terminate();worker=null;
    for (const source of sources) {source.onended=null;source.stop();source.disconnect();}
    sources.clear();dmg.clear();show('Stopped');
  }
  async function start() {
    stop();
    const ticket=generation;
    show('Loading…');
    try {
      const host=await getAudio();
      if (ticket!==generation) return;
      if (isVgm()) {
        const file=files.find(item=>item.name===tracks.value);
        if (file.size>MAX_DMG_SONG_BYTES) throw Error('VGM/VGZ exceeds 64 MiB');
        const bytes=await file.arrayBuffer();
        if (ticket!==generation) return;
        await dmg.load(bytes,file.name);
        if (ticket!==generation) return;
        const started=await dmg.play();
        if (!started && ticket===generation) throw Error(dmg.read().errorMessage || 'Could not play VGM');
        return;
      }
      const thread=worker=new Worker(new URL('../docs/vgm_analyzer/gsf/worker.js',import.meta.url),{type:'module'});
      let next=0,ended=false;
      function fail(message) {
        if (ticket===generation) {stop();status.textContent=message;}
      }
      thread.onerror=event=>fail(event.message || 'GSF renderer failed');
      thread.onmessage=({data})=>{
        if (ticket!==generation) return;
        if (data.error) {fail(data.error);return;}
        if (data.value.left) {
          const {left,right}=data.value;
          const buffer=host.context.createBuffer(2,left.length,48000);
          buffer.copyToChannel(left,0);buffer.copyToChannel(right,1);
          const source=host.context.createBufferSource();
          source.buffer=buffer;source.connect(host.output);sources.add(source);
          next=Math.max(next,host.context.currentTime+.005);
          source.onended=()=>{
            sources.delete(source);source.disconnect();
            if (ended && !sources.size && ticket===generation) {stop();show('Ended');}
          };
          source.start(next);next+=buffer.duration;ended=data.value.ended;
          if (phase!=='Playing') show('Playing');
        }
        if (!ended) timer=setTimeout(()=>thread.postMessage({id:2,method:'render',muteMask:0}),
          Math.max(0,(next-host.context.currentTime-.18)*1000));
      };
      thread.postMessage({id:1,method:'open',path:tracks.value,files:files.filter(f=>/\.(?:gsf|minigsf|gsflib)$/i.test(f.name)).map(file=>({file,path:file.name}))});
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
    const songs=files.filter(f=>/\.(?:gsf|minigsf|vgm|vgz)$/i.test(f.name));
    tracks.replaceChildren(...songs.map(f=>new Option(f.name,f.name)));
    const first=incoming.find(f=>songs.includes(f));if (first) tracks.value=first.name;
    el('reference-panel').hidden=false;
    show(tracks.value?'Ready':'Select a GSF or miniGSF track');
  };
  tracks.onchange=()=>{stop();show('Ready');};
  play.onclick=start;stopButton.onclick=stop;
  return ()=>{stop();files=[];tracks.replaceChildren();el('reference-panel').hidden=true;};
}
