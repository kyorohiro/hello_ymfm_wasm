// SPDX-License-Identifier: BSD-3-Clause
// YM2151 Timer B register $12 = $F9, OPM prescale 2, 32 operators.
// See VERIFICATION.md, "Timer B and IRQ cadence in 5.00 and 5.02".
export const okiPairSeconds5=26/3579545;
export const irqSeconds5=(256-0xf9)*16*32*2/3579545;
export const scansPerUpdate5=8;
export const updateMs5=irqSeconds5*scansPerUpdate5*1000;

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
  return {clocks:clocks+Math.floor(clocks/(7168-interrupt))*interrupt,count,retrigger};
}
