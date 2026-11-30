// SPDX-License-Identifier: BSD-3-Clause
export function drawSampleWindow(plot,ring,end,scale=1) {
  const windowFrames = ring.length;
  const ctx = plot.getContext('2d'), mid = plot.height/2;
  ctx.fillStyle = '#10191a'; ctx.fillRect(0,0,plot.width,plot.height);
  ctx.fillStyle = '#345248'; ctx.fillRect(0,mid,plot.width,1);
  ctx.fillStyle = '#a5df69';
  const y = value => Math.floor(mid-Math.max(-1,Math.min(1,value*scale))*(mid-1));
  let frame = 0;
  for (let x=0; x<plot.width; x++) {
    const next = Math.floor((x+1)*windowFrames/plot.width);
    let lo = Infinity, hi = -Infinity;
    for (; frame<next; frame++) {
      const value = ring[(end+frame)%windowFrames];
      lo = Math.min(lo,value); hi = Math.max(hi,value);
    }
    ctx.fillRect(x,y(hi),1,Math.max(1,y(lo)-y(hi)));
  }
}
