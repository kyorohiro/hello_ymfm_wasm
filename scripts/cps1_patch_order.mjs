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
        writes,programmed:params.length>0,
        grouped:ordered(writes,grouped),
        complete:ordered(writes,grouped) && ops.length===24 && writes.includes(32),
        byRegister:ordered(ops,operators),bySlot:ordered(ops,bySlot),
        shapeOrdered:ordered(params,shape),
        tlLast:params.length>0 && ops.some(levels) && ops.findIndex(levels)>ops.lastIndexOf(params.at(-1))});
      return;
    }
    if(reg<0x20) return;
    const addr=reg-ch;
    c.r[addr]=value;
    c.writes?.push(addr);
  };
}
