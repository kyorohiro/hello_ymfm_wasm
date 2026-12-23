// SPDX-License-Identifier: BSD-3-Clause
import {createParamControl} from '../synth/synth_controls.js';

export function presetDriver(root,read,edit) {
  const controls=[];
  const target=document.createElement('small');
  const grid=document.createElement('div');
  grid.className='driver-fields';
  const table=document.createElement('table');
  const head=table.createTHead().insertRow();
  const body=table.createTBody();
  const fields=[['TL base','tlBase',255],['Key scale','keyScale',15],['TL offset','tlOffset',15],['Bias weight','biasWeight',7],
    ['V3.5 falling scale','falling350',1],['V5.x fixed TL','fixed5',1]];
  function control(label,key,max,op,group='cps1') {
    const get=voice=>op===undefined?voice[group]:voice.cps1.operators[op];
    const view=createParamControl({
      label,showLabel:false,min:key==='transpose'?-128:0,max,step:1,value:0,booleanMode:max===1,
      formatValue:v=>key==='waveform'?['Saw','Square','Triangle','Noise'][v]:String(v),
      onChange(value){edit(voice=>{get(voice)[key]=max===1?!!value:value;});}
    });
    controls.push(voice=>view.updateVisual(Number(get(voice)[key]??0)));
    return view.element;
  }
  for(const [label,key,max,group] of [
    ['Transpose','transpose',127],['Load LFO','loadLfo',1],['Reset on key','resetOnKey',1],
    ['Wave','waveform',3,'lfo'],['Rate','frequency',255,'lfo'],['PMD','pmDepth',127,'lfo'],['AMD','amDepth',127,'lfo']
  ]){
    const cell=document.createElement('div');
    cell.append(label,control('CPS1 '+label,key,max,undefined,group));
    grid.append(cell);
  }
  for(const label of ['OP',...fields.map(f=>f[0])]) {
    const th=document.createElement('th');th.textContent=label;head.append(th);
  }
  for(let i=0;i<4;i++){
    const row=body.insertRow();
    row.insertCell().textContent='OP'+(i+1);
    for(const [label,key,max] of fields)row.insertCell().append(control('OP'+(i+1)+' '+label,key,max,i));
  }
  const wrap=document.createElement('div');
  wrap.className='chip-opm-table-scroll';
  wrap.append(table);
  root.append(target,grid,wrap);
  function refresh(){
    if(!root.open||root.hidden)return;
    const {voice,path}=read();
    target.textContent='Edit target · '+path;
    for(const update of controls)update(voice);
  }
  root.ontoggle=refresh;
  return refresh;
}
