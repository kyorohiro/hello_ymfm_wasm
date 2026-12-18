// SPDX-License-Identifier: BSD-3-Clause
// Companion to probe_cps1_hoot.py. Specific to the two SHA-1 checked programs.
import {readFileSync} from 'node:fs';
import {Cps1Score} from '../docs/synth-cps1/sequencer/score.js';
import {readSongHeader} from '../docs/synth-cps1/sequencer/song-header.js';
import {AuditionClock} from '../docs/synth-cps1/sequencer/audition-clock.js';

const [game,path,command]=process.argv.slice(2);
const sf=game==='sf2ce', bytes=readFileSync(path);
const version=sf?'4.25':'2.00', headerAddress=sf?0x23b6:0x1f16;
if(!bytes.subarray(0,32).toString().includes('version '+version)) throw Error('Unexpected revision');
const options={version,headerAddress};
if(sf){
  const fm=bytes.readUInt16BE(0x1102), oki=bytes.readUInt16BE(0x1104);
  options.fmInstrumentTable=bytes.subarray(fm,fm+40*Math.floor((oki-fm)/40));
  options.okiInstrumentTable=bytes.subarray(oki,oki+512);
}else{
  const fm=bytes.readUInt16BE(0x1001);
  if(fm!==0x10db)throw Error('Unexpected 1941 FM table');
  options.fmInstrumentTable=bytes.subarray(fm,0x1ddb);
}
const {tracks}=readSongHeader(bytes,options);
const byIx=new Map(tracks.map(({slot},i)=>[sf?(i<8?0xd300+i*32:0xd200+(i-8)*64):0xd280+i*32,slot]));
const all=[], ym=[], keys=[], starts=[], regs=new Uint8Array(256);
let register, phrase, latch=false, bankWrites=0;
const hex=v=>parseInt(v,16);
let seq=0;
for(const line of readFileSync(0,'utf8').split('\n')){
  seq++;
  const [type,a,b,c,d,e,f]=line.split(' ');
  if(type==='FETCH' && a===(sf?'0579':'0B36') && hex(b)>=headerAddress+25){
    all.push({seq,pc:hex(b),slot:byIx.get(hex(c)),ms:Number(d+'.'+e)*1000});
  }
  if(type!=='CPS1BUS')continue;
  if(d==='R'&&e==='F008'&&hex(f)===Number(command))latch=true;
  if(d!=='W')continue;
  const v=hex(f);
  if(e==='F004')bankWrites++;
  if(e==='F000')register=v;
  if(e==='F001'){
    regs[register]=v;
    ym.push({seq,register,value:v});
    const ch=v&7;
    if(register===8 && (v&120))keys.push({seq,slot:'FM'+(ch+1),kc:regs[40+ch],kf:regs[48+ch]});
  }
  if(e==='F002'){
    if(phrase!==undefined){
      if(v&240)starts.push({seq,phrase,trigger:v});
      phrase=undefined;
    }else if(v&128)phrase=v&127;
  }
}
if(!latch)throw Error('Missing latch read');
console.log({game,version,command,keyOns:keys.length,okiStarts:starts.length,bankWrites});
if(!Number(command)){
  if(keys.length||starts.length)throw Error('Non-silent control');
  process.exit(0);
}
// 4.25 uses the same read helper for the preflight check of each entry.
if(sf)for(const track of tracks)if(all.shift()?.pc!==track.entry)throw Error('Unexpected entry probe');
if(!all.length||!keys.length||!starts.length)throw Error('Incomplete capture');
const score=Cps1Score.fromBinary(bytes,options), clock=new AuditionClock();
const expected=[];
let ms=0;
for(let i=0;i<1024&&!score.ended;i++){
  const frame=score.stepTick();
  if(frame.fault)throw Error(frame.fault.message);
  for(const row of frame.instructions)expected.push({...row,ms});
  ms+=clock.frameDelay(frame);
}
let matched=0,skipped=0;
const order=[];
for(const {slot} of tracks){
  const reads=all.filter(r=>r.slot===slot);
  if(!reads.length)continue;
  let i=0;
  for(const row of expected.filter(r=>r.slot===slot)){
    if(i===reads.length)break;
    if(reads[i].pc!==row.pc)break;
    const read=reads[i++];
    order.push({...row,seq:read.seq,observed:read.ms});
    for(let j=1;j<row.bytes.length;j++){
      if(reads[i]?.pc===row.pc+j)i++;
      else if(row.mnemonic==='LOOP_BREAK'&&j>=2&&reads[i]?.pc===row.pc+4)skipped++;
      else throw Error('Unexpected operand read at '+row.pc.toString(16));
    }
  }
  matched+=i;
  if(i!==reads.length)console.log('Mismatch',slot,i,reads.length,reads[i]);
}
order.sort((a,b)=>a.seq-b.seq);
if(matched!==all.length)throw Error('Unmatched track reads');
const elapsed=row=>(row.observed-order[0].observed)-(row.ms-order[0].ms);
const notes=order.filter(r=>r.mnemonic==='NOTE');
const fm=notes.filter(r=>r.slot.startsWith('FM')),oki=notes.filter(r=>r.slot.startsWith('OKI'));
// Associate writes by channel and most recent fetched event, never by nth note.
function group(events,commands){
  const groups=new Map();
  for(const cmd of commands){
    const event=events.findLast(r=>r.seq<cmd.seq&&(!cmd.slot||r.slot===cmd.slot));
    if(!event||event.mnemonic!=='NOTE')continue;
    if(!groups.has(event))groups.set(event,[]);
    groups.get(event).push(cmd);
  }
  return groups;
}
const timed=order.filter(r=>['NOTE','REST','END'].includes(r.mnemonic));
const fmGroups=group(timed,keys),okiGroups=group(timed.filter(r=>r.slot.startsWith('OKI')),starts);
const initialKeys=keys.filter(k=>k.seq<order[0].seq).length;
let patches=0,patchPrefix=0,withoutTimer=0,withTL=0,fullPatch=0;
for(const [index,event] of order.entries()){
  if(!event.fmPatch)continue;
  const writes=ym.filter(w=>w.seq>event.seq&&w.seq<(order[index+1]?.seq??Infinity));
  const expectedPatch=event.fmPatch.writes;
  const offset=writes.findIndex(w=>w.register===expectedPatch[0].register);
  if(offset<0)continue;
  patches++;
  const same=(w,i)=>writes[offset+i]?.register===w.register&&writes[offset+i]?.value===w.value;
  if(expectedPatch.slice(0,21).every(same))patchPrefix++;
  const filtered=writes.slice(offset).filter(w=>![0x10,0x11,0x12,0x14].includes(w.register));
  if(expectedPatch.slice(0,sf?21:expectedPatch.length).every((w,i)=>filtered[i]?.register===w.register&&filtered[i].value===w.value))withoutTimer++;
  if(writes.some(w=>w.register>=0x60&&w.register<0x80))withTL++;
  if(expectedPatch.every(same))fullPatch++;
}
let compared=0,exact=0,kc=0,levels=0,levelMatches=0;
const levelEvents={};
for(const [i,r] of order.entries()){
  if(!r.slot.startsWith('FM'))continue;
  const ch=Number(r.slot.slice(2))-1;
  const writes=ym.filter(w=>w.seq>r.seq&&w.seq<(order[i+1]?.seq??Infinity)
    &&w.register>=96&&w.register<128&&(w.register&7)===ch);
  if(!sf && ['INSTR','VOL'].includes(r.mnemonic)){
    const requested=(r.fmPatch??r.fmPreview)?.writes?.filter(w=>w.register>=96&&w.register<128);
    levels++;
    if(writes.length===4 && requested?.length===4 && requested.every((w,j)=>
      w.register===writes[j].register && w.value===writes[j].value))levelMatches++;
  }
  if(writes.length)levelEvents[r.mnemonic]=(levelEvents[r.mnemonic]??0)+writes.length;
}
for(const [note,attacks] of fmGroups){
  const bus=note.fmPreview?.writes;
  const w=bus?.slice(-3);
  if(!w||attacks.length!==1)continue;
  compared++;
  if(sf){
    const actual=ym.filter(r=>r.seq>note.seq&&r.seq<=attacks[0].seq
      &&(r.register===8||r.register>=0x28&&r.register<0x38||r.register>=0x60&&r.register<0x80));
    levels++;
    if(actual.length===7&&bus.length===7&&bus.every((r,i)=>r.register===actual[i].register&&r.value===actual[i].value))levelMatches++;
  }
  if(attacks[0].kc===w[0].value){
    kc++;
    if(attacks[0].kf===w[1].value)exact++;
  }
}
const phrases=[...okiGroups].filter(([r,commands])=>commands.every(c=>c.phrase===r.okiPreview?.phrase));
console.log({reads:all.length,matched,skipped,opcodes:order.length,
  firstObserved:order[0].slot,firstExpected:expected[0].slot,
  observedMs:Math.round(order.at(-1).observed-order[0].observed),
  modelMs:order.at(-1).ms,maxAbsDeltaMs:Math.round(Math.max(...order.map(r=>Math.abs(elapsed(r))))),
  levelEvents,levels,levelMatches,patches,patchPrefix,withoutTimer,withTL,fullPatch,initialKeys,fmNotes:fm.length,fmGroups:fmGroups.size,compared,kc,exact,
  okiNotes:oki.length,okiGroups:okiGroups.size,phraseMatches:phrases.length,
  identicalPairs:[...okiGroups.values()].filter(g=>g.length===2&&g[0].phrase===g[1].phrase&&g[0].trigger===g[1].trigger).length});
