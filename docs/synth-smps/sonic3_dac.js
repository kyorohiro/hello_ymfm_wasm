// SPDX-License-Identifier: BSD-3-Clause
// Cycle zero is the first fetch of the request poll at $1072.
// One uninterrupted sample, no interrupt, bank bus stalls or retrigger.
export function sonic3DACSample(bytes,rate,write) {
  if(!(bytes instanceof Uint8Array) || !bytes.length || bytes.length>65535)
    throw Error('Expected 1–65535 DPCM bytes');
  if(!Number.isInteger(rate) || rate<0 || rate>255) throw Error('Invalid DAC rate');
  // A zero DJNZ counter takes 256 iterations.
  const delay=13*(rate||256);
  let cycle=460+delay,level=128;
  function emit(nibble) {
    const magnitude=nibble&7;
    const delta=nibble===8?128:magnitude?1<<(magnitude-1):0;
    level=(level+(nibble&8?-delta:delta))&255;
    write(cycle,0x2a,level);
  }
  write(91,0x2b,128);
  for(let i=0;i<bytes.length;i++) {
    if(i) cycle+=174+delay;
    emit(bytes[i]>>4);
    cycle+=97+delay;
    emit(bytes[i]&15);
  }
  write(cycle+161,0x2b,0);
}
