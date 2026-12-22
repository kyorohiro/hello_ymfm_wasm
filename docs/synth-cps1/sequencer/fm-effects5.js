// SPDX-License-Identifier: BSD-3-Clause

// Tag the global portion of an instrument load with its owning channel.
// Keep the unmodified register stream in the score and inspector.
export function musicWrites5(item,writes) {
  if(!item.slot.startsWith('FM'))return writes;
  const ch=Number(item.slot.slice(2))-1;
  if(item.mnemonic==='INSTR' && item.fmPatch)
    return writes.map((w,i)=>({...w,patch5:i,owner5:ch}));
  return writes.map(w=>w.register===1 ? {...w,owner5:ch} : w);
}

function silence(ch,write){
  write(56+ch,0);
  for(let i=0;i<4;i++)write(96+ch+8*i,127);
  for(let i=0;i<4;i++)write(224+ch+8*i,255);
  write(8,120+ch);
  write(8,ch);
}

export class FmEffects5 {
  patches=Array(8).fill(null);
  tracks=Array(8).fill(null);
  tempo=32;

  // Keep BGM program changes while suppressing writes to a borrowed voice.
  accept(register,value,owner,patch){
    const ch=owner??(register===8 ? value&7 : register>=32 ? register&7 : -1);
    if(patch!==undefined){
      if(!patch)this.patches[ch]=[];
      this.patches[ch].push({register,value});
    }
    return !this.tracks[ch];
  }

  load({tracks,priority},write){
    for(const {index,events} of tracks){
      if(priority<(this.tracks[index]?.priority??0))continue;
      silence(index,write);
      this.tracks[index]={priority,events,cursor:0,wait:0,gate:0};
    }
  }

  stop(ch,write){
    if(!this.tracks[ch])return;
    this.tracks[ch]=null;
    silence(ch,write);
    for(const w of this.patches[ch]??[])write(w.register,w.value);
  }

  advance(write){
    let changed=false;
    for(let ch=0;ch<8;ch++){
      const t=this.tracks[ch];
      if(!t)continue;
      if(t.wait){
        if(t.gate){
          t.gate=Math.max(0,t.gate-this.tempo);
          if(!t.gate)write(8,ch);
        }
        t.wait=(t.wait-this.tempo)&65535;
        if(t.wait && t.wait<=0xc000)continue;
      }
      const event=t.events[t.cursor++];
      t.pc=event.pc;
      changed=true;
      if(event.tempo!==undefined)this.tempo=event.tempo;
      for(const w of event.writes)write(w.register,w.value);
      if(event.end){this.stop(ch,write);continue;}
      t.wait=(t.wait+event.wait)&65535;
      t.gate=event.gate ? (t.wait*event.gate)>>8 : 0;
    }
    return changed;
  }
}
