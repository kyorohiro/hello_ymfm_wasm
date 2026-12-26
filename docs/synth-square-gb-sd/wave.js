// SPDX-License-Identifier: BSD-3-Clause
// Experiment L: loading Wave RAM triggers CH3. A note does not.
export function loadWave(bytes){
  if(!(bytes instanceof Uint8Array)||bytes.length!==16)throw Error('Expected 16 Wave RAM bytes');
  return [[10,0],...Array.from(bytes,(value,i)=>[32+i,value]),[10,128],[12,0],[14,135]];
}

export function wavePitch(period,delta=0){
  const p=(period+delta)&2047;
  return [[13,p&255],[14,p>>8]];
}

export function sample(bytes,i){
  return (bytes[i>>1]>>(i%2?0:4))&15;
}

// Fill skipped columns when a pointer travels faster than its event stream.
export function stroke(bytes,from,to){
  for(const {x,y} of [from,to]){
    if(!Number.isInteger(x)||x<0||x>=32||!Number.isInteger(y)||y<0||y>15)
      throw RangeError('Expected sample 0–31 and level 0–15');
  }
  const dx=to.x-from.x;
  for(let i=0;i<=Math.abs(dx);i++){
    const x=from.x+i*Math.sign(dx);
    const y=dx?Math.round(from.y+(to.y-from.y)*i/Math.abs(dx)):to.y;
    const shift=x%2?0:4;
    bytes[x>>1]=(bytes[x>>1]&~(15<<shift))|(y<<shift);
  }
}
