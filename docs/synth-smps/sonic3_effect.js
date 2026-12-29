// SPDX-License-Identifier: BSD-3-Clause
import {sonic3FM,sonic3PSG} from './sonic3_fm.js';

// Compile before touching either chip. A failed decode must not leave a key on.
export function effectFrames(header,bytes,folder) {
  const song={profile:'sonic3',sfx:true,divider:header.divider,bytes,voice:header.voice,
    offset(pc){
      if(!(pc>=32768 && pc<=65535)) throw Error('SFX address outside bank');
      return pc-32768;
    }};
  const frames=[],ends=new Map();
  let frame=[];
  let lastPSG;
  const tracks=header.tracks.map(track=>{
    const label=track.label;
    const ym=(reg,value,port)=>frame.push([port,reg,value]);
    const psg=value=>frame.push([2,0,value]);
    const t={...track,volume:track.attenuation,envelope:0};
    if(label.startsWith('PSG')) {
      if(lastPSG) psg(lastPSG);
      lastPSG=159+32*(Number(label.at(-1))-1);
      psg(255);
      return sonic3PSG(song,t,folder,psg);
    }
    const n=Number(label.at(-1))-1;
    ym(40,n+(n>=3),0);
    for(let i=0;i<4;i++) ym(144+n%3+4*i,0,Number(n>=3));
    return sonic3FM(song,t,folder,ym);
  }).sort((a,b)=>a.state.label.localeCompare(b.state.label));
  frames.push(frame);
  while(tracks.some(t=>!t.state.stopped)) {
    if(frames.length>600) throw Error('SFX exceeds preview limit');
    frame=[];
    for(const t of tracks) if(!t.state.stopped) {
      t.tick();
      if(t.state.stopped) ends.set(t.state.label,frames.length);
    }
    frames.push(frame);
  }
  return {frames,ends};
}
