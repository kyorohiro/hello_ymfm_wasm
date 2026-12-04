// SPDX-License-Identifier: BSD-3-Clause
export function drawPocketWave(ctx, width, height, scale, left, right, dedicated) {
  const inset = (dedicated ? 48 : 22) * scale;
  ctx.fillStyle = '#aaa99a';
  ctx.fillRect(0,0,width,height);
  ctx.fillStyle = ctx.strokeStyle = '#30342e';
  ctx.font = 'bold '+12*scale+'px monospace';
  for (const [side,trace] of [left,right].entries()) {
    const mid = height*(side+.5)/2;
    ctx.fillText((dedicated?'DAC ':'')+(side?'R':'L'),6*scale,mid);
    ctx.beginPath();
    for (let i=0; i<trace.length; i++) {
      const x = inset+i*(width-inset)/(trace.length-1);
      const y = mid-trace[i]*height*.7;
      if (i) ctx.lineTo(x,y); else ctx.moveTo(x,y);
    }
    ctx.stroke();
  }
}
