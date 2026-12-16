// SPDX-License-Identifier: BSD-3-Clause
// One candidate per key command. Only the five-point prefix selects a ramp.
export function observeGlides(consume){
  const kc=[], gates=[];
  return (reg,value,time)=>{
    if(reg===8){
      gates[value&7]=value&120?{start:time,points:[],pending:0}:null;
      return;
    }
    const ch=reg&7, gate=gates[ch];
    if(reg>=0x28 && reg<0x30){
      kc[ch]=value&127;
      if(gate) gate.pending++;
      return;
    }
    if(!gate || reg<0x30 || reg>=0x38) return;
    const key=kc[ch], points=gate.points;
    const prev=points.at(-1);
    const gap=time-prev?.time;
    if(key===undefined || (key&3)===3 || gate.pending>1 || (prev && gap<=0)){
      gate.points=[];
      gate.pending=0;
      return;
    }
    const pitch=(key-(key>>2))*256+value;
    if(points.length<5 && prev){
      const diff=pitch-prev.pitch;
      if(!diff) points.length=0;
      else if(points.length>=2 && diff*(prev.pitch-points.at(-2).pitch)<0) points.splice(0,points.length-1);
    }
    points.push({time,pitch,key,paired:gate.pending===1});
    gate.pending=0;
    if(points.length===9){
      gates[ch]=null;
      consume({start:gate.start,channel:ch+1,points});
    }
  };
}

export function predictGlide(prefix){
  const first=prefix[0].pitch, last=prefix[4].pitch;
  const span=last-first, elapsed=prefix[4].time-prefix[0].time;
  const next=Array.from({length:4},(_,i)=>i+1);
  return {
    integer:next.map(i=>last+i*Math.round(span/4)),
    fractional:next.map(i=>last+Math.round(i*span/4)),
    chip:next.map(i=>((last>>2)+i*Math.round(((last>>2)-(first>>2))/4))*4),
    hold:next.map(()=>last),
    time:next.map(i=>prefix[4].time+Math.round(i*elapsed/4))
  };
}
