// SPDX-License-Identifier: BSD-3-Clause
// Each row addresses a separate track in the same music player.
export const allocationCases = ['low','equal','high','late','reverse','same','quiet','released','free','mixed','two-release','free-and-release','mixed-mid','mixed-high','high-reverse','release-reverse','late-high'];
export function trackPriorities(name) {
  const requested = ['low','quiet','released','free','tail','silent-release','just-idle'].includes(name) ? 1 : ['high','high-reverse','mixed-high'].includes(name) ? 12 : name === 'mixed-mid' ? 4 : 8;
  if (name === 'late-high') return [8,8,12];
  return [requested, name.startsWith('mixed') ? 2 : 8, 8];
}
export function allocationEvents(name,limit=8) {
  if (name === 'stolen-repeat') {
    if (limit !== 4) throw Error('Expected four slots');
    const notes = [[62,48],[48,64],[55,80],[62,112],[72,96]].map(([key,velocity],frame)=>({
      frame,track:0,key,priority:8,velocity
    }));
    notes.push({frame:8,track:0,key:62,off:true});
    return notes;
  }
  if (name === 'per-note') {
    if (limit !== 4) throw Error('Expected four slots');
    return [8,2,10,6,1,7,12,2,8].map((priority,frame)=>({
      frame,track:0,key:48+frame,priority,velocity:32+frame*10
    }));
  }
  const releaseBoundary = name === 'silent-release' || name === 'just-idle';
  if (releaseBoundary && limit !== 4) throw Error('Expected four slots');
  if (!releaseBoundary && name !== 'tail' && !allocationCases.includes(name)) throw Error('Unknown allocation experiment');
  const events = [];
  for (let i=0; i<limit; ++i) {
    const track = name === 'same' || name.startsWith('late') ? 0 : 1 + (i + Number(name.endsWith('reverse') && name !== 'release-reverse')) % 2;
    const priority = trackPriorities(name)[track];
    events.push({frame:i,track,key:48+i,priority,velocity:Math.min(127,32+i*10)});
  }
  if (releaseBoundary) {
    events.push({frame:8,track:1,key:48,off:true}, {frame:12,track:2,key:51,off:true});
    events.push({frame:name==='silent-release' ? 15 : 16,track:0,key:72,priority:trackPriorities(name)[0],velocity:127});
    return events;
  }
  if (['quiet','released','free','tail'].includes(name)) {
    events.push({frame:8,track:2,key:51,off:true});
  }
  if (['two-release','free-and-release','release-reverse'].includes(name)) {
    events.push({frame:8,track:2,key:name === 'release-reverse' ? 49 : 53,off:true});
    events.push({frame:name === 'free-and-release' ? 16 : 8,track:1,key:50,off:true});
  }
  const frame = name === 'free-and-release' ? 18 : name === 'quiet' || name === 'tail' ? 14 : name === 'free' ? 19 : limit+1;
  events.push({frame,track:name.startsWith('late') ? 2 : 0,key:72,
    priority:trackPriorities(name)[name.startsWith('late') ? 2 : 0],velocity:127});
  return events;
}

export function installAllocationSong(source,name,limit=8) {
  const base = source.length;
  const rom = new Uint8Array(base+384);
  rom.set(source);
  const word = (offset,value) => new DataView(rom.buffer).setUint32(offset,value,true);
  const address = offset => 0x08000000+base+offset;
  if (limit!==8) {
    if (new DataView(rom.buffer).getUint32(0x4ffac,true)!==0x94f800) throw Error('Unexpected sound mode');
    word(0x4ffac,0x94f000 | (limit<<8));
  }
  word(0x118ae4,address(0));
  rom[base]=3;
  rom[base+3]=128;
  word(base+4,address(32));
  rom.set([8,60,0,0],base+32);
  word(base+36,address(64));
  rom.set([255,255,255,128],base+40);
  rom[base+67]=64;
  word(base+68,13379*1024);
  word(base+76,4);
  rom.fill(127,base+80,base+85);
  for (let track=0;track<3;track++) {
    const offset=96+track*96;
    word(base+8+4*track,address(offset));
    const bytes=[0xbd,0,0xbe,127,0xbf,64,0x82];
    let frame=0;
    for (const e of allocationEvents(name,limit).filter(e=>e.track===track)) {
      if (e.frame>frame) bytes.push(0x80+e.frame-frame);
      frame=e.frame;
      if (e.off) bytes.push(0xce,e.key);
      else bytes.push(0xcf,e.key,e.velocity);
    }
    rom.set([...bytes,0xb0,0xb1],base+offset);
  }
  return rom;
}
