// SPDX-License-Identifier: BSD-3-Clause
import {legendPath} from './legend_tables.js';
import {sequenceProfile} from '../analyzer/gbs_sequence.js';
import {importEffects} from './import_effects.js';
import {legendParts} from './legend.js';
import {copySong} from '../sequencer/draft.js';
import {reference,hex} from '../sequencer/tables.js';
import {modelWindow,streamApu} from '../driver/apu.js';
import {projectFiles,sequencePath,sequenceText,tablePath,tableText} from './files.js';

// The caller has already matched the wrapper digest. Only map bytes touched
// by table reads, including the jump bytes consumed by the table interpreter.
export function importTracks(bytes,profile,digest,seconds=120){
  const entries=[],owners=[],roles=[],starts=new Set(),load=bytes[6]|bytes[7]<<8;
  function access(kind,address,length,role){
    for(let i=address;i<address+length;i++){
      if(i<load||i>=0x8000||112+i-load>=bytes.length)throw Error('Invalid table range');
      if(owners[i]&&owners[i]!==kind)throw Error('Incompatible shared table types at '+hex(i));
      owners[i]=kind;
      if(role)roles[i]=role;
    }
  }
  // Include adjacent keys, even if no original note needed them.
  if(profile==='ffl1'){
    access('driver',0x4412,60*2);
    access('driver',0x43ea,16);
  }else if(profile==='ffl3'){
    access('driver',0x4114,0x41be-0x4114);
    access('driver',0x4619,12);
  }
  for(let track=1;track<=bytes[4];track++){
    if(profile==='ffl1'||profile==='ffl3'){
      const hooks={access,mark:a=>starts.add(a)};
      let parts=legendParts(bytes,profile,modelWindow(bytes,track,profile,seconds,hooks).events);
      // Long counted repeats can defer the first exit well past 120 s.
      // Follow only executed paths, keeping one record per CH/address.
      if(seconds===120&&Object.values(parts).some(p=>p.bounded)){
        const next=streamApu(bytes,track,profile,hooks),seen=new Map();
        for(;;){
          const tick=next();
          for(const e of tick.events)seen.set(e.channel*65536+e.address,e);
          if(tick.done||tick.sample>=600*44100)break;
        }
        parts=legendParts(bytes,profile,[...seen.values()]);
      }
      entries.push({path:sequencePath(track),data:sequenceText(parts)});
      continue;
    }
    const parts=copySong({bytes,track,sequence:{profile}});
    entries.push({path:sequencePath(track),data:sequenceText(parts)});
    for(const ch of [1,2,3])for(const line of parts[ch].text.split('\n')){
      const ref=reference(line,ch);
      if(ref?.address!==undefined)starts.add(ref.address);
    }
    const {reads}=modelWindow(bytes,track,profile,seconds,{access});
    for(const r of reads)starts.add(r.base??r.address);
  }
  // Split at an interior reference without duplicating the shared suffix.
  for(let i=0;i<owners.length;){
    const kind=owners[i];
    if(!kind){i++;continue;}
    const base=i++;
    while(owners[i]===kind&&roles[i]===roles[base]&&!starts.has(i))i++;
    const name=(roles[base]?roles[base]+'_':'')+hex(base).slice(1);
    entries.push({path:kind==='driver'?legendPath(name):tablePath(kind,name),
      data:tableText(base,bytes.subarray(112+base-load,112+i-load))});
  }
  if(sequenceProfile(digest)===profile)entries.push(...importEffects(bytes,profile));
  return projectFiles(profile,entries,{digest,seconds,tracks:bytes[4]});
}
