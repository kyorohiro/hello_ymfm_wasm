// SPDX-License-Identifier: BSD-3-Clause
// X68000 LZX 0.31 / 0.32 / 0.42 data stream. See REFERENCES.md for format observations.
export function unpackX68Lzx(bytes) {
  if (bytes.length<12) return bytes;
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.length);
  if (view.getUint16(0)!==0x6026) return bytes;
  const version=String.fromCharCode(...bytes.subarray(4,12));
  const branch=view.getUint16(2);
  let input;
  if (branch===0x6032 && version==='LZX 0.31') input=122;
  else if (branch===0x6032 && version==='LZX 0.32') input=140;
  else if (branch===0x604a && version==='LZX 0.42') input=164;
  else return bytes;
  if (bytes.length<input || view.getUint32(input-4)!==0x7fffff4c) {
    throw Error('Invalid '+version+' stream header.');
  }
  const length=view.getUint32(18);
  if (length>64*1024*1024) throw Error(version+' exceeds the 64 MiB unpacked size limit.');
  if (length>(bytes.length-input)*256) throw Error('Truncated '+version+' stream.');
  const plain=new Uint8Array(length);
  let written=0,flags=0,mask=0;
  function byte() {
    if (input>=bytes.length) throw Error('Truncated '+version+' stream.');
    return bytes[input++];
  }
  function bit() {
    if (!mask) {flags=byte();mask=128;}
    const set=Boolean(flags&mask);
    mask>>=1;
    return Number(set);
  }
  while (true) {
    if (bit()) {
      if (written===length) throw Error('Invalid '+version+' unpacked length.');
      plain[written++]=byte();
      continue;
    }
    let distance,count;
    if (bit()) {
      const word=byte()*256+byte();
      distance=8192-(word>>>3);
      count=word&7;
      if (count) count+=2;
      else {
        const extension=byte();
        if (!extension) {
          if (written!==length) throw Error('Invalid '+version+' unpacked length.');
          return plain;
        }
        count=extension+1;
      }
    } else {
      count=2+bit()*2+bit();
      distance=256-byte();
    }
    if (distance>written || count>length-written) throw Error('Invalid '+version+' copy range.');
    for(let i=0;i<count;i++,written++) plain[written]=plain[written-distance];
  }
}
