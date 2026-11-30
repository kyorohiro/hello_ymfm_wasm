// Original two-second CH3 square wave with a rising then falling sweep.
export function wonderSwanSweepFixture(){
  const header=Buffer.alloc(256),commands=[];
  header.write('Vgm ');header.writeUInt32LE(0x171,8);header.writeUInt32LE(0xcc,0x34);
  header.writeUInt32LE(3072000,0xc0);header.writeUInt32LE(88200,0x18);
  for(let i=0;i<16;i++)commands.push(0xc6,0,32+i,i<8?255:0);
  const setup=[[4,0x40],[5,6],[10,0xff],[12,4],[13,15],[16,0x44],[17,8]];
  for(const [reg,value] of setup)commands.push(0xbc,reg,value);
  const second=[0x61,0x44,0xac];
  const buffer=Buffer.concat([header,Buffer.from([...commands,...second,0xbc,12,252,...second,0x66])]);
  buffer.writeUInt32LE(buffer.length-4,4);
  return {buffer,setup};
}
