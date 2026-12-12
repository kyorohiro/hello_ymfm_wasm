// SPDX-License-Identifier: BSD-3-Clause
// Layout: https://github.com/vampirefrog/mdxtools/blob/master/docs/MDX.md
import {formatOpmVoice} from '../synth-cps1/opm.js';

const michikoTrailer=new TextEncoder().encode('Michiko');

function mdxHeader(bytes) {
  const titleEnd=bytes.findIndex((b,i)=>b===13 && bytes[i+1]===10 && bytes[i+2]===26);
  const bankEnd=bytes.indexOf(0,titleEnd+3);
  const base=bankEnd+1;
  if (titleEnd<0 || bankEnd<0 || bytes.length-base<20) throw Error('Incomplete MDX header.');
  const bank=new TextDecoder('shift_jis').decode(bytes.subarray(titleEnd+3,bankEnd));
  return {bank,base};
}

export function pdxName(name) {
  const leaf=name.split(/[\\/]/).pop().trim();
  return leaf && (/\.pdx$/i.test(leaf)?leaf:leaf+'.pdx');
}
export function mdxBankName(bytes) {return pdxName(mdxHeader(bytes).bank);}

export function readMdxLayout(bytes) {
  const {bank,base}=mdxHeader(bytes);
  const view=new DataView(bytes.buffer,bytes.byteOffset+base,bytes.length-base);
  const voiceOffset=view.getUint16(0);
  if (voiceOffset===0x6026) {
    const signature=String.fromCharCode(...bytes.subarray(base+4,base+12));
    const branch=view.getUint16(2);
    if ((branch===0x6032 && signature==='LZX 0.32') ||
        (branch===0x604a && signature==='LZX 0.42')) {
      throw Error(signature+' compressed MDX. Decompress the MDX before importing it.');
    }
  }
  const firstTrack=view.getUint16(2);
  const pcmOnly=voiceOffset===0 && firstTrack===20 && Boolean(bank);
  const start=pcmOnly ? view.byteLength : voiceOffset;
  const tracks=Math.min(start,firstTrack)>=34 ? 16 : 9;
  const tableEnd=2*(1+tracks);
  if (start<tableEnd || start>view.byteLength) throw Error('Invalid MDX voice offset.');
  let end=view.byteLength;
  const offsets=[];
  for (let i=1;i<=tracks;i++) {
    const track=view.getUint16(2*i);
    if (track<tableEnd || track>view.byteLength) throw Error('Invalid MDX track offset.');
    offsets.push(track);
    if (track>=start) end=Math.min(end,track);
  }
  const patches=new Map();
  const size=end-start;
  if (end===view.byteLength && size>=27 && size%27===michikoTrailer.length &&
      michikoTrailer.every((byte,i)=>bytes[base+end-michikoTrailer.length+i]===byte)) {
    end-=michikoTrailer.length;
  }
  if ((end-start)%27===1 && bytes[base+end-1]===0xff) end--;
  if ((end-start)%27) throw Error('Incomplete MDX voice.');
  for (let pos=start;pos<end;pos+=27) {
    const b=bytes.subarray(base+pos,base+pos+27);
    patches.set(b[0],b);
  }
  const boundaries=[...offsets,start,view.byteLength];
  const sequences=offsets.map(offset=>{
    const next=Math.min(...boundaries.filter(value=>value>offset),view.byteLength);
    return bytes.subarray(base+offset,base+next);
  });
  // ROT94 has no FM table. Its eight FM tracks end immediately (F1 00).
  if (pcmOnly && (sequences[8].length===0 ||
      !sequences.slice(0,8).every(t=>t[0]===0xf1 && t[1]===0))) {
    throw Error('Invalid MDX voice offset.');
  }
  return {bank,patches,sequences};
}

export function readMdx(bytes) {
  const {bank,patches}=readMdxLayout(bytes);
  const voices=[];
  for (const b of patches.values()) {
    const operators=[0,2,1,3].map(i=>({
      dt1:b[3+i]>>4&7,mul:b[3+i]&15,tl:b[7+i]&127,ks:b[11+i]>>6,ar:b[11+i]&31,
      am:Boolean(b[15+i]&128),d1r:b[15+i]&31,dt2:b[19+i]>>6,d2r:b[19+i]&31,
      d1l:b[23+i]>>4,rr:b[23+i]&15
    }));
    const stem='Voice '+b[0];
    const text=formatOpmVoice(stem,{algorithm:b[1]&7,feedback:b[1]>>3&7,keyMask:b[2]&15,
      pan:{left:true,right:true},operators},{frequency:0,amDepth:0,pmDepth:0,waveform:0},
      {enabled:false,frequency:0},'MDX');
    voices.push({stem,text});
  }
  return {bank,voices};
}

// PDX layout: https://hed0rah.github.io/audio_files_anatomy/pdx-anatomy.html
// Each bank has 96 offset/length pairs. Offsets are absolute file positions.
export const pdxSlotsPerBank=96;
export function readPdxLayout(bytes) {
  const bankSize=pdxSlotsPerBank*8;
  if (bytes.length<bankSize) throw Error('Incomplete PDX sample table.');
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.length);
  const samples=[];
  let dataStart=bytes.length,firstBankSamples=0;
  banks: for (let bank=0;bank<256;bank++) {
    const tableEnd=(bank+1)*bankSize;
    if (tableEnd>dataStart) break;
    for (let slot=bank*pdxSlotsPerBank;slot<tableEnd/8;slot++) {
      const offset=view.getUint32(slot*8),length=view.getUint32(slot*8+4);
      if (!length) continue;
      if (offset<tableEnd || offset+length>bytes.length) {
        if (!bank) throw Error('Invalid PDX sample '+slot+'.');
        // An older single-bank file can have padding before its samples.
        break banks;
      }
      dataStart=Math.min(dataStart,offset);
      samples.push({slot,bytes:bytes.subarray(offset,offset+length)});
    }
    if (!bank) firstBankSamples=samples.length;
    if (dataStart===tableEnd && samples.length) return {bankCount:bank+1,samples};
  }
  if (!firstBankSamples) throw Error('No ADPCM samples in the PDX banks.');
  return {bankCount:1,samples:samples.slice(0,firstBankSamples)};
}
export function readPdx(bytes) {return readPdxLayout(bytes).samples;}
