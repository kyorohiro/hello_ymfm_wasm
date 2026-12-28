// SPDX-License-Identifier: BSD-3-Clause
import {hex} from './driver.js';
import {dacCycles,dacClock} from './dac.js';
import {readHex,dacAssignment} from './project.js';
import {audition} from './audio.js';

export function drumDraft(text,samples,sonic1=false) {
  const sample=dacAssignment(samples,readHex(text),sonic1);
  function change(id,delay) {
    if(!Number.isInteger(delay) || delay<1 || delay>255) throw Error('Delay must be 1–255.');
    const data=[id,delay];
    Object.assign(sample,dacAssignment(samples,data,sonic1));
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

export function mountDrum(root,{sample,change},onDraft,{key,samples,volume,mix,showError}) {
  const get=name=>root.querySelector('[data-'+name+']');
  const select=get('sample'), slider=get('delay'), play=get('preview'), stop=get('stop');
  const ids=[...samples.keys()].sort((a,b)=>a-b);
  select.replaceChildren(...ids.map(id=>new Option('$'+hex(id),id)));
  const pads=get('pads'), head=get('head'), position=get('position'), wave=get('wave');
  const controller=new AbortController();
  let session,preview=sample;
  const level=()=>volume.valueAsNumber/100*mix.fm;
  volume.addEventListener('input',()=>session?.volume(level()),{signal:controller.signal});
  function locate(index) {
    head.hidden=false;
    head.style.left=100*index/preview.pcm.length+'%';
    position.textContent='$'+hex(preview.id)+' · '+index+' / '+preview.pcm.length;
  }
  function refresh(redraw) {
    select.value=sample.id;
    slider.value=sample.delay;
    get('delay-value').textContent=sample.delay+' ($'+hex(sample.delay)+')';
    get('faster').disabled=sample.delay===1;
    get('slower').disabled=sample.delay===255;
    const rate=dacClock/(sample.cycles??dacCycles(sample.delay));
    get('rate').textContent=rate.toFixed(1)+' Hz · '+(preview.pcm.length/rate).toFixed(3)+' s · '+preview.pcm.length+' samples';
    if(redraw) draw(wave,preview.pcm);
    for(const button of pads.children)
      button.setAttribute('aria-pressed',String(!!session && Number(button.value)===preview.id));
  }
  function close() {
    session?.close();
    session=null;
    head.hidden=true;
    position.textContent='';
    const redraw=preview.pcm!==sample.pcm;
    preview=sample;
    refresh(redraw);
    play.disabled=false;
    play.textContent='Play sample';
    stop.disabled=true;
  }
  async function start(id,offset=0) {
    session?.close();
    session=null;
    const pcm=samples.get(id);
    const redraw=pcm!==preview.pcm;
    preview={id,pcm,delay:sample.delay};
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
      current=session=audition(null,level(),locate,finish,{key,sample:preview,offset});
      refresh(redraw);
      locate(offset);
      await current.start();
      if(current===session) play.textContent='Playing…';
    } catch(error) {
      if(session===current || !current) { close(); showError(error); }
    }
  }
  play.onclick=()=>start(sample.id);
  stop.onclick=close;
  pads.replaceChildren();
  for(const id of ids) {
    const button=document.createElement('button');
    button.value=id;
    button.textContent=(id-128)+' · $'+hex(id);
    button.onclick=()=>start(id);
    pads.append(button);
  }
  window.addEventListener('keydown',e=>{
    if(e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || !root.getClientRects().length) return;
    if(e.target.closest?.('input:not([type=range]),select,textarea,[contenteditable]')) return;
    if(e.code==='Escape' && session) { close(); return; }
    if(!/^Digit[1-7]$/.test(e.code)) return;
    const id=128+Number(e.code.at(-1));
    if(samples.has(id)) { e.preventDefault(); start(id); }
  },{signal:controller.signal});
  wave.onclick=e=>{
    const bounds=wave.getBoundingClientRect();
    const n=preview.pcm.length;
    start(preview.id,Math.max(0,Math.min(n-1,Math.floor(n*(e.clientX-bounds.left)/bounds.width))));
  };
  select.onchange=()=>{
    const id=Number(select.value);
    close();
    onDraft(change(id,sample.delay));
    refresh(true);
  };
  function setDelay(value) {
    onDraft(change(sample.id,value));
    preview.delay=value;
    refresh(false);
  }
  slider.oninput=()=>setDelay(slider.valueAsNumber);
  get('faster').onclick=()=>setDelay(sample.delay-1);
  get('slower').onclick=()=>setDelay(sample.delay+1);
  close();
  refresh(true);
  const dispose=()=>{controller.abort(); close();};
  dispose.stop=close;
  return dispose;
}
