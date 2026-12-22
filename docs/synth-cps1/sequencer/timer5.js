// SPDX-License-Identifier: BSD-3-Clause
// YM2151 Timer B register $12 = $F9, OPM prescale 2, 32 operators.
// See VERIFICATION.md, "Timer B and IRQ cadence in 5.00 and 5.02".
export const okiPairSeconds5=26/3579545;
export const irqSeconds5=(256-0xf9)*16*32*2/3579545;
export const scansPerUpdate5=8;
export const updateMs5=irqSeconds5*scansPerUpdate5*1000;
