// SPDX-License-Identifier: BSD-3-Clause
import {decodeDdaData,encodeDdaData} from './dda_pcm.js';

// The selection is local. Only Trim and completed strokes replace the PCM
// payload, so the ordinary preset, Files and playback paths stay in sync.
export function createDdaEditor({canvas,tools,make,listen,number,redraw,replace,win}){
  let data='',length=0,start=0,end=0,mode='range',gesture=null,undo=null;
  function button(id,label,action){
    const el=make('button','',label);
    el.type='button';el.id=id;tools.append(el);
    listen(el,'pointerdown',event=>{event.preventDefault();el.ownerDocument.activeElement?.blur();});
    listen(el,'click',()=>{if(!tools.hidden&&!gesture)action();});
    return el;
  }
  const range=button('ddaRange','Range',()=>{mode='range';refresh();});
  const draw=button('ddaDraw','Draw',()=>{mode='draw';refresh();});
  const from=number(tools,'Start · sample','ddaStart',0,0,()=>start,(_,v)=>{start=v;refresh();},1,{keyboard:true});
  const to=number(tools,'End · exclusive','ddaEnd',1,1,()=>end,(_,v)=>{end=v;refresh();},1,{keyboard:true});
  const trim=button('ddaTrim','Trim',()=>apply(decodeDdaData(data).subarray(start,end)));
  const full=button('ddaFull','Full range',()=>{start=0;end=length;refresh();});
  const back=button('ddaUndo','Undo',()=>{
    if(!undo)return;
    const saved=undo;undo=null;
    data=saved.data;start=saved.start;end=saved.end;
    replace(data);
  });
  function apply(samples){
    const encoded=encodeDdaData(samples);
    if(encoded===data){refresh();return;}
    undo={data,start,end};
    data=encoded;start=0;end=samples.length;
    replace(data);
  }
  function controls(){
    range.setAttribute('aria-pressed',String(mode==='range'));
    draw.setAttribute('aria-pressed',String(mode==='draw'));
    from.setBounds(0,end-1);to.setBounds(start+1,length);
    trim.disabled=full.disabled=start===0&&end===length;
    back.disabled=!undo;
    canvas.dataset.edit=mode;
    canvas.title=mode==='range'?'Drag a boundary, then Trim to play and save only the selection.':'Draw 5-bit PCM. Release to apply.';
  }
  function refresh(){controls();redraw();}
  function cancel(){
    if(!gesture)return;
    start=gesture.start;end=gesture.end;gesture=null;
    refresh();
  }
  function sync(value,count,enabled){
    if(value!==data||!enabled){
      gesture=null;undo=null;start=0;end=count;data=value;mode='range';
    }
    length=count;
    tools.hidden=!enabled;
    if(enabled)controls();
    else {delete canvas.dataset.edit;canvas.title='';}
  }
  function point(event){
    const rect=canvas.getBoundingClientRect();
    const x=(event.clientX-rect.left)*canvas.width/rect.width;
    const y=(event.clientY-rect.top)*canvas.height/rect.height;
    const frame=Math.max(0,Math.min(length,Math.round((x-27)*length/(canvas.width-42))));
    const code=Math.max(0,Math.min(31,Math.round(31*(canvas.height-26-y)/(canvas.height-42))));
    return {frame,code};
  }
  function move(event){
    if(!gesture||gesture.id!==event.pointerId)return;
    const p=point(event);
    if(mode==='range'){
      if(gesture.left)start=Math.min(end-1,p.frame);
      else end=Math.max(start+1,p.frame);
    }else{
      p.frame=Math.min(length-1,p.frame);
      const prev=gesture.last??p;
      const delta=p.frame-prev.frame;
      for(let i=0;i<=Math.abs(delta);i++){
        gesture.samples[prev.frame+Math.sign(delta)*i]=Math.round(prev.code+(p.code-prev.code)*i/(Math.abs(delta)||1));
      }
      gesture.last=p;gesture.points.push(p);
    }
    refresh();
  }
  listen(canvas,'pointerdown',event=>{
    if(tools.hidden||gesture||event.button!==0)return;
    event.preventDefault();canvas.ownerDocument.activeElement?.blur();
    const frame=point(event).frame;
    canvas.setPointerCapture(event.pointerId);
    gesture={id:event.pointerId,start,end,left:frame-start<=end-frame,points:[],
      samples:mode==='draw'?decodeDdaData(data).slice():null};
    move(event);
  });
  listen(canvas,'pointermove',move);
  listen(canvas,'pointerup',event=>{
    if(!gesture||gesture.id!==event.pointerId)return;
    move(event);
    const {samples}=gesture;gesture=null;
    if(samples)apply(samples);
  });
  for(const type of ['pointercancel','lostpointercapture'])listen(canvas,type,event=>{
    if(gesture?.id===event.pointerId)cancel();
  });
  listen(win,'blur',cancel);
  function paint(ctx,left,right,top,bottom,y){
    if(tools.hidden)return;
    const x=frame=>left+(right-left)*frame/length;
    ctx.fillStyle='rgba(0,0,0,.6)';
    ctx.fillRect(left,top,x(start)-left,bottom-top);
    ctx.fillRect(x(end),top,right-x(end),bottom-top);
    ctx.fillStyle='#82e6dd';
    for(const frame of [start,end])ctx.fillRect(x(frame)-1,top,2,bottom-top);
    if(gesture?.samples){
      ctx.beginPath();ctx.strokeStyle='#fff';ctx.lineWidth=2;
      for(const p of gesture.points)ctx.lineTo(x(p.frame),y(p.code));
      ctx.stroke();
    }
  }
  return {sync,paint};
}
