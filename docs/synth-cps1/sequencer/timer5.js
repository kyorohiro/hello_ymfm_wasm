// SPDX-License-Identifier: BSD-3-Clause
// YM2151 Timer B register $12 = $F9, OPM prescale 2, 32 operators.
// See VERIFICATION.md, "Timer B and IRQ cadence in 5.00 and 5.02".
export const okiPairSeconds5=26/3579545;
export const irqSeconds5=(256-0xf9)*16*32*2/3579545;
export const scansPerUpdate5=8;
export const updateMs5=irqSeconds5*scansPerUpdate5*1000;

// Music host command $FA. It replaces the offset and leaves TEMPO intact.
export function tempoAdjust5(value){
  if(!Number.isInteger(value) || value<0 || value>255)
    throw RangeError('Expected a $FA argument from 0 to 255');
  return (873*value) >>> 8;
}

// Entry to the first OKI1 select or stop in Z80 clocks. Empirical
// estimate only. See VERIFICATION.md and scripts/probe_cps1_load5.py.
export function okiPassTiming5(frame,version){
  if(frame.subtick || !['5.00','5.02'].includes(version))return null;
  const tracks=new Map();
  for(const item of frame.instructions){
    if(!tracks.has(item.slot))tracks.set(item.slot,[]);
    tracks.get(item.slot).push(item);
  }
  const retrigger=frame.tick>0;
  let count=0;
  while(tracks.has('OKI'+(count+1))){
    const slot='OKI'+(++count);
    const rows=tracks.get(slot);
    if(rows.at(-1).mnemonic!=='NOTE' || rows.at(-1).okiPreview?.tied)return null;
    if(retrigger ? rows.length!==1 : rows.length!==2 || rows[0].mnemonic!=='VOL')return null;
    tracks.delete(slot);
  }
  if(!count || !tracks.size)return null;
  let clocks=retrigger?4581+1514*(count-1):4661+1563*(count-1);
  let reload;
  for(let ch=1;ch<=tracks.size;ch++){
    const rows=tracks.get('FM'+ch);
    if(!rows || rows.at(-1).mnemonic!=='NOTE')return null;
    // Later passes measured with uniform NOTE or INSTR + VOL + NOTE.
    if(retrigger){
      const patch=rows.length===3 && rows[0].fmPatch?.algorithm===7 &&
        rows[0].fmPatch.writes.length===22 && rows[1].mnemonic==='VOL';
      if((!patch && (rows.length!==1 || rows[0].fmPreview?.writes?.length!==3)) ||
          (reload!==undefined && reload!==patch))return null;
      reload=patch;
      clocks+=patch?8440:4030;
      continue;
    }
    const seen=new Set();
    let algorithm;
    for(const item of rows){
      if(seen.has(item.mnemonic))return null;
      seen.add(item.mnemonic);
      switch(item.mnemonic){
        case 'TEMPO': clocks+=262; break;
        case 'OCTAVE': clocks+=228; break;
        case 'GATE': clocks+=194; break;
        case 'INSTR':
          algorithm=item.fmPatch?.algorithm;
          if(seen.has('VOL') || ![4,7].includes(algorithm) || item.fmPatch.writes.length!==22)return null;
          break;
        case 'VOL': clocks+=algorithm===7?514:algorithm===4?404:274; break;
        case 'NOTE': clocks+=algorithm===7?7748:algorithm===4?7638:3838; break;
        default: return null;
      }
    }
  }
  const interrupt=version==='5.00'?279:338;
  clocks+=Math.floor(clocks/(7168-interrupt))*interrupt;
  const timing={clocks,count,retrigger};
  // When the track pass overruns eight IRQs the driver runs a pending
  // wait update between the first two polls. Only model the measured
  // uniform algorithm 7 reloads with a wait still pending on every track.
  if((retrigger || count>1) && clocks>=7168*scansPerUpdate5 && tracks.size>=6 &&
      frame.instructions.every(item=>item.mnemonic!=='NOTE' || item.durationTicks>=3) &&
      [...tracks.values()].every(hasWaitReload5)){
    const waitPass=waitPassClocks5(tracks.size,count)+interrupt;
    timing.followClocks=clocks+waitPass+(retrigger?332:523);
  }
  return timing;
}

function hasWaitReload5(rows){
  if(rows.at(-3)?.fmPatch?.algorithm!==7 || rows.at(-2).mnemonic!=='VOL')return false;
  if(rows.length===3)return true;
  const [tempo]=rows;
  return rows.length===4 && tempo.mnemonic==='TEMPO' && tempo.bytes[1]===1 && tempo.bytes[2]===0;
}

// Work between track entry and the next OKI poll, excluding interrupts.
// A wait only precedes the boundary poll if the IRQ counter was already
// sampled. The score alone does not encode that main-loop phase.
export function waitPassClocks5(fmCount,okiCount){
  return 3314+606*fmCount+368*(okiCount-1);
}
