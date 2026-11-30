// SPDX-License-Identifier: BSD-3-Clause
const rate = 44100;
const blockSize = 2048;

// Both displays observe the same core after all writes on a VGM tick. Stop
// at internal timer boundaries too, even if the song has no pending writes.
function scanVoices(core, plan, observe, progress) {
  const state = core.__heap_base.value;
  const snap = state + Math.ceil(core.vsu_size() / 4) * 4;
  const left = snap + core.vsu_live_snapshot_size(), right = left + blockSize * 4;
  const needed = right + blockSize * 4 - core.memory.buffer.byteLength;
  if (needed > 0) core.memory.grow(Math.ceil(needed / 65536));
  const words = new Uint32Array(core.memory.buffer, snap, core.vsu_live_snapshot_size() / 4);
  const pitchIndex = core.vsu_snapshot_size() / 4;
  core.vsu_reset(state);
  const {writes, durationTicks} = plan;
  let cursor = 0, tick = 0, lastProgress = 0;
  while (tick < durationTicks) {
    let attacks = 0;
    while (cursor < writes.length && writes[cursor] === tick) {
      const addr = writes[cursor + 1], value = writes[cursor + 2];
      core.vsu_write(state, addr, value);
      if (addr >= 0x400 && addr < 0x580 && (addr & 63) === 0 && (value & 128))
        attacks |= 1 << ((addr - 0x400) / 64);
      cursor += 3;
    }
    const frames = core.vsu_next_gate_or_pitch_frame(state, rate) >>> 0;
    const end = Math.min(tick + frames, tick + blockSize, cursor < writes.length ? writes[cursor] : durationTicks);
    for (let ch = 0; ch < 6; ch++) {
      if (!(core.vsu_get_channel(state, ch) & 0x100)) continue;
      let pitch = 0;
      if (ch < 5) {
        core.vsu_snapshot_live_voice(state, ch, snap);
        pitch = words[pitchIndex];
      }
      observe(ch, tick, end, pitch, Boolean(attacks & (1 << ch)));
    }
    core.vsu_render(state, left, right, end - tick, rate);
    tick = end;
    if (performance.now() - lastProgress > 250) {
      progress(tick / durationTicks);
      lastProgress = performance.now();
    }
  }
}

export function analyzeVsuTimeline(core, plan, progress = () => {}) {
  const columns = Math.min(1536, plan.durationTicks);
  const min = new Int16Array(6 * columns).fill(2048);
  const max = new Int16Array(6 * columns).fill(-1);
  const attacks = new Uint8Array(6 * columns);
  const column = tick => Math.floor(tick * columns / plan.durationTicks);
  scanVoices(core, plan, (ch, start, end, pitch, attack) => {
    const first = ch * columns + column(start), last = ch * columns + column(end - 1);
    if (attack) attacks[first] = 1;
    for (let i = first; i <= last; i++) {
      min[i] = Math.min(min[i], pitch);
      max[i] = Math.max(max[i], pitch);
    }
  }, progress);
  return {columns, min, max, attacks};
}

export function analyzeVsuNotes(core, plan, progress = () => {}, {onsetsOnly = false} = {}) {
  const channels = Array.from({length:5}, (_, i) => ({name:'VSU CH' + (i + 1), notes:[]}));
  let count = 0;
  scanVoices(core, plan, (ch, start, end, pitch, attack) => {
    if (ch === 5) return;
    const notes = channels[ch].notes, previous = notes.at(-1);
    const held = !attack && previous?.end === start;
    if (held && (onsetsOnly || pitch === previous.pitch)) { previous.end = end; return; }
    if (++count > 1000000) throw new RangeError('VSU MIDI exceeds 1,000,000 pitch intervals.');
    const midi = 69 + 12 * Math.log2(5000000 / (32 * (2048 - pitch)) / 440);
    notes.push({start, end, pitch, midi, key:held ? previous.key : start});
  }, progress);
  return {channels, time:plan.durationTicks, chipKind:'vsu', chipName:'Virtual Boy VSU',
    warnings:['CH1–5 oscillator pitches and gate intervals. CH6 noise, wave timbres, envelopes and mixer levels are omitted.']};
}
