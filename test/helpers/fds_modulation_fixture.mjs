// Authored VGM: one unchanged wave and base frequency, first a swell, then vibrato.
export function fdsModulationFixture(){
  const clock=1789773,header=Buffer.alloc(256),commands=[],writes=[];
  header.write('Vgm ');header.writeUInt32LE(0x171,8);header.writeUInt32LE(0xcc,0x34);
  header.writeUInt32LE(0x80000000+clock,0x84);header.writeUInt32LE(3*44100,0x18);
  let time=0;
  function write(reg,value){writes.push({time,reg,value});commands.push(0xb4,reg,value);}
  function second(){commands.push(...Array(60).fill(0x62));time+=44100;}
  write(0x29,128);
  for(let i=0;i<64;i++)write(0x40+i,Math.round(31.5+31.5*Math.sin(i*Math.PI/32)));
  write(0x29,0);write(0x27,128);
  for(let i=0;i<32;i++)write(0x28,i<8 || i>=24?1:7);
  write(0x24,128);write(0x25,0);write(0x2a,199);write(0x20,0x5f);
  write(0x22,0);write(0x23,4);second();
  write(0x24,144);write(0x26,12);write(0x27,0);second();second();
  const buffer=Buffer.concat([header,Buffer.from([...commands,0x66])]);buffer.writeUInt32LE(buffer.length-4,4);
  return {buffer,clock,writes};
}
