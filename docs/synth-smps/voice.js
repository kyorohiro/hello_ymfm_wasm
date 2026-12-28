// SPDX-License-Identifier: BSD-3-Clause
import {hex} from './driver.js';
import {readHex} from './project.js';

// [first byte, shift, field mask]. SMPS stores operators in YM register order.
export const commonFields={algorithm:[0,0,7],feedback:[0,3,7]};
export const operatorFields={
  dt:[1,4,7],multi:[1,0,15],tl:[21,0,127],rs:[5,6,3],ar:[5,0,31],
  am:[9,7,1],d1r:[9,0,31],d2r:[13,0,31],sl:[17,4,15],rr:[17,0,15]
};
export function voiceDraft(text,sonic1=false) {
  const slots=sonic1?[0,0,1,2,3]:[0,0,2,1,3];
  const bytes=readHex(text);
  if(bytes.length!==25) throw Error('Expected 25 bytes per FM voice.');
  const state=slots.map((slot,op)=>{
    const fields=op?operatorFields:commonFields;
    return Object.fromEntries(Object.entries(fields).map(([key,[offset,shift,mask]])=>
      [key,(bytes[offset+slot]>>shift)&mask]));
  });
  function edit(op,key,value) {
    const [offset,shift,mask]=(op?operatorFields:commonFields)[key];
    if(!Number.isInteger(value) || value<0 || value>mask) throw Error('Invalid '+key);
    const index=offset+slots[op];
    const next=(bytes[index]&~(mask<<shift))|(value<<shift);
    if(bytes[index]!==next) {
      bytes[index]=next;
      state[op][key]=value;
      let i=0;
      text=text.replace(/;[^\n]*|[0-9a-f]{2}/gi,token=>
        token.startsWith(';') || i++!==index ? token : hex(next));
    }
    return text;
  }
  return {state,edit,bytes};
}
