// SPDX-License-Identifier: BSD-3-Clause
// Trace sites and command decoding. See SPEC.md for CPU sites and supported GBS revisions.
export const legendReaders={
  ffl1:{table:0x4635,channels:[1,2,3]},
  ffl3:{table:0x482f,channels:[2,1,3,4]}
};

export function legendObserver(profile){
  if(profile==='ffl3'){
    const sites=new Map([[0x420c,2],[0x4273,1],[0x42e6,3],[0x4345,4]]);
    return (history,i)=>sites.get(history[(i-1)&31]);
  }
  // I calls the same reader for commands and operands. Only the call
  // returning to $44ED fetches a command. Latch the active part on entry.
  let part=0;
  return (history,i,address)=>{
    if(address===0x44dc)part=[0,0x44c6,0x44ce,0x44d6].indexOf(history[(i-1)&31]);
    return part>0&&history[(i-1)&31]===0x45d0&&history[(i-22)&31]===0x44ec?part:0;
  };
}

function first(op){
  if(op===0x0f)return ['WAIT_0F',0];
  if(op<0xe0){
    const key=op>>4;
    return [(key===12?'REST':key===13?'HOLD':'NOTE +'+key)+' · length code '+(op&15),0];
  }
  if(op===0xe0)return ['TEMPO',1];
  if(op<0xf0)return ['LEVEL '+(op&15),0];
  if(op<=0xf4)return ['OCTAVE '+(op&15),0];
  if(op>=0xf9&&op<=0xfb)return ['COUNTER '+(op-0xf8),0];
  return ({0xf5:['CONTROL F5',1],0xf7:['MACRO',1],0xf8:['WAVE',1],
    0xfc:['REPEAT',2],0xfd:['JUMP IF ZERO',2],0xfe:['JUMP',2],0xff:['END',0]})[op]??['UNKNOWN',0];
}

function third(op,ch){
  if(op<0xe0){
    const key=op>>4;
    const label=key===12?'HOLD':key>12?'REST':ch===4?'NOISE '+key:'NOTE +'+key;
    return [label+' · length code '+(op&15),0];
  }
  if(op===0xff)return ['END',0];
  if(op<0xf0&&ch!==4)return [op<0xe8?'OCTAVE '+(op&7):'SHIFT code '+(op&7),0];
  const code=op&15; // Noise dispatches both E and F through the same table.
  switch(code){
    case 0:return ch===3?['WAVE LEVEL',1]:['ENVELOPE',2];
    case 1:return ['JUMP',2];
    case 2:return ['REPEAT',2];
    case 3:return ['COUNTER',1];
    case 4:if(ch!==4)return ['MODULATION',2];break;
    case 5:if(ch<=2)return ['DUTY',1];break;
    case 6:return ['STEREO',1];
    case 7:if(ch===2)return ['TEMPO',1];break;
    case 8:if(ch===3)return ['WAVE',2];break;
    case 9:return ['REPEAT 2',2];
    case 10:return ['COUNTER 2',1];
    case 11:return ['JUMP IF EQUAL',3];
    case 12:if(ch===2)return ['SKIP',1];break;
    case 14:if(ch!==4)return ['SETUP',ch===2?7:6];break;
  }
  return ['UNKNOWN',0];
}

export function legendInstruction(bytes,profile,ch){
  const [name,n]=(profile==='ffl1'?first:third)(bytes[0],ch);
  if(bytes.length<=n)throw Error('Truncated operand');
  const data=bytes.slice(0,n+1),args=Array.from(data.slice(1));
  const branch=/^(JUMP|REPEAT)/.test(name);
  if(branch)args.splice(-2,2,data[n-1]|data[n]<<8);
  return {pc:0,data,name,args,branch};
}
