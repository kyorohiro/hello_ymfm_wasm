// SPDX-License-Identifier: BSD-3-Clause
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
