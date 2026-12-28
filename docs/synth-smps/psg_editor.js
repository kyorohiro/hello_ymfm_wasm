// SPDX-License-Identifier: BSD-3-Clause
import {mountPreview} from './voice_preview.js';
import {hex} from './driver.js';
import {readHex,checkEnvelope} from './project.js';
import {attenuation} from './psg.js';

// Patch only the selected byte. Comments can contain arbitrary hex digits.
export function envelopeDraft(text) {
  const values=Array.from(checkEnvelope(readHex(text)));
  function change(index,value,insert=false) {
    if(!Number.isInteger(index) || index<0 || index>=values.length+(insert?1:0))
      throw Error('Invalid step.');
    if(value!==null && (!Number.isInteger(value) || value<0 || value>255 || value===128))
      throw Error('Delta must be 0–255 except 128 ($80 holds the last level).');
    if(insert && (value===null || values.length===65535)) throw Error('Cannot insert step.');
    if(!insert && values[index]===value) return text;
    let i=0;
    if(index===values.length) text+=(text?'\n':'')+hex(value);
    else text=text.replace(/;[^\n]*|[0-9a-f]{2}/gi,token=>{
      if(token.startsWith(';') || i++!==index) return token;
      return value===null?'':hex(value)+(insert?' '+token:'');
    });
    values.splice(index,insert?0:1,...(value===null?[]:[value]));
    return text;
  }
  return {values,change};
}

export function mountEnvelope(root,{values,change},onDraft,options) {
  const get=name=>root.querySelector('[data-'+name+']');
  const graph=get('graph'), base=get('base'), delta=get('delta'), step=get('step');
  const width=800, height=180, page=128;
  let index=0, first=0, count=0, drag=null;
  base.value=0;
  const preview=mountPreview(root,null,{...options,
    psg:{periods:options.periods,values,base:()=>Number(base.value)}});

  function render() {
    const n=values.length;
    index=Math.max(0,Math.min(n-1,index));
    first=Math.floor(index/page)*page;
    count=Math.min(page,n-first);
    step.max=Math.max(1,n);
    step.value=index+1;
    step.disabled=delta.disabled=get('remove').disabled=!n;
    get('previous').disabled=!index;
    get('next').disabled=index>=n-1;
    get('insert').disabled=n>=65535;
    delta.value=values[index]??'';
    get('error').textContent='';
    const level=i=>attenuation(Number(base.value),values[i]);
    get('info').textContent=n?
      'of '+n+' · $'+hex(values[index])+' · Att. '+level(index)+' · '+(index*1000/60).toFixed(1)+' ms':
      'Empty · no level writes';
    get('range').textContent=n?'Steps '+(first+1)+'–'+(first+count)+(first+count===n?' · Hold last level':''):'';
    const dx=width/Math.max(1,count);
    let path='';
    for(let i=0;i<count;i++) {
      const y=level(i+first)*height/15;
      path+=(i?'V'+y:'M0 '+y)+'H'+(i+1)*dx;
    }
    get('trace').setAttribute('d',path);
    get('cursor').setAttribute('x',(index-first)*dx);
    get('cursor').setAttribute('width',n?dx:0);
  }
  function edit(value,insert=false) {
    try {
      const at=index+(insert && values.length?1:0);
      onDraft(change(at,value,insert));
      preview.refresh();
      index=at;
      render();
    } catch(error) {
      render();
      get('error').textContent=error.message;
    }
  }
  get('previous').onclick=()=>{index--;render();};
  get('next').onclick=()=>{index++;render();};
  step.onchange=()=>{index=Math.round(step.valueAsNumber||1)-1;render();};
  delta.onchange=()=>edit(delta.valueAsNumber);
  base.onchange=()=>{
    base.value=Math.max(0,Math.min(255,Math.round(base.valueAsNumber||0)));
    preview.refresh();
    render();
  };
  get('insert').onclick=()=>edit(values[index]??0,true);
  get('remove').onclick=()=>edit(null);
  graph.onpointerdown=e=>{
    if(!count || e.button!==0 || drag) return;
    e.preventDefault();
    graph.setPointerCapture(e.pointerId);
    drag={id:e.pointerId,y:e.clientY};
    const rect=graph.getBoundingClientRect();
    index=first+Math.min(count-1,Math.max(0,Math.floor((e.clientX-rect.left)*count/rect.width)));
    render();
  };
  graph.onpointermove=e=>{
    if(!drag || drag.id!==e.pointerId || Math.abs(e.clientY-drag.y)<2 && !drag.moved) return;
    drag.moved=true;
    const rect=graph.getBoundingClientRect();
    const level=Math.min(15,Math.max(0,Math.round(15*(e.clientY-rect.top)/rect.height)));
    if(level!==attenuation(Number(base.value),values[index])) edit((level-Number(base.value))&255);
  };
  graph.onlostpointercapture=graph.onpointercancel=graph.onpointerup=()=>{drag=null;};
  render();
  const dispose=()=>preview.dispose();
  dispose.stop=preview.stop;
  return dispose;
}
