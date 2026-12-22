// SPDX-License-Identifier: BSD-3-Clause
import {formatInstruction,fetchPc} from './disassembler.js';
import {address,programWindow} from './image.js';

const hex = byte => byte.toString(16).toUpperCase().padStart(2,'0');

// Keep the original whitespace and copyable dump. Only rebuild the affected
// lines as the PC moves, including instructions split across two hex rows.
export function createPcView($) {
  const listing = $('seqListing'), dump = $('seqHex').querySelector('pre');
  const picker = $('seqFollow'), info = $('seqPc');
  let current, image, index, active, previous = [];
  function clear() {
    listing.replaceChildren();
    dump.replaceChildren();
    picker.replaceChildren();
    $('seqLocation').hidden = true;
    current = image = index = active = null;
    previous = [];
  }
  function render(view, data) {
    const isHex = view === 'seqHex';
    const target = isHex ? dump : listing;
    if (current === target && image === data) return;
    current = target;
    image = data;
    active = null;
    previous = [];
    index = new Map();
    const fragment = document.createDocumentFragment();
    function append(pc,text) {
      const line = document.createElement('span');
      line.textContent = text;
      if (index.size) fragment.append('\n');
      fragment.append(line);
      index.set(pc,line);
    }
    const {base, bytes, tracks, rows} = data;
    if (isHex) {
      for (let offset=0;offset<bytes.length;offset+=16)
        append(base+offset,address(base+offset)+'  '+Array.from(bytes.subarray(offset,offset+16),hex).join(' '));
    } else {
      const labels = new Map();
      for (const {slot,entry} of tracks) labels.set(entry,[...(labels.get(entry)??[]),slot]);
      for (const row of [...rows.values()].sort((a,b)=>a.pc-b.pc))
        append(row.pc,formatInstruction(row)+(labels.has(row.pc)?'  ;; '+labels.get(row.pc).join(', '):''));
    }
    target.replaceChildren(fragment);
    picker.replaceChildren(...tracks.map(({slot})=>new Option(slot,slot)));
  }
  function follow(slot,pc,next,fetchCount) {
    if (!current || !image.rows.has(pc)) return;
    picker.value = slot;
    info.textContent = 'PC '+address(pc)+(next == null ? '' : '  ·  Next '+address(next));
    const version=image.mapping?.version;
    const size=fetchCount ?? image.rows.get(pc).bytes.length;
    const reads=programWindow(version,pc,size);
    if (reads.length) {
      const banks=reads.filter((r,i)=>r.bank!==reads[i-1]?.bank).map(r=>r.bank);
      info.textContent+=' · $F004 '+banks.join('→');
      info.title='Z80 program reads · '+reads.map(r=>'Bank '+r.bank+' '+address(r.window)).join(' → ');
      if(fetchCount)info.title+=fetchCount===1?' · Flag and target word skipped':' · Target word skipped';
    } else info.title='';
    const key=pc+':'+size;
    if (active === key) return;
    active = key;
    for (const line of previous) line.textContent = line.textContent;
    previous = [];
    function highlight(line, start, count) {
      const text = line.textContent, mark = document.createElement('mark');
      mark.textContent = text.slice(start,start+count);
      line.replaceChildren(text.slice(0,start),mark,text.slice(start+count));
      previous.push(line);
    }
    if (current === listing) {
      const line = index.get(pc);
      highlight(line,0,line.textContent.length);
    } else {
      for(let i=0;i<size;){
        const offset=fetchPc(version,pc,i)-image.base;
        const col=offset%16;
        let length=1;
        while(i+length<size && col+length<16 &&
            fetchPc(version,pc,i+length)===image.base+offset+length)length++;
        highlight(index.get(image.base+offset-col),7+col*3,3*length-1);
        i+=length;
      }
    }
    const first = previous[0].querySelector('mark'), last = previous.at(-1).querySelector('mark');
    const top = first.offsetTop, bottom = last.offsetTop+last.offsetHeight;
    if (top < current.scrollTop || first.offsetTop+first.offsetHeight > current.scrollTop+current.clientHeight || bottom > current.scrollTop+current.clientHeight)
      current.scrollTop = Math.max(0,top-current.clientHeight/3);
    if (first.offsetLeft < current.scrollLeft || first.offsetLeft >= current.scrollLeft+current.clientWidth)
      current.scrollLeft = Math.max(0,first.offsetLeft-current.clientWidth/3);
  }
  return {clear,render,follow};
}
