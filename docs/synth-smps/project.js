// SPDX-License-Identifier: BSD-3-Clause
import {assembleSource,disassembleSource,headerSize,removeTrackSource} from './source.js';
import {instructionView,reachable} from './instructions.js';
import {sonic1Cycles} from './sonic1_banks.js';
import {hex,reparse} from './driver.js';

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

export function checkEnvelope(data) {
  if(data.includes(0x80) || data.length>65535) throw Error('Use up to 65535 bytes without the $80 terminator.');
  return data;
}

export function dacAssignment(samples,data,sonic1=false) {
  const [id,delay]=data;
  if(data.length!==2 || !samples.has(id) || !delay) throw Error('Enter a loaded sample ID and a nonzero delay.');
  return {id,delay,pcm:samples.get(id),...(sonic1?{cycles:sonic1Cycles(delay)}:{})};
}

export function sequenceText(bytes,base) {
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
  const project={song:original,files,selected:'sequence.hex',apply,selectTrack,addTrack,removeTrack,duplicateVoice,removeVoice,listing:null};
  const {voice,base,bytes,tracks}=original;
  const sonic1=original.profile==='sonic1';
  const hint=sonic1?'FM voice · operator order 1, 2, 3, 4':'FM voice · operator order 1, 3, 2, 4';
  const tail=sonic1 && voice && (bytes.length-voice)%25===1 ? 1 : 0;
  let split=voice && voice<=base+bytes.length && tracks.every(t=>t.pc<voice) &&
    (base+bytes.length-tail-voice)%25===0 ? voice-base : bytes.length;
  function region(path,offset,end,hint,render,input=bytes.subarray(offset,end)) {
    const text=render(input,base+offset);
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
      const parsed=reparse(original,next);
      if(parsed.tracks.some(t=>t.pc>=base+split)) throw Error('Track starts inside the FM bank.');
      return {...song,...parsed,origin:original.origin};
    }});
  }
  region('sequence.hex',0,split,'Header and track data · fixed length · first four bytes locked · row addresses in comments',sequenceText);
  for(let i=split;i<bytes.length-tail;i+=25)
    region('fm/'+hex((i-split)/25)+'.hex',i,i+25,hint,voiceText);
  original.psg?.envelopes.forEach((env,id)=>{
    if(!env) return;
    const text=format(env);
    files.set('psg/'+hex(id)+'.hex',{text,draft:text,hint:'Attenuation deltas · final $80 hold is implicit',update(song,data) {
      checkEnvelope(data);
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
        const dac=new Map(song.dac);
        dac.set(key,dacAssignment(samples,data,sonic1));
        return {...song,dac};
      }});
    }
  }
  project.sourceText=()=>project.source ?? disassembleSource(project.song,split);
  function selectTrack(label) {
    // Header and Hex are two presentations of the same draft.
    const raw=!label || label==='Header';
    if(!raw || project.listing) requireCleanSequence();
    project.header=label==='Header';
    if(raw) {
      project.listing=null;
      return;
    }
    if(label==='Source') {
      const linesByPC=project.source===undefined ? new Map()
        : assembleSource(project.song,split,project.source).linesByPC;
      const text=project.source ?? disassembleSource(project.song,split,linesByPC);
      project.listing={label,text,linesByPC,draft:text,hint:'All tracks · add or remove instructions · use labels for JUMP, CALL and LOOP · keep track labels'};
      return;
    }
    project.listing=instructionView(project.song,label,split);
  }
  function requireCleanSequence() {
    const current=project.listing ?? files.get('sequence.hex');
    if(current.text!==current.draft) throw Error('Apply or discard the sequence draft first.');
  }
  function addTrack(kind) {
    requireCleanSequence();
    const song=project.song;
    const label=kind+(kind==='FM'?song.bytes[2]:song.bytes[3]+1);
    const source=project.source ?? disassembleSource(song,split);
    const init=kind==='FM' && files.has('fm/00.hex')?'    VOICE $00\n':'';
    const text=source+'\n\n'+label+':\n'+init+'    END';
    rebuild(assembleSource(song,split,text,kind),text);
    return label;
  }
  function removeTrack(label) {
    requireCleanSequence();
    const text=project.sourceText();
    const next=removeTrackSource(project.song,split,text,label);
    rebuild(next,next.source);
  }
  function rebuild(next,text) {
    split=next.length;
    project.song=next.song;
    project.source=text;
    const seq=files.get('sequence.hex');
    seq.text=seq.draft=sequenceText(next.song.bytes.subarray(0,split),base);
    project.selected='sequence.hex';
    selectTrack('Source');
  }
  function changeBank(remove) {
    requireCleanSequence();
    const {bytes,voice,tracks}=project.song;
    const count=(bytes.length-tail-split)/25;
    const last='fm/'+hex(count-1)+'.hex';
    const file=files.get(project.selected);
    if(!count || voice!==base+split || !project.selected.startsWith('fm/'))
      throw Error('Select a local FM voice.');
    if(file.draft!==file.text) throw Error('Apply or discard this voice draft first.');
    if(remove) {
      if(count===1 || project.selected!==last) throw Error('Only the last extra voice can be removed.');
      for(const track of tracks.filter(t=>t.label.startsWith('FM'))) {
        for(const row of reachable(project.song,track,voice).values())
          if(row.op===0xef && row.raw[1]===count-1) throw Error(track.label+' uses VOICE $'+hex(count-1)+'.');
      }
    } else if(count>=256 || base+bytes.length+25>65536) throw Error('No space for another FM voice.');
    const next=new Uint8Array(bytes.length+(remove?-25:25));
    next.set(bytes.subarray(0,next.length));
    if(!remove) next.set(readHex(file.text),bytes.length-tail);
    if(tail) next[next.length-1]=bytes.at(-1);
    const parsed=reparse(original,next);
    project.song={...project.song,...parsed,origin:original.origin};
    project.selected='fm/'+hex(remove?count-2:count)+'.hex';
    if(remove) files.delete(last);
    else region(project.selected,bytes.length-tail,next.length-tail,hint,voiceText,next.subarray(bytes.length-tail,next.length-tail));
  }
  function duplicateVoice() { changeBank(false); }
  function removeVoice() { changeBank(true); }
  function apply() {
    const file=files.get(project.selected);
    const view=project.listing;
    if(view && project.selected==='sequence.hex') {
      if(view.label==='Source') {
        const next=assembleSource(project.song,split,view.draft);
        if(split!==next.length || next.song.bytes.some((b,i)=>b!==project.song.bytes[i]))
          file.text=file.draft=sequenceText(next.song.bytes.subarray(0,next.length),base);
        split=next.length;
        view.linesByPC=next.linesByPC;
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
    if(project.selected==='sequence.hex' && project.source!==undefined) {
      // Source owns track entry labels and instructions, not the initial settings.
      const start=headerSize(next);
      if(next.tracks.some((t,i)=>t.pc!==project.song.tracks[i].pc) ||
         next.bytes.subarray(start,split).some((b,i)=>b!==project.song.bytes[start+i]))
        delete project.source;
    }
    project.song=next;
    if(/^(psg|dac)\//.test(project.selected)) project.collection?.sync(next);
    file.text=file.draft;
    return project.song;
  }
  return project;
}
