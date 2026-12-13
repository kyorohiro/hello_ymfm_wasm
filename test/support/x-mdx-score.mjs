// SPDX-License-Identifier: BSD-3-Clause
export function song(track,bank='',pcm=[0xf1,0],algorithm=7) {
  const tracks=[track,...Array.from({length:7},()=>[0xf1,0]),pcm];
  return trackSong(tracks,bank,algorithm);
}
export function trackSong(tracks,bank,algorithm=7) {
  const header=new Uint8Array(2+tracks.length*2),v=new DataView(header.buffer);
  let offset=header.length;
  tracks.forEach((commands,i)=>{v.setUint16(i*2+2,offset);offset+=commands.length;});
  v.setUint16(0,offset);
  const voice=new Uint8Array(27);
  voice.set([0,algorithm,15]);
  return Uint8Array.from([13,10,26,...new TextEncoder().encode(bank),0,...header,...tracks.flat(),...voice,255]);
}
