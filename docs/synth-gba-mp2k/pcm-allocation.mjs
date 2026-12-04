// SPDX-License-Identifier: BSD-3-Clause
// Slots belong to one player. null = idle. Track indices follow memory order.
// keyOff marks a voice releasing; the envelope's idle transition frees it.
export function choosePcmSlot(slots, track, priority) {
  let best = -1;
  for (let i=0; i<slots.length; i++) {
    const voice = slots[i];
    if (!voice) return i;
    if (!voice.releasing && (voice.priority > priority || voice.track < track)) continue;
    const current = slots[best];
    if (!current || (voice.releasing && !current.releasing) ||
        (voice.releasing === current.releasing && voice.track >= current.track)) best = i;
  }
  return best;
}
