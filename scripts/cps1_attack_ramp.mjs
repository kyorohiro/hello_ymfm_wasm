// SPDX-License-Identifier: BSD-3-Clause
// Independent of the KF-only run detector. Collect pitch changes from key-on,
// including KC-only events. Group adjacent KC then KF writes in bus order.
export function observeAttackRamps(consume,pairGap=44,startGap=900){
  const channels=Array.from({length:8},()=>({}));
  function pitch(c){
    if(c.kc===undefined || (c.kc&3)===3 || c.kf===undefined) return;
    return (c.kc-(c.kc>>2))*256+c.kf;
  }
  function finish(c,time){
    const g=c.gate;
    c.gate=null;
    if(!g || g.invalid || g.points.length<3) return;
    const points=g.points, end=points.at(-1);
    if(time-end.time<1412) return;
    const step=points[0].pitch-g.attack;
    if(Math.abs(step)<64 || Math.abs(step)>=256) return;
    for(let i=0;i<points.length;i++){
      const prev=points[i-1], point=points[i];
      const gap=point.time-(prev?.time??g.start);
      if(gap<=0 || gap>(i===0?startGap:900)) return;
      const delta=point.pitch-(prev?.pitch??g.attack);
      if(i===points.length-1){
        if(delta*step<=0 || Math.abs(delta)>=Math.abs(step)) return;
      }else if(delta!==step) return;
    }
    consume({channel:g.channel,start:g.start,end:end.time,step,full:points.length-1,
      attackKF:g.attack&255,endKF:end.pitch&255,patch:g.patch,inherited:g.inherited});
  }
  return (reg,value,time)=>{
    if(reg===null){
      for(const c of channels) finish(c,time);
      return;
    }
    const ch=(reg===8?value:reg)&7,c=channels[ch];
    if(reg===8){
      finish(c,time);
      const p=pitch(c);
      if(value&120){
        if(p!==undefined && c.released){
          c.gate={start:time,channel:ch+1,attack:p,points:[],patch:!!c.patch,
            inherited:!c.wrotePitch && c.prior===p};
        }
        c.released=false;
      }else{
        c.prior=p;
        c.released=true;
        c.patch=false;
        c.wrotePitch=false;
      }
      return;
    }
    if((reg>=0x40 && reg<0x60) || reg>=0x80) c.patch=true;
    if(reg<0x28 || reg>=0x38) return;
    const kc=reg<0x30;
    c.wrotePitch=true;
    if(kc) c.kc=value&127;
    else c.kf=value;
    const g=c.gate;
    if(!g || g.invalid) return;
    const p=pitch(c);
    if(p===undefined){g.invalid=true;return;}
    const last=g.points.at(-1);
    if(!kc && last?.kc && time-last.time<=pairGap) g.points.pop();
    g.points.push({pitch:p,time,kc});
  };
}
