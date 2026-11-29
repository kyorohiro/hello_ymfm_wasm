// SPDX-License-Identifier: BSD-3-Clause
import {decodeScspSlotRegisters} from '../synth-scsp/ssf_snapshot.js';

import {readSidLiveVoice} from '../synth-sid/sid_live_view.js';
import {decodePsfAdpcmPreview} from '../synth-spu/psf_live_snapshot.js?v=psf-live-spu-1';
import {decodePs1Envelope} from '../js/ps1_parameters.js';

export function mountScspSlotView(root) {
  return mountChannels(root,32,'Slot ',(registers,selected) => {
    const {voice, sample} = decodeScspSlotRegisters(registers.subarray(selected * 16, selected * 16 + 16));
    const env = voice.envelope;
    const hex = n => '$' + n.toString(16).toUpperCase().padStart(4,'0');
    return [
      ['Source', [sample.bits + '-bit PCM','Noise','Zero','Reserved'][sample.sourceMode]],
      ['Sample start', hex(sample.startAddress)], ['Loop start / end (samples)', hex(sample.loopStart) + ' / ' + hex(sample.loopEnd)],
      ['Loop mode', ['Off','Forward','Reverse','Alternating'][sample.loopMode]],
      ['Playback rate', voice.frequencyHz.toFixed(1) + ' Hz'], ['Total level', voice.totalLevel],
      ['Direct send / pan', voice.directLevel + ' / ' + voice.pan],
      ['AR / D1R / D2R / RR', [env.attackRate,env.decay1Rate,env.decay2Rate,env.releaseRate].join(' / ')],
      ['Decay level', env.decayLevel]
    ];
  });
}

export function mountSpuVoiceView(root,onToggle) {
  const single = mountChannels(root,24,'CH',(channels,selected) => {
    const [left,right,pitch,start,adsr1,adsr2,level,repeat] = channels[selected];
    const env = decodePs1Envelope(adsr1,adsr2);
    const hex = (v,width=4) => '$'+v.toString(16).toUpperCase().padStart(width,'0');
    return [
      ['Volume L / R (registers)',hex(left)+' / '+hex(right)],
      ['Pitch (0x1000 = 1×)',hex(pitch)],
      ['Start / repeat (SPU RAM bytes)',hex(start*8,5)+' / '+hex(repeat*8,5)],
      ['Attack / decay / sustain / release rates',[env.attackRate,env.decayRate,env.sustainRate,env.releaseRate].join(' / ')],
      ['Sustain level',env.sustainLevel],['Current envelope level',hex(level)],
      ['ADSR1 / ADSR2',hex(adsr1)+' / '+hex(adsr2)]
    ];
  });
  const toggle=document.createElement('input'),label=document.createElement('label');
  toggle.type='checkbox';label.append(toggle,' Show all waveforms');
  const detail=document.createElement('div');
  detail.append(root.querySelector('[role="group"]'),root.querySelector('dl'));
  root.append(label,detail);
  let table,latest,displayed,cache=new Map();
  const rows=[];
  function createTable(){
    table=document.createElement('table');table.className='psg-channels';
    table.setAttribute('aria-label','SPU voice waveforms');
    table.innerHTML='<caption>ADPCM preview from voice start · up to 4 packets (112 samples)</caption><thead><tr><th>Voice</th><th>State</th><th>Start</th><th>Pitch</th><th>Volume L / R (registers)</th><th>Envelope</th></tr></thead><tbody></tbody>';
    for(let i=0;i<24;i++){
      const row=table.tBodies[0].insertRow(),title=document.createElement('th'),plot=document.createElement('canvas');
      title.scope='row';plot.width=112;plot.height=24;plot.hidden=true;
      plot.setAttribute('aria-label','Voice '+(i+1)+' ADPCM preview');
      title.append('CH'+(i+1),plot);row.append(title);
      for(let j=0;j<5;j++)row.insertCell().textContent='—';
      rows.push({row,plot});
    }
    root.append(table);
  }
  const hex=n=>'$'+n.toString(16).toUpperCase().padStart(4,'0');
  function display(){
    single.update(latest?.channels,latest?.activeMask);
    if(!toggle.checked || displayed===latest)return;
    displayed=latest;
    const caption='ADPCM preview from voice start · up to 4 packets (112 samples)'+
      (latest && !latest.packets ? ' · Waiting for waveform data. Resume playback if paused.' : '');
    if(table.caption.textContent!==caption)table.caption.textContent=caption;
    const next=new Map();
    rows.forEach((entry,i)=>{
      const regs=latest?.channels[i],active=Boolean(latest?.activeMask&(1<<i));
      const address=regs && regs[3]*8,noise=Boolean(latest?.noiseMask&(1<<i));
      const bytes=latest?.packets?.[address];
      let sample;
      if(bytes && !noise){
        sample=next.get(address);
        if(!sample){
          sample=cache.get(address);
          if(!sample || !bytes.every((b,j)=>sample.bytes[j]===b)){
            let wave;
            try{wave=decodePsfAdpcmPreview(Uint8Array.from(bytes));}catch(error){if(!(error instanceof RangeError))throw error;}
            sample={bytes,wave};
          }
          next.set(address,sample);
        }
      }
      const {row,plot}=entry;
      const values=regs?[active?'Active':'Idle',noise?'Noise':hex(address),hex(regs[2]&0x3fff),
        hex(regs[0])+' / '+hex(regs[1]),hex(regs[6])]:Array(5).fill('—');
      values.forEach((v,j)=>{if(row.cells[j+1].textContent!==v)row.cells[j+1].textContent=v;});
      row.classList.toggle('is-active',active);
      plot.hidden=!sample?.wave;
      if(sample?.wave && sample!==entry.sample){
        const {pcm,decodedFrames}=sample.wave,ctx=plot.getContext('2d');
        ctx.clearRect(0,0,plot.width,plot.height);ctx.strokeStyle='#17614b';ctx.beginPath();
        for(let j=0;j<decodedFrames;j++){
          const x=j*(plot.width-1)/(decodedFrames-1),y=(1-pcm[j])*(plot.height-1)/2;
          if(j===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);
        }
        ctx.stroke();
      }
      entry.sample=sample;
    });
    cache=next;
  }
  toggle.onchange=()=>{
    if(toggle.checked && !table)createTable();
    if(table)table.hidden=!toggle.checked;
    detail.hidden=toggle.checked;displayed=null;display();onToggle?.();
  };
  return {get enabled(){return toggle.checked;},update(state){latest=state;display();},
    reset(){toggle.checked=false;detail.hidden=false;table?.remove();table=null;rows.length=0;
      cache.clear();latest=displayed=null;single.reset();}};

}

export function mountSidVoiceView(root) {
  const view = mountChannels(root,3,'CH',(state,selected) => {
    const v = readSidLiveVoice(state,selected), f = v.filter;
    const routes = ['CH1','CH2','CH3','EXT'].filter((_,i) => state.registers[23] & (1 << i));
    return [
      ['Waveform',v.waveforms.join(' + ') || 'None'],
      ['Oscillator frequency',v.frequencyHz.toFixed(1)+' Hz'],
      ['Pulse width',v.pulseWidth],['Gate',v.gate ? 'On' : 'Off'],
      ['Attack / decay / sustain / release',[v.attack,v.decay,v.sustain,v.release].join(' / ')],
      ['Shared filter · cutoff / resonance',f.cutoff+' / '+f.resonance],
      ['Filter mode',f.outputs.join(' + ') || 'Off'],['Filter inputs',routes.join(' + ') || 'None']
    ];
  });
  return {reset:() => view.reset(),update(state) {
    const r = state?.registers;
    const gates = r ? (r[4]&1) | ((r[11]&1)<<1) | ((r[18]&1)<<2) : 0;
    view.update(state,gates);
  }};
}

function mountChannels(root,count,label,describe) {
  const group = root.querySelector('[role="group"]'), fields = root.querySelector('dl');
  let selected = 0, registers, keys;
  function display() {
    if (!registers) {fields.replaceChildren(); return;}
    const rows = describe(registers, selected);
    if (!fields.children.length) fields.append(...rows.flatMap(() => [document.createElement('dt'),document.createElement('dd')]));
    rows.flat().forEach((v,i) => {if (fields.children[i].textContent !== String(v)) fields.children[i].textContent = v;});
  }
  const buttons = Array.from({length:count}, (_,i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = label + (i + 1);
    b.setAttribute('aria-pressed', String(i === selected));
    b.onclick = () => {
      buttons[selected].setAttribute('aria-pressed','false');
      selected = i; b.setAttribute('aria-pressed','true'); display();
    };
    group.append(b); return b;
  });
  return {
    update(registerValues, mask) {
      if (keys !== mask) {
        keys = mask;
        buttons.forEach((b,i) => b.classList.toggle('is-key-on', Boolean(keys & (1 << i))));
      }
      if (registers === registerValues) return;
      registers = registerValues; display();
    },
    reset() {
      buttons[selected].setAttribute('aria-pressed','false');
      selected = 0; buttons[0].setAttribute('aria-pressed','true');
      this.update();
    }
  };
}
