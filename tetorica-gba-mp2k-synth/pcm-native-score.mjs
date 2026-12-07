// SPDX-License-Identifier: BSD-3-Clause
import {compileSong} from './pcm-song.mjs';

const controls={volume:[5,0],pan:[6,0],bend:[7,64],bendRange:[8,0],keyShift:[12,256],tune:[13,64]};

// A native tick at tempo 75 advances exactly once per driver update.
// compileSong already resolved tempo changes and fractional phrase boundaries.
export function compileNativeScore(song, length, sourceBank=0,includeLoop=false) {
  const compiled=compileSong(song,length);
  if (compiled.loop && !includeLoop) throw Error('Native score export requires a finite arrangement');
  if (compiled.endFrame>0xffffffff) throw RangeError('Score exceeds the native tick range');
  const rows=[],programs=new Map(),held=new Set();
  const loop=compiled.loop;
  const fractions=[];
  let firstRow;
  // All exact times contain clockHz, and every denominator is divisible by 64.
  // Reduction keeps every serialized remainder JSON-safe even at maximum PPQ.
  for (const [index,event] of compiled.events.entries()) {
    if (loop && index===loop.index) {
      firstRow=rows.length;
      programs.clear(); // Re-select each track's first loop program on every pass.
    }
    const {frame,track,control,value}=event;
    const push=(kind,v,velocity=0,priority=0)=>{
      rows.push([frame,kind,track,v,velocity,priority]);
      if (firstRow!==undefined) fractions.push(Number(loop.times[index-loop.index]%loop.denominator/64n));
    };
    if (control==='pitchLfo') { push(9,value.speed); push(10,value.depth); continue; }
    if (control==='pseudoEcho') { push(15,value.level,value.frames); continue; }
    if (control!==undefined) {
      const spec=controls[control];
      if (!spec) throw Error('Unsupported native control '+control);
      push(spec[0],(value+spec[1])&255);
      continue;
    }
    const key=track*128+event.note;
    if (event.off) { push(2,event.note); held.delete(key); continue; }
    sourceBank??=event.bank;
    if (event.bank!==sourceBank) throw Error('Native score export expects programs from bank '+sourceBank+' throughout each player score');
    if (held.has(key)) throw Error('Native note-off cannot distinguish overlapping notes of the same track and key');
    held.add(key);
    if (programs.get(track)!==event.program) { push(4,event.program); programs.set(track,event.program); }
    push(1,event.note,event.velocity,event.priority);
  }
  const bytes=new Uint8Array(rows.length*12),view=new DataView(bytes.buffer);
  rows.forEach(([tick,...fields],i)=>{
    view.setUint32(i*12,tick,true);
    bytes.set(fields,i*12+4);
  });
  const timing=fractions.length ? {firstRow,whole:Number(loop.duration/loop.denominator),
    remainder:Number(loop.duration%loop.denominator/64n),denominator:Number(loop.denominator/64n),fractions} : undefined;
  return {...(timing && {loop:timing}),bytes,initialTempo:75,endFrame:compiled.endFrame,sourceBank:sourceBank??0};
}
