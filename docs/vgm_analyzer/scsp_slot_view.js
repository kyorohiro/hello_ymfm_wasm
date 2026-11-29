// SPDX-License-Identifier: BSD-3-Clause
import {decodeScspSlotRegisters} from '../synth-scsp/ssf_snapshot.js';

import {readSidLiveVoice} from '../synth-sid/sid_live_view.js';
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

export function mountSpuVoiceView(root) {
  return mountChannels(root,24,'CH',(channels,selected) => {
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
