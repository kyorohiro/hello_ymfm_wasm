// SPDX-License-Identifier: BSD-3-Clause
// Analysis only. These accumulator widths and search limits are hypotheses.
const training=48;
const cycle=65536;
export function triangle(phase){
  const p=phase&65535;
  return 16384-Math.abs(((p+16384)&65535)-32768);
}

export function pitchWindows(consume){
  const kc=[], gates=[];
  return (reg,value,sample)=>{
    if(reg===8){
      gates[value&7]=value&120?{gate:sample,values:[]}:null;
      return;
    }
    const ch=reg&7;
    if(reg>=40 && reg<48){
      kc[ch]=value&127;
      return;
    }
    const gate=gates[ch];
    if(!gate || reg<48 || reg>=56) return;
    const code=kc[ch];
    if(code===undefined || (code&3)===3){
      gate.values=[];
      return;
    }
    const delta=sample-gate.last;
    if(delta<500 || delta>900) gate.values=[];
    if(!gate.values.length) gate.start=sample;
    gate.last=sample;
    // Retain also the low two KF bits, which are present on the bus only.
    gate.values.push((code-(code>>2))*256+value);
    if(gate.values.length===64){
      gates[ch]=null;
      consume({...gate,channel:ch+1});
    }
  };
}

// Least squares over the training prefix only, with non-negative depth.
function fit(values,wave){
  let sum=0, best={error:Infinity};
  for(let i=0;i<training;i++) sum+=values[i];
  function search(lo,hi,step,from,to,increment){
    for(let rate=lo;rate<=hi;rate+=step){
      for(let phase=from;phase<to;phase+=increment){
        let x=0,xx=0,xy=0;
        for(let i=0,p=phase;i<training;i++,p+=rate){
          const v=wave[p&65535];
          x+=v;
          xx+=v*v;
          xy+=values[i]*v;
        }
        const depth=(xy-x*sum/training)/(xx-x*x/training);
        if(!(depth>0)) continue;
        const center=(sum-depth*x)/training;
        const error=-depth*xy-center*sum;
        if(error<best.error) best={error,center,depth,phase:phase&65535,rate};
      }
    }
  }
  search(2048,16384,64,0,cycle,1024);
  search(Math.max(2048,best.rate-64),Math.min(16384,best.rate+64),4,best.phase-2048,best.phase+2049,64);
  search(Math.max(2048,best.rate-4),Math.min(16384,best.rate+4),1,best.phase-128,best.phase+129,8);
  return best;
}

const tri=Int16Array.from({length:cycle},(_,i)=>triangle(i));
const sine=Float64Array.from({length:cycle},(_,i)=>Math.sin(i*2*Math.PI/cycle));

export function predict(values){
  const prefix=values.slice(0,training);
  if(prefix.length!==training || Math.max(...prefix)===Math.min(...prefix)) return null;
  const t=fit(prefix,tri), s=fit(prefix,sine);
  const center=Math.round(t.center), depth=Math.round(t.depth*16384);
  const mean=prefix.reduce((a,b)=>a+b)/training;
  const middle=(training-1)/2;
  const slope=prefix.reduce((a,v,i)=>a+v*(i-middle),0)/(training*(training*training-1)/12);
  const at=i=>depth*triangle(t.phase+i*t.rate);
  const gridRate=Math.round(t.rate/64)*64, gridPhase=Math.round(t.phase/64)*64;
  const result={rate:t.rate,phase:t.phase,depth,center};
  for(const [name,fn] of Object.entries({
    triangle:i=>center+Math.floor((at(i)+8192)/16384),
    grid:i=>center+Math.floor((depth*triangle(gridPhase+i*gridRate)+8192)/16384),
    floor:i=>center+Math.floor(at(i)/16384),
    truncate:i=>center+Math.trunc(at(i)/16384),
    sine:i=>Math.round(s.center+s.depth*sine[(s.phase+i*s.rate)&65535]),
    line:i=>Math.round(mean+slope*(i-middle))
  })) result[name]=Array.from({length:64},(_,i)=>fn(i));
  return result;
}
