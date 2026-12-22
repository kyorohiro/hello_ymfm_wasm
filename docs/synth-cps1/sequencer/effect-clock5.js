// SPDX-License-Identifier: BSD-3-Clause
// One timed instruction per slot per pass. Carry fractional overshoot.
export function nextEffect5(clock,track){
  if(track.wait)track.wait=(track.wait-clock.tempo)&65535;
  if(track.wait && track.wait<=0xc000)return null;
  const event=track.events[track.cursor++];
  if(event.tempo!==undefined)clock.tempo=event.tempo;
  if(!event.end)track.wait=(track.wait+event.wait)&65535;
  return event;
}

// Each chip runs in its own worklet. Replay just the opposite chip's
// countdowns to observe TEMPO in FM1..8, OKI1..4 order without IPC.
export class TempoPeers5 {
  constructor(){this.slots=[];}
  load(tracks,priority){
    for(const {index,events} of tracks??[]){
      if(priority<(this.slots[index]?.priority??0))continue;
      this.slots[index]={events,priority,cursor:0,wait:0};
    }
  }
  // Direct samples have no timed instructions. Only the OKI processor
  // sees the busy bit, so it retires the matching reservation explicitly.
  direct(record,id){
    const index=[16,32,64,128].indexOf(record[2]&240);
    const priority=record[3];
    if(index>=0 && priority>=(this.slots[index]?.priority??0))
      this.slots[index]={priority,directId:id};
  }
  retire(id){
    const index=this.slots.findIndex(t=>t?.directId===id);
    if(index>=0)this.slots[index]=null;
  }
  advance(clock){
    for(let i=0;i<this.slots.length;i++){
      const t=this.slots[i];
      if(t?.events && nextEffect5(clock,t)?.end)this.slots[i]=null;
    }
  }
}
