// SPDX-License-Identifier: BSD-3-Clause
// Tap the scheduled output, never the future PCM being prepared by the renderer.
const taps=new WeakMap();
export const chipOutput=context=>taps.get(context)??context.destination;
function analyser(context){
  let tap=taps.get(context);
  if(!tap){
    tap=context.createAnalyser();
    tap.fftSize=2048;
    tap.connect(context.destination);
    taps.set(context,tap);
  }
  return tap;
}

export function bindOutput(root){
  const panel=document.createElement('details');
  panel.open=true;
  panel.innerHTML='<summary>Output</summary><div><button aria-pressed="true">Waveform</button><button aria-pressed="false">Spectrum</button></div><canvas width="960" height="112" aria-label="Mixed audio output"></canvas>';
  panel.className='chipOutput';
  root.prepend(panel);
  const buttons=panel.querySelectorAll('button'),ctx=panel.querySelector('canvas').getContext('2d');
  let spectrum=false,visible=false,tap,animation;
  const samples=new Float32Array(1024),bins=new Uint8Array(1024);
  function draw(){
    cancelAnimationFrame(animation);
    if(!visible||!panel.open||root.closest('[hidden]'))return;
    ctx.clearRect(0,0,960,112);
    ctx.fillStyle=ctx.strokeStyle='#99e2bf';
    if(spectrum){
      tap?.getByteFrequencyData(bins);
      let from=1;
      for(let i=0;i<96;i++){
        const end=Math.round(2**(10*(i+1)/96));
        let peak=0;
        for(let j=from;j<=Math.min(1023,end);j++)peak=Math.max(peak,bins[j]);
        ctx.fillRect(10*i,112,8,-peak*110/255);
        from=end;
      }
    }else{
      tap?.getFloatTimeDomainData(samples);
      ctx.beginPath();
      for(let i=0;i<960;i++)ctx.lineTo(i,56-55*samples[i]);
      ctx.stroke();
    }
    if(tap)animation=requestAnimationFrame(draw);
  }
  buttons.forEach((button,i)=>button.onclick=()=>{
    spectrum=!!i;
    buttons.forEach((b,j)=>b.setAttribute('aria-pressed',String(j===i)));
    draw();
  });
  panel.ontoggle=draw;
  return context=>{
    visible=true;
    if(context)tap=analyser(context);
    draw();
  };
}
