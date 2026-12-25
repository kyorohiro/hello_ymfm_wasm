// SPDX-License-Identifier: BSD-3-Clause
import {setupFadeControls} from './media_fader.js';
import {msmRangeBins,hasMsmInput,msmSettings,readMsmSettings,encodeMsmWav} from './msm5205_asset.js?v=huc-msm-files-1';
// The authored ADPCM sample, independent of the VGM reference decoder.
const hostTimeout=globalThis.setTimeout.bind(globalThis),hostClearTimeout=globalThis.clearTimeout.bind(globalThis);
const rateHz=rate=>1536000/(48*(16-rate));
const rawPath=path=>/\.(?:adpcm|adp|msm|msm5205|bin)$/i.test(path);
const wavPath=path=>/\.wav$/i.test(path);
export const isMsm5205SamplePath=path=>typeof path==='string'&&(wavPath(path)||rawPath(path));

// The decoder reports the absolute next nibble, including on loop wrap.
export function msmPlaybackView(actual,low,high){
  if(actual?.state!=='playing'||actual.mode!=='pce'||high<=low)return null;
  const {offset,length,positionNibbles:next,loop}=actual,end=offset+length;
  if(![offset,length,next].every(Number.isInteger)||offset<0||next<offset||next>=end||end>131072)return null;
  const left=Math.max(low,offset),right=Math.min(high,end);
  const percent=point=>100*(point-low)/(high-low)+'%';
  return {
    start:offset,end,next,loop,byte:next>>>1,half:next%2?'L':'H',
    span:left<right?{left:percent(left),width:100*(right-left)/(high-low)+'%',wrap:loop&&offset>=low}:null,
    head:next>=low&&next<high?percent(next):null
  };
}

export function setupMsm5205Controls({root,source,project,files,download,addFiles,onStatus=()=>{},onOutput=()=>{},beforePlay=()=>{},afterPlay=()=>{},isVisible=()=>!root.hidden}={}){
  const doc=root.ownerDocument,win=doc.defaultView??globalThis,$=id=>root.querySelector('#'+id),listeners=[];
  const select=$('msmSampleSelect'),format=$('msmSampleFormat'),load=$('msmLoadSample'),cancel=$('msmCancelLoad');
  const play=$('msmPlay'),stop=$('msmStop'),loop=$('msmLoop'),rate=$('msmRate'),hz=$('msmRateHz');
  const info=$('msmSampleInfo'),capacity=$('msmSampleCapacity'),stateNode=$('msmSourceState'),status=$('msmSourceStatus');
  const hint=$('msmNextPlayHint'),canvas=$('msmSampleWave'),ctx=canvas.getContext('2d');
  let disposed=false,selected=null,signature='',lastWave=null,loading=null,loadSerial=0,drag=null,timer=null,polling=false,localError='',lastRevision=-1,playPending=false,playSerial=0;
  const listen=(node,type,fn)=>{node.addEventListener(type,fn);listeners.push(()=>node.removeEventListener(type,fn));};
  const report=error=>{if(disposed||error?.name==='AbortError')return;localError=error?.message??String(error);render();onStatus('MSM5205: '+localError,true);};
  const entries=()=>project.listEntries().filter(entry=>entry.fileType==='binary'&&isMsm5205SamplePath(entry.path));
  const disposeFade=setupFadeControls(root,source,report);
  function cancelPlay(){playSerial++;playPending=false;render();}
  function cancelPending({all=false}={}){loadSerial++;loading?.controller.abort();loading=null;if(all)source.cancelLoad();}
  function settingsText(path){const file=project.fs.get(path+'.json');return file?.type==='text'?file.data:null;}
  function refreshFiles(){
    if(disposed)return;
    const files=entries(),nextSignature=JSON.stringify(files.map(file=>[file.path,file.revision]));
    if(loading&&(!files.some(file=>file.path===loading.path&&file.revision===loading.revision)||
      (!loading.wav&&settingsText(loading.path)!==loading.metadata)))cancelPending();
    if(signature!==nextSignature){
      signature=nextSignature;const placeholder=doc.createElement('option');placeholder.value='';placeholder.textContent=files.length?'Choose a sample…':'No WAV / ADPCM files';placeholder.disabled=true;
      select.replaceChildren(placeholder,...files.map(file=>{const option=doc.createElement('option');option.value=file.path;option.textContent=file.path.slice(1);return option;}));
    }
    const previous=selected;
    selected=files.some(file=>file.path===project.selectedPath)?project.selectedPath:files.some(file=>file.path===selected)?selected:files[0]?.path??null;
    select.value=selected??'';if(previous!==selected)format.value=selected&&wavPath(selected)?'wav':'adpcm';render();
  }
  let first=0,end=0,low=0,high=0,total=0,stroke=null,overlay=false;
  const range=$('msmRangeInfo'),compare=$('msmCompare');
  const readout=$('msmReadout'),playingRange=$('msmPlayingRange');
  function monitor(track){
    const span=track.querySelector('.msm-play-span'),head=track.querySelector('.msm-play-head');
    return view=>{
      span.hidden=!view?.span;head.hidden=view?.head==null;
      if(!span.hidden){
        span.style.left=view.span.left;span.style.width=view.span.width;
        span.classList.toggle('is-loop',track.id==='msmWaveTrack'&&view.span.wrap);
      }
      if(!head.hidden)head.style.left=view.head;
    };
  }
  const showRam=monitor($('msmRamTrack')),showWave=monitor($('msmWaveTrack'));
  function updatePosition(actual){
    const ram=msmPlaybackView(actual,0,131072);
    showRam(ram);showWave(msmPlaybackView(actual,low,high));
    readout.textContent=ram?'RAM $'+ram.byte.toString(16).toUpperCase().padStart(4,'0')+' '+ram.half+' · '+ram.next:'RAM $0000–$FFFF';
    playingRange.textContent=ram?(ram.loop?'↶ Loop':'▶ Play')+' ['+ram.start+', '+ram.end+')':'';
  }
  let exporting=false,pendingLoop=null;
  function updateRange(){
    const value=source.read(),partial=first!==0||end!==total,span=high-low;
    updatePosition(value.actual);
    range.dataset.start=String(first);range.dataset.end=String(end);
    range.textContent=total?`[${first}, ${end}) · ${end-first} samples · ${Math.ceil((end-first)/2)} bytes · ×${(total/span).toFixed(1)}`:'';
    play.textContent=(value.state==='playing'?'Replay':'Play')+(partial?' selection':'');
    compare.hidden=!hasMsmInput(value.asset?.wave);
    compare.setAttribute('aria-pressed',String(overlay));
    const disabled={SaveRange:!total||exporting,Raw:!total||exporting,Wav:!total||exporting,ZoomIn:span<=1,ZoomOut:span===total,Fit:span===total,Earlier:low===0,Later:high===total,
      Full:!partial&&!(value.state==='playing'&&(value.actual.offset!==0||value.actual.length!==total)),Focus:low===first&&high===end,Trim:!partial,Undo:!source.canUndoTrim()};
    for(const [id,off] of Object.entries(disabled))$('msm'+id).disabled=value.busy||off;
  }
  function view(start,size){
    size=Math.min(total,Math.max(1,Math.round(size)));
    low=Math.max(0,Math.min(total-size,Math.round(start)));high=low+size;
  }
  function zoom(scale){
    const size=Math.max(1,Math.round((high-low)*scale));
    view((low+high-size)/2,size);
  }
  async function exportRange(kind){
    if(exporting||disposed)return;
    const clip=source.selection(first,end);
    const name=files.sampleName(clip.name.replace(/\.(adpcm|adp|msm|msm5205|bin)$/i,'')).slice(0,-4);
    exporting=true;localError='';
    try{
      if(kind==='save'){
        const path=await files.saveSample(name,clip.bytes,msmSettings(clip));
        if(!disposed&&project.fs.has(path)){project.select(path);refreshFiles();}
      }else if(kind==='wav'){
        const bytes=await encodeMsmWav(clip);
        if(!disposed)download(name+'.wav',bytes,'audio/wav');
      }else download(name+'.adpcm',clip.bytes,'application/octet-stream');
    }finally{exporting=false;if(!disposed)render();}
  }
  const selection=()=>({offset:first,length:end-first});
  function applyRange(){void source.setLiveRange(selection()).catch(report);}
  const actions={
    SaveRange:()=>exportRange('save'),Raw:()=>exportRange('raw'),Wav:()=>exportRange('wav'),
    ZoomIn:()=>zoom(.5),ZoomOut:()=>zoom(2),Fit:()=>view(0,total),
    Earlier:()=>view(low-Math.ceil((high-low)/2),high-low),Later:()=>view(low+Math.ceil((high-low)/2),high-low),
    Focus:()=>view(first,end-first),Full:()=>{first=0;end=total;applyRange();},Compare:()=>{overlay=!overlay;},
    Trim:()=>{cancelPlay();return source.trim(first,end);},Undo:()=>{cancelPlay();return source.undoTrim();}
  };
  for(const [id,action] of Object.entries(actions)){
    const button=$('msm'+id);
    listen(button,'pointerdown',event=>event.preventDefault());
    listen(button,'click',()=>{button.blur();Promise.resolve(action()).catch(report);updateRange();draw();});
  }
  function sampleAt(event){
    const rect=canvas.getBoundingClientRect(),width=Math.max(280,rect.width);
    const fraction=((event.clientX-rect.left)*width/rect.width-12)/(width-24);
    return Math.round(low+Math.min(1,Math.max(0,fraction))*(high-low));
  }
  function edgeAt(anchor){
    const radius=9*(high-low)/Math.max(1,canvas.getBoundingClientRect().width-24);
    const distance=p=>p<low||p>high?Infinity:Math.abs(p-anchor);
    return Math.min(distance(first),distance(end))>radius?null:distance(first)<=distance(end)?'start':'end';
  }
  function selectRange(event){
    if(!stroke){
      canvas.style.cursor=total&&edgeAt(sampleAt(event))?'ew-resize':'crosshair';
      return;
    }
    if(stroke.id!==event.pointerId)return;
    const point=sampleAt(event);
    const oldFirst=first,oldEnd=end;
    if(stroke.handle==='start')first=Math.min(end-1,point);
    else if(stroke.handle==='end')end=Math.max(first+1,point);
    else {first=Math.min(stroke.anchor,point,high-1);end=Math.max(first+1,stroke.anchor,point);}
    if(stroke.handle&&(first!==oldFirst||end!==oldEnd))applyRange();
    updateRange();draw();
  }
  listen(canvas,'pointerdown',event=>{
    if(event.button!==0||stroke||!total||source.read().busy)return;
    event.preventDefault();doc.activeElement?.blur?.();
    const anchor=sampleAt(event),handle=edgeAt(anchor);
    stroke={id:event.pointerId,anchor,handle,first,end};
    canvas.setPointerCapture(stroke.id);selectRange(event);
  });
  listen(canvas,'pointermove',selectRange);
  for(const type of ['pointerup','pointercancel','lostpointercapture'])listen(canvas,type,event=>{
    if(stroke?.id!==event.pointerId)return;
    if(type==='pointerup'){
      selectRange(event);
      if(!stroke.handle)applyRange();
    }else cancelStroke();
    stroke=null;
  });
  function cancelStroke(){
    if(stroke&&!stroke.handle){first=stroke.first;end=stroke.end;updateRange();draw();}
    stroke=null;
  }
  listen(win,'blur',cancelStroke);
  function draw(){
    if(!ctx||disposed)return;const value=source.read(),wave=value.asset?.wave;
    const width=Math.max(280,Math.round(canvas.getBoundingClientRect().width||900)),height=180,dpr=Math.min(2,win.devicePixelRatio||1);
    canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.fillStyle='#192128';ctx.fillRect(0,0,width,height);ctx.strokeStyle='#526069';ctx.lineWidth=1;
    for(const y of [16,height/2,height-16]){ctx.beginPath();ctx.moveTo(12,y);ctx.lineTo(width-12,y);ctx.stroke();}
    canvas.dataset.binCount=String(wave?.bins.length??0);canvas.dataset.peak=String(wave?.peak??0);
    if(!wave){ctx.fillStyle='#aebdc7';ctx.font='13px sans-serif';ctx.fillText('Load a sample to view decoded ADPCM.',18,height/2-12);return;}
    const x=point=>12+(point-low)*(width-24)/(high-low);
    function plot(input,color){
      const bins=msmRangeBins(wave,low,high,width-24,input);
      const step=(width-24)/bins.length,y=v=>height/2-v*(height-32)/2;
      ctx.strokeStyle=color;ctx.lineWidth=input?1:1.5;ctx.beginPath();
      bins.forEach(({min,max},i)=>{
        const left=12+i*step;
        if(min===max){ctx.moveTo(left,y(min));ctx.lineTo(left+step,y(min));}
        else{ctx.moveTo(left+step/2,y(max));ctx.lineTo(left+step/2,y(min));}
      });ctx.stroke();
    }
    plot(false,'#78c9ed');
    if(overlay)plot(true,'#ffc27faa');
    ctx.fillStyle='#0008';
    ctx.fillRect(12,0,x(Math.min(high,Math.max(low,first)))-12,height);
    ctx.fillRect(width-12,0,x(Math.max(low,Math.min(high,end)))-(width-12),height);
    ctx.fillStyle='#ffcb87';
    for(const point of [first,end])if(point>=low&&point<=high)ctx.fillRect(x(point)-1,0,2,height);
  }
  function render(){
    if(disposed)return;const value=source.read(),asset=value.asset,actual=value.actual;
    if(lastRevision!==value.revision){lastRevision=value.revision;localError='';stroke=null;overlay=false;first=low=0;high=end=total=asset?.info.frames??0;}
    const dataset={sourceId:value.sourceId,revision:value.revision,sourceState:value.state,busy:value.busy,playPending,assetBytes:asset?.info.bytes??0,assetFrames:asset?.info.frames??0,assetPath:asset?.path??asset?.info.path??'',defaultRate:value.defaults.rate,defaultLoop:value.defaults.loop,activeRate:actual?.rate??'',activeLoop:actual?.loop??''};
    for(const node of [root,stateNode])for(const[key,item]of Object.entries(dataset))node.dataset[key]=String(item);
    rate.textContent=String(value.defaults.rate);rate.setAttribute('aria-valuenow',String(value.defaults.rate));
    hz.textContent=`${rateHz(value.defaults.rate).toLocaleString('en-US',{maximumFractionDigits:1})} Hz`;
    loop.checked=pendingLoop?.value??(actual?.state==='playing'&&actual.mode==='pce'?actual.loop:value.defaults.loop);
    root.querySelector('[data-msm-rate-delta="-1"]').disabled=value.defaults.rate===0;
    root.querySelector('[data-msm-rate-delta="1"]').disabled=value.defaults.rate===15;
    load.disabled=!selected||value.busy;cancel.hidden=!value.busy;
    play.disabled=!asset||value.busy||playPending;stop.disabled=!(playPending||value.busy||value.state==='playing');
    updateRange();
    capacity.value=asset?.info.bytes??0;
    info.textContent=asset?`${asset.name??asset.info.name} · ${asset.info.bytes.toLocaleString()} / 65,536 bytes · ${asset.info.frames.toLocaleString()} samples${asset.info.paddedFrames!==asset.info.frames?` (${asset.info.paddedFrames.toLocaleString()} packed)`:''} · ${(asset.info.frames/rateHz(value.defaults.rate)).toFixed(3)} s at the selected Rate`:'No sample loaded · choose a WAV or packed ADPCM file from Files.';
    stateNode.textContent=playPending?'Starting…':value.busy?'Preparing sample…':value.state==='playing'?`Playing${actual?.mode==='raw'?' · raw register input':''}`:value.state==='ended'?'Finished':asset?'Ready':'Empty';
    status.textContent=localError||value.error||'';status.dataset.error=String(Boolean(localError||value.error));
    hint.textContent='Drag to select. Rate changes live. Loop and edge drags apply live. Release to apply a new selection. Trim changes RAM only.'+(value.state==='playing'&&actual?` Playing: Rate ${actual.rate} · ${rateHz(actual.rate).toLocaleString('en-US',{maximumFractionDigits:1})} Hz · Loop ${actual.loop?'On':'Off'}.`:'');
    const waveKey=asset?`${value.sourceId}:${value.revision}`:'empty';
    if(lastWave!==waveKey){lastWave=waveKey;draw();}
    schedulePoll();
  }
  function schedulePoll(){
    if(disposed||timer!==null||polling||source.read().state!=='playing'||doc.hidden)return;
    timer=hostTimeout(async()=>{timer=null;if(disposed)return;polling=true;try{await source.getState();}catch(error){report(error);}finally{polling=false;if(!disposed){render();onOutput();}}},isVisible()?100:300);
  }
  // Only a deliberate Files open loads RAM. Project selection also changes on save and restore.
  function openAdpcm(path){
    if(disposed||path!==project.selectedPath||!/\.adpcm$/i.test(path))return false;
    refreshFiles();
    if(selected!==path)return false;
    format.value='adpcm';
    cancelPlay();
    return loadSelected();
  }
  async function loadSelected(){
    if(disposed||!selected)return false;
    const entry=entries().find(file=>file.path===selected),file=project.fs.get(selected);if(!entry||file?.type!=='binary')return false;
    cancelPending();const serial=++loadSerial,controller=new AbortController(),path=selected;
    const wav=format.value==='wav',metadata=wav?null:settingsText(path);
    loading={controller,path,revision:entry.revision,wav,metadata};localError='';
    try{
      const options={name:path.split('/').pop(),path,rate:source.read().defaults.rate,signal:controller.signal};
      const settings=readMsmSettings(metadata,file.data);
      if(settings){options.rate=settings.rate;options.loop=settings.loop;options.packedFrames=settings.frames;}
      await source[wav?'loadSample':'loadMemory'](file.data,options);
      if(disposed||serial!==loadSerial||controller.signal.aborted)return false;
      onStatus(`Loaded ${path} into MSM5205 · press Play to hear it. Code and HuC6280 continue.`);return true;
    }catch(error){if(serial===loadSerial)report(error);return false;}
    finally{if(serial===loadSerial){loading=null;render();}}
  }
  function setRate(value){localError='';void source.setLiveRate(Math.max(0,Math.min(15,Math.round(value)))).catch(report);}
  listen(select,'change',()=>{select.blur();cancelPending();selected=select.value;format.value=wavPath(selected)?'wav':'adpcm';localError='';project.select(selected);render();});
  listen(format,'change',()=>{format.blur();localError='';});
  listen(load,'click',()=>{load.blur();void loadSelected();});
  listen(cancel,'click',()=>{cancel.blur();cancelPending({all:true});localError='';render();onStatus('MSM5205 load cancelled · previous sample kept.');});
  listen($('msmAddFiles'),'click',()=>{doc.activeElement?.blur?.();addFiles();});
  listen(play,'click',()=>{
    const revision=lastRevision,offset=first,length=end-first;play.blur();localError='';const serial=++playSerial;playPending=true;render();
    void(async()=>{
      // Synchronous gesture guards must not defer capturing the source's
      // operation token beyond a later Stop in this same event turn.
      const readiness=beforePlay();if(readiness&&typeof readiness.then==='function')await readiness;
      if(disposed||serial!==playSerial)return;
      if(revision!==lastRevision)return;
      await source.play({offset,length});if(disposed||serial!==playSerial)return;
      await afterPlay();onOutput();
    })().catch(error=>{if(serial===playSerial)report(error);}).finally(()=>{if(!disposed&&serial===playSerial){playPending=false;render();}});
  });
  listen(stop,'click',()=>{stop.blur();cancelPlay();cancelPending({all:true});localError='';void source.stop().then(onOutput).catch(report);});
  listen(loop,'change',async()=>{
    loop.blur();localError='';
    const edit=pendingLoop={value:loop.checked};
    try{await source.setLiveRange({loop:edit.value});}
    catch(error){report(error);}
    finally{if(pendingLoop===edit){pendingLoop=null;render();}}
  });
  for(const button of root.querySelectorAll('[data-msm-rate-delta]')){
    listen(button,'pointerdown',event=>{if(event.button===0){event.preventDefault();doc.activeElement?.blur?.();}});
    listen(button,'click',()=>{button.blur();setRate(source.read().defaults.rate+Number(button.dataset.msmRateDelta));});
  }
  listen(rate,'keydown',event=>{const current=source.read().defaults.rate;
    const next=event.key==='Home'?0:event.key==='End'?15:['ArrowUp','ArrowRight'].includes(event.key)?current+1:['ArrowDown','ArrowLeft'].includes(event.key)?current-1:event.key==='PageUp'?current+5:event.key==='PageDown'?current-5:null;
    if(next===null)return;event.preventDefault();event.stopPropagation();setRate(next);
  });
  listen(rate,'pointerdown',event=>{if(event.button!==0)return;event.preventDefault();doc.activeElement?.blur?.();drag={id:event.pointerId,x:event.clientX,value:source.read().defaults.rate};rate.setPointerCapture(event.pointerId);rate.classList.add('is-dragging');});
  listen(rate,'pointermove',event=>{if(drag?.id===event.pointerId)setRate(drag.value+Math.round((event.clientX-drag.x)/8));});
  function endDrag(event){if(!drag||event?.pointerId!==undefined&&event.pointerId!==drag.id)return;const id=drag.id;drag=null;rate.classList.remove('is-dragging');if(rate.hasPointerCapture?.(id))rate.releasePointerCapture(id);}
  for(const type of ['pointerup','pointercancel','lostpointercapture'])listen(rate,type,endDrag);
  listen(win,'blur',endDrag);listen(doc,'visibilitychange',()=>{if(doc.hidden){hostClearTimeout(timer);timer=null;endDrag();}else{render();}});
  const unwatch=project.onDidChange(refreshFiles),unsubscribe=source.subscribe(render);
  const resize=typeof win.ResizeObserver==='function'?new win.ResizeObserver(draw):null;resize?.observe(canvas);
  refreshFiles();draw();
  return{refresh:render,refreshFiles,selection,openAdpcm,loadSelected,cancelPlay,
    dispose(){if(disposed)return;disposed=true;disposeFade();playSerial++;playPending=false;loading?.controller.abort();loading=null;hostClearTimeout(timer);resize?.disconnect();unwatch();unsubscribe();for(const remove of listeners)remove();},
  };
}
