// SPDX-License-Identifier: BSD-3-Clause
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
  const result=await capture(bytes,track,seconds,0,signal);
  signal.throwIfAborted();
  if (!result.sourceHeader.psgWrites) throw Error('No PSG writes. Try a different song ID or a longer capture.');
  const name=file.name.replace(/\.hes$/i,'')+'-hes-'+track+'-'+seconds+'s.vgm';
  return {name,buffer:result.buffer};
}

export function setupHesImport($,listen,load) {
  const dialog=$('hesDialog');
  if (!dialog) return;
  const file=$('hesInput'), track=$('hesTrack'), submit=$('hesCapture'), message=$('hesMessage');
  listen($('loadHes'),'click',()=>{dialog.showModal();});
  listen(file,'change',async()=>{
    const selected=file.files[0];
    submit.disabled=true;
    message.textContent='';
    track.value='';
    if (!selected) return;
    try {
      const id=await startSong(selected);
      if (selected!==file.files[0]) return;
      track.value=String(id);
      message.textContent='Start song ID '+id+' · Some IDs may be silent.';
      submit.disabled=false;
    } catch(error) {
      if (selected===file.files[0]) message.textContent=error.message;
    }
  });
  listen($('hesCancel'),'click',()=>dialog.close());
  listen($('hesForm'),'submit',event=>{
    event.preventDefault();
    if (submit.disabled || !file.files[0]) return;
    dialog.close();
    load(file.files[0],{track:track.valueAsNumber,seconds:$('hesSeconds').valueAsNumber});
  });
}
