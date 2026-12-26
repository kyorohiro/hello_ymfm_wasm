// SPDX-License-Identifier: BSD-3-Clause
// Local measurements only. Never serialize the captured register streams.
export function collect(next,seconds=30){
  const events=[];
  let t=0,calls=0;
  while(t<44100*seconds){
    if(++calls>500000)throw Error('Survey call limit');
    for(const e of next()){
      if(e.type==='end')return events;
      if(e.type==='wait'){t+=e.samples;if(t>=44100*seconds)break;}
      else events.push({t,r:e.register,v:e.value});
      if(events.length>200000)throw Error('Survey write limit');
    }
  }
  return events;
}

function changes(events,r){
  const a=[];
  for(const e of events)if(e.r===r&&e.v!==a.at(-1)?.v)a.push(e);
  return a;
}

// The GBS initialization may include one extra value at sample zero.
export function prefix(vgm,gbs,r){
  const v=changes(vgm,r),g=changes(gbs,r);
  let length=0,offset=0;
  for(let j=0;j<=(g[0]?.t===0?1:0);j++){
    let n=0;
    while(n<v.length&&v[n].v===g[n+j]?.v)n++;
    if(n>length){length=n;offset=j;}
  }
  return {length,offset,count:v.length,delta:v.slice(0,length).map((e,i)=>e.t-g[i+offset].t)};
}

export function identify(vgm,candidates){
  const scores=candidates.map((gbs,index)=>({index,...prefix(vgm,gbs,8)})).sort((a,b)=>b.length-a.length);
  const [best,second]=scores;
  if(!best||best.length<12||best.length!==best.count||best.length===second?.length)
    throw Error('No unique complete CH2 prefix of at least 12 changes');
  return best;
}

export function stats(events){
  const channels=Array.from({length:4},()=>({triggers:0,duty:0,level:0,repeatLevel:0,pitch:0}));
  let waveBytes=0,bursts=0,afterFirstWave=0;
  const regs=new Uint8Array(48);
  for(const [i,{r,v}] of events.entries()){
    if(r>=32){
      waveBytes++;
      if(channels[2].triggers)afterFirstWave++;
      if(r===32&&Array.from({length:16},(_,j)=>events[i+j]?.r===32+j).every(Boolean))bursts++;
    }
    if(r===22&&!(v&128))regs.fill(0,0,23);
    if(r>=20)continue;
    const ch=Math.floor(r/5),c=channels[ch],slot=r%5;
    const diff=regs[r]^v;
    if(slot===4&&v&128)c.triggers++;
    if(ch<2&&slot===1&&diff&192)c.duty++;
    if(slot===2){c.level++;if(!diff)c.repeatLevel++;}
    if(ch<3&&((slot===3&&diff)||(slot===4&&diff&7)))c.pitch++;
    regs[r]=v;
  }
  return {writes:events.length,waveBytes,bursts,afterFirstWave,channels};
}

// CH2 only. Collapse split period writes at each GBS PLAY. Require two
// complete cycles plus a return, no intervening retrigger or parked period.
export function modulation(events,onCycle){
  const cycles=[];
  let period=0,start=null,points=[];
  function finish(){
    for(let i=1;i+4<points.length;i++){
      for(let n=2;i+2*n<points.length;n++){
        const span=points[i+n].tick-points[i].tick;
        let ok=true;
        for(let j=i;j<=i+n;j++){
          if(points[j+n].period!==points[j].period||points[j+n].tick-points[j].tick!==span){ok=false;break;}
        }
        if(ok){
          const values=points.slice(i,i+n).map(p=>p.period);
          onCycle?.(points.slice(i,i+2*n+1));
          cycles.push({delay:points[1].tick-start,span,depth:Math.max(...values)-Math.min(...values)});
          return;
        }
      }
    }
  }
  for(let i=0;i<events.length;){
    const t=events[i].t,tick=Math.round(t*4194304/(70224*44100));
    let trigger=false,off=false;
    while(i<events.length&&events[i].t===t){
      const {r,v}=events[i++];
      if(r===8)period=(period&0x700)|v;
      if(r===9){period=(period&255)|((v&7)<<8);trigger||=!!(v&128);}
      if((r===7&&!(v&248))||(r===22&&!(v&128)))off=true;
    }
    if(trigger||off||period===2047){
      finish();points=[];
      start=trigger&&period!==2047?tick:null;
    }
    if(start!==null&&points.at(-1)?.period!==period)points.push({tick,period});
  }
  finish();
  return cycles;
}
