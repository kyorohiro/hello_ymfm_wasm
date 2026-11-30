// Two noise hits: the length counter cuts the first, the envelope fades the second.
export function nesNoiseLengthFixture(){
  const header=Buffer.alloc(256);
  header.write('Vgm ');header.writeUInt32LE(0x171,8);header.writeUInt32LE(0xcc,0x34);
  header.writeUInt32LE(1789773,0x84);header.writeUInt32LE(88200,0x18);
  const first=[[21,8],[12,0x18],[14,5],[15,0]], second=[[12,2],[15,8]];
  const write=([reg,value])=>[0xb4,reg,value];
  const wait=Array(60).fill(0x62);
  const buffer=Buffer.concat([header,Buffer.from([...first.flatMap(write),...wait,...second.flatMap(write),...wait,0x66])]);
  buffer.writeUInt32LE(buffer.length-4,4);
  return {buffer,first,second};
}
