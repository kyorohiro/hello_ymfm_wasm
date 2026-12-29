// SPDX-License-Identifier: BSD-3-Clause
import {resizeTrack} from './sonic3_layout.js';
import {instructionView,reachable} from './instructions.js';
import {parseSonic3} from './sonic3.js';
import {readHex,sequenceText} from './project.js';

// Retain the original layout: bankAt and external voice references use
// absolute Z80 addresses, including spans owned by neighbouring songs.
export function sonic3Edit(folder,id) {
  const original=folder.songs.get(id);
  const initial=sequenceText(original.bytes,original.base);
  let applied=initial;
  function parse(text=edit.text) {
    const bytes=readHex(text);
    if(bytes.length!==original.bytes.length)
      throw Error('Keep the original size of '+original.bytes.length+' bytes.');
    if(bytes.subarray(0,4).some((v,i)=>v!==original.bytes[i]))
      throw Error('Keep the FM table address and track counts unchanged.');
    const next=parseSonic3(bytes,original.path);
    if(next.base!==original.base || Math.min(...next.tracks.map(t=>t.pc))!==Math.min(...original.tracks.map(t=>t.pc)))
      throw Error('Keep track start addresses unchanged.');
    if(next.tracks.some((t,i)=>t.pc!==original.tracks[i].pc)) {
      for(const t of next.tracks) reachable(next,t,next.global?next.base+bytes.length:next.voice);
    }
    return {...next,path:original.path,bankId:original.bankId,knuckles:original.knuckles};
  }
  // A partially typed command must survive song switches. Only fold it
  // back into the byte draft when another editor needs those bytes.
  function trackText() {
    const source=edit.source;
    if(!source || source.draft===source.text) return edit.text;
    const bytes=source.draft.split('\n').some(line=>/^\s*[+-]\s/.test(line))
      ?resizeTrack(parse(),source.label,source.draft,folder,id)
      :source.assemble(source.draft);
    return sequenceText(bytes,original.base);
  }
  function flushTrack() {
    edit.text=trackText();
    edit.source=null;
  }
  const edit={text:initial,parse,source:null,flushTrack,
    openTrack(label) {
      if(edit.source?.label===label) return edit.source;
      flushTrack();
      return edit.source=instructionView(parse(),label,original.bytes.length);
    },
    get applied(){return applied;},
    get dirty(){return edit.text!==applied || edit.source?.draft!==edit.source?.text;},
    get changed(){return applied!==initial;},
    discard(){edit.source=null;edit.text=applied;},
    restore(){edit.source=null;edit.text=initial;},
    apply(){
      const candidate=trackText();
      const next=parse(candidate);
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
      edit.source=null;
      applied=edit.text=candidate;
      return next;
    }
  };
  return edit;
}
