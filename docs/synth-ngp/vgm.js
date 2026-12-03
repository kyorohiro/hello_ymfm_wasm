// SPDX-License-Identifier: BSD-3-Clause
import {CLOCK} from './t6w28.js';

export function parsePocketVgm(bytes){
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if(bytes.length<64||view.getUint32(0)!==0x56676d20)throw Error('Expected a VGM or VGZ file.');
  if(view.getUint32(12,true)!==(0xc0000000+CLOCK))throw Error('Expected a Neo Geo Pocket T6W28 VGM at 3.072 MHz.');
  const offset=view.getUint32(52,true);
  let pos=view.getUint32(8,true)>=0x150&&offset?52+offset:64;
  const eof=view.getUint32(4,true);
  const limit=eof?Math.min(4+eof,bytes.length):bytes.length;
  const events=[];
  const relativeLoop=view.getUint32(0x1c,true);
  const loopPos=relativeLoop?0x1c+relativeLoop:-1;
  let ticks=0,loop=null;
  while(pos<limit){
    if(pos===loopPos)loop={tick:ticks,cursor:events.length};
    const op=bytes[pos++];
    if(op===0x66)return {events:Float64Array.from(events),ticks,loop:loop&&loop.tick<ticks?loop:null};
    if(op===0x50||op===0x30){
      if(pos>=limit)break;
      events.push(ticks, (op===0x50?256:0)+bytes[pos++]);
    }else if(op===0x61){
      if(pos+2>limit)break;
      ticks+=view.getUint16(pos,true);pos+=2;
    }else if(op===0x62||op===0x63)ticks+=op===0x62?735:882;
    else if(op>=0x70&&op<=0x7f)ticks+=1+(op&15);
    else throw Error('Unsupported T6W28 VGM command 0x'+op.toString(16)+'.');
  }
  throw Error('Incomplete VGM command stream.');
}

export async function readPocketVgm(file){
  let bytes=new Uint8Array(await file.arrayBuffer());
  if(bytes[0]===31&&bytes[1]===139){
    const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    bytes=new Uint8Array(await new Response(stream).arrayBuffer());
  }
  return parsePocketVgm(bytes);
}
