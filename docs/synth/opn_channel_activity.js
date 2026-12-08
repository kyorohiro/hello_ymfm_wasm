// SPDX-License-Identifier: BSD-3-Clause
export function ssgVoiceActive(voice) {
  return Boolean(voice && (voice.tone || voice.noise) && (voice.envelope || voice.volume || voice.level));
}

export function paintChannelActivity(root, mask) {
  for (const button of root.children) {
    const channel = Number(button.dataset.channel);
    const active = Number.isInteger(channel) && Boolean(mask & (1 << channel));
    if (button.classList.contains('channel-active') !== active) button.classList.toggle('channel-active', active);
  }
}
