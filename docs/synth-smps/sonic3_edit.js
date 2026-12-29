// SPDX-License-Identifier: BSD-3-Clause
import {parseSonic3} from './sonic3.js';
import {readHex,sequenceText} from './project.js';

// Retain the original layout: bankAt and external voice references use
// absolute Z80 addresses, including spans owned by neighbouring songs.
export function sonic3Edit(folder,id) {
  const original=folder.songs.get(id);
  const initial=sequenceText(original.bytes,original.base);
  let applied=initial;
  function parse() {
    const bytes=readHex(edit.text);
    if(bytes.length!==original.bytes.length)
      throw Error('Keep the original size of '+original.bytes.length+' bytes.');
    if(bytes.subarray(0,4).some((v,i)=>v!==original.bytes[i]))
      throw Error('Keep the FM table address and track counts unchanged.');
    const next=parseSonic3(bytes,original.path);
    if(next.base!==original.base || next.tracks.some((t,i)=>t.pc!==original.tracks[i].pc))
      throw Error('Keep track start addresses unchanged.');
    return {...next,path:original.path,bankId:original.bankId};
  }
  const edit={text:initial,parse,
    get dirty(){return edit.text!==applied;},
    get changed(){return applied!==initial;},
    discard(){edit.text=applied;},
    restore(){edit.text=initial;},
    apply(){
      const next=parse();
      const previous=folder.songs.get(id);
      folder.songs.set(id,next);
      try {
        // Exercise the same shared banks and request lookup as playback.
        const noop=()=>{};
        const probe=folder.clock(id,{ym:noop,psg:noop,request:noop});
        for(let i=0;i<300 && probe.state.command!==255;i++) probe.tick();
      } catch(error) {
        folder.songs.set(id,previous);
        throw error;
      }
      applied=edit.text;
      return next;
    }
  };
  return edit;
}
