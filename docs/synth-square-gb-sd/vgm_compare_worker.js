// SPDX-License-Identifier: BSD-3-Clause
import {prepareGameboySongSource,MAX_DMG_SONG_BYTES} from '../synth-dmg/song_preview.js';
import {compareWrites} from './vgm_compare.js';

self.onmessage=async({data:{file,calls,scope}})=>{
  try{
    if(file.size>MAX_DMG_SONG_BYTES)throw Error('VGM/VGZ file exceeds 64 MiB');
    const source=await prepareGameboySongSource(await file.arrayBuffer(),{yieldTask:()=>Promise.resolve()});
    self.postMessage(compareWrites(calls,source,scope));
  }catch(error){self.postMessage({error:error.message});}
};
