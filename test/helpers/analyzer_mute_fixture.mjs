// Two sustained voices with separate fundamentals. All waveforms are synthesized.
export function analyzerMuteFixture(chip){
  const header=Buffer.alloc(256),commands=[];
  header.write('Vgm ');header.writeUInt32LE(0x171,8);header.writeUInt32LE(0xcc,0x34);
  const clock=(offset,hz)=>header.writeUInt32LE(hz,offset);
  const write=(cmd,reg,value)=>commands.push(cmd,reg,value);
  if(chip==='ym2151'){
    clock(0x30,3579545);
    for(const ch of [0,1]){
      write(0x54,0x20+ch,0xc7);write(0x54,0x28+ch,ch?0x50:0x3a);
      for(let op=0;op<4;op++){
        const slot=8*op+ch;
        write(0x54,0x40+slot,1);write(0x54,0x60+slot,32);write(0x54,0x80+slot,31);
      }
      write(0x54,8,0x78+ch);
    }
  }else if(['ym3526','ym3812','ymf262'].includes(chip)){
    const [cmd,offset,hz]={ym3526:[0x5b,0x54,3579545],ym3812:[0x5a,0x50,3579545],ymf262:[0x5e,0x5c,14318180]}[chip];
    clock(offset,hz);
    for(const ch of [0,1]){
      for(const slot of [ch,ch+3]){
        write(cmd,0x20+slot,0x21);write(cmd,0x40+slot,0x10);
        write(cmd,0x60+slot,0xf0);write(cmd,0x80+slot,0x0f);
      }
      const fnum=ch?730:290;
      write(cmd,0xc0+ch,0x31);write(cmd,0xa0+ch,fnum&255);write(cmd,0xb0+ch,0x30+(fnum>>8));
    }
  }else if(chip==='ym2413'){
    clock(0x10,3579545);
    for(const ch of [0,1]){
      const fnum=ch?365:145;
      write(0x51,0x30+ch,0x83);write(0x51,0x10+ch,fnum&255);write(0x51,0x20+ch,0x18+(fnum>>8));
    }
  }else if(chip==='nes'){
    clock(0x84,1789773);write(0xb4,21,3);
    for(const ch of [0,1]){
      const period=ch?201:507;
      write(0xb4,4*ch,0xb8);write(0xb4,2+4*ch,period&255);write(0xb4,3+4*ch,period>>8);
    }
  }else if(chip==='gameboy'){
    clock(0x80,4194304);write(0xb3,22,128);write(0xb3,20,0x77);write(0xb3,21,0x33);
    for(const ch of [0,1]){
      const freq=ch?1811:1452;
      write(0xb3,1+5*ch,128);write(0xb3,2+5*ch,0xa0);
      write(0xb3,3+5*ch,freq&255);write(0xb3,4+5*ch,128+(freq>>8));
    }
  }else if(chip==='ay8910'||chip==='msx'){
    clock(0x74,1789773);
    if(chip==='msx'){
      clock(0x58,3579545);
      // High tone on Y8950 CH1, low tone on AY A so a chip-routing error is audible.
      for(const slot of [0,3]){
        write(0x5c,0x20+slot,0x21);write(0x5c,0x40+slot,16);
        write(0x5c,0x60+slot,0xf0);write(0x5c,0x80+slot,0x0f);
      }
      write(0x5c,0xc0,1);write(0x5c,0xa0,0xda);write(0x5c,0xb0,0x32);
    }
    write(0xa0,7,0x3c);
    for(const ch of chip==='msx'?[0]:[0,1]){
      const period=ch?202:508;
      write(0xa0,ch*2,period&255);write(0xa0,ch*2+1,period>>8);write(0xa0,8+ch,12);
    }
  }else throw Error('Unknown mute fixture '+chip);
  commands.push(...Array(1200).fill(0x62),0x66);
  header.writeUInt32LE(20*44100,0x18);
  const buffer=Buffer.concat([header,Buffer.from(commands)]);
  buffer.writeUInt32LE(buffer.length-4,4);
  return buffer;
}
