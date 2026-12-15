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

// Fixed-size V4.25 records, indexed directly by INSTR. Accept a table slice,
// not a ROM image (the table address depends on the game).
export function readFm425Table(bytes) {
  if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length % 40 || bytes.length > 128 * 40)
    throw RangeError('Expected 1–128 complete 40-byte FM instruments');
  const table = [];
  for (let offset = 0; offset < bytes.length; offset += 40) {
    const record = bytes.slice(offset, offset + 40);
    if (!(record[0] || record[1] || record[4] || record[5])) break;
    table.push(record);
  }
  if (!table.length) throw RangeError('No active FM instrument entries');
  return table;
}

export function fm425KeyMask(record) {
  return (record[7] >> 3) & 15;
}

export function fm425Route(channel, record, outputBits) {
  return {register:0x20 + channel, value:outputBits | (record[5] & 63)};
}

export function fm425Patch(channel, record, outputBits = 0xc0) {
  const algorithm = record[5] & 7, feedback = (record[5] >> 3) & 7;
  const writes = [fm425Route(channel, record, outputBits)];
  for (let op = 0; op < 4; op++) {
    const volume = record[10 + op * 3];
    // Static reference conversion at maximum master volume, without key scaling.
    const attenuation = 16 + (volume & 15) - Math.floor(30 * ((volume >> 4) & 7) / 16);
    const sum = attenuation + record[8 + op * 3];
    const tl = algorithm >= [7,5,4,0][op] ? Math.min(127, sum) : sum & 127;
    for (const [base,value] of [[0x40,record[20+op]], [0x60,tl], [0x80,record[24+op]],
      [0xa0,record[28+op]], [0xc0,record[32+op]], [0xe0,record[36+op]]])
      writes.push({register:base + channel + op * 8,value});
  }
  return {algorithm,feedback,keyMask:fm425KeyMask(record),writes};
}

// Two original records: a single sine carrier and a two-operator FM voice.
export const demoFm425 = Uint8Array.of(
  0,0,0,0,0,7,0,0x78, 2,0,0, 111,0,0, 111,0,0, 111,0,0,
  1,1,1,1, 31,31,31,31, 0,0,0,0, 0,0,0,0, 15,15,15,15,
  0,0,0,0,0,0x24,0,0x78, 0,0,0, 111,0,0, 2,0,0, 111,0,0,
  3,1,1,1, 31,31,31,31, 0,0,0,0, 0,0,0,0, 15,15,15,15
);
