// SPDX-License-Identifier: BSD-3-Clause
import {macroPointers} from '../driver/legend_apu.js';

export function macroAddress(tables,selector){
  const a=macroPointers[selector>>6]+2*(selector&63);
  tables.access('driver',a,2);
  return tables.bank[a]|tables.bank[a+1]<<8;
}

// Return a precise clickable span, including either byte of a pointer.
export function legendTableAt(tables,profile,ch,line,column){
  const tokens=Array.from(line.split(';')[0].matchAll(/[^,\s]+/g));
  const name=tokens.shift()?.[0].toUpperCase().replace(/^E_/,'');
  const args=tokens.map(([v])=>/^\$[\da-f]{1,2}$/i.test(v)?parseInt(v.slice(1),16):/^\d+$/.test(v)?Number(v):NaN);
  if(args.some(v=>!Number.isInteger(v)||v>255))return;
  function span(kind,i,address){
    const width=address===undefined?2:1;
    if(i+width>tokens.length)return;
    const from=tokens[i].index,last=tokens[i+width-1],end=last.index+last[0].length;
    if(column<from||column>end)return;
    const a=address??(args[i]|args[i+1]<<8),file=tables.find('driver',a);
    if(file)return {kind,path:file.path,offset:a-file.base,from,end};
  }
  if(!args.length)return;
  if(profile==='ffl1'){
    if(name==='WAVE')return span('wave',0,0x69bd+16*args[0]);
    if(name==='MACRO'&&args[0]<128)return span(args[0]<64?'volume':'vibrato',0,macroAddress(tables,args[0]));
  }else{
    if(name==='SETUP'){
      const i=ch===2?1:0;
      return span('vibrato',i)??(ch===3?span('wave',i+3):span('volume',i+2));
    }
    if(name==='ENVELOPE')return span('volume',0);
    if(name==='MODULATION')return span('vibrato',0);
    if(name==='WAVE')return span('wave',0);
  }
}
