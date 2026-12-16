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

// Register slot order. Each threshold is the first algorithm in which
// that slot feeds the output rather than another operator.
const firstCarrierAlgorithm = [7,5,4,0];

function slotLevel(record, slot, trackVolume) {
  const packed = record[10 + slot * 3];
  const base = 16 + (packed & 15) - Math.floor(30 * ((packed >> 4) & 7) / 16)
    + record[8 + slot * 3];
  if ((record[5] & 7) < firstCarrierAlgorithm[slot]) return base & 127;
  return Math.min(127, base + 127 - trackVolume);
}

export function fm425VolumeWrites(channel, record, volume) {
  return firstCarrierAlgorithm.flatMap((threshold, slot) => (record[5] & 7) >= threshold
    ? [{register:0x60 + channel + slot * 8, value:slotLevel(record,slot,volume)}] : []);
}

export function fm425Patch(channel, record, outputBits = 0xc0, trackVolume = 127) {
  const algorithm = record[5] & 7, feedback = (record[5] >> 3) & 7;
  const writes = [fm425Route(channel, record, outputBits)];
  // Parameter-major, then TL, as observed in the SF2 register captures.
  // Keep the full batch even when the previous instrument shares values.
  for (const [base,index] of [[0x40,20],[0x80,24],[0xa0,28],[0xc0,32],[0xe0,36]]) {
    for (let slot = 0; slot < 4; slot++)
      writes.push({register:base + channel + slot * 8,value:record[index+slot]});
  }
  for (let slot = 0; slot < 4; slot++)
    writes.push({register:0x60 + channel + slot * 8,value:slotLevel(record,slot,trackVolume)});
  return {algorithm,feedback,keyMask:fm425KeyMask(record),writes};
}

// Two original records: a single sine carrier and a two-operator FM voice.
export const demoFm425 = Uint8Array.of(
  0,0,0,0,0,7,0,0x78, 2,0,0, 111,0,0, 111,0,0, 111,0,0,
  1,1,1,1, 31,31,31,31, 0,0,0,0, 0,0,0,0, 15,15,15,15,
  0,0,0,0,0,0x24,0,0x78, 0,0,0, 111,0,0, 2,0,0, 111,0,0,
  3,1,1,1, 31,31,31,31, 0,0,0,0, 0,0,0,0, 15,15,15,15
);

// The event view must preserve bus order for both slot-major and grouped patches.
export function patchRegisterLines(writes, keyMask=15) {
  const fields=['DT1/MUL','TL','KS/AR','AM/D1R','DT2/D2R','D1L/RR'];
  const hex=n=>'$'+n.toString(16).toUpperCase().padStart(2,'0');
  const slots=[1,3,2,4].map((op,i)=>
    'Slot '+(i+1)+(keyMask & (1<<(op-1)) ? ' On' : ' Off')+' (OP'+op+')');
  const lines=[slots.join(' · ')];
  let previous;
  for(const {register,value} of writes){
    const word=hex(register)+'←'+hex(value);
    if(register<0x40){
      lines.push('Route / FB / Alg · '+word);
      previous=undefined;
      continue;
    }
    const field=fields[(register>>5)-2], slot=((register>>3)&3)+1;
    const label='S'+slot+' '+field+' '+word;
    if(!previous || (previous.field!==field && previous.slot!==slot)) lines.push(label);
    else lines[lines.length-1]+=' · '+label;
    previous={field,slot};
  }
  return lines;
}
