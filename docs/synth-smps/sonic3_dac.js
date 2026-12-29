// SPDX-License-Identifier: BSD-3-Clause
// Cycle zero is the first fetch of the request poll at $1072.
// Optional IM1 interrupts in the sample loop. The scheduler supplies
// the handler cost and any replacement sample, including its own rate.
export function sonic3DACSample(bytes,rate,write,irq) {
  const queue=Array.isArray(irq)?irq:irq?[irq]:[];
  // Only include serviced interrupts. Keep enough foreground time for
  // the request poll and replacement startup, neither of which models IRQs.
  let earliest=353;
  for(const event of queue) {
    if(!Number.isSafeInteger(event?.at) || event.at<earliest ||
       !Number.isSafeInteger(event.cost) || event.cost<=0)
      throw Error('Expected a positive IRQ cost and separated DAC interrupts');
    earliest=event.at+event.cost+1024;
  }
  let cursor=0;
  irq=queue[0];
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
      irq=queue[++cursor];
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
        irq=queue[++cursor];
      }
      if(pending) {
        cycle+=68;
        return pending;
      }
      first=cycle+78;
      if(i+1===data.length && irq && irq.at>cycle+60)
        throw Error('Interrupt outside measured DAC loop');
      if(irq && irq.at<cycle+74) {
        // The old request was already read. Finish one more byte unless
        // the sample ends. An IRQ after LD B,rate also shortens its delay.
        if(i+1<data.length) {
          pending=irq.next;
          first+=irq.cost-(irq.at>=cycle+67?delay-13:0);
        } else cycle+=irq.cost;
        irq=queue[++cursor];
      }
    }
    write(cycle+161,0x2b,0);
  }
  let sample={bytes,rate};
  while(sample) sample=play(sample.bytes,sample.rate);
  if(irq) throw Error('Interrupt outside measured DAC loop');
}
