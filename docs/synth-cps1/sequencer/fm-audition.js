// SPDX-License-Identifier: BSD-3-Clause

// Original audition instrument 0: four independent sine operators, one audible.
// Order describes the demo patch loader; driver instrument timing is still open.
export function auditionPatch(channel, instrument) {
  if (instrument !== 0) return null;
  const writes = [{register:0x20 + channel, value:0xc7}];
  for (let op = 0; op < 4; op++) {
    const offset = channel + op * 8;
    for (const [register, value] of [[0x40,1], [0x60,op ? 127 : 18], [0x80,31],
      [0xa0,0], [0xc0,0], [0xe0,15]]) writes.push({register:register + offset, value});
  }
  return writes;
}
