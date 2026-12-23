// SPDX-License-Identifier: BSD-3-Clause
const clock=44100*224;
function rom(packed=false){
  return Uint8Array.of(packed?64:0,0,12,0,1,255,252,0,240,0,15,0,64,0xab,128,32,0x12,96);
}
function play(w,slot){
  w(1,slot);
  for(const [reg,value] of [[2,0],[3,16],[1,0],[5,1],[4,128]]){
    w(2,reg);w(0,value);
  }
}
function fixture(dual=false,fm=false){
  const commands=[];
  for(let chip=0;chip<=(dual?1:0);chip++){
    const data=rom(chip);
    commands.push(0x67,0x66,0x89,data.length+8,0,0,chip<<7,data.length,0,0,0,0,0,0,0,...data);
    commands.push(0xc3,3|(chip<<7),0,0);
    play((p,d)=>commands.push(0xb5,p|(chip<<7),d),30);
  }
  if(Array.isArray(fm))commands.push(...fm);
  else if(fm)commands.push(0x52,0x28,0);
  commands.push(0x61,0,1,0xb5,0,0,0x61,0,1,0x66);
  const v=Buffer.alloc(256+commands.length);
  v.write('Vgm ');v.writeUInt32LE(v.length-4,4);v.writeUInt32LE(0x161,8);
  v.writeUInt32LE(204,0x34);v.writeUInt32LE(clock+(dual?0x40000000:0),0x88);
  if(fm)v.writeUInt32LE(0x80000000+7670454,0x2c);
  v.set(commands,256);return v;
}
export {clock,rom,play,fixture};
