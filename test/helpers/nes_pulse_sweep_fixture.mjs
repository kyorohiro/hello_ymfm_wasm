// Identical negate sweeps expose the pulse 1 subtract-one difference.
// After a rest, only pulse 1 sweeps while pulse 2 holds the starting pitch.
export function nesPulseSweepFixture(){
  const header=Buffer.alloc(256),beat=Array(30).fill(0x62);
  header.write('Vgm ');header.writeUInt32LE(0x171,8);header.writeUInt32LE(0xcc,0x34);
  header.writeUInt32LE(1789773,0x84);header.writeUInt32LE(88200,0x18);
  const setup=[[21,3],[0,0xb8],[1,0xfb],[2,253],[3,8],[4,0xb8],[5,0xfb],[6,253],[7,8]];
  const writes=rows=>rows.flatMap(([r,v])=>[0xb4,r,v]);
  const buffer=Buffer.concat([header,Buffer.from([...writes(setup),...beat,...writes([[21,0]]),...beat,
    ...writes(setup.map(([r,v])=>[r,r===5?8:v])),...beat,...writes([[21,0]]),...beat,0x66])]);
  buffer.writeUInt32LE(buffer.length-4,4);
  return {buffer,setup};
}
