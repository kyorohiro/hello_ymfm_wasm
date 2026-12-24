// SPDX-License-Identifier: BSD-3-Clause
// Gate indicators before Master. CH2 can modulate CH1 with its own output off.
export function gateMask(snapshot) {
  let mask=0;
  for(let ch=0;ch<6;ch++){
    const control=snapshot?.registers?.[ch]?.[4];
    if((control&128)&&(control&31))mask|=1<<ch;
  }
  return mask;
}

export function activityMask({mix,channels,muted,msm,cdda}){
  const on=id=>!mix[id].muted&&mix[id].volume>0;
  return (on('huc6280')?channels&~muted&63:0) |
    (msm&&on('msm5205')?64:0) | (cdda&&on('cdda')?128:0);
}
