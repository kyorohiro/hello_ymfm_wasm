// SPDX-License-Identifier: BSD-3-Clause
import {decodeDdaData,encodeDdaData} from './dda_pcm.js';

// The selection is local. Only Trim and completed strokes replace the PCM
// payload, so the ordinary preset, Files and playback paths stay in sync.
export function createDdaEditor({canvas,tools,plot,make,listen,number,redraw,replace,win,onPreview,onWav}){
  let data='',length=0,start=0,end=0,mode='range',gesture=null,undo=null;
  let low=0,high=0,positions=[];
  const markers=Array.from({length:6},(_,ch)=>{
    const marker=make('span','huc-dda-head',String(ch+1));
    marker.hidden=true;marker.setAttribute('aria-hidden','true');
    plot.append(marker);return marker;
  });
  function showPositions(next){
    positions=next;
    markers.forEach((marker,ch)=>{
      const pos=positions[ch];
      marker.hidden=tools.hidden||!Number.isFinite(pos)||pos<low||pos>=high;
      if(!marker.hidden)marker.style.left=((pos-low)/(high-low)*100)+'%';
    });
  }
  function button(id,label,action,parent=tools){
    const el=make('button','',label);
    el.type='button';el.id=id;parent.append(el);
    listen(el,'pointerdown',event=>{event.preventDefault();el.ownerDocument.activeElement?.blur();});
    listen(el,'click',()=>{if(!tools.hidden&&!gesture)action();});
    return el;
  }
  let previewing=false,loop=false,lastRange='';
  const bounds=()=>({start,end,loop});
  const preview=button('ddaPreview','Preview selection',()=>onPreview(previewing?'stop':'start',bounds()));
  const repeat=button('ddaPreviewLoop','',()=>{loop=!loop;controls();});
  for(const [id,label] of [['ddaSaveWav','Save WAV'],['ddaDownloadWav','Download WAV']]){
    const control=button(id,label,()=>onWav({start,end},id==='ddaSaveWav'));
    control.title=label==='Save WAV'?'Save selection in samples/':'Download selection as mono WAV';
  }
  function setPreview(active){
    if(previewing===active)return;
    previewing=active;
    preview.textContent=active?'Stop preview':'Preview selection';
    preview.setAttribute('aria-pressed',String(active));
    lastRange=active?rangeKey():'';
  }
  function rangeKey(){return start+':'+end+':'+loop;}
  const range=button('ddaRange','Range',()=>{mode='range';refresh();});
  const draw=button('ddaDraw','Draw',()=>{mode='draw';refresh();});
  const from=number(tools,'Start · sample','ddaStart',0,0,()=>start,(_,v)=>{start=v;refresh();},1,{keyboard:true});
  const to=number(tools,'End · exclusive','ddaEnd',1,1,()=>end,(_,v)=>{end=v;refresh();},1,{keyboard:true});
  const trim=button('ddaTrim','Trim',()=>apply(decodeDdaData(data).subarray(start,end)));
  const full=button('ddaFull','Full range',()=>{start=0;end=length;refresh();});
  const back=button('ddaUndo','Undo',()=>{
    if(!undo)return;
    if(previewing)onPreview('stop');
    const saved=undo;undo=null;
    data=saved.data;start=saved.start;end=saved.end;low=saved.low;high=saved.high;showPositions([]);
    replace(data);
  });
  const nav=make('div','huc-dda-actions');nav.id='ddaZoom';tools.append(nav);
  function windowAt(center,size){
    const span=Math.min(length,Math.max(1,size));
    low=Math.min(length-span,Math.max(0,Math.floor(center-span/2)));
    high=low+span;
    refresh();
  }
  const less=button('ddaZoomOut','−',()=>windowAt((low+high)/2,(high-low)*2),nav);
  less.setAttribute('aria-label','Zoom out');
  const zoom=button('ddaZoomFit','Fit',()=>windowAt(length/2,length),nav);
  const more=button('ddaZoomIn','+',()=>windowAt((low+high)/2,Math.ceil((high-low)/2)),nav);
  more.setAttribute('aria-label','Zoom in');
  const focus=button('ddaZoomSelection','Zoom selection',()=>windowAt((start+end)/2,end-start),nav);
  const prev=button('ddaPrev','‹',()=>windowAt(low,high-low),nav);
  const next=button('ddaNext','›',()=>windowAt(high+(high-low)%2,high-low),nav);
  prev.setAttribute('aria-label','View earlier samples');next.setAttribute('aria-label','View later samples');
  const visible=make('output');visible.id='ddaVisible';nav.append(visible);
  function apply(samples){
    const encoded=encodeDdaData(samples);
    if(encoded===data){refresh();return;}
    if(previewing)onPreview('stop');
    undo={data,start,end,low,high};
    if(samples.length!==length){low=0;high=samples.length;}
    showPositions([]);
    data=encoded;start=0;end=samples.length;
    replace(data);
  }
  function controls(){
    repeat.textContent=loop?'Loop preview · On':'Loop preview · Off';
    repeat.setAttribute('aria-pressed',String(loop));
    if(previewing&&lastRange!==rangeKey()){
      lastRange=rangeKey();
      onPreview('update',bounds());
    }
    range.setAttribute('aria-pressed',String(mode==='range'));
    draw.setAttribute('aria-pressed',String(mode==='draw'));
    from.setBounds(0,end-1);to.setBounds(start+1,length);
    trim.disabled=full.disabled=start===0&&end===length;
    back.disabled=!undo;
    zoom.disabled=less.disabled=high-low===length;
    more.disabled=high-low<=1;
    focus.disabled=low===start&&high===end;
    prev.disabled=low===0;next.disabled=high===length;
    visible.textContent=`${low}–${high-1} / ${length}`;
    showPositions(positions);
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
      if(previewing)onPreview('stop');
      gesture=null;undo=null;start=low=0;end=high=count;showPositions([]);data=value;mode='range';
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
    const frame=Math.max(low,Math.min(high,low+Math.round((x-27)*(high-low)/(canvas.width-42))));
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
      p.frame=Math.min(high-1,p.frame);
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
    gesture={id:event.pointerId,start,end,left:frame-Math.max(low,start)<=Math.min(high,end)-frame,points:[],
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
    const x=frame=>left+(right-left)*(frame-low)/(high-low);
    const edge=frame=>Math.max(left,Math.min(right,x(frame)));
    ctx.fillStyle='rgba(0,0,0,.6)';
    ctx.fillRect(left,top,edge(start)-left,bottom-top);
    ctx.fillRect(edge(end),top,right-edge(end),bottom-top);
    ctx.fillStyle='#82e6dd';
    for(const frame of [start,end])if(frame>=low&&frame<=high)ctx.fillRect(x(frame)-1,top,2,bottom-top);
    if(gesture?.samples){
      ctx.beginPath();ctx.strokeStyle='#fff';ctx.lineWidth=2;
      for(const p of gesture.points)ctx.lineTo(x(p.frame),y(p.code));
      ctx.stroke();
    }
  }
  return {sync,paint,setPreview,showPositions,viewport:()=>({low,high})};
}
