// SPDX-License-Identifier: BSD-3-Clause
const signed = n => (n << 24) >> 24;
export function restartMod(f) {
  if (!f.mod || !f.enabled) return;
  const [,delay,speed,delta,steps] = f.mod;
  f.delay=delay;
  f.speed=speed;
  f.delta=signed(delta);
  f.steps=steps>>1;
  // A held row only calls restartMod for an explicit F0.
  if (!f.hold || f.sonic1 || f.bank?.sonic1) f.bend=0;
}

export function advanceMod(f) {
  if (!f.enabled || !f.mod) return false;
  if (f.delay) { f.delay--; return; }
  f.speed=(f.speed-1)&255;
  if (f.speed) return;
  f.speed=f.mod[2];
  if (!f.steps) {
    f.steps=f.mod[4];
    f.delta=signed(-f.delta);
    return;
  }
  f.steps--;
  f.bend=(f.bend+f.delta)<<16>>16;
  return true;
}
