// SPDX-License-Identifier: BSD-3-Clause
export function setupWaveEditor(waveCanvas,pointLabel,{identity,read,write,playing=()=>null,playingLabel}) {
  let wavePoint=0, stroke=null;
  function drawWave(ctx,points,color,dashed=false) {
    const {width,height}=ctx.canvas;
    ctx.beginPath();
    ctx.strokeStyle=color;
    ctx.lineWidth=2;
    ctx.setLineDash(dashed?[5,4]:[]);
    points.forEach((level,i)=>{
      const x=i*width/32,y=2+(15-level)*(height-4)/15;
      if (i===0) ctx.moveTo(x,y); else ctx.lineTo(x,y);
      ctx.lineTo((i+1)*width/32,y);
    });
    ctx.stroke();
    ctx.setLineDash([]);
  }
  function drawPoint(event) {
    const track=identity(),wave=read();
    if (!stroke || stroke.id!==event.pointerId || !wave || stroke.track!==track) return;
    const rect=waveCanvas.getBoundingClientRect();
    const index=Math.max(0,Math.min(31,Math.floor((event.clientX-rect.left)*32/rect.width)));
    const y=(event.clientY-rect.top)*waveCanvas.height/rect.height;
    const level=Math.max(0,Math.min(15,Math.round(15*(1-(y-2)/(waveCanvas.height-4)))));
    const points=[...wave];
    const distance=stroke.index===undefined ? 0 : Math.abs(index-stroke.index);
    for (let step=1;step<distance;step++) {
      points[stroke.index+Math.sign(index-stroke.index)*step]=Math.round(stroke.level+(level-stroke.level)*step/distance);
    }
    points[index]=level;
    wavePoint=index;
    Object.assign(stroke,{index,level});
    if (points.some((v,i)=>v!==wave[i])) write(points);
    else render();
  }
  waveCanvas.onpointerdown=event=>{
    if (!read() || event.button!==0 || stroke) return;
    event.preventDefault();
    waveCanvas.focus({preventScroll:true});
    waveCanvas.setPointerCapture(event.pointerId);
    stroke={id:event.pointerId,track:identity()};
    drawPoint(event);
  };
  waveCanvas.onpointermove=drawPoint;
  waveCanvas.onpointerup=event=>{if (stroke?.id===event.pointerId) drawPoint(event);};
  waveCanvas.onlostpointercapture=()=>{stroke=null;};
  waveCanvas.onkeydown=event=>{
    const points=read();
    if (!points || !['ArrowLeft','ArrowRight','ArrowDown','ArrowUp'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key==='ArrowLeft' || event.key==='ArrowRight') {
      wavePoint=Math.max(0,Math.min(31,wavePoint+(event.key==='ArrowRight'?1:-1)));
      render();
    } else {
      const next=[...points];
      next[wavePoint]=Math.max(0,Math.min(15,next[wavePoint]+(event.key==='ArrowUp'?1:-1)));
      write(next);
    }
  };
  function render() {
    const canvas=waveCanvas,ctx=canvas.getContext('2d');
    const wave=read();
    if (!wave) return;
    ctx.clearRect(0,0,canvas.width,canvas.height);
    const sounding=playing();
    const different=sounding && sounding.some((v,i)=>v!==wave[i]);
    drawWave(ctx,wave,'#b5e0db');
    if (different) drawWave(ctx,sounding,'#ffc477',true);
    if (playingLabel) playingLabel.hidden=!different;
    pointLabel.textContent='Point '+(wavePoint+1)+'/32 · '+wave[wavePoint]+'/15';
    if (document.activeElement===canvas) {
      ctx.fillStyle='#ffc477';
      ctx.fillRect(wavePoint*canvas.width/32,canvas.height-3,canvas.width/32,3);
    }
  }
  return render;
}
