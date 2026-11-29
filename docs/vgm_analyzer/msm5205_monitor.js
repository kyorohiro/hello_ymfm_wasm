// SPDX-License-Identifier: BSD-3-Clause
import {Msm5205AudioEngine} from '../js/msm5205audioengine.js';
import {createPcmMonitorCursor} from './pcm_monitor_cursor.js';

class ObservedMsm5205 extends Msm5205AudioEngine {
  history = [];
  decode() {
    if (this.resetLine || !this.fifo.length) return;
    super.decode();
    if (this.history.length === 128) this.history.shift();
    this.history.push(this.signal);
  }
  advance(frames) {
    const divider = this.divider();
    if (divider === 1 || !frames) return;
    // Empty FIFO ticks hold the last decoded level. Skip them on a long seek.
    const period = this.rate * divider;
    const phase = this.phase + frames * this.clock;
    const ticks = Math.min(this.fifo.length, Math.floor(phase / period));
    this.phase = phase % period;
    for (let i = 0; i < ticks; i++) this.decode();
  }
}

export function createMsm5205Cursor(buffer) {
  let chip, time;
  function advance(position) {
    chip.advance(position-time);
    time=position;
  }
  const cursor=createPcmMonitorCursor(buffer,header=>{
    chip=new ObservedMsm5205({clock:header.msm5205Clock,flags:header.msm5205Flags});
    time=0;
  },(event,position)=>{
    if(event.type!=='msm5205-write' || event.chipIndex) return;
    advance(position);
    chip.writeMsm5205(event.register,event.value);
  },advance);
  return {seek:cursor.seek,get chip(){return chip;}};
}

export function mountMsm5205Monitor(root,buffer) {
  const cursor=createMsm5205Cursor(buffer);
  root.className='msm5205-monitor';
  root.innerHTML='<dl></dl><figure><figcaption>Last 128 decoded ADPCM samples</figcaption><svg viewBox="0 0 512 96" preserveAspectRatio="none" role="img" aria-label="Decoded ADPCM waveform"><path d="M0 48H512" stroke="#888"/><path fill="none" stroke="currentColor" vector-effect="non-scaling-stroke"/></svg></figure><p hidden></p>';
  const fields=root.querySelector('dl'), trace=root.querySelector('path:last-child'), status=root.querySelector('p');
  const cells=['ADPCM width','Input clock','Decoder clock','Reset','FIFO','Output level'].map(label=>{
    const term=document.createElement('dt'),value=document.createElement('dd');
    term.textContent=label; fields.append(term,value);return value;
  });
  let failed=false;
  return {root,render(position,looping){
    if(failed)return;
    try {
      const ready=cursor.seek(Math.max(0,Math.floor(position)),looping);
      status.hidden=ready;
      if(!ready){status.textContent='Reading MSM5205 commands…';return;}
      const chip=cursor.chip,divider=chip.divider();
      const clock=divider===1?'External VCLK · '+(chip.vclk&1?'High':'Low'):
        '÷'+divider+' · '+(chip.clock/divider).toFixed(1)+' Hz';
      const values=[chip.bits+' bit',chip.clock+' Hz',clock,chip.resetLine?'On':'Off',
        chip.fifo.length+' / 7',String(chip.resetLine?0:chip.signal)];
      cells.forEach((cell,i)=>{if(cell.textContent!==values[i])cell.textContent=values[i];});
      const shape=chip.history.map((v,i)=>(i?'V':'M0 ')+(48-46*v/2048)+'h4').join('');
      if(trace.getAttribute('d')!==shape)trace.setAttribute('d',shape);
    }catch(error){failed=true;status.hidden=false;status.textContent=error.message;}
  }};
}
