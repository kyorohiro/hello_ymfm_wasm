// SPDX-License-Identifier: BSD-3-Clause
import {fm425VolumeWrites,firstCarrierAlgorithm,readFm425Table} from './fm-audition.js';

// Byte, shift, field mask. Keep unused bits intact in imported records.
export const common = [
  ['Algorithm',5,0,7],['Feedback',5,3,7],['Transpose',0,0,255],
  ['Load LFO',1,7,1],['Reset on key',1,1,1],
  ['Wave',1,5,3,['Saw','Square','Triangle','Noise']],
  ['Rate',2,0,255],['PMD',3,0,127],['AMD',4,0,127],['PMS',6,4,7],['AMS',6,0,3]
];

export function operator(op) {
  // Key mask is logical. Parameter blocks use OP1, OP3, OP2, OP4.
  const slot = [0,2,1,3][op-1], tl = 8+3*slot;
  return [
    ['Key',7,op+2,1],['DT1',20+slot,4,7],['MUL',20+slot,0,15],
    ['KS',24+slot,6,3],['AR',24+slot,0,31],['AM',28+slot,7,1],
    ['D1R',28+slot,0,31],['DT2',32+slot,6,3],['D2R',32+slot,0,31],
    ['D1L',36+slot,4,15],['RR',36+slot,0,15],
    ['TL base',tl,0,255],['Key scale',tl+1,0,15],
    ['TL offset',tl+2,0,15],['Bias weight',tl+2,4,7]
  ];
}

const slots=[0,2,1,3];
const chipKeys=['dt1','mul','ks','ar','am','d1r','dt2','d2r','d1l','rr'];
const levelKeys=['tlBase','keyScale','tlOffset','biasWeight'];

function check(value,max,min=0) {
  if(!Number.isInteger(value)||value<min||value>max) throw RangeError('Invalid CPS1 FM preset value ('+min+'…'+max+').');
}

export function validateExtras({cps1,lfo}) {
  if(lfo!==undefined) {
    check(lfo?.waveform,3);
    check(lfo.frequency,255);
    check(lfo.pmDepth,127);
    check(lfo.amDepth,127);
  }
  if(cps1===undefined)return;
  check(cps1?.transpose,127,-128);
  if(typeof cps1.loadLfo!=='boolean'||typeof cps1.resetOnKey!=='boolean'||(cps1.loadLfo&&!lfo)||
     !Array.isArray(cps1.operators)||cps1.operators.length!==4) throw Error('Invalid CPS1 instrument settings.');
  for(const op of cps1.operators) {
    check(op?.tlBase,255);
    check(op.keyScale,15);
    check(op.tlOffset,15);
    check(op.biasWeight,7);
  }
}

// Fit an ordinary synth TL at the reference volume. Carriers have a floor of 19.
export function defaultDriver(voice) {
  return {transpose:0,loadLfo:false,resetOnKey:false,operators:voice.operators.map((op,i)=>{
    const carrier=voice.algorithm>=firstCarrierAlgorithm[slots[i]];
    const tl=op.tl??0;
    return {tlBase:carrier?Math.max(0,tl-19):(tl-16)&127,keyScale:0,tlOffset:0,biasWeight:0};
  })};
}

export function fromRecord(record) {
  const read=([,offset,shift,mask])=>(record[offset]>>shift)&mask;
  const [algorithm,feedback,t,load,reset,waveform,frequency,pmDepth,amDepth,pms,ams]=common.map(read);
  const cps1={transpose:t>=128?t-256:t,loadLfo:!!load,resetOnKey:!!reset,operators:[]};
  const levels=fm425VolumeWrites(0,record);
  const operators=slots.map((slot,i)=>{
    const values=operator(i+1).map(read);
    cps1.operators.push(Object.fromEntries(levelKeys.map((key,j)=>[key,values[11+j]])));
    const op=Object.fromEntries(chipKeys.map((key,j)=>[key,values[1+j]]));
    return {...op,am:!!op.am,tl:levels[slot].value};
  });
  return {algorithm,feedback,pan:{left:true,right:true},ams,pms,keyMask:(record[7]>>3)&15,
    operators,lfo:{waveform,frequency,pmDepth,amDepth},cps1};
}

export function toRecord(voice,destination=new Uint8Array(40)) {
  validateExtras(voice);
  const record=destination.slice();
  function write([,offset,shift,mask],value) {
    record[offset]=(record[offset]&~(mask<<shift))|((value&mask)<<shift);
  }
  const c=voice.cps1??defaultDriver(voice),l=voice.lfo??{};
  const values=[voice.algorithm,voice.feedback,c.transpose,c.loadLfo,c.resetOnKey,
    l.waveform,l.frequency,l.pmDepth,l.amDepth,voice.pms,voice.ams];
  common.forEach((field,i)=>write(field,values[i]));
  voice.operators.forEach((op,i)=>{
    const fields=[(voice.keyMask??15)>>i,...chipKeys.map(k=>op[k]),...levelKeys.map(k=>c.operators[i][k])];
    operator(i+1).forEach((field,j)=>write(field,fields[j]));
  });
  readFm425Table(record); // Reject the end marker before replacing anything.
  return record;
}
