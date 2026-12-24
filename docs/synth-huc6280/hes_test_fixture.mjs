// SPDX-License-Identifier: BSD-3-Clause
// Synthetic counter probe. Map the same 8 KiB page at $4000 and $e000
// for the request routine and IRQ vectors. No game ROM or sample data.
export function counter(reload) {
  const image=new Uint8Array(32+8192);
  image.set([72,69,83,77,0,0,0,0x40,255,248,1,0,0,0,0,1]);
  image.set([68,65,84,65,0,32,0,0,0,32],16);
  const store=(addr,value)=>[0xa9,value,0x8d,addr&255,addr>>8];
  image.set([
    ...store(0x800,2),...store(0x801,255),...store(0x805,255),
    ...store(0x804,223),...store(0x806,0),
    ...store(0x1402,reload===null?5:3),
    ...store(0xc00,reload??0),...store(0xc01,reload===null?0:1),
    0xa9,0,0x60
  ],32);
  image.set([0x1a,0x8d,6,8,0x8d,3,0x14,0x40],32+64); // INC A, DAC, acknowledge, RTI
  image.set([64,64,64,64],32+0x1ff8);
  if(reload===null){
    // Enable VDC blank interrupts and read status to clear the line.
    image.set([0xa9,5,0x8d,0,0,0xa9,8,0x8d,2,0,0xa9,0,0x60],32+40);
    image.set([0x48,0xad,0,0,0x68,0x40],32+68);
  }
  return image;
}

// Same counter, with level and pan changes after 9 and 18 wraps of A.
export function mixCounter(){
  const image=counter(0);
  image.set([0xa2,0,0xa9,0,0x60],32+40); // X counts wraps
  image.set([
    0xd0,21,0xe8, // skip unless INC A wrapped, then INX
    0x48, // preserve DAC value
    0xe0,9,0xd0,5,0xa9,0xd8,0x8d,4,8, // level 24
    0xe0,18,0xd0,5,0xa9,0xf8,0x8d,5,8, // L15 R8
    0x68,0x8d,3,0x14,0x40
  ],32+68);
  return image;
}
