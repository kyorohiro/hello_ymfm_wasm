// SPDX-License-Identifier: BSD-3-Clause
import {assembleSource,disassembleSource} from './source.js';
import {instructionView} from './instructions.js';
import {hex,parseSong} from './driver.js';

const format = bytes => Array.from(bytes,b=>hex(b)).join(' ');
export function readHex(text) {
  const bytes=[];
  for(const [i,line] of text.split('\n').entries()) {
    for(const token of line.split(';',1)[0].match(/\S+/g) ?? []) {
      if(!/^[0-9a-f]{2}$/i.test(token)) throw Error('Line '+(i+1)+' · Expected two hex digits per byte.');
      bytes.push(parseInt(token,16));
    }
  }
  return Uint8Array.from(bytes);
}

function sequenceText(bytes,base) {
  const lines=[];
  for(let i=0;i<bytes.length;i+=16)
    lines.push(format(bytes.subarray(i,i+16))+'  ; $'+hex(base+i,4));
  return lines.join('\n');
}
function voiceText(bytes) {
  const lines=[hex(bytes[0])+'           ; Feedback / algorithm'];
  ['DT / MUL','KS / AR','AM / D1R','D2R','SL / RR','TL'].forEach((label,i)=>{
    lines.push(format(bytes.subarray(1+4*i,5+4*i))+'  ; '+label);
  });
  return lines.join('\n');
}

// Each project owns its edits. Imported driver tables may be shared by many songs.
export function createProject(original, samplePool) {
  const files=new Map();
  const project={song:original,files,selected:'sequence.hex',apply,selectTrack,listing:null};
  const {voice,base,bytes,tracks}=original;
  let split=voice && voice<=base+bytes.length && tracks.every(t=>t.pc<voice) &&
    (base+bytes.length-voice)%25===0 ? voice-base : bytes.length;
  function region(path,offset,end,hint,render) {
    const text=render(bytes.subarray(offset,end),base+offset);
    const bankOffset=offset-split;
    files.set(path,{text,draft:text,hint,update(song,data) {
      const isSequence=offset===0;
      const expected=isSequence ? split : end-offset;
      if(data.length!==expected) throw Error('Keep exactly '+expected+' bytes to preserve addresses.');
      const next=new Uint8Array(song.bytes);
      // Voice positions follow the bank, even for drafts opened before relocation.
      next.set(data,isSequence ? 0 : split+bankOffset);
      if(next.subarray(0,4).some((b,i)=>b!==song.bytes[i]))
        throw Error('Keep the voice pointer and track counts (first four bytes) unchanged.');
      const parsed=parseSong(next,'',base);
      if(parsed.tracks.some(t=>t.pc>=base+split)) throw Error('Track starts inside the FM bank.');
      return {...song,...parsed,origin:original.origin};
    }});
  }
  region('sequence.hex',0,split,'Header and track data · fixed length · first four bytes locked · row addresses in comments',sequenceText);
  for(let i=split;i<bytes.length;i+=25)
    region('fm/'+hex((i-split)/25)+'.hex',i,i+25,'FM voice · operator order 1, 3, 2, 4',voiceText);
  original.psg?.envelopes.forEach((env,id)=>{
    if(!env) return;
    const text=format(env);
    files.set('psg/'+hex(id)+'.hex',{text,draft:text,hint:'Attenuation deltas · final $80 hold is implicit',update(song,data) {
      if(data.includes(0x80) || data.length>65535) throw Error('Use up to 65535 bytes without the $80 terminator.');
      const envelopes=song.psg.envelopes.slice();
      envelopes[id]=data;
      return {...song,psg:{...song.psg,envelopes}};
    }});
  });
  if(original.dac) {
    const samples=samplePool ?? new Map([...original.dac.values()].map(s=>[s.id,s.pcm]));
    project.samples=samples;
    for(const [key,sample] of original.dac) {
      const text=format([sample.id,sample.delay]);
      files.set('dac/'+hex(key)+'.hex',{text,draft:text,hint:'Sample ID ('+format(samples.keys())+') and delay ($01–$FF)',update(song,data) {
        const [id,delay]=data;
        if(data.length!==2 || !samples.has(id) || !delay) throw Error('Enter a loaded sample ID and a nonzero delay.');
        const dac=new Map(song.dac);
        dac.set(key,{id,delay,pcm:samples.get(id)});
        return {...song,dac};
      }});
    }
  }
  function selectTrack(label) {
    const seq=files.get('sequence.hex');
    const current=project.listing ?? seq;
    if(current.draft!==current.text) throw Error('Apply or discard the sequence draft first.');
    if(label==='Source') {
      const text=project.source ?? disassembleSource(project.song,split);
      project.listing={label,text,draft:text,hint:'All tracks · add or remove instructions · use labels for JUMP, CALL and LOOP · keep track labels'};
      return;
    }
    project.listing=label ? instructionView(project.song,label,split) : null;
  }
  function apply() {
    const file=files.get(project.selected);
    const view=project.listing;
    if(view && project.selected==='sequence.hex') {
      if(view.label==='Source') {
        const next=assembleSource(project.song,split,view.draft);
        if(split!==next.length || next.song.bytes.some((b,i)=>b!==project.song.bytes[i]))
          file.text=file.draft=sequenceText(next.song.bytes.subarray(0,next.length),base);
        split=next.length;
        project.source=view.text=view.draft;
        project.song=next.song;
        return project.song;
      }
      const data=view.assemble(view.draft);
      const next=file.update(project.song,data);
      const listing=instructionView(next,view.label,split);
      // Patch only changed byte tokens, retaining the original hex comments.
      let i=0;
      file.text=file.draft=file.text.replace(/;[^\n]*|[0-9a-f]{2}/gi,token=>{
        if(token.startsWith(';')) return token;
        const value=data[i++];
        return value===project.song.bytes[i-1] ? token : hex(value);
      });
      if(data.some((b,i)=>b!==project.song.bytes[i])) delete project.source;
      project.listing=listing;
      project.song=next;
      return next;
    }
    const next=file.update(project.song,readHex(file.draft));
    if(project.selected==='sequence.hex' && next.bytes.some((b,i)=>b!==project.song.bytes[i])) delete project.source;
    project.song=next;
    file.text=file.draft;
    return project.song;
  }
  return project;
}
