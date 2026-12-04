// SPDX-License-Identifier: BSD-3-Clause
export const waveShapes=Object.freeze({
  stairs:Object.freeze(Array.from({length:32},(_,i)=>i>>1)),
  triangle:Object.freeze(Array.from({length:32},(_,i)=>Math.min(i,31-i))),
});
export function validWave(points) {
  return Array.isArray(points) && points.length===32 &&
    Array.from(points).every(n=>Number.isInteger(n) && n>=0 && n<=15);
}
export class WaveOutput {
  next(voice,rate) {
    if (!voice) {this.id=null;this.level=0;return 0;}
    if (voice.id!==this.id) {this.phase=0;this.id=voice.id;}
    const value=voice.points[Math.floor(this.phase)];
    this.phase=(this.phase+32*voice.hz/rate)%32;
    this.level=15;
    return (value-8)/8;
  }
}
