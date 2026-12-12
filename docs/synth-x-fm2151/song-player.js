// SPDX-License-Identifier: BSD-3-Clause
import {mdxPlayback} from './mdx-playback.js';
import {openMusicArchive} from '../vgm_analyzer/archive_import.js';
import {maybeDecodeVgmFile} from '../js/vgm_file.js';
import {Ym2612VGM} from '../js/ym2612vgm.js';
import {validateOki6258Header} from '../js/okim6258audioengine.js';

const $ = id => document.getElementById(id);
const time = s => Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0');
const chipBytes = async name => {
  const response=await fetch(new URL('../generated/'+name+'_wasm.wasm',import.meta.url));
  if (!response.ok) throw Error('Could not load '+name);
  return response.arrayBuffer();
};

export function setupSongPlayer(startAudio,fail,onMonitor,onSeekStart) {
  const tracks=[], levels=()=>['fm-level','pcm-level'].map(id=>Number($(id).value)/100);
  const muted=new Set(), solo=new Set();
  let muteMask=0;
  for (let i=0;i<9;i++) {
    const row=document.createElement('div'), label=document.createElement('strong');
    label.textContent=i===8?'MSM6258':'FM CH'+(i+1);
    row.append(label);
    for (const [name,channels] of [['Mute',muted],['Solo',solo]]) {
      const button=document.createElement('button');
      button.textContent=name;
      button.setAttribute('aria-label',name+' '+label.textContent);
      button.setAttribute('aria-pressed','false');
      button.onpointerdown=event=>event.preventDefault();
      button.onclick=()=>{
        if (channels.has(i)) channels.delete(i); else channels.add(i);
        button.setAttribute('aria-pressed',String(channels.has(i)));
        muteMask=0;
        for (let ch=0;ch<9;ch++) {
          const silent=muted.has(ch) || (solo.size>0 && !solo.has(ch));
          if (silent) muteMask|=1<<ch;
          $('songMixer').children[ch].classList.toggle('song-muted',silent);
        }
        node?.port.postMessage({muteMask});
      };
      row.append(button);
    }
    $('songMixer').append(row);
  }
  let node, revision=0, state='idle', duration=0;
  const seek=$('songSeek');
  let dragging=false, seekId=0, waitingForSeek=false;
  seek.oninput=()=>{
    dragging=true;
    $('songTime').textContent=time(Number(seek.value))+' / '+time(duration);
  };
  seek.onpointercancel=()=>{dragging=false;};
  seek.onpointerup=()=>{dragging=false;};
  seek.onchange=()=>{
    dragging=false;
    if (!node || seek.disabled) return;
    onSeekStart();
    waitingForSeek=true;
    node.port.postMessage({seek:Number(seek.value),seekId:++seekId,paused:state==='paused'});
    controls('seeking');
    $('songTime').textContent='Seeking '+time(Number(seek.value))+' / '+time(duration);
  };
  function controls(next) {
    state=next;
    seek.disabled=duration<=0 || !['playing','paused'].includes(next);
    $('playSong').disabled=!tracks.length || next==='loading' || next==='playing' || next==='seeking';
    $('playSong').textContent=next==='paused'?'Resume':'Play';
    $('pauseSong').disabled=next!=='playing';
    $('stopSong').disabled=next==='idle';
  }
  function stop() {
    revision++;
    waitingForSeek=dragging=false;
    seek.value='0';
    if (node) {
      node.port.onmessage=node.onprocessorerror=null;
      node.port.postMessage({stop:true});node.disconnect();node.port.close();node=null;
    }
    $('songTime').textContent='';
    onMonitor(null);
    controls('idle');
  }
  $('chooseSong').onclick=()=>$('songFile').click();
  $('songFile').onchange=async event=>{
    const files=Array.from(event.target.files);
    event.target.value='';
    const input=event.target;
    input.disabled=true;
    try {
      const added=[];
      for (const file of files) {
        const members=/\.zip$/i.test(file.name)?await openMusicArchive(file,0,/\.(?:vg[mz]|mdx)$/i):[file];
        added.push(...members.filter(f=>/\.(?:vg[mz]|mdx)$/i.test(f.name)));
      }
      if (!added.length) throw Error('No MDX, VGM or VGZ tracks found.');
      stop();
      const first=tracks.length;
      for (const file of added) {
        $('songs').add(new Option(file.name,String(tracks.length)));
        tracks.push(file);
      }
      $('songs').selectedIndex=first;
      $('referenceSong').hidden=false;controls('idle');
    } catch(error) {fail(error);} finally {input.disabled=false;}
  };
  $('songs').onchange=stop;
  $('stopSong').onclick=stop;
  $('pauseSong').onclick=()=>{node.port.postMessage({paused:true});controls('loading');};
  $('playSong').onclick=async()=>{
    if (state==='paused') {node.port.postMessage({paused:false});controls('loading');return;}
    const request=++revision, file=tracks[$('songs').selectedIndex];
    controls('loading');
    try {
      const audioPromise=startAudio();
      const [audio,bytes]=await Promise.all([audioPromise,file.arrayBuffer().then(b=>/\.mdx$/i.test(file.name)
        ? mdxPlayback(new Uint8Array(b)) : maybeDecodeVgmFile(b,{maxBytes:64*1024*1024}))]);
      if (request!==revision) return;
      const {header}=new Ym2612VGM(bytes);
      if ((!header.ym2151Clock && !header.okim6258Clock) || header.ym2151Clock & 0xc0000000 ||
          Object.entries(header).some(([key,value])=>key.endsWith('Clock') && !['ym2151Clock','okim6258Clock'].includes(key) && value))
        throw Error('Choose an X68000 VGM using YM2151 and/or MSM6258.');
      if (header.okim6258Clock) validateOki6258Header(header);
      const [fmBinary,pcmBinary]=await Promise.all([
        header.ym2151Clock && chipBytes('ym2151'),header.okim6258Clock && chipBytes('okim6258'),
        audio.context.audioWorklet.addModule(new URL('./song-worklet.js',import.meta.url)),
      ]);
      if (request!==revision) return;
      duration=header.totalSamples/44100;
      seek.max=String(duration);
      node=new AudioWorkletNode(audio.context,'x68-song',{numberOfInputs:0,outputChannelCount:[2],
        processorOptions:{bytes,header,fmBinary,pcmBinary,muteMask,levels:levels()}});
      node.connect(audio.master);
      node.port.onmessage=({data})=>{
        if (request!==revision) return;
        if (data.done) {stop();if(data.error)fail(Error(data.error));}
        else if (data.ready) controls('playing');
        else if (data.monitor) {
          if (waitingForSeek && data.seekId!==seekId) return;
          waitingForSeek=false;
          onMonitor(data);
          if (!dragging) seek.value=String(data.seconds);
          if (!dragging) $('songTime').textContent=time(data.seconds)+' / '+time(duration);
          controls(data.paused?'paused':'playing');
        }
      };
      node.onprocessorerror=()=>{stop();fail(Error('Song playback failed.'));};
    } catch(error) {if(request===revision){stop();fail(error);}}
  };
  for(const id of ['fm-level','pcm-level']) $(id).addEventListener('input',()=>node?.port.postMessage({levels:levels()}));
  return command => { if (!waitingForSeek) node?.port.postMessage({preview:command}); };
}
