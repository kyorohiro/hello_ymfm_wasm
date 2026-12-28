// SPDX-License-Identifier: BSD-3-Clause
import {hex} from './driver.js';
import {encode} from './instructions.js';

const folders={VOICE:'fm', PSG_ENV:'psg', DRUM:'dac'};

// Index explicit commands in a draft. A NOTE can inherit different sounds
// from different callers, so don't infer its voice from nearby source lines.
export function soundLinks(text,source) {
  const links=[];
  let offset=0;
  for(const [i,line] of text.split('\n').entries()) {
    const start=offset;
    offset+=line.length+1;
    const code=line.split(';',1)[0].trim().toUpperCase();
    const instruction=source ? code.replace(/^[A-Z_]\w*:\s*/,'') : code.replace(/^\$[A-F0-9]{4}\s+/,'');
    const [command,...args]=instruction.split(/\s*,\s*|\s+/);
    if(!Object.hasOwn(folders,command)) continue;
    let bytes;
    try { bytes=encode(command,args,command==='DRUM'?'DAC':'FM'); }
    catch { continue; } // An unfinished draft is valid while typing.
    const id=hex(bytes[command==='DRUM'?0:1]);
    const path=command==='PSG_ENV' && id==='00'?null:folders[command]+'/'+id+'.hex';
    links.push({line:i+1,start,end:start+line.length,command:command+' $'+id,path});
  }
  return links;
}
