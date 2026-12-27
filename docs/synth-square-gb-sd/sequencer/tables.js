// SPDX-License-Identifier: BSD-3-Clause
import {assemble} from '../sequence_text.js';
import {readValue} from '../table_editor.js';

export const hex=(n,width=4)=>'$'+n.toString(16).padStart(width,'0').toUpperCase();

// Use the assembler's operand rules, including decimal addresses and labels.
export function reference(line,ch,resolveTable){
  const command=/^(\s*(?:[a-z_]\w*:\s*)?)(?:F_)?(VOLUME|WAVE|VIBRATO)\b/i;
  if(!command.test(line))return;
  let code;
  try{code=assemble(line.replace(command,'$1$2'),ch,0,null,{driver:true,resolveTable});}catch{return;}
  const [op,lo,hi]=code;
  if(op===0xe0&&ch===3)return {kind:'level',value:lo};
  const kind={224:'volume',228:'vibrato',232:'wave'}[op];
  if(kind)return {kind,address:lo|hi<<8};
}

export function tableView(bytes,patches,ch,ref,reads){
  const {kind,address}=ref,load=bytes[6]|bytes[7]<<8;
  function byte(pc){
    const offset=112+pc-load;
    if(pc<load||pc>=0x8000||offset>=bytes.length)throw Error('Table outside the GBS payload');
    return patches?.get(pc)??bytes[offset];
  }
  const visits=[],entries=[],seen=new Map();
  if(kind==='wave'){
    for(let i=0;i<32;i++){
      const pc=address+(i>>1),raw=byte(pc);
      entries.push({pc,raw,value:i%2?raw&15:raw>>4});
    }
  }
  // Never scan beyond the observed reads into unrelated neighboring data.
  for(const r of reads??[]){
    if(r.ch!==ch||(r.kind==='attack'?'volume':r.kind)!==kind||(r.base??r.address)!==address)continue;
    if(!seen.has(r.address)){
      const pc=r.address;
      seen.set(pc,entries.length);
      if(kind!=='wave'){
        const raw=byte(pc+1);
        entries.push({pc,raw,value:readValue(raw,kind==='volume'),duration:byte(pc)});
      }
    }
    visits.push({call:r.call,index:seen.get(r.address),kind:r.kind});
  }
  return {entries,visits};
}
