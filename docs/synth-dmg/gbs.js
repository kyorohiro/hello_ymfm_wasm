// SPDX-License-Identifier: BSD-3-Clause
import {readGbsHeader} from '../vgm_analyzer/gbs/driver.js';
import {unzipSync} from '../playground/vendor/fflate.js';

const maxProgram=0x400000+112;
export async function gbsTracks(file){
  if(file.size>16*1024*1024)throw Error('GBS input exceeds 16 MiB');
  const data=new Uint8Array(await file.arrayBuffer());
  let size=0,count=0;
  const entries=/\.zip$/i.test(file.name)?unzipSync(data,{filter(entry){
    if(!/\.gbs$/i.test(entry.name)||entry.name.startsWith('__MACOSX/'))return false;
    if(++count>32||(size+=entry.originalSize)>16*1024*1024||entry.originalSize>maxProgram)throw Error('GBS archive exceeds limits');
    return true;
  }}):{[file.name]:data};
  const tracks=new Map();
  let first;
  for(const [name,bytes] of Object.entries(entries)){
    const header=readGbsHeader(bytes);
    if(bytes.length<=112||bytes.length>maxProgram)throw Error('Invalid GBS size');
    for(let track=1;track<=header.count;track++){
      const path='/gbs/'+name+' #'+String(track).padStart(String(header.count).length,'0');
      if(track===header.first)first??=path;
      tracks.set(path,{bytes,track});
      if(tracks.size>1024)throw Error('GBS archive exceeds 1024 tracks');
    }
  }
  if(!first)throw Error('No .gbs file found');
  return {tracks,first};
}
