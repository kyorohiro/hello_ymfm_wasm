// SPDX-License-Identifier: BSD-3-Clause
import {sonic3FM,sonic3PSG} from './sonic3_fm.js';

// Build fresh track state for each request. Retain only the validated SFX bank.
export function sonic3Effect(header,bytes,folder) {
  const song={profile:'sonic3',sfx:true,knuckles:folder.knuckles,divider:header.divider,bytes,voice:header.voice,
    offset(pc){
      if(!(pc>=32768 && pc<=65535)) throw Error('SFX address outside bank');
      return pc-32768;
    }};
  function start({ym,psg},control) {
    const options={driver:folder.driver,bank:folder.bank,shared:folder.shared,sfxControl:control};
    return header.tracks.map(track=>{
      const {label}=track;
      const t={...track,volume:track.attenuation,envelope:0};
      if(label.startsWith('PSG')) {
        if(control.lastPSG) psg(control.lastPSG);
        control.lastPSG=159+32*(Number(label.at(-1))-1);
        psg(255);
        return sonic3PSG(song,t,options,psg);
      }
      control.lastPSG=undefined;
      const n=Number(label.at(-1))-1;
      if(n===2 && control.fm3) ym(0x27,0,0);
      if(n===2) control.fm3=true;
      ym(40,n+(n>=3),0);
      for(let i=0;i<4;i++) ym(144+n%3+4*i,0,Number(n>=3));
      return sonic3FM(song,t,options,ym);
    });
  }
  return {start,id:header.id,count:header.tracks.length};
}

// Offline verification of an isolated request, including loader writes.
export function effectFrames(header,bytes,folder) {
  const frames=[];
  let frame=[];
  const tracks=sonic3Effect(header,bytes,folder).start({
    ym:(r,v,p)=>frame.push([p,r,v]),psg:v=>frame.push([2,0,v])
  },{rev:0}).sort((a,b)=>a.state.label.localeCompare(b.state.label));
  frames.push(frame);
  while(tracks.some(t=>!t.state.stopped)) {
    if(frames.length>600) throw Error('SFX exceeds preview limit');
    frame=[];
    for(const t of tracks) if(!t.state.stopped) t.tick();
    frames.push(frame);
  }
  return {frames};
}
