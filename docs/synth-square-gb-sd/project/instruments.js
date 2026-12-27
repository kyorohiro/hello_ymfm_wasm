// SPDX-License-Identifier: BSD-3-Clause
// An executed attack with shared project tables. No score or APU recording.
const format='tetorica-square-gb-instrument-1';
import {instrumentPath,destination} from './paths.js';
export {instrumentPath};

export function readInstrument(file,profile){
  const {path,data}=file;
  function check(ok){
    if(!ok)throw Error('Invalid '+profile+' instrument in '+path);
  }
  const value=JSON.parse(data);
  check(value?.format===format&&value.profile===profile&&value.attack);
  const n=value.attack;
  const uint=(v,max=255)=>check(Number.isInteger(v)&&v>=0&&v<=max);
  uint(n.ch,profile==='ffl3'?4:3);
  uint(n.call,0xffffffff);
  check(n.ch>0&&n.call>0);
  uint(n.address,65535);
  if(n.ch===3)uint(n.wave,32767);
  if(profile==='ffl1'||profile==='ffl3'){
    check([0,1,16,17].includes(n.pan));
    uint(n.level);
    if(profile==='ffl1'){
      check(Array.isArray(n.macros)&&n.macros.length===4);
      n.macros.forEach(id=>uint(id,63));
      check(n.panCursor?.base===n.macros[3]);
      uint(n.panCursor.pos);uint(n.panCursor.wait);
      uint(n.hi,7);uint(n.lo);uint(n.remaining,195);uint(n.attackTempo);
    }else{
      if(n.ch!==3)uint(n.env,32767);
      if(n.ch===4)uint(n.key,11);
      else uint(n.mod,32767);
      if(n.duty!==undefined)uint(n.duty);
    }
  }else{
    uint(n.pan,3);uint(n.vibrato,32767);
    uint(n.volume,n.ch===3?255:32767);
    if(n.ch!==3)uint(n.duty);
    if(n.delay!==undefined)uint(n.delay,0xffffffff);
  }
  return {...n,instrumentPath:path};
}

export function instrumentObject(profile,{instrumentPath,...attack},tables=[]){
  const value={format,profile,attack};
  readInstrument({path:'Keyboard',data:JSON.stringify(value)},profile);
  if(tables.length)value.tables=tables;
  return value;
}

export function instrumentFile(name,profile,attack){
  if(!name.trim()||name.split('/').includes('..'))throw Error('Enter a file name with letters or digits');
  const path=destination('/instruments/',name,'.json');
  if(!instrumentPath.test(path))throw Error('Reserved file name');
  if(profile==='ffl1'&&!attack.panCursor)throw Error('Extend the analysis window to include the attack');
  const file={path,data:JSON.stringify({format,profile,attack},null,2)};
  readInstrument(file,profile);
  return file;
}
