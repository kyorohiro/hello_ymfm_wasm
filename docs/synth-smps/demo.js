// SPDX-License-Identifier: BSD-3-Clause
// Synthetic instruction probe. No instrument bank or recorded music.
export const probe = Uint8Array.of(
  0,0, 2,1, 1,0x80,
  20,0,0,0, 21,0,0,4, 38,0,0,2,0,1,
  0xf2,
  0xf0,3,2,0xff,4, 0xf8,35,0, 0xf7,0,2,26,0, 0xf2,
  0x81,8,0xe3,
  0xf5,1,0x80,8,0xf2
);

// Single synthetic voice for register and audio checks.
export function fmProbe(events=[0xef,0,0xa5,96,0xf2]) {
  const table=15+events.length;
  return Uint8Array.of(table,table>>8,2,0,1,128,14,0,0,0,15,0,0,0,0xf2,...events,
    7,1,1,1,1,31,31,31,31,0,0,0,0,0,0,0,0,15,15,15,15,24,47,56,64);
}

// Synthetic 68k fixture using the same local test voice and a single FM track.
export function sonic1Probe(events=[0xef,0,0xa5,192,0xf2],tempo=6) {
  const bytes=fmProbe(events);
  for(const i of [0,6,10]) [bytes[i],bytes[i+1]]=[bytes[i+1],bytes[i]];
  bytes[5]=tempo;
  return bytes;
}
