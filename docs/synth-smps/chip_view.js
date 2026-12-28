// SPDX-License-Identifier: BSD-3-Clause
import {createChannelOverview} from '../synth/synth_channel_overview.js';

export function chipView(root) {
  root.innerHTML=`<strong>YM2612 · CH6 DAC</strong> <span></span>
    <canvas width="1024" height="110" aria-label="DAC waveform, last 512 writes to $2A"></canvas>
    <strong>YM2612 · FM</strong><div class="fm"></div>
    <strong>Sega PSG</strong><div class="psg"></div>`;
  const find=s=>root.querySelector(s);
  const fm=createChannelOverview(find('.fm')),psg=createChannelOverview(find('.psg'));
  const canvas=find('canvas'),ctx=canvas.getContext('2d');
  let previous;
  return state=>{
    if(!state || root.hidden) return;
    const {history,fm:{channels}}=state;
    fm('ym2612',{...state.fm,channels:channels.map(ch=>({...ch,writtenKeyMask:ch.keyMask}))});
    psg('psg',state.psg);
    if(previous===history) return;
    previous=history;
    find('span').textContent=history.length?'$2A · Last '+history.length+' writes':'No DAC writes';
    ctx.clearRect(0,0,1024,110);
    ctx.fillStyle='#465969';
    ctx.fillRect(0,55,1024,1);
    ctx.strokeStyle='#81dacb';
    ctx.lineWidth=2;
    ctx.beginPath();
    history.forEach((value,i)=>ctx.lineTo(1023-(history.length-1-i)*2,55+(128-value)*.41));
    ctx.stroke();
  };
}
