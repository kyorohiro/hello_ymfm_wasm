// SPDX-License-Identifier: BSD-3-Clause
// Apply the playlist envelope to drained stereo samples; the PSG register trace stays intact.
export function processWithHesFade(player, left, right, frames, options, header) {
  if (!header?.fadeSeconds || !['HES','NSF','NSFe','GBS'].includes(header.format)) return player.process(left, right, frames, options);
  const rate = player.sampleRate();
  const end = Math.round(header.captureSeconds * rate);
  const start = Math.round(header.playSeconds * rate);
  const position = player.renderedPositionFrames();
  const count = player.process(left, right, frames, options);
  if (end <= start) return count;
  let frame = ((position % end) + end) % end;
  for (let i = 0; i < (count ?? frames); i++) {
    if (frame >= start) {
      const gain = (end - frame - 1) / Math.max(1, end - start - 1);
      left[i] *= gain;
      right[i] *= gain;
    }
    if (++frame === end) frame = 0;
  }
  return count;
}
