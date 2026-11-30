// Two fixed-volume pulses. Only pulse 2 holds its length counter.
export function nesPulseLengthFixture(){
  const header=Buffer.alloc(256),second=Array(60).fill(0x62);
  header.write('Vgm ');header.writeUInt32LE(0x171,8);header.writeUInt32LE(0xcc,0x34);
  header.writeUInt32LE(1789773,0x84);header.writeUInt32LE(88200,0x18);
  const setup=[[21,3],[0,0x98],[2,253],[3,32],[4,0xb8],[6,190],[7,32]];
  const write=([r,v])=>[0xb4,r,v];
  const buffer=Buffer.concat([header,Buffer.from([...setup.flatMap(write),...second,...write([3,32]),...second,0x66])]);
  buffer.writeUInt32LE(buffer.length-4,4);
  return {buffer,setup};
}
