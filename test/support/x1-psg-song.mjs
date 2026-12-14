// SPDX-License-Identifier: BSD-3-Clause
import {vgmBytes} from '../../tetorica_src/runtime/test-support/vgm-mock.js';

export function x1PsgSong() {
  // A = tone, B = noise, C = tone + noise with a one-shot decay.
  const registers=[120,0,180,0,200,0,7,0b001010,12,9,16,0,2,0];
  const commands=registers.flatMap((value,reg)=>[0xa0,reg,value]);
  commands.push(0x54,0x20,0xc7,0x54,0x28,0x4a);
  for(const slot of [0,8,16,24]) commands.push(0x54,0x40+slot,1,0x54,0x60+slot,32,0x54,0x80+slot,31);
  commands.push(0x54,8,0x78);
  for(let second=0;second<12;second++) commands.push(0x61,0x44,0xac);
  const bytes=vgmBytes([...commands,0x66]);
  const header=new DataView(bytes.buffer);
  header.setUint32(0x18,12*44100,true);
  header.setUint32(0x30,4000000,true);
  header.setUint32(0x74,2000000,true);
  bytes[0x78]=0x10;
  bytes[0x79]=1;
  return bytes;
}
