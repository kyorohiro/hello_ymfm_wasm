// SPDX-License-Identifier: BSD-3-Clause
import {macroPointers} from '../driver/legend_apu.js';
import {tablePath,tableText} from './files.js';

// Resize only one duration/value stream. Preserve the destination entry if it
// moves. Deleting that entry selects its successor (or the new last entry).
export function resizeStep(bytes,base,first,index,delta){
  const data=Array.from(bytes);
  let end=0;
  while(end<data.length&&data[end])end+=2;
  const count=end/2;
  if(end>data.length||!Number.isInteger(index)||index<0||index>=count||![1,-1].includes(delta))throw Error('Invalid step');
  if(count+delta<1)throw Error('Keep at least one step');
  if(first&&2*(count+delta)>252)throw Error('Macro too long');
  const missing=end===data.length;
  if(!missing&&data.length!==end+(first?2:3))throw Error("Incomplete loop");
  const target=missing?0:first?data[end+1]:(data[end+1]|data[end+2]<<8)-base;
  if(target<0||target%2||target>=end)throw Error('Jump outside this section · edit in Files');
  let loop=target/2;
  data.length=end;
  if(delta>0){
    data.splice(index*2+2,0,data[index*2],data[index*2+1]);
    if(loop>index)loop++;
  }else{
    data.splice(index*2,2);
    if(loop>index||loop===count-1&&loop===index)loop--;
  }
  const dest=base+2*loop;
  return Uint8Array.from([...data,0,...(first?[2*loop]:[dest&255,dest>>8])]);
}

// Allocate copies in unused Project table space. The live preview and the
// saved instrument use the same addresses. Never relocate existing tables.
export function planCopies(note,{tables,profile},edits){
  const first=profile==='ffl1',third=profile==='ffl3';
  const attack={...note},bank=tables.bank.slice(),files=[],regions=[...tables.files];
  const free=(base,end)=>!regions.some(f=>base<f.end&&end>f.base);
  function put(role,base,bytes){
    const kind=first||third?'driver':role;
    const path=tablePath(kind,role+'_copy_'+base.toString(16));
    files.push({path,data:tableText(base,bytes)});
    regions.push({kind,path,base,end:base+bytes.length});
    bank.set(bytes,base);
  }
  for(const [kind,{base,bytes}] of edits){
    let at=0x4000;
    for(const f of [...regions].sort((a,b)=>a.base-b.base)){
      if(at+bytes.length<=f.base)break;
      at=Math.max(at,f.end);
    }
    if(at+bytes.length>bank.length)throw Error('No free table space');
    const copy=bytes.slice();
    if(kind!=='wave'){
      let i=0;
      while(i<copy.length&&copy[i])i+=2;
      if(i+(first?2:3)!==copy.length)throw Error('Incomplete '+kind+' · add a loop before copying');
      const target=copy[i+1]|copy[i+2]<<8;
      if(!first&&target>=base&&target<base+i){
        const dest=at+target-base;
        copy.set([dest&255,dest>>8],i+1);
      }
    }
    put(kind,at,copy);
    if(first&&kind!=='wave'){
      const slot=kind==='volume'?0:1,start=macroPointers[slot];
      const limit=slot===0?macroPointers[1]:macroPointers[3];
      let p=start;
      while(p+1<limit&&!free(p,p+2))p+=2;
      if(p+1>=limit)throw Error('No unused '+kind+' macro pointer');
      put('pointer',p,[at&255,at>>8]);
      attack.macros=attack.macros.slice();
      attack.macros[slot]=(p-start)/2;
    }else attack[third?{volume:'env',vibrato:'mod',wave:'wave'}[kind]:kind]=at;
  }
  const added=regions.slice(tables.files.length);
  const access=(kind,a,n,...args)=>{
    if(added.some(f=>f.kind===kind&&a>=f.base&&a+n<=f.end))return;
    tables.access(kind,a,n,...args);
  };
  return {attack,files,tables:{...tables,bank,access}};
}
