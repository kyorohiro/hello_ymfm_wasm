// SPDX-License-Identifier: BSD-3-Clause
// Trace time is in PLAY calls. Use the executed boundaries, including odd lengths.
const pitches=['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'];
export const pitchName=key=>pitches[key%12]+(Math.floor(key/12)-1);
const limit=600;

export function rollData(tracks){
  let end=1;
  const lanes=tracks.map(({channel,rows,lines,base})=>{
    const events=[];
    let pitch=null;
    for(const row of rows){
      if(row.op>=0xd0)continue;
      const key=row.op&15;
      const kind=key===15?'rest':key===14?'hold':'note';
      if(kind==='rest')pitch=null;
      if(kind==='note')pitch=36+12*row.octave+key-(channel===3?12:0);
      const line=lines?.get(row.pc);
      events.push({kind,pitch,start:row.call,end:row.end,pc:row.pc,
        location:line?'L'+line:'+'+(row.pc-base)});
      end=Math.max(end,row.end);
    }
    return {channel,events};
  }).sort((a,b)=>a.channel-b.channel);
  return {lanes,end};
}

export function bindRoll(root){
  const labels=root.querySelector('.rollLabels'),view=root.querySelector('.rollView');
  const grid=root.querySelector('.rollGrid'),cursor=root.querySelector('.rollCursor');
  const detail=root.querySelector('.rollInfo');
  let length=0,chosen,current;
  const percent=n=>100*n/length+'%';
  function add(parent,tag,cls,text=''){
    const el=document.createElement(tag);
    el.className=cls;
    el.textContent=text;
    parent.append(el);
    return el;
  }
  function select(button){
    if(chosen)chosen.tabIndex=-1;
    chosen=button;
    chosen.tabIndex=0;
    detail.textContent=button.title;
  }
  function render(tracks){
    const {lanes,end}=rollData(tracks);
    length=Math.min(limit,end-1);
    root.hidden=!length;
    labels.replaceChildren();
    grid.replaceChildren(cursor);
    current=null;
    cursor.hidden=true;
    chosen=null;
    if(!length)return;
    view.scrollLeft=0;
    grid.style.minWidth=Math.max(220,length*5)+'px';
    add(labels,'span','rollScale','PLAY');
    const axis=add(grid,'div','rollScale');
    const spacing=[1,2,4,8,12].find(n=>length<=6*n)??12;
    for(let i=0;i<length;i+=spacing){
      add(axis,'span','',i+1).style.left=percent(i);
    }
    detail.textContent='Select a block for pitch, PLAY range and PC.';
    root.querySelector('.rollLimit').textContent=end-1>limit?' · first 600 PLAY':'';
    // Share pitch coordinates so simultaneous intervals are comparable across lanes.
    const keys=lanes.flatMap(l=>l.events.filter(e=>e.start<=length&&e.pitch!==null).map(e=>e.pitch));
    const low=keys.length?Math.min(...keys):0,high=keys.length?Math.max(...keys):0;
    const span=Math.max(4,high-low);
    const height=Math.min(172,span*6+36);
    const y=pitch=>2+(high-pitch+(span-high+low)/2)*(height-36)/span;
    for(const {channel,events} of lanes){
      const label=add(labels,'div','rollLabel','CH'+channel);
      const lane=add(grid,'div','rollLane');
      lane.dataset.channel=channel;
      const visible=events.filter(e=>e.start<=length);
      label.style.height=lane.style.height=height+'px';
      if(keys.length){
        add(label,'small','',pitchName(high)+(low===high?'':'–'+pitchName(low)));
        for(let key=low;key<=high;key++){
          if(key%12!==0)continue;
          add(lane,'span','rollOctave').style.top=(y(key)+7)+'px';
        }
      }
      lane.style.backgroundSize=percent(spacing)+' 100%';
      for(const event of visible){
        const {pitch,kind,start,end,pc,location}=event;
        const name=kind==='note'?pitchName(pitch):kind.toUpperCase();
        const button=add(lane,'button','rollBlock '+kind);
        add(button,'span','',name);
        button.style.left=percent(start-1);
        button.style.width=percent(Math.min(end,length+1)-start);
        button.style.top=(pitch===null?height-17:y(pitch))+'px';
        const what=name+(kind==='hold'&&pitch!==null?' '+pitchName(pitch):'');
        button.title='CH'+channel+' · '+what+' · PLAY '+start+'–'+(end-1)+' · $'+pc.toString(16).toUpperCase().padStart(4,'0')+' '+location;
        button.setAttribute('aria-label',button.title);
        button.tabIndex=chosen?-1:0;
        if(!chosen)chosen=button;
        button.onfocus=button.onclick=()=>select(button);
        button.onkeydown=e=>{
          if(!['ArrowLeft','ArrowRight'].includes(e.key))return;
          e.preventDefault();
          const buttons=grid.querySelectorAll('button');
          const index=Array.from(buttons).indexOf(button);
          buttons[index+(e.key==='ArrowLeft'?-1:1)]?.focus();
        };
      }
    }
  }
  function position(call){
    current=call;
    cursor.hidden=!call||!length;
    if(cursor.hidden)return;
    cursor.style.left=percent(call-1);
    if(!root.open)return;
    const x=(call-1)*grid.clientWidth/length;
    if(x<view.scrollLeft||x>=view.scrollLeft+view.clientWidth-2)
      view.scrollLeft=Math.max(0,x-view.clientWidth/4);
  }
  root.ontoggle=()=>{if(root.open)position(current);};
  return {render,position};
}
