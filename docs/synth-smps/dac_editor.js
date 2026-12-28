// SPDX-License-Identifier: BSD-3-Clause
import {hex} from './driver.js';
import {dacCycles,dacClock} from './dac.js';
import {readHex,dacAssignment} from './project.js';
import {audition} from './audio.js';

export function drumDraft(text,samples) {
  const sample=dacAssignment(samples,readHex(text));
  function change(id,delay) {
    if(!Number.isInteger(delay) || delay<1 || delay>255) throw Error('Delay must be 1–255.');
    const data=[id,delay];
    Object.assign(sample,dacAssignment(samples,data));
    let i=0;
    text=text.replace(/;[^\n]*|[0-9a-f]{2}/gi,token=>{
      if(token.startsWith(';')) return token;
      const value=data[i++];
      return parseInt(token,16)===value ? token : hex(value);
    });
    return text;
  }
  return {sample,change};
}

function draw(canvas,pcm) {
  const ctx=canvas.getContext('2d');
  const {width,height}=canvas;
  ctx.clearRect(0,0,width,height);
  ctx.fillStyle='#38525d';
  ctx.fillRect(0,height/2,width,1);
  ctx.fillStyle='#81dacb';
  for(let x=0;x<width;x++) {
    const start=Math.floor(x*pcm.length/width);
    const end=Math.ceil((x+1)*pcm.length/width);
    let low=255,high=0;
    for(let i=start;i<end;i++) {
      low=Math.min(low,pcm[i]);
      high=Math.max(high,pcm[i]);
    }
    ctx.fillRect(x,(255-high)*height/256,1,1+(high-low)*height/256);
  }
}

export function mountDrum(root,{sample,change},onDraft,{key,samples,volume,showError}) {
  const get=name=>root.querySelector('[data-'+name+']');
  const select=get('sample'), slider=get('delay'), play=get('preview'), stop=get('stop');
  select.replaceChildren(...Array.from(samples.keys()).sort((a,b)=>a-b).map(id=>new Option('$'+hex(id),id)));
  let session;
  function refresh(redraw) {
    select.value=sample.id;
    slider.value=sample.delay;
    get('delay-value').textContent=sample.delay+' ($'+hex(sample.delay)+')';
    get('faster').disabled=sample.delay===1;
    get('slower').disabled=sample.delay===255;
    const rate=dacClock/dacCycles(sample.delay);
    get('rate').textContent=rate.toFixed(1)+' Hz · '+(sample.pcm.length/rate).toFixed(3)+' s · '+sample.pcm.length+' samples';
    if(redraw) draw(get('wave'),sample.pcm);
  }
  function close() {
    session?.close();
    session=null;
    play.disabled=false;
    play.textContent='Play sample';
    stop.disabled=true;
  }
  play.onclick=async()=>{
    let current;
    try {
      play.disabled=true;
      play.textContent='Loading…';
      stop.disabled=false;
      const finish=error=>{
        if(session!==current) return;
        close();
        if(error) showError(error);
      };
      current=session=audition(null,volume.value/100,null,finish,{key,sample});
      await current.start();
      if(current===session) play.textContent='Playing…';
    } catch(error) {
      if(session===current || !current) { close(); showError(error); }
    }
  };
  stop.onclick=close;
  select.onchange=()=>{
    close();
    onDraft(change(Number(select.value),sample.delay));
    refresh(true);
  };
  function setDelay(value) {
    onDraft(change(sample.id,value));
    refresh(false);
  }
  slider.oninput=()=>setDelay(slider.valueAsNumber);
  get('faster').onclick=()=>setDelay(sample.delay-1);
  get('slower').onclick=()=>setDelay(sample.delay+1);
  close();
  refresh(true);
  return close;
}
