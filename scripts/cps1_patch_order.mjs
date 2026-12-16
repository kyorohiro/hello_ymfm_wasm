// SPDX-License-Identifier: BSD-3-Clause
// Channel-relative addresses. Signatures describe observed register state,
// not driver instrument IDs. Do not export patch values.
const operators=Array.from({length:24},(_,i)=>0x40+i*8);
const levels=a=>a>=0x60 && a<0x80;
const shape=operators.filter(a=>!levels(a));
const grouped=[32,...shape,...operators.filter(levels)];
const bySlot=operators.slice().sort((a,b)=>(a&24)-(b&24));

function ordered(writes,order){
  const positions=writes.map(a=>order.indexOf(a)).filter(i=>i>=0);
  return positions.every((n,i)=>!i || n>positions[i-1]);
}

export function observePatchOrder(consume){
  const channels=Array.from({length:8},()=>({r:[]}));
  return (reg,value,time)=>{
    const ch=(reg===8?value:reg)&7, c=channels[ch];
    if(reg===8){
      const writes=c.writes;
      c.writes=undefined;
      if(!(value&120)){
        c.writes=[];
        c.events=[];
        return;
      }
      const {r}=c;
      if(!writes || r[32]===undefined || r[40]===undefined || (r[40]&3)===3 ||
         r[48]===undefined || shape.some(a=>r[a]===undefined)) return;
      const ops=writes.filter(a=>a>=64);
      const params=ops.filter(a=>!levels(a));
      const route=r[32]&63;
      const mask=value&120;
      const signature=[route,mask,...shape.map(a=>r[a])].join(',');
      const full=operators.every(a=>r[a]!==undefined)?
        [route,mask,...operators.map(a=>r[a])].join(','):null;
      const pitch=writes.filter(a=>a===40 || a===48);
      consume({channel:ch+1,time,signature,full,kf:r[48],pitch,
        writes,events:c.events,programmed:params.length>0,
        grouped:ordered(writes,grouped),
        complete:ordered(writes,grouped) && ops.length===24 && writes.includes(32),
        byRegister:ordered(ops,operators),bySlot:ordered(ops,bySlot),
        shapeOrdered:ordered(params,shape),
        tlLast:params.length>0 && ops.some(levels) && ops.findIndex(levels)>ops.lastIndexOf(params.at(-1))});
      return;
    }
    if(reg<0x20) return;
    const addr=reg-ch;
    if(c.writes) c.events.push({addr,time,known:c.r[addr]!==undefined,repeated:c.r[addr]===value});
    c.r[addr]=value;
    c.writes?.push(addr);
  };
}

// Measure elapsed VGM samples, not CPU cycles. Use only ordered windows.
// Count skipped slots within each phase, excluding the transition into TL.
const fields=['route','dtMul','ksAr','amD1r','dt2D2r','d1lRr','tl'];
function field(addr){
  return addr===32?'route':fields[1+Math.floor((grouped.indexOf(addr)-1)/4)];
}

export function patchTiming(){
  const groups=Object.fromEntries(fields.map(name=>[name,{present:0,unknown:0,repeated:0,missing:0}]));
  const gaps={};
  function measure(name,n){
    (gaps[name]??=[]).push(n);
  }
  function add(row){
    if(!row.programmed || !row.grouped) return;
    const events=row.events.filter(e=>grouped.includes(e.addr));
    const seen=new Set();
    let previous;
    for(const {addr,time,known,repeated} of events){
      const phase=addr===32?'route':levels(addr)?'level':'shape';
      const stats=groups[field(addr)];
      stats.present++;
      if(!known) stats.unknown++;
      else if(repeated) stats.repeated++;
      if(previous){
        const distance=grouped.indexOf(addr)-grouped.indexOf(previous.addr);
        const label=previous.phase===phase?phase+distance:previous.phase+'To'+phase;
        measure(label,time-previous.time);
      }
      previous={addr,time,phase};
      seen.add(addr);
    }
    for(const addr of grouped) if(!seen.has(addr)) groups[field(addr)].missing++;
    if(row.complete){
      measure('shapeSpan',events[20].time-events[1].time);
      measure('levelSpan',events[24].time-events[21].time);
      measure('completeSpan',previous.time-events[0].time);
      measure('lastToKey',row.time-previous.time);
    }
  }
  function report(){
    const timing={};
    for(const [key,values] of Object.entries(gaps)){
      values.sort((a,b)=>a-b);
      const [p10,p50,p90]=[.1,.5,.9].map(q=>values[Math.floor(q*(values.length-1))]);
      timing[key]={n:values.length,p10,p50,p90,zero:values.filter(v=>v===0).length};
    }
    // Fit only full batches. All non-adjacent pairs are from incomplete batches.
    const predictions={};
    for(const [phase,width] of [['shape',19],['level',3]]){
      const span=timing[phase+'Span']?.p50;
      if(span===undefined) continue;
      const unit=span/width;
      const result={unit,pairs:0,byPosition:0,byWrite:0};
      for(let distance=2;distance<=width;distance++){
        for(const actual of gaps[phase+distance]??[]){
          result.pairs++;
          if(Math.abs(actual-Math.round(unit*distance))<=1) result.byPosition++;
          if(Math.abs(actual-Math.round(unit))<=1) result.byWrite++;
        }
      }
      predictions[phase]=result;
    }
    return {groups,timing,predictions};
  }
  return {add,report};
}
