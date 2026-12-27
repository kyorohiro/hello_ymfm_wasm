// SPDX-License-Identifier: BSD-3-Clause
// Original test tones. Addresses fixed by the reader are kept separate
// from the user-editable data placed at $5000 and above.
export function legendTemplate(profile){
  const first=profile==='ffl1';
  const word=n=>[n&255,n>>8];
  const tables=[];
  function add(name,address,bytes){tables.push({name,address,bytes});}
  const periods=Array.from({length:first?60:85},(_,key)=>{
    const hz=440*2**((key-33)/12);
    const period=Math.max(0,Math.min(2047,Math.round(2048-131072/hz)));
    return word(period|(first?0:0x8000));
  }).flat();
  add('periods',first?0x4412:0x4114,periods);
  const jump=a=>first?[0,0]:[0,...word(a)];
  add('volume_lead',0x5000,[10,0xb2,18,0x72,...jump(0x5000)]);
  add('vibrato_lead',0x5100,[3,0,3,3,3,0,3,253,...jump(0x5100)]);
  add('wave_triangle',first?0x69bd:0x5200,
    Array.from({length:16},(_,i)=>i<8?34*i+1:254-34*(i-8)));
  const parts={};
  function channel(ch,...lines){
    parts[ch]={base:0x5400+ch*0x400,text:[...lines,'END'].join('\n')};
  }
  if(first){
    add('levels',0x43ea,Array.from({length:16},(_,i)=>i===0?0:i<5?96:i<10?64:32));
    add('volumePointer',0x6870,word(0x5000));
    add('pitchPointer',0x68d3,word(0x5100));
    add('dutyPointer',0x69ae,word(0x5200));
    add('panPointer',0x692f,word(0x5300));
    add('duty_square',0x5200,[0xbf,0,0]);
    add('pan_center',0x5300,[0xff,0,0]);
    channel(1,'TEMPO 60','LEVEL 12','MACRO volume_lead','MACRO vibrato_lead','MACRO duty_square','OCTAVE 2','NOTE 0, 2');
    channel(2);
    channel(3,'WAVE wave_triangle','LEVEL 10','OCTAVE 3','REST 2','NOTE 0, 2');
  }else{
    add('noise',0x4619,[0x54,0x44,0x34,0x24,0x14,4,0x5b,0x4b,0x3b,0x2b,0x1b,0xb]);
    channel(1,'DUTY $80','ENVELOPE volume_lead','MODULATION vibrato_lead','OCTAVE 2','NOTE 0, 3');
    channel(2,'TEMPO 128');
    channel(3,'WAVE wave_triangle','WAVE_LEVEL $40','MODULATION vibrato_lead','OCTAVE 3','REST 3','NOTE 0, 3','REST 15');
    channel(4,'ENVELOPE volume_lead','REST 1','NOISE 3, 8');
  }
  return {parts,tables};
}
