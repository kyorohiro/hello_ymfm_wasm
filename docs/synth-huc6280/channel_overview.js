// SPDX-License-Identifier: BSD-3-Clause
const known=Number.isInteger;
export function describeChannel(snapshot,ch){
  const r=snapshot?.registers[ch]??[],g=snapshot?.globals??[],control=r[4];
  const source=!known(control)||(ch>=4&&!known(r[7]))?'—':
    ch>=4&&(r[7]&128)?'Noise':control&64?'DDA':'Wave';
  const period=known(r[2])&&known(r[3])?(r[2]|(r[3]&15)<<8)||4096:'—';
  const volume=known(control)?control&31:'—';
  const balance=known(r[5])?(r[5]>>4)+' / '+(r[5]&15):'— / —';
  const wave=snapshot?.waveforms[ch],history=snapshot?.dacHistory?.[ch];
  let samples=null,detail='';
  if(source==='Wave'){
    if(wave?.length===32&&wave.every(known))samples=wave;
    else detail='Unknown RAM';
  }
  if(source==='Noise')detail='Noise freq '+(r[7]&31);
  if(source==='DDA'){
    if(history?.length){samples=history;detail='DAC writes';}
    else detail='No DAC history';
  }
  const lfo=ch<2&&(g[9]&3)?'LFO '+(ch?'modulator':'carrier')+' · Rate '+(g[8]??'—')+' · Depth '+(g[9]&3):'';
  return {source,period,volume,balance,samples,detail,lfo,gate:known(control)?control&128?'On':'Off':'—'};
}

export function createChannelOverview(root){
  const cells=Array.from({length:6},(_,ch)=>{
    const cell=document.createElement('div');
    cell.className='huc-overview-cell';
    cell.innerHTML='<div><strong>CH'+(ch+1)+'</strong> <b></b> <span></span></div>'+
      '<div class="huc-overview-values"></div><div class="huc-overview-trace"><svg aria-hidden="true" viewBox="0 0 128 36" preserveAspectRatio="none"><path/></svg><small></small></div>';
    root.append(cell);
    return {cell,title:cell.querySelector('b'),lfo:cell.querySelector('span'),values:cell.querySelector('.huc-overview-values'),
      path:cell.querySelector('path'),detail:cell.querySelector('small'),previous:null};
  });
  const text=(node,value)=>{if(node.textContent!==value)node.textContent=value;};
  return (snapshot,target)=>{
    for(const [ch,item] of cells.entries()){
      const {source,gate,period,volume,balance,samples,detail,lfo}=describeChannel(snapshot,ch);
      item.cell.classList.toggle('selected',target===ch);
      text(item.title,source+' · '+gate);
      text(item.lfo,lfo);
      text(item.values,'Period '+period+'   Vol '+volume+'   L/R '+balance);
      text(item.detail,detail);
      if(item.previous===samples||samples&&item.previous?.length===samples.length&&samples.every((v,i)=>v===item.previous[i]))continue;
      item.previous=samples;
      if(!samples){item.path.removeAttribute('d');continue;}
      let d='M'+(32-samples.length)*4+' '+(33-samples[0]);
      for(const v of samples)d+='V'+(33-v)+'h4';
      item.path.setAttribute('d',d);
    }
  };
}
