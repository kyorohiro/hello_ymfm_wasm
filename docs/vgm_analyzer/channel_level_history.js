// SPDX-License-Identifier: BSD-3-Clause
import {drawSampleWindow} from './sample_window.js';

export function mountChannelLevelHistory(root,voices,title,metric,makeCursor) {
  const label=document.createElement('label'), toggle=document.createElement('input');
  toggle.type='checkbox';label.append(toggle,' '+title+' · last 100 ms');
  const panel=document.createElement('div'), status=document.createElement('small');
  panel.hidden=true;root.append(label,status,panel);
  const rows=voices.map(name=>{
    const row=document.createElement('div'), caption=document.createElement('span'), plot=document.createElement('canvas');
    plot.width=256;plot.height=32;plot.style.maxWidth='100%';
    plot.setAttribute('aria-label',name+' '+metric.toLowerCase()+' history');
    row.append(caption,document.createElement('br'),plot);panel.append(row);
    return {caption,plot,name};
  });
  let cursor,drawn;
  toggle.onchange=()=>{
    cursor=toggle.checked?makeCursor():null;
    drawn=undefined;panel.hidden=true;status.textContent='';
  };
  return {root,render(position,looping){
    if(!cursor)return;
    const result=cursor.read(Math.max(0,Math.floor(position)),looping);
    if(!result){panel.hidden=true;drawn=undefined;status.textContent=' Reading commands…';return;}
    if(drawn===result.end)return;
    drawn=result.end;status.textContent='';panel.hidden=false;
    rows.forEach(({caption,plot,name},ch)=>{
      caption.textContent=name+' · '+(result.modes?.[ch] ?? metric)+' '+result.levels[ch];
      drawSampleWindow(plot,result.rings[ch],result.end);
    });
  }};
}
