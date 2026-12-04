// SPDX-License-Identifier: BSD-3-Clause
// Original mono WAVs for the track volume / pan example.
function wav(length,rate,sample) {
  const buffer=new ArrayBuffer(44+length);
  const view=new DataView(buffer);
  const bytes=new Uint8Array(buffer);
  const tag=(offset,text)=>bytes.set(new TextEncoder().encode(text),offset);
  tag(0,'RIFF');view.setUint32(4,36+length,true);tag(8,'WAVE');
  tag(12,'fmt ');view.setUint32(16,16,true);
  view.setUint16(20,1,true);view.setUint16(22,1,true);
  view.setUint32(24,rate,true);view.setUint32(28,rate,true);
  view.setUint16(32,1,true);view.setUint16(34,8,true);
  tag(36,'data');view.setUint32(40,length,true);
  for (let i=0;i<length;i++) bytes[44+i]=128+Math.round(sample(i));
  return buffer;
}

export function demoFiles() {
  const bass='demo-bass.wav', kick='demo-kick.wav';
  const files=new Map();
  files.set(bass,wav(128,8372,i=>76*Math.sin(i*Math.PI/64)+22*Math.sin(i*Math.PI/32)));
  files.set(kick,wav(2048,8192,i=>{
    const t=i/8192;
    const cycles=50*t+2.8*(1-Math.exp(-40*t));
    return 110*Math.exp(-22*t)*Math.sin(2*Math.PI*cycles);
  }));
  for (const name of [bass,kick]) {
    files.set(name+'.json',{version:1,wav:name,rootKey:name===bass?36:60,
      loop:name===bass,loopStart:0,adsr:{attack:255,decay:255,sustain:255,release:160}});
  }
  return files;
}
