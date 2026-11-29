// SPDX-License-Identifier: BSD-3-Clause
import {createStreamMonitorCursor} from './stream_monitor_cursor.js';
import {mountRegisterReadout} from './register_readout.js';

export function createPwmCursor(buffer) {
  let state;
  function writeRegister(register, value) {
    if (register === 0) state.control = value;
    else if (register === 1) state.cycle = value & 4095;
    else if (register >= 2 && register <= 4) state.pulses[register-2] = value & 4095;
  }
  const unusedStream = {writeRegister() {}};
  return createStreamMonitorCursor(buffer, {
    reset(header, parser) {
      state = {clock:header.pwmClock & 0x3fffffff, control:0, cycle:0, pulses:[null,null,null]};
      if (parser.usesLegacyPwmMonoRouting()) state.legacyMono = true;
    },
    targets:{pwm:{writeRegister}, resolveChip() {return unusedStream;}},
    onEvent(event) {
      if (event.type === 'pwm-write') writeRegister(event.register,event.value);
    },
    snapshot() {return state;},
  });
}

export function mountPwmMonitor(root, buffer) {
  root.className = 'pwm-monitor';
  const hex = value => value === null ? '—' : '0x'+value.toString(16).toUpperCase().padStart(3,'0');
  return mountRegisterReadout(root, '32X PWM', createPwmCursor(buffer),
    ['Control','Cycle register','Timer rate','Left FIFO routes to','Right FIFO routes to',
      'Last left write','Last right write','Last mono write'], ({clock, control, cycle, pulses, legacyMono}) => {
      const period = (cycle || 4095)-1;
      const fallback = legacyMono && control === 0x300;
      const rate = period && ((control & 15) || fallback) ? (clock/period).toLocaleString('en-US',{maximumFractionDigits:1})+' Hz' : 'Stopped';
      return [hex(control),hex(cycle),rate,fallback ? 'Left (VGM compatibility)' : ['Off','Left','Right','Reserved'][control & 3],
        fallback ? 'Right (VGM compatibility)' : ['Off','Right','Left','Reserved'][(control >> 2) & 3],...pulses.map(hex)];
    });
}
