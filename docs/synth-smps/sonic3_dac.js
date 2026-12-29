// SPDX-License-Identifier: BSD-3-Clause
// Cycle zero is the first fetch of the request poll at $1072.
// Optional single IM1 interrupt in the sample loop. The scheduler supplies
// the handler cost and any replacement sample, including its own rate.
export function sonic3DACSample(bytes,rate,write,irq) {
  if(irq && (!Number.isSafeInteger(irq.at) || irq.at<353 ||
             !Number.isSafeInteger(irq.cost) || irq.cost<=0))
    throw Error('Expected an interrupt in the DAC loop with a positive cycle cost');
  let cycle=0,level;
  function emit(nibble) {
    const magnitude=nibble&7;
    const delta=nibble===8?128:magnitude?1<<(magnitude-1):0;
    level=(level+(nibble&8?-delta:delta))&255;
    write(cycle,0x2a,level);
  }
  function play(data,rate) {
    if(!(data instanceof Uint8Array) || !data.length || data.length>65535)
      throw Error('Expected 1–65535 DPCM bytes');
    if(!Number.isInteger(rate) || rate<0 || rate>255) throw Error('Invalid DAC rate');
    const delay=13*(rate||256);
    const lastLow=557+2*delay+(data.length-1)*(271+2*delay);
    if(irq && irq.at>lastLow+60) throw Error('Interrupt outside measured DAC loop');
    let pending;
    // EI permits entry after the first DJNZ. The handler returns with B=1,
    // so at most one more iteration remains if interrupted inside the loop.
    function wait(first,tail) {
      const end=first+delay-5;
      if(!irq || irq.at>=end) return end+tail;
      // The initial LD B can itself be interrupted before EI at cycle 360.
      const minimum=first===364 && irq.at<360?0:1;
      const iterations=Math.max(minimum,Math.ceil((irq.at+1-first)/13));
      pending=irq.next;
      const resume=Math.min(end,first+iterations*13+8);
      const result=resume+irq.cost+tail;
      irq=null;
      return result;
    }
    level=128;
    write(cycle+91,0x2b,128);
    let first=cycle+364;
    for(let i=0;i<data.length;i++) {
      cycle=wait(first,101);
      emit(data[i]>>4);
      cycle=wait(cycle+17,85);
      emit(data[i]&15);
      // EI after the low nibble. A request only takes effect if the
      // interrupt precedes the read at $10D9.
      if(irq && irq.at<cycle+10) {
        pending=irq.next;
        cycle+=irq.cost;
        irq=null;
      }
      if(pending) {
        cycle+=68;
        return play(pending.bytes,pending.rate);
      }
      first=cycle+78;
      if(irq && irq.at<cycle+74) {
        // The old request was already read. Finish one more byte unless
        // the sample ends. An IRQ after LD B,rate also shortens its delay.
        if(i+1<data.length) {
          pending=irq.next;
          first+=irq.cost-(irq.at>=cycle+67?delay-13:0);
        } else cycle+=irq.cost;
        irq=null;
      }
    }
    write(cycle+161,0x2b,0);
  }
  play(bytes,rate);
}
