import { Ym2612VGM } from '../js/ym2612vgm.js?v=pokey-vgm-1';

import {createDmgSweep,writeDmgSweep,tickDmgSweep} from './gameboy_sweep.js';
import {DmgLengths} from './gameboy_length.js';

// Live note-ish tracking for Game Boy DMG channels 1-3 (square, square, wave).
// Channel 4 (noise) has no pitch and is intentionally not tracked here,
// matching how other chips' noise sources are excluded from note-ish.
//
// CH1 also follows the APU’s clocked sweep updates between register writes.

const FREQ_LO = [0x03, 0x08, 0x0d]; // NR13, NR23, NR33
const FREQ_HI = [0x04, 0x09, 0x0e]; // NR14, NR24, NR34: trigger, length-enable, freq bits 8-10
const ENVELOPE_REG = [0x02, 0x07]; // NR12, NR22 (channel 3 uses NR30 below instead)
const NR30 = 0x0a;
const NR52 = 0x16;

export function createGameboyMonitor(clock=4194304) {
  return { sweep:createDmgSweep(), lengths:new DmgLengths(clock), lastVoiceCommands:Array(4).fill(null), registers: new Int16Array(0x17).fill(-1), wave: new Int8Array(32).fill(-1), channels: [0, 1, 2].map(() => ({ freq: 0, keyOn: false, dacEnabled: false, trigger: 0 })) };
}

export function applyGameboyWrite(state, register, value, commandEnd) {
  if (register >= 0 && register < state.registers.length) {
    if (register === NR52 && !(value & 0x80)) state.registers.fill(-1);
    state.registers[register] = value;
  }
  if (commandEnd != null && (value & 0x80)) {
    const channel = register === 4 ? 0 : register === 9 ? 1 : register === 19 ? 3 : -1;
    if (channel >= 0) {
      const base = channel * 5;
      const shape = channel === 3 ? 18 : base + 1;
      state.lastVoiceCommands[channel] = state.registers[shape] >= 0 && state.registers[base+2] >= 0 ? commandEnd : null;
    }
  }
  const cut=state.lengths.write(register,value);
  let changed=cut>=0 && cut<3;
  if(changed)state.channels[cut].keyOn=false;
  for (let ch = 0; ch < 3; ch++) {
    if (register === FREQ_LO[ch]) {
      state.channels[ch].freq = (state.channels[ch].freq & 0x700) | value;
      changed = true;
    } else if (register === FREQ_HI[ch]) {
      state.channels[ch].freq = (state.channels[ch].freq & 0xff) | ((value & 7) << 8);
      if (value & 0x80) {
        state.channels[ch].keyOn = state.channels[ch].dacEnabled;
        if (state.channels[ch].keyOn) state.channels[ch].trigger++;
      }
      changed = true;
    } else if (ch < 2 && register === ENVELOPE_REG[ch]) {
      state.channels[ch].dacEnabled = (value & 0xf8) !== 0;
      if (!state.channels[ch].dacEnabled) state.channels[ch].keyOn = false;
      changed = true;
    }
  }
  if (register === NR30) {
    state.channels[2].dacEnabled = (value & 0x80) !== 0;
    if (!state.channels[2].dacEnabled) state.channels[2].keyOn = false;
    changed = true;
  }
  if (register === NR52 && !(value & 0x80)) {
    state.sweep=createDmgSweep();
    for (const channel of state.channels) channel.keyOn = false;
    changed = true;
  }
  if(state.lengths.powered && register<=4){
    if(writeDmgSweep(state.sweep,register,value)){
      state.channels[0].keyOn=false;
      changed=true;
    }
    state.channels[0].freq=state.sweep.frequency;
  }
  return changed;
}

export function advanceGameboyNotes(state,frames,onChange){
  function cut(ch,offset){
    if(state.channels[ch]?.keyOn){
      state.channels[ch].keyOn=false;
      onChange(ch,offset);
    }
  }
  state.lengths.advance(frames,cut,state.sweep.enabled && (offset=>{
    const pulse=state.channels[0];
    if(tickDmgSweep(state.sweep,pulse.keyOn))cut(0,offset);
    else if(pulse.keyOn && pulse.freq!==state.sweep.frequency){
      pulse.freq=state.sweep.frequency;
      onChange(0,offset);
    }
  }));
}

// Display the written settings, including the envelope's starting volume.
export function gameboyChannelSettings({registers:r}) {
  function field(reg, decode) {
    return r[reg] < 0 ? '—' : String(decode(r[reg]));
  }
  const envelope = reg => [
    ['Initial volume', field(reg, v => v >> 4)],
    ['Direction', field(reg, v => v & 8 ? 'Fade in' : 'Fade out')],
    ['Pace', field(reg, v => (v & 7) || '0 · hold')],
  ];
  const duty = reg => ['Duty', field(reg, v => ['12.5%', '25%', '50%', '75%'][v >> 6])];
  return [
    [duty(1), ...envelope(2),
      ['Sweep pace', field(0, v => (v >> 4) & 7)],
      ['Sweep direction', field(0, v => v & 8 ? 'Down' : 'Up')],
      ['Sweep shift', field(0, v => v & 7)]],
    [duty(6), ...envelope(7)],
    [['Wave output level', field(12, v => ['Mute','100%','50%','25%'][(v >> 5) & 3])],
      ['DAC', field(10, v => v & 128 ? 'ON' : 'OFF')]],
    [['LFSR width', field(18, v => v & 8 ? '7-bit' : '15-bit')],
      ['Clock divisor code', field(18, v => v & 7)],
      ['Clock shift code', field(18, v => v >> 4)], ...envelope(17)],
  ];
}

const LABELS = ["GB CH1", "GB CH2", "GB CH3"];
const TYPES = ["Square", "Square", "Wave"];

export function describeGameboyNotes(state) {
  return state.channels.map((channel, index) => {
    const hz = state.lengths.clock / ((index === 2 ? 64 : 32) * (2048 - channel.freq));
    const midi = channel.keyOn ? 69 + 12 * Math.log2(hz / 440) : null;
    return { name: LABELS[index], type: TYPES[index], midi, keyOn: channel.keyOn, freq: channel.freq, trigger: channel.trigger };
  });
}

// Batch extraction for MIDI/LilyPond export, mirroring tone_notes.js's
// extractToneNotes() shape: {channels, warnings, time, parserHeader}, each
// channel {name, notes:[{start,end,midi,key}], active}.
export function extractGameboyNotes(source) {
  let time = 0;
  const warnings = new Map();
  const warn = text => warnings.set(text, { count: (warnings.get(text)?.count ?? 0) + 1 });
  const parser = new Ym2612VGM(source, { logger: { warn } });
  const state = createGameboyMonitor(parser.header.gameBoyDmgClock);
  const channels = [0, 1, 2].map(i => ({ name: LABELS[i], notes: [], active: null }));
  function close(ch,end=time) { if (ch.active) ch.notes.push({ ...ch.active, end }); ch.active = null; }
  function update(at=time) {
    describeGameboyNotes(state).forEach((n, i) => {
      const ch = channels[i];
      if (ch.active && n.keyOn && ch.active.midi === n.midi && ch.active.key === n.trigger) return;
      close(ch,at);
      if (n.keyOn) {
        ch.active = { start: at, midi: n.midi, key: n.trigger };
      }
    });
  }
  warn('Channel 4 (noise) has no pitch and is omitted.');
  const target = { writeRegister: (register, value) => { if (applyGameboyWrite(state, register, value)) update(); } };
  const targets = { gameboyDmg: target };
  while (true) {
    const event = parser.playStep(targets);
    if (event.type === 'wait') parser.consumeWait(targets, event.samples, n => {
      advanceGameboyNotes(state,n,(_ch,offset)=>update(time+offset));
      time += n;
    });
    else if (event.type === 'end') break;
  }
  channels.forEach(ch=>close(ch));
  return { channels, warnings, time, parserHeader: parser.header };
}
