// SPDX-License-Identifier: BSD-3-Clause
import {createMikeyPlayback} from './mikey_playback.js';
import {createPcmMonitorCursor} from './pcm_monitor_cursor.js';

export function createMikeyCursor(buffer,index=0){
  let core, frame;
  function advance(time){
    const target=Math.floor(time*core.sampleRate()/44100);
    core.inspection.advance(target-frame);
    frame=target;
  }
  const cursor=createPcmMonitorCursor(buffer,header=>{
    core=createMikeyPlayback(header.mikeyClock&0x3fffffff);
    frame=0;
  },(event,time)=>{
    if(event.type!=='mikey-write'||event.chipIndex!==index)return;
    advance(time);
    core.mikeyTarget.writeRegister(event.register,event.value);
  },advance);
  return {...cursor,settings:ch=>core.inspection.settings(ch)};
}

export function mountMikeyMonitor(root,buffer,index){
  const cursor=createMikeyCursor(buffer,index);
  root.className='mikey-monitor';
  root.style.overflowX='auto';
  const table=document.createElement('table');
  const head=table.createTHead().insertRow(), body=table.createTBody();
  for(const label of ['CH','Timer','Count / backup','Mode','Volume','Output','Feedback taps','Shift','L / R']){
    const th=document.createElement('th');
    th.textContent=label;
    head.append(th);
  }
  const rows=Array.from({length:4},()=>{
    const row=body.insertRow();
    return Array.from(head.cells,()=>row.insertCell());
  });
  root.append(table);
  const hex=(v,n)=>'$'+v.toString(16).toUpperCase().padStart(n,'0');
  return {root,render(time,loop){
    if(!cursor.seek(time,loop))return;
    rows.forEach((cells,ch)=>{
      const s=cursor.settings(ch), c=s.control;
      const timer=!(c&8)?'Off':s.done&&!(c&0x50)?'Done':(c&7)===7?'Linked':'÷'+(1<<(c&7));
      const values=[ch+1,timer,s.count+' / '+s.backup,c&32?'Integrate':'Direct',
        s.volume,s.output,hex((s.feedback&63)|((s.feedback&192)<<4)|(c&128),3),hex(s.shift,3),s.left+' / '+s.right];
      cells.forEach((cell,i)=>{if(cell.textContent!==String(values[i]))cell.textContent=values[i];});
    });
  }};
}
