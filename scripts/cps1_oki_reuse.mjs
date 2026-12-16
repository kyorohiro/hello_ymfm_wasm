// SPDX-License-Identifier: BSD-3-Clause
// A phrase is observable at the OKI port. Logical score track IDs are not.
const cutoffs=[16,64,320,706];
function policy(){
  return {disagree:0,reuse:0,priority:0,neither:0};
}
export function reuseTotals(){
  return {
    repeatPhrase:0,previousBusy:0,closeStop:0,forced:0,
    eligible:0,reused:0,changed:0,examples:[],
    windows:Object.fromEntries(cutoffs.map(limit=>[limit,{
      eligible:0,reused:0,ascending:policy(),descending:policy()
    }]))
  };
}

// Store only accepted starts, never retries ignored by the renderer.
export function observeReuse(totals,songHash){
  const last=new Map(), stops=Array(4).fill(-Infinity);
  return (cmd,before)=>{
    if(cmd.kind==='stop-request'){
      for(const voice of cmd.voices) stops[voice-1]=cmd.sample;
      return;
    }
    const prev=last.get(cmd.phrase);
    if(cmd.voices.length!==1){
      last.delete(cmd.phrase);
      return;
    }
    const voice=cmd.voices[0];
    last.set(cmd.phrase,{voice,sample:cmd.sample});
    if(!prev) return;
    totals.repeatPhrase++;
    if(cmd.afterStop){totals.closeStop++;return;}
    const free=[1,2,3,4].filter(n=>!(before&(1<<(n-1))));
    if(!free.includes(prev.voice)){totals.previousBusy++;return;}
    if(free.length===1){totals.forced++;return;}
    totals.eligible++;
    const reuse=voice===prev.voice;
    if(reuse) totals.reused++;
    else totals.changed++;
    // Exclude nearby stops of ANY slot, including intervening commands.
    const gap=cmd.selectSample-Math.max(...stops);
    for(const limit of cutoffs){
      if(gap<=limit) continue;
      const window=totals.windows[limit];
      window.eligible++;
      if(reuse) window.reused++;
      for(const [name,first] of [['ascending',free[0]],['descending',free.at(-1)]]){
        if(first===prev.voice) continue;
        const counts=window[name];
        counts.disagree++;
        if(reuse) counts.reuse++;
        else if(voice===first) counts.priority++;
        else counts.neither++;
      }
    }
    if(!reuse && !before && gap>706 && totals.examples.length<3)
      totals.examples.push({songHash,phrase:cmd.phrase,previous:prev,voice,sample:cmd.sample});
  };
}
