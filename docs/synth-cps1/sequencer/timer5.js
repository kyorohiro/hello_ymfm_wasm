// SPDX-License-Identifier: BSD-3-Clause
// YM2151 Timer B register $12 = $F9, OPM prescale 2, 32 operators.
// See VERIFICATION.md, "Timer B and IRQ cadence in 5.00 and 5.02".
export const okiPairSeconds5=26/3579545;
export const irqSeconds5=(256-0xf9)*16*32*2/3579545;
export const scansPerUpdate5=8;
export const updateMs5=irqSeconds5*scansPerUpdate5*1000;

// Entry to the first OKI1 select, in Z80 clocks. Empirical first-pass
// estimate only. See VERIFICATION.md and scripts/probe_cps1_load5.py.
export function okiLoadClocks5(frame,version){
  if(frame.tick!==0 || frame.subtick || !['5.00','5.02'].includes(version))return 0;
  const tracks=new Map();
  for(const item of frame.instructions){
    if(!tracks.has(item.slot))tracks.set(item.slot,[]);
    tracks.get(item.slot).push(item);
  }
  const oki=tracks.get('OKI1');
  if(oki?.length!==2 || oki[0].mnemonic!=='VOL' || oki[1].mnemonic!=='NOTE')return 0;
  tracks.delete('OKI1');
  if(!tracks.size)return 0;
  let clocks=4661;
  for(let ch=1;ch<=tracks.size;ch++){
    const rows=tracks.get('FM'+ch);
    if(!rows || rows.at(-1).mnemonic!=='NOTE')return 0;
    const seen=new Set();
    let algorithm;
    for(const item of rows){
      if(seen.has(item.mnemonic))return 0;
      seen.add(item.mnemonic);
      switch(item.mnemonic){
        case 'TEMPO': clocks+=262; break;
        case 'OCTAVE': clocks+=228; break;
        case 'GATE': clocks+=194; break;
        case 'INSTR':
          algorithm=item.fmPatch?.algorithm;
          if(seen.has('VOL') || ![4,7].includes(algorithm) || item.fmPatch.writes.length!==22)return 0;
          break;
        case 'VOL': clocks+=algorithm===7?514:algorithm===4?404:274; break;
        case 'NOTE': clocks+=algorithm===7?7748:algorithm===4?7638:3838; break;
        default: return 0;
      }
    }
  }
  const interrupt=version==='5.00'?279:338;
  return clocks+Math.floor(clocks/(7168-interrupt))*interrupt;
}
