// SPDX-License-Identifier: BSD-3-Clause
// One octave of divisors measured at keys 36..47 in the Klonoa fixture.
const divisors=[2004,1891,1785,1685,1591,1501,1417,1337,1262,1192,1125,1062];
export const pulseWidths=[0.125,0.25,0.5,0.75];
export function squareFrequency(key) {
  const steps=Math.max(0,key-36);
  return 131072/Math.ceil(divisors[steps%12]/2**Math.floor(steps/12));
}

// Integrate the rectangular wave over each host sample's phase interval.
export class SquareOutput {
  phase=0;
  next(voice,rate) {
    if (!voice) {this.voice=null;return 0;}
    if (voice!==this.voice) {this.phase=0;this.voice=voice;}
    const width=pulseWidths[voice.duty],step=voice.hz/rate;
    const end=this.phase+step,whole=Math.floor(end),fraction=end-whole;
    const low=whole*width+Math.min(fraction,width)-Math.min(this.phase,width);
    this.phase=fraction;
    return 1-2*low/step;
  }
}
