// SPDX-License-Identifier: BSD-3-Clause
// Display-only history in write order. No sample rate or source PCM is inferred.
export class DacHistory {
  constructor(){
    this.rows=Array.from({length:6},()=>new Uint8Array(32));
    this.next=new Uint8Array(6);
    this.size=new Uint8Array(6);
  }
  clear(){this.next.fill(0);this.size.fill(0);}
  control(ch,value){
    if(!(value&64)&&ch<6)this.size[ch]=0;
  }
  push(ch,value){
    if(ch>=6||!Number.isInteger(value))return;
    this.rows[ch][this.next[ch]]=value&31;
    this.next[ch]=(this.next[ch]+1)&31;
    if(this.size[ch]<32)this.size[ch]++;
  }
  read(){
    if(!this.size.some(Boolean))return undefined;
    return Object.freeze(this.rows.map((row,ch)=>Object.freeze(Array.from({length:this.size[ch]},
      (_,i)=>row[(this.next[ch]-this.size[ch]+i)&31]))));
  }
}
