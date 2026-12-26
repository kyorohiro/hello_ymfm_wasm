// SPDX-License-Identifier: BSD-3-Clause
import {sample,stroke} from './wave.js';

export function bindWaveEditor(readBank){
  const $=id=>document.getElementById(id);
  const bank=$('waveBank');
  let level=64;
  for(const button of document.querySelectorAll('[data-level]'))button.onclick=()=>{
    level=Number(button.dataset.level);
    for(const item of document.querySelectorAll('[data-level]'))
      item.setAttribute('aria-pressed',String(item===button));
  };
  const graph=waveGraph($,bytes=>{
    bank.value=Array.from({length:bytes.length/16},(_,i)=>
      Array.from(bytes.subarray(i*16,i*16+16),n=>n.toString(16).toUpperCase().padStart(2,'0')).join(' ')).join('\n');
    bank.dispatchEvent(new Event('change'));
  });
  const refresh=()=>graph.load(readBank,0x5500);
  bank.addEventListener('input',refresh);
  refresh();
  return ()=>({wave:graph.wave(),level});
}

export function waveGraph($,write){
  const canvas=$('waveDraw'),ctx=canvas.getContext('2d');
  const hex=n=>n.toString(16).toUpperCase().padStart(2,'0');
  let offset=0,bytes,previous,drag,cursor=0,base;
  const selected=()=>bytes.subarray(offset,offset+16);
  function draw(){
    ctx.fillStyle='#172e31';
    ctx.fillRect(0,0,960,256);
    if(!bytes)return;
    const wave=selected();
    for(let i=0;i<32;i++){
      const y=16*(15-sample(wave,i));
      ctx.fillStyle=i===cursor?'#f7bb75':'#91d5bb';
      ctx.fillRect(i*30+1,y,28,16);
      ctx.fillStyle='#35635b';
      ctx.fillRect(i*30+1,y+16,28,240-y);
    }
    $('waveAddress').textContent='$'+hex(base+offset).padStart(4,'0');
    $('wavePrev').disabled=offset===0;
    $('waveNext').disabled=offset+16>=bytes.length;
    $('waveUndo').disabled=!previous;
    $('waveInfo').textContent='Sample '+cursor+' · Level '+sample(wave,cursor)+' / 15';
    if($('waveHex'))$('waveHex').textContent=Array.from(wave,hex).join(' ');
  }
  function load(readBank,address,reset=false,start=0){
    base=address;
    if(reset){offset=start-start%16;cursor=(start%16)*2;}
    previous=drag=null;
    try{
      bytes=readBank();
      if(!bytes.length||bytes.length%16)throw Error('Expected 16 bytes per waveform · edit hex');
      if(offset>=bytes.length)offset=0;
    }catch(error){
      bytes=null;
      $('waveInfo').textContent=error.message;
      $('waveAddress').textContent='—';
      if($('waveHex'))$('waveHex').textContent='';
      $('wavePrev').disabled=$('waveNext').disabled=$('waveUndo').disabled=true;
    }
    canvas.hidden=!bytes;
    draw();
  }
  function save(){
    write(bytes);
    draw();
  }
  function move(delta){
    offset+=delta;
    previous=drag=null;
    draw();
  }
  $('wavePrev').onclick=()=>move(-16);
  $('waveNext').onclick=()=>move(16);
  $('waveUndo').onclick=()=>{selected().set(previous);previous=drag=null;save();};
  function paint(e){
    if(drag?.id!==e.pointerId)return;
    const box=canvas.getBoundingClientRect();
    cursor=Math.min(31,Math.max(0,Math.floor(32*(e.clientX-box.left)/box.width)));
    const point={x:cursor,y:Math.min(15,Math.max(0,15-Math.floor(16*(e.clientY-box.top)/box.height)))};
    stroke(selected(),drag.last??point,point);
    drag.last=point;
    save();
  }
  canvas.onpointerdown=e=>{
    if(!bytes||drag||e.button!==0)return;
    canvas.focus({preventScroll:true});
    canvas.setPointerCapture(e.pointerId);
    previous=selected().slice();
    drag={id:e.pointerId};
    paint(e);
  };
  canvas.onpointermove=paint;
  canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>{
    if(drag?.id===e.pointerId)drag=null;
  };
  canvas.onkeydown=e=>{
    if(!bytes||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;
    e.preventDefault();
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
      cursor=Math.max(0,Math.min(31,cursor+(e.key==='ArrowLeft'?-1:1)));
      draw();
    }else{
      const y=Math.max(0,Math.min(15,sample(selected(),cursor)+(e.key==='ArrowUp'?1:-1)));
      previous=selected().slice();
      stroke(selected(),{x:cursor,y},{x:cursor,y});
      save();
    }
  };
  return {load,wave(){
    if(!bytes)throw Error('Check Wave bank in Loop trace');
    return selected().slice();
  }};
}
