// SPDX-License-Identifier: BSD-3-Clause
import {createPcmMonitorCursor} from './pcm_monitor_cursor.js';
import {mountPcmVoicePanel} from './k053260_monitor.js';
import {readOplOperators} from './opl_notes.js';
import {createOpl3Monitor,applyOpl3Write,describeOpl3Notes} from './ymf262_notes.js';

const routes = ['OP1 → OP2 → OP3 → OP4','OP1 + (OP2 → OP3 → OP4)',
  '(OP1 → OP2) + (OP3 → OP4)','OP1 + (OP2 → OP3) + OP4'];
const drumNames = ['Bass drum','Hi-hat / snare','Tom / cymbal'];
const drumMasks = [16,9,6];
const columns = {multiplier:'MUL',totalLevel:'TL',ksl:'KSL',attack:'AR',decay:'DR',
  sustainLevel:'SL',release:'RR',waveform:'Wave',am:'AM',vibrato:'VIB',sustain:'EGT',ksr:'KSR'};

export function createOpl3FmCursor(buffer,kind) {
  const regs = createOpl3Monitor();
  let clock, notes;
  const cursor = createPcmMonitorCursor(buffer,header => {
    regs.fill(0);
    clock = header[kind+'Clock'] & 0x3fffffff;
    notes = null;
  }, event => {
    if (event.type !== kind+'-write' || event.port > 1 || event.chipIndex) return;
    applyOpl3Write(regs,event.register,event.value,event.port);
    notes = null;
  });
  function lead(ch) {return notes[ch].slave ? ch-3 : ch;}
  return {
    seek(position, looping) {
      if (!cursor.seek(position,looping)) return false;
      notes ??= describeOpl3Notes(regs,clock,kind);
      return true;
    },
    keyed(ch) {
      const note = notes[lead(ch)];
      return note.percussion ? Boolean(regs[0xbd] & drumMasks[ch-6]) : note.keyOn;
    },
    voice(ch) {
      const first = lead(ch), note = notes[first];
      const control = 0xc0+(first >= 9 ? 256 : 0)+first%9;
      const algorithm = regs[control]&1, mask = regs[0x105]&1 ? 7 : 3;
      const operators = readOplOperators(regs,first,mask);
      if (note.paired) operators.push(...readOplOperators(regs,first+3,mask));
      const route = note.paired ? routes[algorithm | ((regs[control+3]&1)<<1)] :
        note.percussion ? drumNames[first-6] : algorithm ? 'OP1 + OP2' : 'OP1 → OP2';
      return {first,note,route,feedback:(regs[control]>>1)&7,operators};
    },
  };
}

export function mountOpl3FmMonitor(root,buffer,kind) {
  const cursor = createOpl3FmCursor(buffer,kind);
  const table = document.createElement('table');
  table.setAttribute('aria-label','FM operator parameters');
  const header = table.createTHead().insertRow();
  for (const title of ['OP',...Object.values(columns)]) {
    const th=document.createElement('th'); th.textContent=title;header.append(th);
  }
  const body=table.createTBody();
  const rows=Array.from({length:4},(_,i)=>{
    const row=body.insertRow();
    row.insertCell().textContent='OP'+(i+1);
    return Object.keys(columns).map(()=>row.insertCell());
  });
  const panel=mountPcmVoicePanel(root,'OPL3 FM',18,cursor,['Voice','Routing','Block / F-number','Key gate','Feedback'],
    cursor.keyed,(ch,canvas)=>{
      canvas.hidden=true;
      const {first,note,route,feedback,operators}=cursor.voice(ch);
      rows.forEach((cells,i)=>Object.keys(columns).forEach((field,j)=>{
        const text=operators[i] ? String(Number(operators[i][field])) : '—';
        if(cells[j].textContent!==text)cells[j].textContent=text;
      }));
      const voice=note.paired ? 'CH'+(first+1)+' + CH'+(first+4)+' · 4OP' : 'CH'+(first+1)+(note.percussion?' · Rhythm':' · 2OP');
      return [voice,route,note.block+' / '+note.fnum,cursor.keyed(ch)?'On':'Off',feedback];
    });
  const container=document.createElement('div');container.className='operator-table';container.append(table);root.append(container);
  return panel;
}
