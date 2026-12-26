// SPDX-License-Identifier: BSD-3-Clause
import {copySong} from '../sequencer/draft.js';
import {reference,hex} from '../sequencer/tables.js';
import {modelWindow} from '../driver/apu.js';
import {projectFiles,sequencePath,sequenceText,tablePath,tableText} from './files.js';

// The caller has already matched the wrapper digest. Only map bytes touched
// by table reads, including the jump bytes consumed by the table interpreter.
export function importTracks(bytes,profile,digest,seconds=120){
  const entries=[],owners=[],starts=new Set(),load=bytes[6]|bytes[7]<<8;
  function access(kind,address,length){
    for(let i=address;i<address+length;i++){
      if(i<load||i>=0x8000||112+i-load>=bytes.length)throw Error('Invalid table range');
      if(owners[i]&&owners[i]!==kind)throw Error('Incompatible shared table types at '+hex(i));
      owners[i]=kind;
    }
  }
  for(let track=1;track<=bytes[4];track++){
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
    while(owners[i]===kind&&!starts.has(i))i++;
    entries.push({path:tablePath(kind,hex(base).slice(1)),
      data:tableText(base,bytes.subarray(112+base-load,112+i-load))});
  }
  return projectFiles(profile,entries,{digest,seconds,tracks:bytes[4]});
}
