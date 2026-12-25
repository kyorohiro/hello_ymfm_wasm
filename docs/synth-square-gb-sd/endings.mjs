// SPDX-License-Identifier: BSD-3-Clause
// Experiment E: synthetic D3 pulses, a resting wave track and fixed E7 on CH2.
// The three lengths are in physical channel order, not song pointer order.
import {markerCalls} from './timing.js';

export function endingTrace({legend,tempo,codes,cycling,restFirst}){
  const [one,two,three]=codes.map(code=>markerCalls(tempo,[code])[1]);
  const lastOne=restFirst?markerCalls(tempo,[codes[0],9])[2]:one;
  const last=Math.max(lastOne,two,three);
  const trace=Array.from({length:last+4},()=>[]);
  const park=[[8,255],[9,7]];
  const reset=[[0,0],[3,255],[8,255],[11,255],[13,255],[4,7],[9,7],[14,7],[17,0],[19,128]];
  if(legend)trace[1].push(...reset);
  const volume=cycling?242:240;
  for(const r of [6,1]){
    trace[1].push([r,r===6?64:128],[r+1,volume],[r+2,6],[r+3,135]);
  }
  trace[1].push([12,0]);
  // Both pulse ENDs target NR23/24, including two writes on a shared boundary.
  trace[two].push(...park);
  if(restFirst)trace[one].push([3,255],[4,7]);
  trace[lastOne].push(...park);
  trace[three].push([13,255],[14,7]);
  for(const [first,end,r] of [[1,one,1],[3,two,6]]){
    for(let i=first;i<end;i+=3){
      const odd=(i-first)%6!==0;
      trace[i].push([r+2,cycling?(odd?9:7):6],[r+3,7],
        [r+1,cycling&&odd?146:volume],[r+3,135]);
      if(!cycling)break;
    }
  }
  if(legend)trace[last+1].push(...reset,[6,0],[7,16],[9,135],[10,0],
    ...Array.from({length:16},(_,i)=>[32+i,255]),[10,128],[12,0],
    [14,135],[0,0],[1,0],[2,16],[3,255],[4,135],[21,238]);
  return trace;
}

// Isolate pulse outputs without changing driver routing or register order.
export function isolatedTrace(config,channel){
  const trace=endingTrace(config);
  trace[0]=[[22,128],[20,119],[21,255]];
  return trace.map(row=>row.filter(([r])=>(r>=20&&r<=22)||(channel===1?r<=4:r>=6&&r<=9)));
}
