// Two equal-pitch triangle notes. First Linear runs out, then Length.
export function nesTriangleGateFixture(){
  const header=Buffer.alloc(256),second=Array(60).fill(0x62);
  header.write('Vgm ');header.writeUInt32LE(0x171,8);header.writeUInt32LE(0xcc,0x34);
  header.writeUInt32LE(1789773,0x84);header.writeUInt32LE(88200,0x18);
  const first=[[21,4],[8,48],[10,126],[11,8]],secondNote=[[8,120],[11,16]];
  const writes=rows=>rows.flatMap(([r,v])=>[0xb4,r,v]);
  const buffer=Buffer.concat([header,Buffer.from([...writes(first),...second,...writes(secondNote),...second,0x66])]);
  buffer.writeUInt32LE(buffer.length-4,4);
  return {buffer,first,secondNote};
}
