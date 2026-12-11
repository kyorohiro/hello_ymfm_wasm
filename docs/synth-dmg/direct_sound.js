// SPDX-License-Identifier: BSD-3-Clause
export function setupDirectSound(panel) {
  const monitors=Array.from(panel.querySelectorAll('.gsf-fifo'));
  function showReference(snapshot) {
    monitors.forEach((monitor,fifo)=>{
      if (!snapshot) {
        monitor.firstElementChild.textContent='Idle';
        const canvas=monitor.querySelector('canvas');
        canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);
        return;
      }
      if (panel.hidden) return;
      const {levels,registers,waves}=snapshot;
      const bits=registers[24]>>(fifo*4);
      const route=['Off','Right','Left','Left + Right'][bits&3];
      const volume=registers[23]&(4<<fifo)?100:50;
      const peaks=[levels[8+fifo*2],levels[9+fifo*2]].map(value=>Math.round(value*100));
      monitor.firstElementChild.textContent=`GSF · ${route} · Timer ${(bits>>2)&1} · ${volume}% · Peak L/R ${peaks.join(' / ')}%`;
      const canvas=monitor.querySelector('canvas'),ctx=canvas.getContext('2d');
      const {width,height}=canvas,mid=height/2;
      ctx.clearRect(0,0,width,height);
      ctx.strokeStyle='#81788c';ctx.beginPath();ctx.moveTo(0,mid);ctx.lineTo(width,mid);ctx.stroke();
      if (!waves?.length) return;
      const frames=waves.length/2,columns=Math.min(width,frames);
      ctx.strokeStyle='#b5e0db';ctx.beginPath();
      for(let x=0;x<columns;x++){
        let low=127,high=-128;
        const end=Math.floor((x+1)*frames/columns);
        for(let i=Math.floor(x*frames/columns);i<end;i++){
          const value=waves[2*i+fifo];low=Math.min(low,value);high=Math.max(high,value);
        }
        ctx.lineTo(x*width/columns,mid-high*mid/128);ctx.lineTo(x*width/columns,mid-low*mid/128);
      }
      ctx.stroke();
    });
  }
  return {showReference};
}
