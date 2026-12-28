// SPDX-License-Identifier: BSD-3-Clause
import {hex} from './driver.js';

const channels=new Map([[2,'FM3'],[4,'FM4'],[5,'FM5'],[128,'PSG1'],[160,'PSG2'],[192,'PSG3'],[224,'PSG3']]);

export function parseEffect(bytes,name='',address,profile) {
  const sonic1=profile==='sonic1';
  if(!(bytes instanceof Uint8Array) || bytes.length<4 || bytes.length>65536)
    throw Error('Expected an uncompressed SFX file up to 64 KiB.');
  const word=i=>sonic1?(bytes[i]<<8)|bytes[i+1]:bytes[i]|bytes[i+1]<<8;
  const voice=word(0), divider=bytes[2], count=bytes[3], header=4+6*count;
  if(!count || count>6 || bytes.length<=header) throw Error('Invalid SFX header or missing data.');
  const tracks=[];
  for(let i=4;i<header;i+=6) {
    const control=bytes[i], channel=bytes[i+1], label=channels.get(channel);
    if(!label || control!==128 || tracks.some(t=>t.label===label))
      throw Error('Unsupported SFX slot at header byte '+i+'.');
    tracks.push({label,control,channel,pc:word(i+2),transpose:bytes[i+4]<<24>>24,volume:bytes[i+5]});
  }
  // Standalone 68000 effects each have their own zero-based address space.
  if(sonic1) {
    const end=voice || bytes.length;
    if(end>bytes.length || tracks.some(t=>t.pc<header || t.pc>=end))
      throw Error('Invalid Sonic 1 SFX track or FM bank offset.');
    function offset(pc) {
      if(pc<header || pc>=end) throw Error('Missing local SFX data at $'+hex(pc,4));
      return pc;
    }
    return {name,bytes,voice,divider,tracks,profile,base:0,end,header,offset};
  }
  // Final rips can point back into earlier effects. A local voice table
  // can also precede the first instruction. This is a layout estimate.
  const pcs=tracks.map(t=>t.pc);
  const last=Math.max(...pcs);
  const first=Math.min(...[...pcs,voice].filter(p=>p>last-(bytes.length-header) && p!==0));
  const suffix=/\.([0-9a-f]{4})\.sfx$/i.exec(name);
  const base=address ?? (suffix?parseInt(suffix[1],16):first-header);
  const end=base+bytes.length;
  if(!Number.isInteger(base) || base<0 || end>65536 ||
     tracks.some(t=>t.pc>=base && t.pc<base+header))
    throw Error('Invalid SFX address. Check the file or its address suffix.');
  function offset(pc) {
    if(pc<base+header || pc>=end) throw Error('Missing SFX data at $'+hex(pc,4));
    return pc-base;
  }
  return {name,bytes,voice,divider,tracks,base,end,header,offset,
    estimated:address==null && !suffix};
}

export function effectBank(effects) {
  const regions=[...effects].sort((a,b)=>a.base-b.base);
  for(let i=1;i<regions.length;i++)
    if(regions[i].base<regions[i-1].end) throw Error('Overlapping SFX files. Load one final revision at a time.');
  function regionAt(pc) {
    const region=regions.find(r=>pc>=r.base+r.header && pc<r.end);
    if(!region) throw Error('Missing SFX data at $'+hex(pc,4)+'. Open related .sfx files together.');
    return region;
  }
  return {regionAt,ringLeft:regions.find(r=>/^ce\.sfx$/i.test(r.name)),offset:pc=>regionAt(pc).offset(pc)};
}

export function prepareBank(files,profile) {
  if(files.length>256) throw Error('Select up to 256 sound effects.');
  const seen=new Set();
  const effects=files.map(({name,bytes})=>{
    if(!/^[^/\\]+\.sfx$/i.test(name) || seen.has(name)) throw Error('Invalid or duplicate SFX name: '+name);
    seen.add(name);
    return parseEffect(bytes,name,undefined,profile);
  });
  return effects.length ? {effects,bank:profile==='sonic1'?{profile,ringLeft:effects.find(e=>/^ce\.sfx$/i.test(e.name))}:effectBank(effects)} : null;
}
