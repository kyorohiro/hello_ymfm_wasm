// SPDX-License-Identifier: BSD-3-Clause
import {waveShapes} from './pcm-wave.mjs';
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

export function squareTom() {
  return {square:1,playKey:60,duty:2,sweep:0x1b,adsr:{attack:0,decay:2,sustain:0,release:1}};
}

export function square2Drum() {
  return {square:2,playKey:67,duty:1,adsr:{attack:0,decay:2,sustain:0,release:1}};
}

export function waveDrum(playKey=60,shape=waveShapes.triangle) {
  return {playKey,wave:[...shape],adsr:{attack:0,decay:1,sustain:0,release:1}};
}

export function demoFiles() {
  const bass='demo-bass.wav', kick='demo-kick.wav', tick='demo-metal-tick.wav';
  const files=new Map();
  files.set(bass,wav(128,8372,i=>76*Math.sin(i*Math.PI/64)+22*Math.sin(i*Math.PI/32)));
  // A one-second bass sample makes the travel of the read cursor visible.
  const loopBass='demo-loop-bass.wav';
  files.set(loopBass,wav(8192,8192,i=>{
    const phase=2*Math.PI*i/64;
    return 76*Math.sin(phase)+(12+10*Math.cos(2*Math.PI*i/2048))*Math.sin(2*phase);
  }));
  files.set(loopBass+'.json',{version:1,wav:loopBass,rootKey:48,loop:true,loopStart:2048,loopEnd:8192,
    adsr:{attack:96,decay:224,sustain:160,release:230}});
  files.set(kick,wav(2048,8192,i=>{
    const t=i/8192;
    const cycles=50*t+2.8*(1-Math.exp(-40*t));
    return 110*Math.exp(-22*t)*Math.sin(2*Math.PI*cycles);
  }));
  files.set(tick,wav(2400,32000,i=>{
    const t=i/32000;
    return Math.exp(-76*t)*(42*Math.sin(2*Math.PI*5100*t)+36*Math.sin(2*Math.PI*8800*t));
  }));
  const bell='demo-bell.wav';
  files.set(bell,wav(8192,16384,i=>{
    const t=i/16384, phase=2*Math.PI*261.625565*t;
    return 70*Math.exp(-7*t)*Math.sin(phase)+32*Math.exp(-14*t)*Math.sin(phase*3);
  }));
  for (const name of [bass,kick,tick,bell]) {
    files.set(name+'.json',{version:1,wav:name,rootKey:name===bass?36:60,
      loop:name===bass,loopStart:0,drumPan:name===tick ? 84 : 64,adsr:{attack:255,decay:255,sustain:255,release:160}});
  }
  files.set('demo-kit.json',{version:1,type:'drum-kit',keys:{
    60:{preset:'/demo-kick.wav.json',playKey:60},
    62:{preset:'/demo-metal-tick.wav.json',playKey:60}
  }});
  files.set('demo-kick-noise-kit.json',{version:1,type:'drum-kit',keys:{
    60:{preset:'/demo-kick.wav.json',playKey:60},
    62:{noiseWidth:15,playKey:67,adsr:{attack:0,decay:2,sustain:0,release:1}},
    64:{noiseWidth:15,playKey:72,adsr:{attack:0,decay:2,sustain:0,release:1}}
  }});
  files.set('demo-noise-hats.json',{version:1,type:'drum-kit',keys:{
    62:{noiseWidth:15,playKey:67,adsr:{attack:0,decay:1,sustain:0,release:0}},
    64:{noiseWidth:15,playKey:67,adsr:{attack:0,decay:2,sustain:8,release:3}}
  }});
  files.set('demo-wave-kit.json',{version:1,type:'drum-kit',keys:{
    62:waveDrum(60,waveShapes.stairs),
    64:waveDrum(67)
  }});
  files.set('demo-tom-kit.json',{version:1,type:'drum-kit',keys:{
    60:{preset:'/demo-kick.wav.json',playKey:60},
    62:squareTom(),
    65:square2Drum(),
    64:{noiseWidth:15,playKey:67,adsr:{attack:0,decay:2,sustain:0,release:1}}
  }});
  files.set('demo-split.json',{version:1,type:'key-split',ranges:[
    {low:0,high:59,preset:'/demo-bass.wav.json'},
    {low:60,high:127,preset:'/demo-bell.wav.json'}
  ]});
  files.set('demo-pcm-wave-split.json',{version:1,type:'key-split',ranges:[
    {low:0,high:59,preset:'/demo-bass.wav.json'},
    {low:60,high:127,wave:[...waveShapes.stairs]}
  ]});
  files.set('pocket-relay.json',{version:1,type:'key-split',ranges:[
    {low:0,high:60,preset:'/demo-bass.wav.json'},
    {low:61,high:71,square:2,duty:1,adsr:{attack:0,decay:2,sustain:6,release:1}},
    {low:72,high:127,noiseWidth:15,adsr:{attack:0,decay:1,sustain:0,release:1}}
  ]});
  return files;
}
