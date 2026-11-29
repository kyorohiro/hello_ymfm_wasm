// SPDX-License-Identifier: BSD-3-Clause
import {decodeScspSlotRegisters} from '../synth-scsp/ssf_snapshot.js';

export function mountScspSlotView(root) {
  const group = root.querySelector('[role="group"]'), fields = root.querySelector('dl');
  let selected = 0, registers, keys;
  function display() {
    if (!registers) {fields.replaceChildren(); return;}
    const {voice, sample} = decodeScspSlotRegisters(registers.subarray(selected * 16, selected * 16 + 16));
    const env = voice.envelope;
    const hex = n => '$' + n.toString(16).toUpperCase().padStart(4,'0');
    const rows = [
      ['Source', [sample.bits + '-bit PCM','Noise','Zero','Reserved'][sample.sourceMode]],
      ['Sample start', hex(sample.startAddress)], ['Loop start / end (samples)', hex(sample.loopStart) + ' / ' + hex(sample.loopEnd)],
      ['Loop mode', ['Off','Forward','Reverse','Alternating'][sample.loopMode]],
      ['Playback rate', voice.frequencyHz.toFixed(1) + ' Hz'], ['Total level', voice.totalLevel],
      ['Direct send / pan', voice.directLevel + ' / ' + voice.pan],
      ['AR / D1R / D2R / RR', [env.attackRate,env.decay1Rate,env.decay2Rate,env.releaseRate].join(' / ')],
      ['Decay level', env.decayLevel]
    ];
    if (!fields.children.length) fields.append(...rows.flatMap(() => [document.createElement('dt'),document.createElement('dd')]));
    rows.flat().forEach((v,i) => {if (fields.children[i].textContent !== String(v)) fields.children[i].textContent = v;});
  }
  const buttons = Array.from({length:32}, (_,i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = 'Slot ' + (i + 1);
    b.setAttribute('aria-pressed', String(i === selected));
    b.onclick = () => {
      buttons[selected].setAttribute('aria-pressed','false');
      selected = i; b.setAttribute('aria-pressed','true'); display();
    };
    group.append(b); return b;
  });
  return {
    update(state) {
      if (keys !== state.keyOnMask) {
        keys = state.keyOnMask;
        buttons.forEach((b,i) => b.classList.toggle('is-key-on', Boolean(keys & (1 << i))));
      }
      if (registers === state.slotRegisters) return;
      registers = state.slotRegisters; display();
    },
    reset() {
      buttons[selected].setAttribute('aria-pressed','false');
      selected = 0; buttons[0].setAttribute('aria-pressed','true');
      this.update({});
    }
  };
}
