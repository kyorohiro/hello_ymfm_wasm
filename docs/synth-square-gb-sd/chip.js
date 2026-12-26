// SPDX-License-Identifier: BSD-3-Clause
import {createChannelOverview} from '../synth-dmg/channel_overview.js';
import {bindOutput} from './chip_output.js';
import {streamPlayer} from './stream_player.js';
import {frame} from './flow_player.js';

export function initialRegisters(){
  const v=Array(48).fill(0);
  v[20]=119;v[21]=255;v[22]=128;
  v[1]=v[6]=v[10]=128;
  v[2]=v[7]=v[17]=160;
  v[12]=32;v[18]=53;
  for(let i=0;i<16;i++)v[32+i]=17*(i<8?i*2:30-i*2);
  return v;
}

// Solo the selected channel on the audition APU. The keyboard replaces
// pitch and bypasses the length counter. Noise keeps its NR43 clock.
export function auditionWrites(v,ch,midi){
  const words=[],write=(r,n)=>words.push(r<<8|n);
  const base=5*ch;
  write(22,128);write(20,119);write(21,v[21]&(17<<ch));
  if(ch===0)write(0,v[0]);
  if(ch===2){
    write(10,0);
    for(let i=32;i<48;i++)write(i,v[i]);
    write(10,128);
  }
  write(base+1,v[base+1]);
  write(base+2,v[base+2]);
  const hz=440*2**((midi-69)/12);
  const period=ch===3?v[18]:Math.max(0,Math.min(2047,Math.round(2048-(ch===2?65536:131072)/hz)));
  write(base+3,period&255);
  write(base+4,128|(period>>8));
  return words;
}

export function bindChip(root,audio,shortcuts){
  root.innerHTML=`
    <div class="row chipTabs"></div>
    <div class="chipOverview"></div>
    <div class="row chipInfo"><strong></strong><span></span></div>
    <fieldset class="chipEdit">
      <div class="row chipFields"></div>
      <canvas width="640" height="96" aria-label="Draw 32 Wave RAM samples"></canvas>
      <div class="row"><button class="recall">Last trigger</button><button class="restore">Reset all edits</button>
      <span>APU audition only · edits reset on playback</span></div>
    </fieldset>`;
  const output=bindOutput(root);
  const find=s=>root.querySelector(s);
  const overview=createChannelOverview(find('.chipOverview'));
  const fields=find('.chipFields'),wave=find('canvas[aria-label^="Draw"]'),box=find('fieldset');
  const info=find('.chipInfo span'),title=find('.chipInfo strong');
  const recall=find('.recall'),restore=find('.restore');
  const names=['Pulse + Sweep','Pulse','Wave','Noise'];
  let triggers=new Set(),ch=0,original=initialRegisters(),v=original.slice(),last=[],state='Ready',edited=false;
  let note,player,session,updates=[],dirty=true;
  const button=(parent,label,click)=>{
    const b=document.createElement('button');
    b.textContent=label;b.onclick=click;
    b.onmousedown=e=>e.preventDefault();
    parent.append(b);return b;
  };
  const tabs=names.map((name,i)=>button(find('.chipTabs'),'CH'+(i+1)+' '+name,()=>{
    release();ch=i;build();paint();
  }));
  const all=button(find('.chipTabs'),'Show all',()=>{
    const cards=find('.chipOverview');
    cards.hidden=!cards.hidden;
    all.setAttribute('aria-pressed',String(!cards.hidden));paint();
  });
  all.setAttribute('aria-pressed','true');

  function change(){
    edited=true;dirty=true;paint();
  }
  function build(){
    fields.replaceChildren();updates=[];
    tabs.forEach((t,i)=>t.setAttribute('aria-pressed',String(i===ch)));
    function field(label,r,shift,mask,choices){
      const group=document.createElement('div'),name=document.createElement('span');
      name.textContent=label;group.append(name);fields.append(group);
      const read=()=>v[r]>>shift&mask;
      function set(n){
        v[r]=(v[r]&~(mask<<shift))|(n<<shift);
        change();
      }
      if(choices){
        choices.forEach((value,i)=>{
          const b=button(group,value,()=>set(i));
          b.setAttribute('aria-label',label+' '+value);
          updates.push(()=>b.setAttribute('aria-pressed',String(read()===i)));
        });
      }else{
        const minus=button(group,'−',()=>set(read()-1)),num=document.createElement('b');
        num.title='Drag left or right to adjust '+label;
        let drag;
        num.onpointerdown=e=>{
          if(box.disabled||e.button!==0||!e.isPrimary)return;
          e.preventDefault();
          num.setPointerCapture(e.pointerId);
          drag={id:e.pointerId,x:e.clientX,value:read()};
          num.classList.add('dragging');
        };
        num.onpointermove=e=>{
          if(!drag||drag.id!==e.pointerId||box.disabled)return;
          // Match FM2612's 160 px travel across the whole parameter range.
          const delta=Math.round((e.clientX-drag.x)*mask/160);
          const next=Math.max(0,Math.min(mask,drag.value+delta));
          if(next!==read())set(next);
        };
        num.onlostpointercapture=num.onpointercancel=num.onpointerup=e=>{
          if(drag?.id!==e.pointerId)return;
          drag=null;
          num.classList.remove('dragging');
        };
        group.append(num);
        const plus=button(group,'+',()=>set(read()+1));
        minus.setAttribute('aria-label','Decrease '+label);
        plus.setAttribute('aria-label','Increase '+label);
        updates.push(()=>{num.textContent=read();minus.disabled=!read();plus.disabled=read()===mask;});
      }
    }
    if(ch<2)field('Duty',ch*5+1,6,3,['12.5%','25%','50%','75%']);
    if(ch===2)field('Level',12,5,3,['Mute','100%','50%','25%']);
    else{
      const env=ch*5+2;
      field('Initial volume',env,4,15);
      field('Envelope',env,3,1,['Fade out','Fade in']);
      field('Pace · 0 holds',env,0,7);
    }
    if(ch===0){
      field('Sweep pace',0,4,7);field('Sweep',0,3,1,['Up','Down']);field('Sweep shift',0,0,7);
    }
    if(ch===3){
      field('LFSR',18,3,1,['15 bit','7 bit']);field('Divisor',18,0,7);field('Shift',18,4,15);
    }
    field('Left',21,ch+4,1,['Off','On']);field('Right',21,ch,1,['Off','On']);
    wave.hidden=ch!==2;
  }
  function paint(){
    if(root.closest('[hidden]'))return;
    const busy=state==='Playing'||state==='Loading';
    box.disabled=busy;
    recall.disabled=!last[ch];restore.disabled=!edited;
    const dac=ch===2?v[10]&128:v[ch*5+2]&248;
    const source=edited?'Audition copy':state==='Playing'?'Live writes':state==='Paused'?'Paused registers':'APU registers';
    title.textContent=source+' · CH'+(ch+1)+' DAC '+(dac?'On':'Off');
    info.textContent=note!==undefined?(ch===3?'Noise · fixed clock':'MIDI '+note):
      busy?'Pause to edit and play':!(v[21]&(17<<ch))?'Output muted · select Left or Right':
      ch===2&&!(v[12]&96)?'Wave muted · select a level':
      ch!==2&&!dac?'DAC off · raise Initial volume':
      ch===2&&!dac?'Keyboard enables Wave DAC':ch===3?'All keys trigger the same noise':'PC keys · layout in Keyboard';
    if(!find('.chipOverview').hidden){
      const registers=v.slice();
      if(note!==undefined)for(const w of auditionWrites(v,ch,note)){
        if((w>>8)<20)registers[w>>8]=w&255;
      }
      overview.update({source:'DMG',selected:ch,snapshot:{registers,voice:registers},highlight:true,paused:!busy});
      overview.activity(note!==undefined?1<<ch:[...triggers].reduce((m,r)=>m|1<<((r-4)/5),0));
    }
    for(const update of updates)update();
    if(ch===2){
      const ctx=wave.getContext('2d');
      ctx.clearRect(0,0,640,96);ctx.fillStyle='#b3e7bb';
      for(let i=0;i<32;i++){
        const level=(v[32+(i>>1)]>>(i%2?0:4))&15;
        ctx.fillRect(i*20,93-level*6,19,3+level*6);
      }
    }
  }
  function draw(e){
    if(box.disabled||!wave.hasPointerCapture(e.pointerId))return;
    const rect=wave.getBoundingClientRect();
    const i=Math.max(0,Math.min(31,Math.floor((e.clientX-rect.left)*32/rect.width)));
    const level=Math.max(0,Math.min(15,Math.floor((rect.bottom-e.clientY)*16/rect.height)));
    const r=32+(i>>1),shift=i%2?0:4;
    v[r]=(v[r]&~(15<<shift))|(level<<shift);change();
  }
  wave.onpointerdown=e=>{if(!box.disabled&&e.button===0){wave.setPointerCapture(e.pointerId);draw(e);}};
  wave.onpointermove=draw;
  recall.onclick=()=>{
    const src=last[ch],base=ch*5;
    for(let i=base;i<base+5;i++)v[i]=src[i];
    if(ch===2)for(let i=32;i<48;i++)v[i]=src[i];
    v[21]=(v[21]&~(17<<ch))|(src[21]&(17<<ch));
    change();
  };
  restore.onclick=()=>{v=original.slice();edited=false;dirty=true;paint();};
  function release(){
    session=null;player?.stop();player=null;note=undefined;reset();paint();
  }
  const canPlay=()=>!box.disabled&&!root.closest('[hidden]')&&!document.querySelector('dialog[open]');
  async function play(midi,onError){
    const id=session={};
    note=midi;dirty=true;paint();
    function fail(error){release();info.textContent=error.message;onError?.(error);}
    try{
      const prepared=await audio(()=>id===session);
      if(id!==session||!prepared)return;
      output(prepared.context);
      let call=0;
      const next=()=>{
        const words=dirty?auditionWrites(v,ch,midi):[];
        dirty=false;
        return {sample:frame(call),call:call++,words};
      };
      player=streamPlayer(prepared.context,prepared.apu,next,()=>null,()=>{},fail,{ahead:.07});
      player.resume();
    }catch(error){if(id===session)fail(error);}
  }
  const reset=shortcuts.bind(canPlay,midi=>{
    if(ch===3||midi>=(ch===2?24:36))play(midi);
  },release);
  build();paint();
  return {release,play,channel:()=>ch,select:i=>tabs[i].click(),registers:()=>v.slice(),show(){paint();output();},output,
    clear(){triggers.clear();last=[];original=initialRegisters();v=original.slice();edited=false;release();},
    transport(next){
      if(state===next&&!session)return;
      state=next;
      if(session)release();
      if(next==='Loading'){edited=false;last=[];v=original.slice();triggers=new Set();}
      paint();
    },
    update(snapshot){
      original=Array.from({length:48},(_,i)=>snapshot.values[i]??0);
      triggers=snapshot.triggers;last=snapshot.last??[];v=original.slice();edited=false;dirty=true;
      paint();
    }
  };
}
