// SPDX-License-Identifier: BSD-3-Clause
export const button=(parent,label,click)=>{
  const b=document.createElement('button');
  b.textContent=label;b.onclick=click;
  b.onmousedown=e=>e.preventDefault();
  parent.append(b);return b;
};

export function chipField(fields,box,updates,label,read,set,mask,choices,min=0){
  const group=document.createElement('div'),name=document.createElement('span');
  name.textContent=label;group.append(name);fields.append(group);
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
      const delta=Math.round((e.clientX-drag.x)*(mask-min)/160);
      const next=Math.max(min,Math.min(mask,drag.value+delta));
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
    updates.push(()=>{num.textContent=read();minus.disabled=read()===min;plus.disabled=read()===mask;});
  }
}
