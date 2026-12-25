// SPDX-License-Identifier: BSD-3-Clause
import {gameboyCodeLiveView} from './code_live.js?v=dmg-vgm-manual-1';
import {createSynthLiveHighlighter} from '../synth/synth_live_highlight.js';

const voices=['Pulse + Sweep','Pulse','Wave RAM','Noise'];
const fields=[
  ['Duty','Initial vol','Envelope','Sweep'],
  ['Duty','Initial vol','Envelope'],
  ['Level'],
  ['LFSR','Initial vol','Envelope','Divisor','Shift']
];

export function overviewValues(ch,snapshot,bank,source){
  const view=snapshot&&gameboyCodeLiveView(snapshot,ch);
  const preset=source==='Synth'?bank[ch]:view?.preset;
  if(!preset)return {};
  const {pan,pulse,wave,noise}=preset;
  const result={routing:pan.left?(pan.right?'L + R':'L'):pan.right?'R':'Off'};
  if(ch<3&&view){
    result.pitch=view.frequency.toFixed(1)+' Hz';
    result.Period=String(view.period);
  }
  if(ch===2){
    result.Level=source==='GSF'&&(snapshot.registers[12]&128)?'75%':100*wave.level+'%';
    result.samples=wave.samples.join(',');
  }else{
    const {volume,envelope}=ch===3?noise:pulse;
    result['Initial vol']=String(volume);
    result.Envelope=envelope.period?(envelope.direction==='up'?'↑ ':'↓ ')+envelope.period:'Hold';
    if(ch===3){
      result.LFSR=noise.width+' bit';
      result.Divisor=String(noise.divisor);
      result.Shift=String(noise.shift);
    }else{
      result.Duty=100*pulse.duty+'%';
      const sweep=pulse.sweep;
      if(ch===0)result.Sweep=sweep.enabled?(sweep.direction==='up'?'↑ ':'↓ ')+sweep.period+' / '+sweep.shift:'Off';
    }
  }
  return result;
}

export function createChannelOverview(root){
  const make=(parent,tag,text='',cls='')=>{
    const el=root.ownerDocument.createElement(tag);
    el.className=cls;el.textContent=text;parent.append(el);return el;
  };
  const controls=[];
  const caption=make(root,'small','','dmg-overview-caption');
  const grid=make(root,'div','','dmg-overview-grid');
  const cards=voices.map((voice,ch)=>{
    const card=make(grid,'section'),header=make(card,'header');
    make(header,'strong','CH'+(ch+1)+' · '+voice);
    const outputs=new Map();
    function bind(key,element){
      outputs.set(key,element);
      controls.push({element,read:({snapshot})=>snapshot[ch][key]});
    }
    if(ch!==3)bind('pitch',make(header,'b'));
    bind('routing',make(header,'span'));
    const row=make(card,'div','','dmg-overview-fields');
    for(const name of [...(ch===3?[]:['Period']),...fields[ch]]){
      const cell=make(row,'span',name+' ');
      if(name==='Sweep')cell.title='Direction, pace / shift';
      if(name==='Envelope')cell.title='Direction and pace';
      bind(name,make(cell,'b'));
    }
    if(ch===2){
      const canvas=make(row,'canvas');
      canvas.width=320;canvas.height=40;
      canvas.setAttribute('aria-label','Wave RAM · 32 samples');
      bind('samples',canvas);
    }
    return {card,outputs};
  });
  const marker=createSynthLiveHighlighter({controls});
  let last=[],signature=null;
  function clear(){marker.clear();last=[];signature=null;}
  function activity(mask){
    cards.forEach(({card},ch)=>card.toggleAttribute('data-active',Boolean(mask&(1<<ch))));
  }
  function update({source,snapshot,bank,selected,highlight,paused,retained}){
    // Song progress and gate notifications can arrive without a register change.
    // Only decode a frame when the displayed register or author data changes.
    const key=JSON.stringify([source,selected,paused,retained,highlight,snapshot?.clock,
      snapshot?.registers,snapshot?.voice,source==='Synth'?bank:null]);
    if(signature===key)return;
    const label=source+(retained?' · Last sound':paused?' · Paused':'');
    if(caption.textContent!==label)caption.textContent=label;
    const rows=cards.map(({card,outputs},ch)=>{
      card.toggleAttribute('data-selected',selected===ch);
      const values=overviewValues(ch,snapshot,bank,source);
      for(const [key,el] of outputs){
        const value=values[key]??'—';
        if(last[ch]?.[key]===value)continue;
        if(key==='samples'){
          const ctx=el.getContext('2d');
          ctx.clearRect(0,0,320,40);
          if(values.samples){
            ctx.strokeStyle='#c6dd95';ctx.lineWidth=2;ctx.beginPath();
            values.samples.split(',').forEach((v,i)=>{
              const y=35-Number(v)*2;
              if(i)ctx.lineTo(i*10,y);else ctx.moveTo(0,y);
              ctx.lineTo(i*10+10,y);
            });
            ctx.stroke();
          }
        }else el.textContent=value;
      }
      return values;
    });
    last=rows;signature=key;
    marker.setEnabled(highlight);
    marker.update(snapshot||source==='Synth'?{snapshot:rows,channel:source,paused}:null);
  }
  return {update,activity,clear,dispose:()=>marker.dispose()};
}
