// SPDX-License-Identifier: BSD-3-Clause
// A column holds the range of gated pitches heard in that time slice.
// Fixed storage also bounds charts for long VGMs and fast repeating modulation.
export function analyzeVsuTimeline(core, plan, progress = () => {}) {
  const columns = Math.min(1536, plan.durationTicks);
  const min = new Int16Array(6 * columns).fill(2048);
  const max = new Int16Array(6 * columns).fill(-1);
  const attacks = new Uint8Array(6 * columns);
  const state = core.__heap_base.value;
  const snap = state + Math.ceil(core.vsu_size() / 4) * 4;
  const left = snap + core.vsu_live_snapshot_size(), right = left + 40 * 4;
  const needed = right + 40 * 4 - core.memory.buffer.byteLength;
  if (needed > 0) core.memory.grow(Math.ceil(needed / 65536));
  const words = new Uint32Array(core.memory.buffer, snap, core.vsu_live_snapshot_size() / 4);
  const pitchIndex = core.vsu_snapshot_size() / 4;
  core.vsu_reset(state);
  const {writes, durationTicks} = plan;
  let cursor = 0, tick = 0, lastProgress = 0;
  while (tick < durationTicks) {
    const column = Math.floor(tick * columns / durationTicks);
    while (cursor < writes.length && writes[cursor] === tick) {
      const addr = writes[cursor + 1], value = writes[cursor + 2];
      core.vsu_write(state, addr, value);
      if (addr >= 0x400 && addr < 0x580 && (addr & 63) === 0 && (value & 128))
        attacks[((addr - 0x400) / 64) * columns + column] = 1;
      cursor += 3;
    }
    for (let ch = 0; ch < 6; ch++) {
      if (!(core.vsu_get_channel(state, ch) & 0x100)) continue;
      let pitch = 0;
      if (ch < 5) {
        core.vsu_snapshot_live_voice(state, ch, snap);
        pitch = words[pitchIndex];
      }
      const i = ch * columns + column;
      min[i] = Math.min(min[i], pitch);
      max[i] = Math.max(max[i], pitch);
    }
    // Observe every write and column boundary, and sample within the fastest
    // (0.96 ms) hardware sweep interval, even with no intervening writes.
    const end = Math.min(tick + 40, Math.ceil((column + 1) * durationTicks / columns),
      cursor < writes.length ? writes[cursor] : durationTicks);
    core.vsu_render(state, left, right, end - tick, 44100);
    tick = end;
    if (performance.now() - lastProgress > 250) {
      progress(tick / durationTicks);
      lastProgress = performance.now();
    }
  }
  return {columns, min, max, attacks};
}
