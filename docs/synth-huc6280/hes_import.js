// SPDX-License-Identifier: BSD-3-Clause
import {openMusicArchive} from '../vgm_analyzer/archive_import.js';
import {readHesPlaylists} from '../vgm_analyzer/hes/subtunes.js';
import {isHESFile} from '../vgm_analyzer/hes/hes-file.js';
import {prepareHes} from '../vgm_analyzer/hes/import.js';

export async function startSong(file) {
  if (file.size > 4*1024*1024) throw Error('HES files must be at most 4 MiB.');
  const header=new Uint8Array(await file.slice(0,16).arrayBuffer());
  if (header.length!==16 || !isHESFile(header)) throw Error('Expected a HESM header.');
  if (header[4]!==0) throw Error('Only HES version 0 is supported.');
  return header[5];
}

export async function captureSong(file,track,seconds,signal,capture=prepareHes) {
  if (!Number.isInteger(track)||track<0||track>255) throw Error('Choose a song ID from 0 to 255.');
  if (!Number.isInteger(seconds)||seconds<1||seconds>300) throw Error('Choose 1 to 300 seconds.');
  await startSong(file);
  signal.throwIfAborted();
  const bytes=await file.arrayBuffer();
  signal.throwIfAborted();
  const result=await capture(bytes,track,seconds,0,signal,4_000_000);
  signal.throwIfAborted();
  if (!result.sourceHeader.psgWrites) throw Error('No PSG writes. Try a different song ID or a longer capture.');
  const name=file.name.replace(/\.hes$/i,'')+'-hes-'+track+'-'+seconds+'s.vgm';
  return {name,buffer:result.buffer};
}

export async function hesSources(selection) {
  let files=Array.from(selection);
  if (files.some(f=>/\.zip$/i.test(f.name))) {
    if (files.length!==1) throw Error('Choose one ZIP at a time.');
    files=await openMusicArchive(files[0],0,/\.(hes|m3u)$/i);
  }
  const sources=files.filter(f=>/\.hes$/i.test(f.name));
  if (!sources.length) throw Error('Select the HES together with its M3U, or choose a ZIP containing both.');
  const paths=new Set();
  for (const file of sources) {
    const key=(file.webkitRelativePath||file.name).toLowerCase();
    if (paths.has(key)) throw Error('Ambiguous HES file: '+file.name);
    paths.add(key);
  }
  const lists=await readHesPlaylists(files,sources);
  const hasPlaylist=files.some(f=>/\.m3u$/i.test(f.name));
  return sources.map(file=>({file,entries:lists.get(file)??[],hasPlaylist}));
}

export function captureSeconds(entry) {
  return Math.min(300,Math.ceil(entry?.seconds || 60));
}

export function setupHesImport($,listen,load) {
  const dialog=$('hesDialog');
  if (!dialog) return;
  const input=$('hesInput'), track=$('hesTrack'), submit=$('hesCapture'), message=$('hesMessage');
  const source=$('hesSource'), song=$('hesSong'), seconds=$('hesSeconds');
  let sources=[], current=null, generation=0;

  function resetSong() {
    current=null;
    submit.disabled=true;
    track.value='';
    seconds.value='60';
    song.replaceChildren();
    song.parentElement.hidden=true;
    message.textContent='';
  }
  function selectSong() {
    const entry=current.entries[song.selectedIndex-1];
    track.value=String(entry?.id ?? current.start);
    seconds.value=String(captureSeconds(entry));
    message.textContent=entry?.seconds>300 ? 'M3U play time exceeds the 300-second capture limit.'
      : entry?.seconds ? 'M3U play time · rounded up to seconds, without fade.'
      : current.hasPlaylist&&!current.entries.length ? 'No matching M3U entries. Choose a song ID manually.'
      : 'Start song ID '+current.start+' · Some IDs may be silent.';
  }
  async function selectSource() {
    const token=++generation;
    resetSong();
    const item=sources[source.selectedIndex];
    if (!item) return;
    try {
      const start=await startSong(item.file);
      if (token!==generation) return;
      current={...item,start};
      song.replaceChildren(new Option('Manual · start ID '+start),...item.entries.map(entry=>
        new Option(entry.id+' · '+(entry.title||'Untitled'))));
      song.parentElement.hidden=!item.entries.length;
      const index=item.entries.findIndex(entry=>entry.id===start);
      song.selectedIndex=item.entries.length ? Math.max(0,index)+1 : 0;
      selectSong();
      submit.disabled=false;
    } catch(error) {
      if (token===generation) message.textContent=error.message;
    }
  }
  listen($('loadHes'),'click',()=>dialog.showModal());
  listen(input,'change',async()=>{
    const token=++generation;
    sources=[];
    source.replaceChildren();
    source.parentElement.hidden=true;
    resetSong();
    if (!input.files.length) return;
    message.textContent='Reading files…';
    try {
      const items=await hesSources(input.files);
      if (token!==generation) return;
      sources=items;
      source.replaceChildren(...items.map(({file})=>new Option(file.archiveRoot
        ? file.webkitRelativePath.slice(file.archiveRoot.length+1) : file.name)));
      source.parentElement.hidden=items.length<2;
      await selectSource();
    } catch(error) {
      if (token===generation) message.textContent=error.message;
    }
  });
  listen(source,'change',selectSource);
  listen(song,'change',selectSong);
  listen(track,'input',()=>{
    if (!current) return;
    song.selectedIndex=0;
    message.textContent='Manual song ID · capture length retained.';
  });
  listen(seconds,'input',()=>{if(current)message.textContent='Custom capture length · 1 to 300 seconds.';});
  listen($('hesCancel'),'click',()=>dialog.close());
  listen($('hesForm'),'submit',event=>{
    event.preventDefault();
    if (submit.disabled || !current) return;
    dialog.close();
    load(current.file,{track:track.valueAsNumber,seconds:seconds.valueAsNumber});
  });
}
