// SPDX-License-Identifier: BSD-3-Clause
const hex=n=>n.toString(16).toUpperCase().padStart(2,'0');
const clamp=(x,min,max)=>Math.max(min,Math.min(max,x));

// Walk storage order, not execution order. Each jump ends one editable section.
export function sections(bytes,base,profile){
  const result=[];
  const starts=new Set();
  for(let i=0;i<bytes.length;){
    const part={address:base+i,entries:[],jump:null};
    while(i<bytes.length&&bytes[i]){
      if(i+1>=bytes.length)throw Error('Incomplete duration / value pair');
      starts.add(base+i);
      part.entries.push(i);
      i+=2;
    }
    if(!part.entries.length)throw Error('Expected a duration before the jump');
    if(i<bytes.length){
      const relative=profile==='ffl1';
      if(i+(relative?1:2)>=bytes.length)throw Error('Incomplete jump');
      part.jump=relative?base+bytes[i+1]:bytes[i+1]+256*bytes[i+2];
      i+=relative?2:3;
    }
    result.push(part);
  }
  for(const part of result)if(!profile&&part.jump!==null&&!starts.has(part.jump))
    throw Error('Jump does not point to a duration in this bank');
  return result;
}

export function readValue(raw,volume){
  return volume?raw>>4:raw>=128?raw-256:raw;
}
export function editValue(raw,value,volume){
  return volume?(clamp(value,0,15)<<4)|(raw&15):clamp(value,-128,127)&255;
}

export function bindTableEditor(field,base,read,preview){
  const volume=field.id==='levels';
  const root=document.getElementById(field.id+'Graph');
  const load=tableGraph(root,bytes=>{
    let cursor=0;
    field.value=field.value.replace(/[a-f\d]{2}/gi,()=>hex(bytes[cursor++]));
    preview();
  });
  const refresh=()=>load(()=>read(field.id),base,volume);
  field.addEventListener('input',refresh);
  refresh();
}

export function tableGraph(root,write,resize){
  let base,volume,profile;
  const canvas=root.querySelector('canvas'),ctx=canvas.getContext('2d');
  const info=root.querySelector('code');
  const [prev,next,shorter,longer,lower,higher,undo]=root.querySelectorAll('button');
  let add,remove;
  if(resize){
    add=document.createElement('button');
    remove=document.createElement('button');
    add.textContent='+ Step';remove.textContent='Delete step';
    add.title='Duplicate the selected step after it';
    undo.before(add,remove);
    add.onclick=()=>rebuild(1);
    remove.onclick=()=>rebuild(-1);
  }
  let playing;
  let bytes,parts,section=0,index=0,backup,drag;
  const offset=()=>parts[section].entries[index];
  const value=i=>readValue(bytes[i+1],volume);
  function geometry(){
    const entries=parts[section].entries;
    const total=entries.reduce((sum,i)=>sum+bytes[i],0);
    const limit=Math.max(8,...entries.map(i=>Math.abs(value(i))));
    const min=volume?0:-limit,max=volume?15:Math.min(127,limit);
    return {entries,total,min,max};
  }
  function draw(){
    const {entries,total,min,max}=geometry();
    const part=parts[section],i=offset();
    const y=n=>166-152*(n-min)/(max-min);
    ctx.fillStyle='#172e31';
    ctx.fillRect(0,0,960,180);
    ctx.fillStyle='#638181';
    ctx.fillRect(0,y(0),960,2);
    let time=0;
    for(const j of entries){
      const x=time*960/total,w=bytes[j]*960/total;
      const top=y(value(j));
      if(j===i){
        ctx.fillStyle='rgba(255,189,115,.12)';
        ctx.fillRect(x,0,w,180);
      }
      ctx.fillStyle=j===i?'#644c35':'#305c55';
      ctx.fillRect(x,Math.min(top,y(0)),Math.max(1,w-1),Math.abs(top-y(0)));
      ctx.fillStyle=j===i?'#ffbd73':'#91d5bb';
      ctx.fillRect(x,top-4,Math.max(1,w-2),8);
      ctx.fillRect(x,0,1,180);
      if(playing===j){
        ctx.fillStyle='#54e6ff38';
        ctx.fillRect(x,0,w,180);
        ctx.fillStyle='#54e6ff';
        ctx.fillRect(x,0,Math.max(w,3),5);
        ctx.fillRect(x,0,3,180);
      }
      time+=bytes[j];
    }
    const v=value(i);
    info.textContent='$'+hex(base+i)+' · '+(volume?'Level ':'Offset ')+v+
      ' · '+bytes[i]+(profile==='ffl1'?' ticks · ':profile==='ffl3'&&volume&&bytes[i]===255?' hold · ':' × 3 PLAY · ')+hex(bytes[i])+' '+hex(bytes[i+1])+
      (part.jump===null?' · No jump':' · Jump $'+hex(part.jump))+
      (volume?'':' · Scale '+min+'…+'+max);
    prev.disabled=!section&&!index;
    next.disabled=section===parts.length-1&&index===entries.length-1;
    shorter.disabled=bytes[i]===1;
    longer.disabled=bytes[i]===255;
    lower.disabled=v===(volume?0:-128);
    higher.disabled=v===(volume?15:127);
    undo.disabled=!backup;
    if(resize)remove.disabled=entries.length===1;
  }
  function refresh(read,address,isVolume,start=0,driver){
    profile=driver;
    base=address;volume=isVolume;
    playing=undefined;
    drag=backup=parts=null;
    section=index=0;
    try{
      bytes=read();
      parts=sections(bytes,base,profile);
      const target=parts.findIndex(part=>part.entries.includes(start));
      if(target>=0){
        section=target;
        index=parts[target].entries.indexOf(start);
      }
      canvas.hidden=false;
      draw();
    }catch(error){
      info.textContent=error.message+' · edit hex';
      canvas.hidden=true;
      for(const button of root.querySelectorAll('button'))button.disabled=true;
    }
  }
  function save(){
    write(bytes);
    draw();
  }
  function move(dir){
    if(!parts||drag)return;
    const last=parts[section].entries.length-1;
    if(index===last&&dir===1&&section+1<parts.length){section++;index=0;}
    else if(!index&&dir===-1&&section){section--;index=parts[section].entries.length-1;}
    else index=clamp(index+dir,0,last);
    draw();
  }
  function adjust(dir,duration=false){
    if(!parts||drag)return;
    const i=offset();
    backup=bytes.slice();
    if(duration)bytes[i]=clamp(bytes[i]+dir,1,255);
    else bytes[i+1]=editValue(bytes[i+1],value(i)+dir,volume);
    save();
  }
  prev.onclick=()=>move(-1);
  next.onclick=()=>move(1);
  shorter.onclick=()=>adjust(-1,true);
  longer.onclick=()=>adjust(1,true);
  lower.onclick=()=>adjust(-1);
  higher.onclick=()=>adjust(1);
  function rebuild(delta){
    if(!parts||drag)return;
    const next=delta?resize(bytes,index,delta):backup;
    if(!next)return;
    backup=delta?bytes:null;
    bytes=next;
    parts=sections(bytes,base,profile);
    index=Math.min(index+(delta>0?1:0),parts[section].entries.length-1);
    save();
  }
  undo.onclick=()=>{if(backup&&!drag)rebuild(0);};
  canvas.onkeydown=e=>{
    if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;
    e.preventDefault();
    if(e.key==='ArrowLeft'||e.key==='ArrowRight')move(e.key==='ArrowLeft'?-1:1);
    else adjust(e.key==='ArrowUp'?1:-1,e.shiftKey);
  };
  canvas.onpointerdown=e=>{
    if(!parts||drag||e.button!==0)return;
    const box=canvas.getBoundingClientRect(),{entries,total,min,max}=geometry();
    let t=(e.clientX-box.left)*total/box.width;
    index=0;
    while(index+1<entries.length&&t>=bytes[offset()]){
      t-=bytes[offset()];
      index++;
    }
    canvas.focus({preventScroll:true});
    canvas.setPointerCapture(e.pointerId);
    drag={id:e.pointerId,start:e.clientY,range:max-min,initial:value(offset()),changed:false};
    draw();
  };
  canvas.onpointermove=e=>{
    if(drag?.id!==e.pointerId)return;
    const delta=Math.round((drag.start-e.clientY)*drag.range*180/(canvas.clientHeight*152));
    const i=offset(),raw=editValue(bytes[i+1],drag.initial+delta,volume);
    if(raw===bytes[i+1])return;
    if(!drag.changed){backup=bytes.slice();drag.changed=true;}
    bytes[i+1]=raw;
    save();
  };
  canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>{
    if(drag?.id===e.pointerId)drag=null;
  };
  refresh.highlight=entry=>{
    if(!parts)return;
    const step=parts[section].entries.indexOf(entry);
    const current=step<0?undefined:entry;
    if(playing!==current){playing=current;draw();}
    return step<0?null:step+1;
  };
  return refresh;
}
