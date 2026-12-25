// SPDX-License-Identifier: BSD-3-Clause
// All coordinates are track-relative stereo PCM frames, end exclusive.
export function selectionWav(pcm,start,end){
  const size=(end-start)*4;
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||size<=0||end*4>pcm.byteLength)
    throw RangeError('Select a CD-DA interval first');
  if(size+44>32*1024*1024)throw RangeError('Select under 32 MiB of audio (about 190 seconds)');
  return stereoWav(new Uint8Array(pcm.buffer,pcm.byteOffset+4*start,size));
}

export function stereoWav(samples){
  const size=samples.byteLength;
  const bytes=new Uint8Array(size+44),view=new DataView(bytes.buffer);
  const tag=(offset,text)=>bytes.set(new TextEncoder().encode(text),offset);
  tag(0,'RIFF');view.setUint32(4,size+36,true);tag(8,'WAVEfmt ');view.setUint32(16,16,true);
  view.setUint16(20,1,true);view.setUint16(22,2,true);view.setUint32(24,44100,true);
  view.setUint32(28,176400,true);view.setUint16(32,4,true);view.setUint16(34,16,true);
  tag(36,'data');view.setUint32(40,size,true);
  bytes.set(samples,44);
  return bytes;
}

export function setupCddaWave({$,source,listen,preview,transfer,report,isVisible}){
  const canvas=$('cddaWave'),panel=$('cddaRange'),cursor=$('cddaCursor');
  if(!canvas)return ()=>{};
  let revision,frames=0,first=0,last=0,start=0,end=0,anchor=null,dirty=true,working=false;
  function paint(){
    const pcm=source.pcmView(),ctx=canvas.getContext('2d'),width=canvas.width;
    if(!pcm||!ctx)return;
    ctx.clearRect(0,0,width,160);
    for(let ch=0;ch<2;ch++){
      const y=40+ch*80;
      ctx.fillStyle=ch?'#a1e7da':'#ffc488';
      for(let x=0;x<width;x++){
        const a=first+Math.floor(x*(last-first)/width);
        const b=Math.max(a+1,first+Math.floor((x+1)*(last-first)/width));
        let low=32767,high=-32768;
        // Bound the work per overview pixel on long session files.
        for(let i=a;i<b;i+=Math.ceil((b-a)/256)){
          const v=pcm.getInt16(i*4+ch*2,true);
          low=Math.min(low,v);high=Math.max(high,v);
        }
        ctx.fillRect(x,y-high/900,1,Math.max(1,(high-low)/900));
      }
    }
    dirty=false;
  }
  const percent=f=>100*(f-first)/(last-first)+'%';
  function update(){
    $('cddaFrom').value=start;$('cddaTo').value=end;
    $('cddaSpan').textContent=((end-start)/44100).toFixed(3)+' s';
    const mark=$('cddaMark');
    mark.style.left=percent(start);mark.style.right=100*(last-end)/(last-first)+'%';
    $('cddaZoom').disabled=start===first&&end===last;
    $('cddaFull').disabled=first===0&&last===frames;
  }
  function zoom(a,b){first=a;last=b;dirty=true;render(source.read());update();}
  function render(value){
    panel.hidden=!value.track;
    if(!value.track){revision=null;return;}
    if(revision!==value.revision){
      revision=value.revision;anchor=null;first=start=0;last=end=frames=value.track.frames;
      dirty=true;update();
    }
    if(dirty&&isVisible())paint();
    const now=Math.round(value.position*44100);
    cursor.hidden=now<first||now>last;cursor.style.left=percent(now);
    const actual=value.actual;
    $('cddaFrame').textContent='Frame '+now+' · CD sector +'+Math.floor(now/588)+
      (actual?.endFrame!==undefined?' · '+(actual.loop?'Loop ':'Range ')+actual.startFrame+'–'+actual.endFrame:'');
    panel.disabled=value.busy||value.transportPending||working;
  }
  const frame=x=>Math.min(last,Math.max(first,first+Math.round((x-canvas.getBoundingClientRect().left)*(last-first)/canvas.getBoundingClientRect().width)));
  function drag(e){
    if(anchor===null)return;
    const f=frame(e.clientX);start=Math.min(f,anchor,last-1);end=Math.max(f,anchor,start+1);update();
  }
  listen(canvas,'pointerdown',e=>{
    if(e.button!==0||panel.disabled||anchor!==null)return;
    e.preventDefault();canvas.setPointerCapture(e.pointerId);anchor=frame(e.clientX);drag(e);
  });
  listen(canvas,'pointermove',e=>{if(canvas.hasPointerCapture(e.pointerId))drag(e);});
  listen(canvas,'lostpointercapture',()=>{anchor=null;});
  for(const id of ['cddaFrom','cddaTo'])listen($(id),'change',()=>{
    const a=$('cddaFrom').valueAsNumber,b=$('cddaTo').valueAsNumber;
    if(Number.isInteger(a)&&Number.isInteger(b)&&a>=0&&a<b&&b<=frames){
      start=a;end=b;if(a<first||b>last)zoom(0,frames);
    }else report(Error('Use 0 ≤ Start < End ≤ '+frames+' frames'));
    update();
  });
  listen($('cddaZoom'),'click',()=>zoom(start,end));
  listen($('cddaFull'),'click',()=>zoom(0,frames));
  listen($('cddaAll'),'click',()=>{start=0;end=frames;zoom(0,frames);});
  listen($('cddaPreview'),'click',()=>preview({offset:start/44100,end:end/44100,loop:$('cddaLoop').checked}));
  for(const kind of ['Dda','Msm'])listen($('cddaTo'+kind),'click',async()=>{
    if(working)return;
    working=true;render(source.read());
    try{
      const name='CD-'+source.read().selectedTrack+'-'+start+'-'+end+'.wav';
      await transfer(kind,{name,data:selectionWav(source.pcmView(),start,end)});
    }catch(error){report(error);}finally{working=false;render(source.read());}
  });
  return render;
}
