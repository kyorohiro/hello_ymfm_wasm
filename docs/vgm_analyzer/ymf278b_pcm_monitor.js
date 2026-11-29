// SPDX-License-Identifier: BSD-3-Clause
import {createPcmMonitorCursor} from './pcm_monitor_cursor.js';
import {mountPcmVoicePanel} from './k053260_monitor.js';
import {drawWave} from '../synth-cps1/sample-view.js';
import {createYmf278bSamples,readOpl4PcmPitch} from './ymf278b_samples.js';

export function createOpl4PcmCursor(buffer,getRom=()=>null) {
  let state,clock,rom=getRom();
  function createCursor(){
    return createPcmMonitorCursor(buffer,header=>{
      clock=header.ymf278bClock & 0x3fffffff;
      state=createYmf278bSamples(clock,rom,{collectEvents:false});
    },(event,time)=>state.apply(event,time));
  }
  let cursor=createCursor();
  function seek(position,looping,budget){
    const current=getRom();
    if(current!==rom){
      rom=current;
      cursor=createCursor();
    }
    return cursor.seek(position,looping,budget);
  }
  return {seek,keyed:ch=>Boolean(state.registers[0x68+ch]&128),preview:ch=>state.preview(ch),voice(ch){
    const registers=state.registers;
    const pan = registers[0x68+ch] & 15;
    return {wave:state.waveNumbers[ch], ...readOpl4PcmPitch(registers,ch,clock),
      level:registers[0x50+ch] >> 1, pan:pan < 8 ? pan : pan-16};
  }};
}

export function mountOpl4PcmMonitor(root, buffer, mutes, getRom) {
  const cursor = createOpl4PcmCursor(buffer,getRom);
  return mountPcmVoicePanel(root, 'YMF278B PCM', 24, cursor,
    ['PCM channel','Wave number','Waveform','Key gate','Octave / F-number','Sample rate','Total level (attenuation)','Pan','CH on/off'],
    cursor.keyed, (ch,canvas,view) => {
      const preview=cursor.preview(ch);
      canvas.hidden=!preview.pcm;
      if(preview.pcm && view.waveKey!==preview)drawWave(canvas,preview.pcm,preview.pcm);
      view.waveKey=preview;
      const {wave,oct,fnum,rate,level,pan} = cursor.voice(ch);
      const balance = pan === -8 ? 'Silent' : pan === 0 ? 'Center' : (pan < 0 ? 'Left ' : 'Right ')+Math.abs(pan);
      return ['CH'+(ch+1),wave < 0 ? '—' : wave,preview.label,cursor.keyed(ch) ? 'On' : 'Off',oct+' / '+fnum,
        rate.toLocaleString('en-US',{maximumFractionDigits:1})+' Hz',level+' / 127',balance,mutes[ch] ? 'Off' : 'On'];
    }, ['Wave number','Waveform','Octave / F-number','Total level (attenuation)','Pan']);
}
