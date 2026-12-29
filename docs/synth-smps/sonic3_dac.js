// SPDX-License-Identifier: BSD-3-Clause
// Cycle zero is the first fetch of the request poll at $1072.
// Optional IM1 interrupts in the sample loop. The scheduler supplies
// the handler cost and any replacement sample, including its own rate.
export function sonic3DACSample(bytes,rate,write,irq) {
  const queue=Array.isArray(irq)?irq:irq?[irq]:[];
  // The caller filters dropped pulses. A held edge can overlap one
  // serviced IRQ. Only the low-nibble wait case is measured below.
  function validate(data,rate) {
    if(!(data instanceof Uint8Array) || !data.length || data.length>65535)
      throw Error('Expected 1–65535 DPCM bytes');
    if(!Number.isInteger(rate) || rate<0 || rate>255) throw Error('Invalid DAC rate');
  }
  validate(bytes,rate);
  let busyUntil=-1024,previous=-1;
  for(const event of queue) {
    if(!Number.isSafeInteger(event?.at) || event.at<=previous || (event.held ? event.at>=busyUntil : event.at<busyUntil+1024) ||
       !Number.isSafeInteger(event.cost) || event.cost<=0)
      throw Error('Expected a positive IRQ cost and separated DAC interrupts');
    previous=event.at;
    if(event.next) validate(event.next.bytes,event.next.rate);
    busyUntil=Math.max(event.at,busyUntil)+event.cost;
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
    let pending;
    const at=irq ? irq.at-cycle : Infinity;
    if(at>=182 && at<200) throw Error('Unresolved DAC pointer fetch interrupt');
    // $1088 reads the ID, then $108A marks it busy. A request in
    // between is overwritten. Later requests wait for the low nibble.
    write(cycle+91,0x2b,128);
    if(at<353) {
      if(at<131 && irq.next) {
        data=irq.next.bytes;
        rate=irq.next.rate;
      } else if(at>=142) pending=irq.next;
      cycle+=irq.cost;
      irq=queue[++cursor];
    }
    const delay=13*(rate||256);
    let heldAfterLow=false;
    // EI permits entry after the first DJNZ. The handler returns with B=1,
    // so at most one more iteration remains if interrupted inside the loop.
    function wait(first,tail,initialWait=false) {
      const end=first+delay-5;
      if(!irq || irq.at>=end) return end+tail;
      if(irq.held) throw Error('Unsupported held DAC interrupt phase');
      // The initial LD B can itself be interrupted before EI at cycle 360.
      const minimum=initialWait && irq.at<first-4?0:1;
      const iterations=Math.max(minimum,Math.ceil((irq.at+1-first)/13));
      if(irq.next) pending=irq.next;
      const resume=Math.min(end,first+iterations*13+8);
      const result=resume+irq.cost+tail;
      if(tail===85 && queue[cursor+1]?.held) heldAfterLow=true;
      irq=queue[++cursor];
      return result;
    }
    level=128;
    let first=cycle+364;
    for(let i=0;i<data.length;i++) {
      cycle=wait(first,101,i===0);
      emit(data[i]>>4);
      cycle=wait(cycle+17,85);
      emit(data[i]&15);
      // EI after the low nibble. A request only takes effect if the
      // interrupt precedes the read at $10D9.
      if(irq && irq.at<cycle+10) {
        if(irq.held && !heldAfterLow) throw Error('Unsupported held DAC interrupt phase');
        heldAfterLow=false;
        if(irq.next) pending=irq.next;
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
          if(irq.next) pending=irq.next;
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
