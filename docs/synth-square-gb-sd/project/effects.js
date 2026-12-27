// SPDX-License-Identifier: BSD-3-Clause
// Project notation only. The driver consumes fixed-width records plus 00.
export const exampleEffect='CH1 5 00 80 82 40 86\nCH1 7 00 80 62 C0 86\nCH4 3 61 32\n';
export function* effectLines(text){
  for(const [i,line] of text.split('\n').entries()){
    const row=line.split(';')[0].trim();
    if(!row)continue;
    const [ch,ticks,...args]=row.split(/\s+/);
    yield {i,row,ch,ticks,args};
  }
}

export function compileEffect(text,profile,file='Scratch'){
  const loops={},ended=new Set(),first=profile==='ffl1';
  const sources={CH1:new Map(),CH4:new Map()};
  const data={CH1:[],CH4:[]},max=profile==='ffl1'?223:238;
  for(const {i,row,ch,ticks,args} of effectLines(text)){
    const fail=msg=>{throw Error('Line '+(i+1)+' · '+msg);};
    if(!Object.hasOwn(data,ch))fail('Expected CH1 or CH4');
    if(ended.has(ch))fail('Record after END');
    const bytes=data[ch];
    if(ticks==='INCOMPLETE')fail('GBS ends before the end of this effect');
    if(ticks==='END'&&!args.length){
      if(loops[ch])fail('Unclosed LOOP');
      ended.add(ch);
      continue;
    }
    if(ticks==='LOOP'){
      if(loops[ch])fail('Nested LOOP');
      const forever=args[0]==='FOREVER'&&profile==='ffa';
      if(args.length!==1||(!forever&&!/^([1-9]|1[0-5]|256)$/.test(args[0])))fail('Expected LOOP 1–15 or 256');
      bytes.push((first?224:240)|(forever?4:Number(args[0])&15));
      loops[ch]={start:bytes.length,forever};
    }else if(ticks==='ENDLOOP'&&!args.length){
      const loop=loops[ch];
      if(!loop||loop.start===bytes.length)fail('Expected a nonempty LOOP');
      const target=loop.start-Number(loop.forever);
      bytes.push(first?240:239,target&255,target>>8);
      delete loops[ch];
      if(loop.forever)ended.add(ch);
    }else{
      if(!/^\d+$/.test(ticks)||Number(ticks)<1||Number(ticks)>max)fail('Ticks must be 1–'+max);
      const width=ch==='CH1'?5:2;
      if(args.length!==width||args.some(v=>!/^([\da-f]{2})$/i.test(v)))fail('Expected '+width+' hex bytes');
      sources[ch].set(data[ch].length,{file,line:i+1,row});
      data[ch].push(Number(ticks),...args.map(v=>parseInt(v,16)));
    }
    if(data[ch].length>=0x4000)fail('Stream too long');
  }
  if(loops.CH1||loops.CH4)throw Error('Unclosed LOOP');
  if(!ended.size&&!data.CH1.length&&!data.CH4.length)throw Error('Add a CH1 or CH4 record');
  const stream=ch=>ended.has(ch)||data[ch].length||profile!=='ffl3'?
    {base:0,bytes:Uint8Array.of(...data[ch],0),sources:sources[ch]}:null;
  return {pulse:stream('CH1'),noise:stream('CH4')};
}
