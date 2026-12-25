// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {traceFlow,compilePulseFlow} from './flow.js';

// All three tracks run together, with different counters and independent branch targets.
function compare(start,legend,make){
  const tracks=[0x5002,0x5300,0x5400].map((base,i)=>{
    const ptr=offset=>[(base+offset)&255,(base+offset)>>8];
    const bytes=Uint8Array.from(make(ptr,i));
    const {rows,reason}=traceFlow(bytes,base,[2,1,3][i],legend?'ffl2':'ffa');
    assert.equal(reason,'END');
    return {bytes,rows};
  });
  const reads=[];
  const next=start([0xe7,128,...tracks[0].bytes],[],[],{
    pulse:tracks[1].bytes,wave:tracks[2].bytes,
    onRomRead(addr){
      if((addr>=0x5002&&addr<0x5100)||(addr>=0x5300&&addr<0x5500))reads.push(addr);
    }
  });
  next();
  const calls=[],writes=[];
  for(const [index,{rows}] of tracks.entries())for(const {call,pc,size,op} of rows){
    if(op<0xd0||op===0xff){
      const reg=op===0xff?[8,8,13][index]:[8,3,12][index];
      const values=writes[call]??=[];
      if(reg===12)values.push([12,0]);
      else values.push([reg,255],[reg+1,7]);
    }
    const row=calls[call]??=[];
    for(let j=0;j<size;j++)row.push(pc+j);
  }
  for(let call=1;call<=calls.length;call++){
    reads.length=0;
    const events=next();
    if(call<calls.length){
      const apu=events.filter(e=>e.register!==undefined).map(e=>[e.register,e.value]);
      // FFL II resets the APU before the first command (experiment E).
      assert.deepEqual(apu.slice(call===1&&legend?10:0),writes[call]??[],'APU PLAY '+call);
    }
    assert.deepEqual(reads,calls[call]??[],'Track reads on PLAY '+call+' input '+tracks[0].bytes);
  }
}

export function checkFlow(start,legend){
  let cases=0;
  const check=make=>{compare(start,legend,make);cases++;};
  check(ptr=>[0xe1,...ptr(4),0x8f,0xbf,0xff]);
  check(ptr=>[0xeb,0,...ptr(5),0x8f,0xbf,0xff]);
  check(ptr=>[0xe3,3,0xe3,2,0xbf,0xe2,...ptr(4),0xeb,0,...ptr(13),0x8f,0xbf,0xff]);
  check(ptr=>[0xe1,...ptr(4),0xff,0xe1,...ptr(3)]);
  check(ptr=>[0xe3,3,0xbf,0xeb,1,...ptr(10),0xe2,...ptr(2),0xff]);
  check(ptr=>[0xe3,5,0xcf,0xe2,...ptr(2),0xff]);
  for(let n=0;n<256;n++){
    check((ptr,i)=>[0xe3,(n+i)&255,0xbf,0xe2,...ptr(2),0xeb,0,...ptr(10),0x8f,0xff]);
    for(const diff of [0,1,-1]){
      check((ptr,i)=>[0xe3,(n+i)&255,0xeb,(n+i+diff)&255,...ptr(7),0xbf,
        0xeb,(n+i)&255,...ptr(12),0x8f,0x9f,0xff]);
    }
  }
  return cases;
}

function comparePulse(start,legend,bytes,level,pitch){
  const prefix=[0xe7,128,0xe0,0,81,0xe4,0,82,0xd3,0xe5,128];
  const base=0x5000+prefix.length;
  const flow=traceFlow(Uint8Array.from(bytes),base);
  const calls=compilePulseFlow(flow,{
    volume:{address:0x5100,bytes:Uint8Array.from(level)},
    vibrato:{address:0x5200,bytes:Uint8Array.from(pitch)}});
  const expected=calls.map(()=>[]),reads=[];
  for(const {call,pc,size} of flow.rows)
    for(let i=0;i<size;i++)expected[call].push(pc+i);
  const next=start([...prefix,...bytes],level,pitch,{
    pulse:[15,15],wave:[15,15],
    onRomRead(addr){if(addr>=base&&addr<base+bytes.length)reads.push(addr);}
  });
  calls[1].unshift([6,128]);
  if(legend)calls[1].unshift([8,255],[9,7]);
  next();
  for(let i=1;i<calls.length;i++){
    reads.length=0;
    const writes=next().filter(e=>(e.register>=6&&e.register<=9)||(e.register>=20&&e.register<=22)).map(e=>[e.register,e.value]);
    const label='PLAY '+i+' fragment '+bytes;
    assert.deepEqual(reads,expected[i],label);
    assert.deepEqual(writes,calls[i],label);
  }
}

export function checkPulseFlow(start,legend){
  const base=0x500b;
  const ptr=offset=>[(base+offset)&255,(base+offset)>>8];
  let cases=0;
  function compare(bytes,level,pitch){
    comparePulse(start,legend,bytes,level,pitch);
    cases++;
  }
  const level=[1,242,1,146,0,0,81],pitch=[3,128,1,127,0,0,82];
  compare([0xe3,3,0x80,0xeb,1,...ptr(10),0xe2,...ptr(2),255],level,pitch);
  for(const [vol,vib] of [[level,pitch],[[2,242,1,146,4,82,0,0,81],[1,1,3,2,2,3,0,0,82]]])
    for(const n of [2,3,5])for(const k of [0,1,2])
      for(const key of [0,14,15])for(const length of [8,9,11,12])
        compare([0x90,0xe3,n,length*16+key,0xeb,k,...ptr(11),0xe2,...ptr(3),
          0xe1,...ptr(15),0x8f,0x9e,255],vol,vib);
  return cases;
}

// Exercise each reachable base pitch twice, including a coincident table update.
export function checkPitch(start,legend){
  const level=[1,130,1,98,0,0,81],pitch=[1,1,1,255,0,0,82];
  let cases=0;
  function check(bytes){
    comparePulse(start,legend,bytes,level,pitch);
    cases++;
  }
  check([0xd0,0xe3,3,0xd8,0x90,0xe2,0x0e,0x50,255]);
  check([0xd2,0x90,0xd8,0x90,0x9c,255]);
  for(let octave=0;octave<=7;octave++){
    for(let key=0;key<=13&&12*octave+key<=84;key++)
      check([208+octave,144+key,144+key,255]);
    for(let distance=1;distance<=4;distance++){
      if(octave+distance<=7)check([208+octave,144,215+distance,144,144,255]);
      if(octave>=distance)check([208+octave,144,219+distance,144,144,255]);
    }
  }
  return cases;
}

// Experiment J. Isolate pitch wrap from coincident volume retriggers,
// then check for early cuts before four different note boundaries.
export function checkPulseLimits(start,legend){
  let wrap=0,gate=0;
  for(const octave of [0xd0,0xd7])for(let raw=0;raw<256;raw++){
    comparePulse(start,legend,[octave,0x80,255],[255,240],[1,raw,1,0,1,raw,255,0]);
    wrap++;
  }
  for(let code=0;code<=12;code++){
    for(const tail of [[],[0x90],[0x9e],[0x9f]]){
      for(const level of [[255,240],[255,17],[4,240,255,0],[4,240,255,240]]){
        comparePulse(start,legend,[code<<4,...tail,255],level,[255,0]);
        gate++;
      }
    }
  }
  return {wrap,gate};
}

// Experiment K. Keep CH3 waiting and compare every pulse register,
// including NR10, through the later of the two END commands.
export function checkPair(start,legend){
  const prefix=[0xe0,0,81,0xe4,0,82,0xd3];
  let cases=0;
  function compare(one,two,raw=255){
    const level=[1,242,1,146,0,0,81],pitch=[1,raw,1,1,0,0,82];
    one=[0xe5,128,...one];
    two=[0xe5,128,...two];
    const calls=compilePulseFlow(traceFlow(Uint8Array.from(two),0x5009),{
      volume:{address:0x5100,bytes:Uint8Array.from(level)},
      vibrato:{address:0x5200,bytes:Uint8Array.from(pitch)}
    },traceFlow(Uint8Array.from(one),0x5307));
    const next=start([0xe7,128,...prefix,...two],level,pitch,{
      pulse:[...prefix,...one],wave:[15,15,15]});
    if(legend)calls[1].unshift([0,0],[3,255],[8,255],[4,7],[9,7]);
    next();
    for(let i=1;i<calls.length;i++){
      const writes=next().filter(e=>e.register<=9).map(e=>[e.register,e.value]);
      assert.deepEqual(writes,calls[i],'PLAY '+i+' CH1 '+one+' CH2 '+two);
    }
    cases++;
  }
  for(let d=0;d<256;d++)
    compare([0x90,0xe5,d,0x9e,255],[0x90,0xe5,255-d,0x90,255]);
  for(let o=0;o<=7;o++)for(let k=0;k<14&&o*12+k<=84;k++){
    for(const raw of [128,127])compare([208+o,144+k,144+k,255],[0x80,0x9e,255],raw);
  }
  for(let a=0;a<13;a++)for(let b=0;b<13;b++)for(const tail of [0x90,0x9e,0x9f]){
    compare([a<<4,tail,0x9e,255],[b<<4,0x90,255]);
  }
  compare([0xd2,0xe3,3,0x80,0xe2,12,83,255],[0xe3,3,0x80,0xeb,1,21,80,0xe2,13,80,255]);
  return cases;
}

function compareThree(start,legend,bytes,two,one,pitch=[1,255,1,1,0,0,82],level=[1,242,1,146,0,0,81]){
  const bank=Uint8Array.from({length:32},(_,i)=>(i*37+5)&255);
  const settings={volume:{address:0x5100,bytes:Uint8Array.from(level)},
    vibrato:{address:0x5200,bytes:Uint8Array.from(pitch)},wave:{address:0x5500,bytes:bank}};
  const prefix=[0xe0,0,81,0xe4,0,82,0xd3];
  const calls=compilePulseFlow(traceFlow(Uint8Array.from(two),0x5009),settings,
    traceFlow(Uint8Array.from(one),0x5307),traceFlow(Uint8Array.from(bytes),0x5404,3));
  if(legend)calls[1].unshift([0,0],[3,255],[8,255],[11,255],[13,255],[4,7],[9,7],[14,7],[17,0],[19,128]);
  const next=start([231,128,...prefix,...two],level,pitch,{
    pulse:[...prefix,...one],wave:[228,0,82,211,...bytes],waveBank:bank});
  next();
  for(let i=1;i<calls.length;i++){
    const writes=next().filter(e=>e.register!==undefined).map(e=>[e.register,e.value]);
    assert.deepEqual(writes,calls[i],'PLAY '+i+' CH3 '+bytes);
  }
}

export function checkWave(start,legend){
  let count=0;
  function check(bytes,raw=255){
    const two=[0xe5,128,0x80,0x9e,255],one=[0xe5,64,0xd2,0x90,0x90,255];
    compareThree(start,legend,bytes,two,one,[1,raw,1,1,0,0,82]);
    count++;
  }
  for(let v=0;v<256;v++)check([232,0,85,224,v,144,232,16,85,145,255]);
  for(let o=0;o<=7;o++)for(let k=0;k<14&&o*12+k<=84;k++)
    for(const raw of [128,127])check([224,64,232,0,85,208+o,144+k,158,255],raw);
  for(let a=0;a<13;a++)for(const b of [144,158,159])
    check([232,0,85,224,32,a<<4,b,158,255]);
  return count;
}

// All ordered pairs of 3-channel routes, during sustained notes.
// Write each target twice to catch drivers that suppress repeated writes.
export function checkStereo(start,legend){
  let count=0;
  for(let from=0;from<64;from++)for(let to=0;to<64;to++){
    function track(shift,...setup){
      const a=(from>>shift)&3,b=(to>>shift)&3;
      return [...setup,230,a,144,230,b,230,b,158,255];
    }
    compareThree(start,legend,track(4,232,0,85,224,64),track(2,229,128),track(0,229,64));
    count++;
  }
  return count;
}

// Experiment N. Distinct offsets identify the table, cursor and remaining hold.
export function checkVibratoSwitch(start,legend){
  let count=0;
  for(let length=0;length<13;length++)for(const duration of [1,2,5,17]){
    const pitch=[duration,1,1,2,0,0,82,1,10,2,20,0,7,82];
    for(const action of [144,158,159])for(const change of [
      [228,7,82],[228,0,82],[228,7,82,228,0,82],[228,0,82,228,7,82]
    ]){
      const body=[length<<4,...change,action,0x8e,0x90,255];
      compareThree(start,legend,[232,0,85,224,64,...body],[229,128,...body],[229,64,...body],pitch);
      count++;
    }
  }
  for(let mask=0;mask<8;mask++){
    const part=bit=>[144,...(mask&bit?[228,7,82]:[]),0x8e,255];
    compareThree(start,legend,[232,0,85,224,64,...part(4)],
      [229,128,...part(2)],[229,64,...part(1)],[3,255,1,1,0,0,82,1,248,1,8,0,7,82]);
    count++;
  }
  return count;
}

// Experiment O. Distinct NR12 / NR22 values identify each volume cursor.
export function checkVolumeSwitch(start,legend){
  let count=0;
  const wave=[232,0,85,224,64,0x90,0x9e,255];
  const pitch=[1,255,1,1,0,0,82,1,248,1,8,0,7,82];
  for(let length=0;length<13;length++)for(const duration of [1,2,5,17]){
    const level=[duration,240,1,160,0,0,81,1,80,2,64,0,7,81];
    for(const action of [144,158,159])for(const change of [
      [224,7,81],[224,0,81],[224,7,81,224,0,81],[224,0,81,224,7,81],
      [224,7,81,228,7,82],[228,7,82,224,7,81]
    ]){
      const body=[length<<4,...change,action,0x8e,0x90,255];
      compareThree(start,legend,wave,[229,128,...body],[229,64,...body],pitch,level);
      count++;
    }
  }
  for(let value=0;value<256;value++)for(let mask=0;mask<4;mask++){
    const part=bit=>[229,128,144,...(mask&bit?[224,7,81]:[]),158,144,255];
    const level=[1,242,1,146,0,0,81,1,value,2,64,0,7,81];
    compareThree(start,legend,wave,part(2),part(1),pitch,level);
    count++;
  }
  return count;
}

export function checkNested(start,legend){
  let count=0;
  const check=make=>{compare(start,legend,make);count++;};
  check(ptr=>[0xbf,0xe9,...ptr(0),0xff]);
  for(let n=0;n<256;n++){
    check((ptr,i)=>[0xea,(n+i)&255,0xbf,0xe9,...ptr(2),0xff]);
    check((ptr,i)=>[0xe3,(n+i)&255,0xea,(n+i+1)&255,0xeb,(n+i)&255,...ptr(9),0x8f,0xbf,0xff]);
  }
  for(const [outer,inner] of [[0xea,0xe3],[0xe3,0xea]])
    for(let a=1;a<=5;a++)for(let b=1;b<=5;b++){
      check((ptr,i)=>[outer,a+i,inner,b,0xbf,inner-1,...ptr(4),outer-1,...ptr(2),0xff]);
    }
  return count;
}

// Stop at the table read, before an out-of-table target can run.
export function checkSweep(start,legend){
  const table=legend?0x45ab:0x45c7;
  const boundary=Symbol('dispatch');
  const init=[0xe0,0,81,0xe4,0,82,0xd3];
  const make=(part,onRomRead)=>start([0xe7,128,...init,0x00,255],[255,130],[255,0],
    {pulse:[...init,...part],onRomRead});
  for(let op=0xe0;op<0xff;op++){
    let armed=false;
    const next=make([op],addr=>{
      if(addr===0x5307)armed=true;
      if(armed&&addr>=table&&addr<table+32){
        assert.equal(addr,table+2*(op&15));
        throw boundary;
      }
    });
    next();
    assert.throws(next,e=>e===boundary);
  }
  const nr10=events=>events.filter(e=>e.register===0).map(e=>e.value);
  let count=0;
  function check(part){
    let reached=false;
    const next=make([...part,0x90,255],addr=>{if(addr===0x5307)reached=true;});
    assert.deepEqual(nr10(next()),[0]);
    for(let i=1;i<=40;i++)assert.deepEqual(nr10(next()),i===1&&legend?[0]:[],part.join(','));
    assert(reached);
    count++;
  }
  for(let op=0;op<0xe0;op++)check([op]);
  for(const part of [[0xe0,0,81],[0xe1,10,83],[0xe3,1,0xe2,12,83],[0xe4,0,82],
      [0xe5,128],[0xe6,3],[0xea,1,0xe9,12,83],[0xeb,0,11,83],[255]]){
    check(part);
  }
  return count;
}
