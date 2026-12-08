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

// Drum key-on registers are strobes. The counter changes even if the key latch
// was already set. Follow consumed playback snapshots, including while hidden.
export function createDrumActivity({enabled, buttons, color, counter}) {
  const previous = new Uint32Array(6);
  const animations = new Set();
  let lastPlayback, baselineAfterSeek = false;

  function clear() {
    for (const animation of animations) animation.cancel();
    animations.clear();
  }

  function hit(channel) {
    if (!enabled() || document.hidden) return;
    for (const button of buttons(channel)) {
      if (!button || button.closest('[hidden]')) continue;
      for (const animation of button.getAnimations()) {
        if (animations.delete(animation)) animation.cancel();
      }
      const flash = button.animate([{backgroundColor:color}, {}], {duration:150, easing:'ease-out'});
      animations.add(flash);
      flash.onfinish = flash.oncancel = () => animations.delete(flash);
    }
  }

  function observe(playback, position, voices) {
    if (playback !== lastPlayback && playback !== 'playing') clear();
    lastPlayback = playback;
    if (playback === 'seeking' || (playback === 'loading' && position > 0)) baselineAfterSeek = true;
    if (!voices) {
      if (position === 0 && playback !== 'seeking') {
        previous.fill(0);
        baselineAfterSeek = false;
      }
      return;
    }
    for (const voice of voices) {
      const count = voice[counter];
      if (playback === 'playing' && !baselineAfterSeek && count > previous[voice.channel]) hit(voice.channel);
      previous[voice.channel] = count;
    }
    if (playback !== 'seeking' && playback !== 'loading') baselineAfterSeek = false;
  }

  function hitMask(mask) {
    for (let channel = 0; channel < 6; channel++) if (mask & (1 << channel)) hit(channel);
  }

  return {hit, hitMask, observe, clear};
}
