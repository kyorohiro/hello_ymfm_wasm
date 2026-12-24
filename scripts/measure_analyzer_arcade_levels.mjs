// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import {createPlaybackEngine} from '../docs/vgm_analyzer/playback_core.js';
import {getNodePlaybackFactory} from '../tetorica_src/cli/render.js';

const routes = [
  ['x1010',{x1010Clock:16000000},'0xc8'],
  ['c352',{c352Clock:24576000,c352Divider:144},'0xe1'],
  ['c140',{c140Clock:12288000,c140Banking:0},'0xd4'],
  ['c219',{c140Clock:25056500,c140Banking:2},'0xd4'],
  ['mikey',{mikeyClock:16000000},'0x40'],
  ['upd7759',{upd7759Clock:640000},'0xb6'],
  ['k007232',{k007232Clock:3579545},'0x41'],
  ['ga20',{ga20Clock:3579545},'0xbf'],
  ['multipcm',{multipcmClock:9878400},'0xb5'],
  ['k053260',{k053260Clock:3579545},'0xba'],
  ['k054539',{k054539Clock:18432000,k054539Flags:2},'0xd3'],
  ['rf5c68',{rf5c68Clock:8000000},'0xb0'],
  ['ym3438',{rf5c68Clock:8000000,ym2612Clock:0x80000000+8000000},'0x52'],
];

function program(id, header, targets, hz) {
  const target=targets[{ym3438:'ym2612',c219:'c140'}[id] ?? id];
  const write=target.writeRegister;
  const wave=Uint8Array.from({length:32},(_,i)=>Math.round(127*Math.sin(i*Math.PI/16)));
  if (id==='x1010') {
    for (let i=0;i<128;i++) {
      write(0x1000+i,Math.round(127*Math.sin(i*Math.PI/64))&255);
      write(128+i,255);
    }
    const pitch=Math.round(hz*128*1024*512/header.x1010Clock);
    write(2,pitch&255);write(3,pitch>>8);write(5,1);write(0,3);
    return;
  }
  if (id==='c352') {
    target.loadSampleMemory(wave,0,wave.length);
    write(0,0xffff); write(2,Math.round(hz*32*65536*header.c352Divider*4/header.c352Clock));
    write(6,31); write(3,0x4002); write(0x202,0);
    return;
  }
  if (id==='ym3438') {
    // Algorithm 7, one audible carrier, maximum TL on the other three.
    for(const offset of [0,4,8,12]){
      write(0x30+offset,1); write(0x40+offset,offset ? 127 : 0);
      write(0x50+offset,31); write(0x80+offset,15);
    }
    const block=hz>=880 ? 5 : 4;
    const fnum=Math.round(hz*144*2**(21-block)/8000000);
    write(0xb0,7); write(0xb4,0xc0); write(0xa4,(block<<3)|(fnum>>8)); write(0xa0,fnum&255); write(0x28,0xf0);
    return;
  }
  if (id==='rf5c68') {
    const bytes=Uint8Array.from([...wave,0],(v,i)=>i===32?255:v>=128?256-v:128+Math.min(v,126));
    const step=Math.round(hz*32*2048*384/header.rf5c68Clock);
    target.loadBankedMemory(bytes,0);
    write(7,0xc0); write(0,255); write(1,255); write(2,step&255); write(3,step>>8); write(8,0xfe);
    return;
  }
  if (id==='mikey') {
    const period=Math.round(header.mikeyClock/(16*2*16*hz))-1;
    write(0x20,127);write(0x21,1);write(0x24,period);write(0x26,period);write(0x25,0x1c);
    return;
  }
  if (id==='upd7759') {
    // Decoder index 14, then steps of ±29. Alternate slopes every 16 nibbles.
    const divider=Math.round(header.upd7759Clock/(4*32*hz));
    const data=[0,0,0,0,0,0,4,0,0,0x80+divider-1,4,0x77,0x77,0xe0];
    for(let b=0;b<80;b++){
      data.push(0x40+divider-1);
      for(let j=0;j<128;j++)data.push((j+4)%16<8?0x22:0xaa);
    }
    data.push(0);
    target.loadSampleMemory(data,0,data.length);
    write(2,0);write(1,0);write(1,1);
    return;
  }
  if (id==='k007232') {
    const data=Uint8Array.from({length:33},(_,i)=>i===32?128:64+Math.round(63*Math.sin(i*Math.PI/16)));
    target.loadSampleMemory(data,0,data.length);
    const code=4096-Math.round(Math.floor(header.k007232Clock/128)/hz);
    write(0,code&255);write(1,code>>8);write(17,255);write(13,1);write(5,0);
    return;
  }
  if (id==='ga20') {
    // Long enough for the 600 ms measurement without a zero terminator.
    const data=Uint8Array.from({length:32768},(_,i)=>128+wave[i%32]);
    target.loadSampleMemory(data,0,data.length);
    write(4,256-Math.round(header.ga20Clock/(4*32*hz)));
    write(5,255);write(6,2);
    return;
  }
  if (id==='multipcm') {
    const rom=Uint8Array.of(0,0,12,0,0,255,224,0,240,0,15,0,...wave);
    target.loadSampleMemory(rom,0,rom.length);
    const ratio=hz*32*224/header.multipcmClock;
    const octave=Math.floor(Math.log2(ratio));
    const pitch=Math.round((ratio/2**octave-1)*1024);
    write(1,0);
    for(const [reg,value] of [[2,(pitch<<2)&255],[3,(((octave+1)&15)<<4)|(pitch>>6)],[1,0],[5,1],[4,128]]){
      write(2,reg); write(0,value);
    }
    return;
  }
  if (id==='k053260') {
    target.loadSampleMemory(wave,0,32);
    const pitch=4096-Math.round(header.k053260Clock/(32*hz));
    write(8,pitch&255); write(9,pitch>>8); write(10,31); write(15,127);
    write(0x2c,4); write(0x2a,1); write(0x2f,2); write(0x28,1);
    return;
  }
  if (id==='k054539') {
    const bytes=Uint8Array.from([...wave,128]);
    target.loadSampleMemory(bytes,0,bytes.length);
    const step=Math.round(hz*32*65536*384/header.k054539Clock);
    write(0,step&255); write(1,(step>>8)&255); write(2,step>>16);
    write(5,0x18); write(0x201,1); write(0x22f,1); write(0x214,1);
    return;
  }
  const c219=id==='c219';
  const bytes=c219?wave.map((_,i)=>wave[i^1]):wave;
  target.loadSampleMemory(bytes,0,32);
  const step=Math.round(hz*32*65536*288/header.c140Clock);
  write(0,255); write(1,255); write(2,step>>8); write(3,step&255);
  write(9,c219?16:32); write(5,0x90);
}

const root=new URL('../',import.meta.url);
const baseline=JSON.parse(await readFile(new URL('docs/issues/playground_chip_levels_01.json',root)));
const targetAmplitude=baseline.calibration.targetAmplitude;
const rows=[], defaults={};
for (const [id,header,command] of routes) {
  for(const frequencyHz of [220,440,880]) {
    // Keep the period integral for the ADPCM triangle calibration probe.
    if(id==='upd7759')header.upd7759Clock=frequencyHz*128*Math.round(640000/(128*frequencyHz));
    const vgm={header,analyzeCommandUsage:()=>new Map([[command,1],['0xb0',1]])};
    const engine=await createPlaybackEngine(vgm,{getFactory:getNodePlaybackFactory,masterVolume:1});
    try {
      engine.playbackMixer.set(id,{gain:1,pan:0,muted:false});
      engine.playbackMixer.reset();
      program(id,header,engine.vgmTargets,frequencyHz);
      engine.processFrames(8820);
      const {left,right}=engine.processFrames(17640);
      const amplitude=(Math.max(...left)-Math.min(...left)+Math.max(...right)-Math.min(...right))/4;
      const crossings=left.reduce((n,v,i)=>n+Number(i>0 && v>0 && left[i-1]<=0),0);
      const measuredHz=crossings/.4;
      assert(Math.abs(measuredHz-frequencyHz)<frequencyHz*.03+3,id+' pitch '+measuredHz+' expected '+frequencyHz);
      assert(amplitude>0 && Number.isFinite(amplitude));
      rows.push({id,frequencyHz,measuredHz,amplitude});
      if(frequencyHz===440) defaults[id]=Number((targetAmplitude/amplitude).toFixed(6));
    } finally {engine.dispose();}
  }
}
const sources={};
for(const path of ['scripts/measure_analyzer_arcade_levels.mjs','docs/vgm_analyzer/playback_core.js',
  'docs/vgm_analyzer/playback_mixer.js','docs/js/soundchip_mixer.js','docs/js/vgmplayer.js',
  'docs/vgm_analyzer/upd7759_wasm.js','src/upd7759/upd7759.c',
  'docs/vgm_analyzer/multipcm_wasm.js','src/multipcm/multipcm.c',
  ...['mikey','upd7759','k007232','ga20','multipcm','x1_010','c352','rf5c68','c140','c219','k053260','k054539'].map(id=>'docs/vgm_analyzer/'+id+'_playback.js'),
  ...['rf5c164','ym3438'].flatMap(id=>['docs/js/'+id+'.js','docs/generated/'+id+'_wasm.js','docs/generated/'+id+'_wasm.wasm'])]) {
  sources[path]=createHash('sha256').update(await readFile(new URL(path,root))).digest('hex');
}
const report={schemaVersion:1,passed:true,sampleRate:44100,targetAmplitude,
  method:'One centered sustained PCM sine, Mikey square, µPD7759 ADPCM triangle or YM3438 carrier at full channel level, unity strip and master, 200 ms warmup and 400 ms capture. Stereo mean half peak-to-peak at 440 Hz sets the gain.',defaults,rows,sources};
if(process.argv[2]) await writeFile(process.argv[2],JSON.stringify(report,null,2)+'\n');
console.log(defaults);
