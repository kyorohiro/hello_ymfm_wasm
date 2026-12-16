// SPDX-License-Identifier: BSD-3-Clause
// Compare observable slot choices, without assuming a particular driver revision.
const slots=[1,2,3,4];
function permutations(values){
  if(!values.length) return [[]];
  return values.flatMap(v=>permutations(values.filter(x=>x!==v)).map(rest=>[v,...rest]));
}

const orders=permutations(slots);
export function allocationTotals(){
  return {
    accepted:0, excludedMulti:0, interrupted:0, interruptedWithFreeSlot:0,
    byPhrase:{}, byBusyMask:{}, withoutCloseStop:{}, forced:0, choices:0,
    songPhrases:0, repeatedSongPhrases:0, multipleSlots:0,
    repeatedMask:0, sameMaskDifferentSlot:0, idleDifferentSlot:0,
    priorityMatches:Object.fromEntries(orders.map(order=>[order.join(''),0])),
    examples:[]
  };
}

function tally(table,key,voice){
  const counts=table[key]??=[0,0,0,0];
  counts[voice-1]++;
}

// A new observer per song avoids treating phrase IDs across ROMs as one instrument.
export function observeAllocation(totals,songHash){
  const phrases=new Map();
  return (cmd,before,stopMask)=>{
    if(cmd.voices.length!==1){totals.excludedMulti++;return;}
    const voice=cmd.voices[0], bit=1<<(voice-1);
    totals.accepted++;
    tally(totals.byPhrase,cmd.phrase,voice);
    tally(totals.byBusyMask,before,voice);
    let entry=phrases.get(cmd.phrase);
    if(!entry){
      entry={count:0,voices:0,byMask:new Map()};
      phrases.set(cmd.phrase,entry);
      totals.songPhrases++;
    }
    if(++entry.count===2) totals.repeatedSongPhrases++;
    if(entry.voices && !(entry.voices&bit) && !(entry.voices&(entry.voices-1)))
      totals.multipleSlots++;
    entry.voices|=bit;

    // A close stop can manufacture a free slot. Keep these out of the priority test.
    if(cmd.afterStop){
      if(stopMask&bit){
        totals.interrupted++;
        if(stopMask!==15) totals.interruptedWithFreeSlot++;
      }
      return;
    }
    tally(totals.withoutCloseStop,before,voice);
    if((before|bit)===15) totals.forced++;
    else {
      totals.choices++;
      for(const order of orders){
        const first=order.find(n=>!(before & (1<<(n-1))));
        if(first===voice) totals.priorityMatches[order.join('')]++;
      }
    }
    const prev=entry.byMask.get(before);
    if(prev && !entry.repeatedMask){
      entry.repeatedMask=true;
      totals.repeatedMask++;
    }
    if(!prev) entry.byMask.set(before,{voice,sample:cmd.sample});
    else if(prev.voice!==voice){
      if(!entry.conflict) totals.sameMaskDifferentSlot++;
      entry.conflict=true;
      if(before===0 && !entry.idleConflict){
        entry.idleConflict=true;
        totals.idleDifferentSlot++;
        if(totals.examples.length<3) totals.examples.push({songHash,phrase:cmd.phrase,
          first:prev,other:{voice,sample:cmd.sample}});
      }
    }
  };
}
