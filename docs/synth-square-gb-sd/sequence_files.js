// SPDX-License-Identifier: BSD-3-Clause
import {createVirtualFileSystem} from '../js/tetorica_virtual_files/filesystem.js';
import {checkName,savedFiles,bindFiles} from './file_controls.js';

const format='tetorica-square-gb-sd-sequence-v1';
const path=name=>'/songs/'+name+'.sequence.json';

// Preserve incomplete drafts. Playback validity is checked by Loop trace.
export function sequence(name,{profile,base,tracks}){
  if(!['unknown','ffa','ffl2'].includes(profile))throw Error('Invalid GBS profile.');
  if(typeof base!=='string'||base.length>4||/[^a-f0-9]/i.test(base))
    throw Error('Expected a hex CH2 start address.');
  if(!Array.isArray(tracks)||tracks.length!==3)throw Error('Expected CH1, CH2 and CH3.');
  return {format,name:checkName(name),profile,base,tracks:tracks.map((track,i)=>{
    const {enabled,text,hex}=track??{};
    if(typeof enabled!=='boolean'||(i===1&&!enabled)||
       typeof text!=='string'||text.length>100000||
       (hex!==null&&(typeof hex!=='string'||hex.length>12000)))
      throw Error('Invalid CH'+(i+1)+' draft.');
    return {enabled,text,hex};
  })};
}

export function parseSequence(text){
  const data=JSON.parse(text);
  if(data?.format!==format)throw Error('Expected a Square GB SD sequence.');
  return sequence(data.name,data);
}

export function sequenceFiles(storage,fs=createVirtualFileSystem()){
  return savedFiles(storage,{
    format,parse:parseSequence,
    put:set=>fs.writeText(path(set.name),JSON.stringify(set)),
    load:name=>parseSequence(fs.get(path(name)).data),
    remove:name=>fs.remove(path(name))
  });
}

export function bindSequenceFiles(editors,fs){
  const $=id=>document.getElementById(id);
  const profile=$('profile'),base=$('base'),enabled=[$('pair'),null,$('waveOn')];
  return bindFiles({
    id:'sequence',group:'Sequence',target:'all three track drafts and the GBS profile',
    openFiles:storage=>sequenceFiles(storage,fs),suffix:'.sequence.json',limit:2*1024*1024,parse:parseSequence,
    capture:name=>sequence(name,{
      profile:profile.value,base:base.value,
      tracks:enabled.map((box,i)=>({enabled:box?.checked??true,...editors[i+1].snapshot()}))
    }),
    restore(set){
      profile.value=set.profile;
      base.value=set.base;
      set.tracks.forEach((track,i)=>{
        editors[i+1].restore(track);
        if(enabled[i])enabled[i].checked=track.enabled;
      });
      $('oneTrack').hidden=!enabled[0].checked;
      $('waveTrack').hidden=!enabled[2].checked;
      // Refresh both disassembly and trace once, after all inputs are in place.
      profile.dispatchEvent(new Event('change'));
    }
  });
}
