// SPDX-License-Identifier: BSD-3-Clause
// Each browser demo feeds unsigned bytes at a software-selected write rate.
export const PCM_RATE=8000;
export function makePercussion(){
  const kit={};
  for(const name of ['kick','rim']){
    const duration=name==='kick'?.28:.15;
    const bytes=new Uint8Array(Math.round(duration*PCM_RATE));
    for(let i=0;i<bytes.length;i++){
      const t=i/PCM_RATE;
      const wave=name==='kick'
        ? Math.sin(2*Math.PI*(54*t+2*(1-Math.exp(-40*t))))
        : .6*Math.sin(2*Math.PI*788*t)+.4*Math.sin(2*Math.PI*1327*t);
      bytes[i]=128+Math.round(100*wave*Math.exp(-7*t/duration));
    }
    kit[name]=bytes;
  }
  return kit;
}

export class DacStream{
  constructor(outputRate){this.outputRate=outputRate;}
  start(samples,rate,id){
    this.samples=samples;
    this.step=rate/this.outputRate;
    this.position=0;
    this.id=id;
  }
  mix(output){
    if(!this.samples)return;
    for(let i=0;i<output.length;i++){
      const index=Math.floor(this.position);
      if(index>=this.samples.length){
        this.samples=null;
        return this.id;
      }
      output[i]+=(this.samples[index]-128)/640;
      this.position+=this.step;
    }
  }
}
