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
