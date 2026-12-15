// SPDX-License-Identifier: BSD-3-Clause
// Layout: https://github.com/vampirefrog/mdxtools/blob/master/docs/MDX.md
import {formatOpmVoice} from '../synth-cps1/opm.js';
import {unpackX68Lzx} from './lzx.js';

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

// In LAPUTA00 the first level-0 LH1 header starts on the last voice's RR byte.
// Validate member boundaries through the archive terminator without unpacking.
function hasLh1Trailer(score, offset) {
  const view=new DataView(score.buffer,score.byteOffset,score.byteLength);
  const first=offset;
  while (offset+24<=score.length) {
    const size=score[offset];
    const data=offset+2+size;
    if (score[offset+2]!==0x2d || score[offset+3]!==0x6c || score[offset+4]!==0x68 ||
        score[offset+5]!==0x31 || score[offset+6]!==0x2d || score[offset+20]!==0 ||
        size!==22+score[offset+21] || data>score.length) return false;
    let sum=0;
    for (let i=offset+2;i<data;i++) sum+=score[i];
    if ((sum&255)!==score[offset+1]) return false;
    offset=data+view.getUint32(offset+7,true);
  }
  return offset>first && offset+2===score.length && score[offset]===0 && score[offset+1]===0xff;
}

export function readMdxLayout(bytes) {
  const {bank,base}=mdxHeader(bytes);
  const score=unpackX68Lzx(bytes.subarray(base));
  if (score.length<20) throw Error('Incomplete MDX score.');
  const view=new DataView(score.buffer,score.byteOffset,score.length);
  const voiceOffset=view.getUint16(0);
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
  if (end===score.length) {
    for (let last=start+26;last<end;last+=27) {
      if (score[last+2]===0x2d && hasLh1Trailer(score,last)) {
        end=last+1;
        break;
      }
    }
  }
  const size=end-start;
  if (end===view.byteLength && size>=27 && size%27===michikoTrailer.length &&
      michikoTrailer.every((byte,i)=>score[end-michikoTrailer.length+i]===byte)) {
    end-=michikoTrailer.length;
  }
  if ((end-start)%27===1 && score[end-1]===0xff) end--;
  const remainder=(end-start)%27;
  if (remainder && (end!==score.length || ![23,25,26].includes(remainder))) throw Error('Incomplete MDX voice.');
  const completeEnd=end-remainder;
  for (let pos=start;pos<completeEnd;pos+=27) {
    const b=score.subarray(pos,pos+27);
    patches.set(b[0],b);
  }
  if (remainder) {
    // A short tail can also be track data or a footer. Only recover the
    // 23/25-byte forms with a distinct voice ID and an active operator mask.
    const mask=score[completeEnd+2];
    if (remainder!==26 && (patches.has(score[completeEnd]) || mask===0 || mask>15)) {
      throw Error('Incomplete MDX voice.');
    }
    // The missing bytes are trailing D1L/RR registers.
    const last=new Uint8Array(27);
    last.set(score.subarray(completeEnd,end));
    patches.set(last[0],last);
  }
  const boundaries=[...offsets,start,view.byteLength];
  const sequences=offsets.map(offset=>{
    const next=Math.min(...boundaries.filter(value=>value>offset),view.byteLength);
    return score.subarray(offset,next);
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
// Extended banks use 96 offset/length pairs. Sample offsets are absolute.
export const pdxSlotsPerBank=96;
// Truncated single-bank files retain consecutive lengths. Some writers pin
// subsequent offsets to EOF. Verify the entire table before extending it.
function restorePdxTail(bytes,view) {
  let next=pdxSlotsPerBank*8,end=next;
  for (let slot=0;slot<pdxSlotsPerBank;slot++) {
    const offset=view.getUint32(slot*8),length=view.getUint32(slot*8+4);
    if (!length) continue;
    if (offset!==next && !(offset===bytes.length && next>bytes.length)) return null;
    next=offset+length;
    end=Math.max(end,next);
  }
  if (end<=bytes.length || end>16*1024*1024) return null;
  const restored=new Uint8Array(end);
  restored.set(bytes);
  return restored;
}
const emuBankLabel=new TextEncoder().encode('E-mu SYSTEMS \0\0\0');

// These banks use otherwise unused leading slots for a label or document.
function pdxPrefixSize(bytes,view) {
  const bankSize=pdxSlotsPerBank*8;
  if (bytes.length<bankSize) return 0;
  if (view.getUint32(0)===4 && view.getUint32(4)===0xf0390000) return 8;
  if (emuBankLabel.every((byte,i)=>byte===bytes[i])) return 16;

  // ABC.PDX stores a DOS text document in bank 0 and its samples in bank 1.
  if (bytes.length<2*bankSize || bytes[0]<32) return 0;
  const header=bytes.subarray(0,bankSize);
  const eof=header.indexOf(0x1a);
  if (eof<2 || header[eof-2]!==13 || header[eof-1]!==10) return 0;
  if (header.subarray(0,eof).some(b=>b<32 && b!==9 && b!==10 && b!==13)) return 0;
  return header.subarray(eof+1).every(b=>b===0) ? bankSize : 0;
}

export function readPdxLayout(input) {
  const bytes=unpackX68Lzx(input);
  const bankSize=pdxSlotsPerBank*8;
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.length);
  // A compact single bank ends at its lowest nonempty sample offset.
  // Sample offsets need not be in slot order (RX_15 starts at slot 1).
  const prefix=pdxPrefixSize(bytes,view);
  let firstTableEnd=bankSize;
  for (let entry=prefix;entry+8<=Math.min(bytes.length,firstTableEnd);entry+=8) {
    const offset=view.getUint32(entry);
    if ((offset===26*8 || offset===64*8) && offset>=entry+8 && view.getUint32(entry+4)) {
      firstTableEnd=Math.min(firstTableEnd,offset);
    }
  }
  if (bytes.length<firstTableEnd) throw Error('Incomplete PDX sample table.');
  const samples=[];
  let dataStart=bytes.length,firstBankSamples=0;
  banks: for (let bank=0;bank<256;bank++) {
    const tableEnd=bank===0 ? firstTableEnd : (bank+1)*bankSize;
    if (tableEnd>dataStart) break;
    const firstSlot=bank===0 ? prefix/8 : bank*pdxSlotsPerBank;
    for (let slot=firstSlot;slot<tableEnd/8;slot++) {
      const offset=view.getUint32(slot*8),length=view.getUint32(slot*8+4);
      if (!length) continue;
      if (offset<tableEnd || offset+length>bytes.length) {
        if (!bank) {
          if (tableEnd===bankSize && offset>=tableEnd && offset<bytes.length) {
            const restored=restorePdxTail(bytes,view);
            if (restored) return readPdxLayout(restored);
          }
          throw Error('Invalid PDX sample '+slot+'.');
        }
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
