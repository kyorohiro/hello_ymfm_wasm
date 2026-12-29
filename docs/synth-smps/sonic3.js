// SPDX-License-Identifier: BSD-3-Clause
// Retail Sonic 3 analysis only. Keep Type 2 commands out of the SM2 player.
import {parseSong,hex,noteName} from './driver.js';

export function parseSonic3(bytes,name='') {
  const suffix=/\.([0-9a-f]{4})\.s3k$/i.exec(name);
  const {base,tracks,voice,tempo,divider,offset}=parseSong(bytes,name,suffix?parseInt(suffix[1],16):undefined);
  const global=voice===0x17d8;
  if(!global && offset(voice)+25>bytes.length) throw Error('Truncated Sonic 3 FM table');
  return {bytes,base,tracks,voice,tempo,divider,offset,global,profile:'sonic3'};
}

export const sonic3Commands=[
  ['PAN',2],['DETUNE',2],['FADE REQUEST',2],['END MUTE',1],
  ['LEVEL',2],['LEVEL PAIR',3],['FM VOL',2],['HOLD',1],
  ['NOTE FILL',2],['REV',1],['DAC',2],['LOOP EXIT',4],
  ['PSG VOL',2],['SET TRANSPOSE',2],['YM WRITE',3],['VOICE',2],
  ['MOD',5],['MOD ENV PAIR',3],['END',1],['PSG NOISE',2],
  ['MOD ENV',2],['PSG ENV',2],['JUMP',3],['LOOP',5],
  ['CALL',3],['RETURN',1],['MOD OFF',1],['TRANSPOSE',2],
  ['CONTINUE SFX',3],['RAW MODE',2],['SPECIAL FM3',5],['META',2]
];
export const sonic3Meta=[
  ['TEMPO',3],['REQUEST',3],['PAUSE',3],['COPY',5],
  ['ALL DIV',3],['SSG EG',6],['FM ENV',4],['RESET REV',2]
];

export function decodeSonic3(song,pc,label,rawMode=false) {
  const p=song.offset(pc),b=song.bytes,op=b[p],arg=b[p+1];
  const psg=label.startsWith('PSG');
  let name,size;
  if(op===0xff) {
    if(!sonic3Meta[arg]) throw Error('Unknown Sonic 3 meta command at $'+hex(pc,4));
    [name,size]=sonic3Meta[arg];
    if(arg===3) size+=b[p+4]??0;
  } else if(op>=0xe0) {
    [name,size]=sonic3Commands[op-0xe0];
    if(op===0xef && arg>=128) size++;
  } else if(rawMode) {
    name='RAW FREQUENCY'; size=3;
  } else {
    name=op<128?'DURATION':op===128?'REST':label==='DAC'?'DRUM':'NOTE';
    size=op>=128 && arg<128?2:1;
  }
  if(p+size>b.length) throw Error('Truncated '+name+' at $'+hex(pc,4));
  const raw=b.subarray(p,p+size);
  const row={pc,op,name,raw,next:pc+size};
  if(name==='NOTE') row.note=noteName(op);
  if([0xeb,0xf6,0xf7,0xf8,0xfc].includes(op)) row.target=raw[size-2]+256*raw[size-1];
  if(op===0xef) {
    if(psg) row.envelope=raw[size-1];
    else {
      row.instrument=arg&127;
      if(size===3) row.musicId=raw[2];
    }
  }
  if(op===0xf1 || op===0xf4) row.modulation=raw[op===0xf1&&!psg?2:1];
  return row;
}

// External voices select a music ID, independent of the current voice table.
// Do not silently substitute the current song for a missing target.
export function sonic3Voice(song,row,shared,byMusicId,bankAt) {
  if(!Number.isInteger(row.instrument)) throw Error('Expected FM VOICE');
  const owner=row.musicId===undefined?song:byMusicId?.get(row.musicId);
  if(!owner) throw Error('Missing voice source $'+hex(row.musicId));
  if(owner!==song && (song.bankId===undefined || owner.bankId!==song.bankId))
    throw Error('Cannot resolve external voice across unverified banks');
  const bank=owner.global?shared:owner.bytes;
  const start=(owner.global?0:owner.offset(owner.voice))+25*row.instrument;
  // A Z80 address can extend past the end of an extracted file.
  if(!owner.global && start+25>bank.length && bankAt) {
    const span=bankAt(owner,owner.base+start,25);
    if(span?.length===25) return span;
  }
  if(!bank || start+25>bank.length) throw Error('Missing Sonic 3 FM voice '+row.instrument);
  return bank.subarray(start,start+25);
}

export function sonic3Modulations(bytes) {
  if(new TextDecoder().decode(bytes.subarray(0,7))!=='LST_ENV' || bytes[7]!==8)
    throw Error('Expected retail Sonic 3 Modulat.lst');
  const bank=new Map();
  let p=8;
  for(let i=0;i<8;i++) {
    const len=bytes[p++];
    // Labels are display names. The first two names are reversed in the rip.
    p+=len;
    const size=bytes[p++];
    if(!len || !size || p+size>bytes.length) throw Error('Invalid modulation record');
    bank.set(i+1,bytes.slice(p,p+size));
    p+=size;
  }
  if(p!==bytes.length) throw Error('Unexpected modulation data');
  return bank;
}

// One invocation of the envelope path. null means suppress the pitch write.
export function sonic3ModStep(data,state,frequency,memory) {
  if(state.held) return null;
  for(let guard=0;guard<256;guard++) {
    const value=data[state.index]??memory?.atIndex(state.index);
    if(value===undefined) throw Error('Modulation cursor outside table');
    if(value===0x81 || value===0x83) {
      state.held=true;
      return null;
    }
    if(value===0x80) state.index=0;
    else if(value===0x82) {
      // Retail $0446 reads (BC) with BC = index + 1, not table + index + 1.
      const next=memory?.low(state.index+1);
      if(next===undefined) throw Error('Missing Z80 memory for modulation loop');
      state.index=next;
    }
    else if(value===0x84) {
      const delta=memory?.low(state.index+1);
      if(delta===undefined) throw Error('Missing Z80 memory for modulation multiplier');
      state.multiplier=(state.multiplier+delta)&255;
      state.index=(state.index+2)&255;
    } else {
      state.index=(state.index+1)&255;
      return (frequency+(value<128?value:value-256)*(state.multiplier+1))&65535;
    }
  }
  throw Error('Modulation loop without a pitch step');
}

// Bind one envelope for a fresh, non-held note. Resolve loop reads from
// the caller's driver image only. IDs 0 and $80 use other modulation paths.
export function sonic3Envelope(bank,id,driver) {
  const data=bank.get(id);
  if(!data) throw Error('Unknown Sonic 3 modulation envelope '+id);
  let memory;
  if(driver) {
    const ptr=0x130e+2*(id-1);
    const base=driver[ptr]+256*driver[ptr+1];
    if(!Number.isInteger(base) || !data.every((v,i)=>driver[base+i]===v))
      throw Error('Modulation table does not match driver');
    memory={low:i=>driver[i],atIndex:i=>driver[base+i]};
  }
  const state={index:0,multiplier:0,held:false};
  return {state,step:frequency=>sonic3ModStep(data,state,frequency,memory)};
}
