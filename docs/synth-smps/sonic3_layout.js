// SPDX-License-Identifier: BSD-3-Clause
import {hex} from './driver.js';
import {parseSonic3} from './sonic3.js';
import {encode,number,reachable} from './instructions.js';

// Addresses are stable labels for one edit. A '+' line prefixes the next
// addressed row, including when reached by another track or a branch.
export function resizeTrack(song,label,input,folder,id) {
  const limit=song.global?song.base+song.bytes.length:song.voice;
  const rows=new Map();
  for(const track of song.tracks) {
    for(const [pc,row] of reachable(song,track,limit)) rows.set(pc,row);
  }
  const selected=reachable(song,song.tracks.find(t=>t.label===label),limit);
  const edits=new Map(),removed=new Set();
  let pending=[],last=-1;
  for(const [i,line] of input.split('\n').entries()) {
    const code=line.split(';',1)[0].trim();
    if(!code) continue;
    try {
      const remove=/^-\s/.test(code);
      const [key,cmd,...args]=(remove?code.slice(1).trim():code).toUpperCase().split(/\s*,\s*|\s+/);
      if(!remove) pending.push(encode(cmd,args,label,song));
      if(key==='+' && !remove) continue;
      const pc=number(key,65535);
      if(!selected.has(pc) || pc<=last) throw Error('Keep existing addresses in order.');
      if(remove && !pending.length && [0xe3,0xf2,0xf6,0xf9].includes(selected.get(pc).op))
        throw Error('Keep the track terminator or replace it.');
      if(remove && !pending.length) removed.add(pc);
      else edits.set(pc,pending);
      pending=[];
      last=pc;
    } catch(e) { throw Error('Line '+(i+1)+' · '+e.message); }
  }
  if(pending.length) throw Error('Insert + lines before an addressed instruction.');
  if(edits.size+removed.size!==selected.size) throw Error('Prefix a row with - to delete it.');
  const bytes=song.bytes.slice(),base=song.base;
  const addr=pc=>'$'+hex(pc,4);
  const mapped=new Map(),output=new Map();
  const ordered=[...rows.values()].sort((a,b)=>a.pc-b.pc);
  // Only consume unreachable END bytes. Opaque gaps and local FM data
  // are fixed barriers. Never borrow space from a neighbouring file.
  for(let i=0;i<ordered.length;) {
    const start=ordered[i].pc;
    let pc=start,end=start;
    do {
      const row=ordered[i++];
      if(row.pc<end) throw Error('Overlapping instructions at '+addr(row.pc));
      const group=selected.has(row.pc)?edits.get(row.pc):[row.raw];
      if(group) {
        mapped.set(row.pc,pc);
        for(const data of group) {
          output.set(pc,data);
          pc+=data.length;
        }
      }
      end=row.next;
      const stop=ordered[i]?.pc??limit;
      while(end<stop && bytes[end-base]===0xf2) end++;
    } while(i<ordered.length && ordered[i].pc<=end);
    if(pc>end) throw Error('Need '+(pc-end)+' more byte(s) before '+addr(end)+'. Remove instructions first.');
    bytes.fill(0xf2,start-base,end-base);
  }
  function pointer(pos,old) {
    if(!mapped.has(old)) throw Error('Missing track or branch target '+addr(old));
    const pc=mapped.get(old);
    bytes[pos]=pc&255;
    bytes[pos+1]=pc>>8;
  }
  let pos=6;
  for(const t of song.tracks) {
    pointer(pos,t.pc);
    pos+=t.envelope===null?4:6;
  }
  for(const [pc,data] of output) {
    bytes.set(data,pc-base);
    if([0xeb,0xf6,0xf7,0xf8,0xfc].includes(data[0]))
      pointer(pc-base+data.length-2,data.at(-2)+256*data.at(-1));
  }
  for(const [otherId,other] of folder.songs) {
    if(id!==otherId && song.bankId===other.bankId &&
       other.base<base+bytes.length && base<other.base+other.bytes.length)
      throw Error('Cannot relocate overlapping song banks.');
  }
  const next=parseSonic3(bytes,song.path);
  if(next.base!==base) throw Error('Keep the first track start address.');
  const seen=new Set();
  for(const t of next.tracks) {
    for(const [pc,row] of reachable(next,t,limit)) {
      if(output.get(pc)?.length!==row.raw.length)
        throw Error('Changed instruction boundary at '+addr(pc));
      seen.add(pc);
    }
  }
  if(seen.size!==output.size) throw Error('Edit leaves unreachable instructions.');
  return bytes;
}
