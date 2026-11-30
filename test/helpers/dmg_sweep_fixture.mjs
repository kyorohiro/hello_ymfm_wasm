// Authored test: isolate sweeping CH1 on the right and steady CH2 on the left.
export function dmgSweepFixture(){
  const clock=4194304,header=Buffer.alloc(256);
  header.write('Vgm ');header.writeUInt32LE(0x171,8);header.writeUInt32LE(0xcc,0x34);
  header.writeUInt32LE(clock,0x80);header.writeUInt32LE(3*44100,0x18);
  const setup=[[22,128],[20,119],[21,0x21],[6,128],[7,128],[8,0],[9,134],
    [0,0x52],[1,128],[2,0xf0],[3,0],[4,0x83]];
  const w=([r,v])=>[0xb3,r,v],second=Array(60).fill(0x62);
  const commands=[...setup.flatMap(w),...second,...w([3,0]),...w([4,0x83]),...second,...second,0x66];
  const buffer=Buffer.concat([header,Buffer.from(commands)]);
  buffer.writeUInt32LE(buffer.length-4,4);
  return {clock,setup,buffer};
}
