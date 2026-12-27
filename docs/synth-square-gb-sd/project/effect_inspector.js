// SPDX-License-Identifier: BSD-3-Clause
import {chipField} from '../chip_field.js';
import {frame} from '../flow_player.js';
import {compileEffect} from './effects.js';

const hex=v=>v.toString(16).toUpperCase().padStart(2,'0');

// Token spans let a control change one field without reformatting the file.
export function effectRow(text,caret,profile){
  const start=text.slice(0,caret).lastIndexOf('\n')+1;
  const line=text.slice(start).split(/[;\n]/,1)[0];
  const tokens=[...line.matchAll(/\S+/g)];
  if(!/^\d+$/.test(tokens[1]?.[0]))return null;
  try{compileEffect(line,profile);}catch{return null;}
  const values=tokens.map(([v],i)=>parseInt(v,i===1?10:16));
  const index=tokens.findIndex(t=>caret<=start+t.index+t[0].length);
  const at=i=>start+tokens[i].index;
  function read(i,shift=0,mask=255){
    return ((values[i]|values[i+1]<<8)>>shift)&mask;
  }
  function edit(i,shift,mask,n){
    const last=i+Number((mask<<shift)>255);
    const value=((values[i]|values[i+1]<<8)&~(mask<<shift))|(n<<shift);
    const gap=text.slice(at(i)+tokens[i][0].length,at(last));
    const replacement=i===1?String(n):hex(value&255)+(last===i?'':gap+hex(value>>8));
    return {start:at(i),end:at(last)+tokens[last][0].length,replacement};
  }
  return {ch:tokens[0][0],line:text.slice(0,start).split('\n').length,index,read,edit};
}

export function bindEffectInspector(root,text,changed){
  let row,profile,key,updates;
  function build(){
    root.replaceChildren();
    updates=[];
    const pulse=row.ch==='CH1';
    const heading=document.createElement('strong');
    root.append(heading);
    updates.push(()=>heading.textContent='Line '+row.line+' · '+row.ch+(pulse?' · Pulse + Sweep':' · Noise'));
    function group(title,index,last=index){
      const box=document.createElement('fieldset'),legend=document.createElement('legend');
      const fields=document.createElement('div'),info=document.createElement('span');
      box.className='chipEdit';
      fields.className='row chipFields';
      box.append(legend,fields,info);
      root.append(box);
      updates.push(()=>{
        box.classList.toggle('selected',row.index>=index&&row.index<=last);
        legend.textContent=title+(index===1?'':' · $'+hex(row.read(index))+(index===last?'':' $'+hex(row.read(last))));
      });
      return {
        field(label,shift,mask,choices,i=index){
          const min=i===1?1:0;
          chipField(fields,box,updates,label,()=>i===1?row.read(i):row.read(i,shift,mask),n=>{
            const {start,end,replacement}=row.edit(i,shift,mask,n);
            const top=text.scrollTop;
            text.setRangeText(replacement,start,end,'select');
            text.scrollTop=top;
            changed();
          },mask,choices,min);
        },
        fields,
        hint(fn){updates.push(()=>info.textContent=fn());}
      };
    }
    const duration=group('Driver · Wait',1);
    duration.field('Ticks',0,profile==='ffl1'?223:238);
    duration.hint(()=>Math.round(frame(row.read(1))/44.1)+' ms until the next row or handoff');
    if(pulse){
      const sweep=group('NR10 · Pitch sweep',2);
      sweep.field('Pace',4,7);
      sweep.field('Direction',3,1,['Up','Down']);
      sweep.field('Sweep shift',0,7);
      sweep.hint(()=>row.read(2,4,7)&&row.read(2,0,7)?'Every '+(row.read(2,4,7)*1000/128).toFixed(1)+' ms':'No pitch steps');
      const duty=group('NR11 · Pulse',3);
      duty.field('Duty',6,3,['12.5%','25%','50%','75%']);
      const wave=document.createElement('canvas');
      wave.width=240;wave.height=48;
      wave.setAttribute('aria-label','Pulse duty illustration');
      duty.fields.append(wave);
      const ctx=wave.getContext('2d');
      updates.push(()=>{
        const high=[10,20,40,60][row.read(3,6,3)];
        ctx.clearRect(0,0,240,48);
        ctx.strokeStyle='#095f54';ctx.lineWidth=3;
        ctx.beginPath();ctx.moveTo(0,40);
        for(let x=0;x<240;x+=80){
          ctx.lineTo(x,8);ctx.lineTo(x+high,8);
          ctx.lineTo(x+high,40);ctx.lineTo(x+80,40);
        }
        ctx.stroke();
      });
      duty.field('Length load',0,63);
      duty.hint(()=>row.read(6,6,1)?(64-row.read(3,0,63))+' length ticks':'Length timer off');
    }
    const envIndex=pulse?4:2;
    const env=group((pulse?'NR12':'NR42')+' · Volume envelope',envIndex);
    env.field('Initial volume',4,15);
    env.field('Envelope',3,1,['Fade out','Fade in']);
    env.field('Pace',0,7);
    env.hint(()=>{
      const v=row.read(envIndex),pace=v&7;
      if(!(v&248))return 'DAC off';
      if(!pace)return 'Hold volume';
      if((v&248)===248)return 'Already at maximum volume';
      return 'One level every '+(pace*1000/64).toFixed(1)+' ms';
    });
    if(pulse){
      const pitch=group('NR13 / NR14 · Pitch',5,6);
      pitch.field('Period',0,2047);
      pitch.field('Trigger',7,1,['Off','On'],6);
      pitch.field('Length timer',6,1,['Off','On'],6);
      pitch.hint(()=> (131072/(2048-row.read(5,0,2047))).toFixed(2)+' Hz before sweep');
    }else{
      const noise=group('NR43 · Noise',3);
      noise.field('LFSR',3,1,['15 bit','7 bit']);
      noise.field('Divisor code',0,7);
      noise.field('Clock shift',4,15);
      noise.hint(()=>row.read(3,4,15)>=14?'LFSR clock stopped':'NR44 triggers automatically');
    }
  }
  function refresh(driver=profile){
    profile=driver;
    row=effectRow(text.value,text.selectionStart,profile);
    if(!row){
      key=null;
      root.textContent='Select a CH1 or CH4 register row to edit its settings.';
      return;
    }
    if(key!==driver+row.ch){key=driver+row.ch;build();}
    for(const update of updates)update();
  }
  for(const event of ['click','keyup','select','selectionchange'])
    text.addEventListener(event,()=>refresh());
  return refresh;
}
