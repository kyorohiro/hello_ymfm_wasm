// SPDX-License-Identifier: BSD-3-Clause
// Project notation only. The driver consumes fixed-width records plus 00.
export const exampleEffect='CH1 5 00 80 82 40 86\nCH1 7 00 80 62 C0 86\nCH4 3 61 32\n';
export function compileEffect(text,profile,file='Scratch'){
  const sources={CH1:new Map(),CH4:new Map()};
  const data={CH1:[],CH4:[]},max=profile==='ffl1'?223:238;
  for(const [i,line] of text.split('\n').entries()){
    const row=line.split(';')[0].trim();
    if(!row)continue;
    const [ch,ticks,...args]=row.split(/\s+/);
    const fail=msg=>{throw Error('Line '+(i+1)+' · '+msg);};
    if(!Object.hasOwn(data,ch))fail('Expected CH1 or CH4');
    if(!/^\d+$/.test(ticks)||Number(ticks)<1||Number(ticks)>max)fail('Ticks must be 1–'+max);
    const width=ch==='CH1'?5:2;
    if(args.length!==width||args.some(v=>!/^([\da-f]{2})$/i.test(v)))fail('Expected '+width+' hex bytes');
    sources[ch].set(data[ch].length,{file,line:i+1,row});
    data[ch].push(Number(ticks),...args.map(v=>parseInt(v,16)));
    if(data[ch].length>=0x4000)fail('Stream too long');
  }
  if(!data.CH1.length&&!data.CH4.length)throw Error('Add a CH1 or CH4 record');
  const stream=ch=>data[ch].length||profile!=='ffl3'?
    {base:0,bytes:Uint8Array.of(...data[ch],0),sources:sources[ch]}:null;
  return {pulse:stream('CH1'),noise:stream('CH4')};
}
