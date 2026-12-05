// SPDX-License-Identifier: BSD-3-Clause
// Players share the physical slots. null = idle. Track indices follow memory order.
// keyOff marks a voice releasing; the envelope's idle transition frees it.
export function choosePcmSlot(slots, track, priority) {
  let best = -1;
  let releasePriorityLimit = Infinity;
  for (let i=0; i<slots.length; i++) {
    const voice = slots[i];
    if (!voice) return i;
    if (!voice.releasing && (voice.priority > priority || voice.track < track)) continue;
    const current = slots[best];
    if (voice.releasing) {
      // The first releasing slot establishes the ceiling for this scan.
      if (!current?.releasing) releasePriorityLimit = voice.priority;
      if (voice.priority > releasePriorityLimit) continue;
    }
    if (!current || (voice.releasing && !current.releasing) ||
        (voice.releasing === current.releasing && voice.track >= current.track)) best = i;
  }
  return best;
}
