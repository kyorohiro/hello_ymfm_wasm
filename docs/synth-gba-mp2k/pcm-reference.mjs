// SPDX-License-Identifier: BSD-3-Clause
import {setupReferenceTransport} from '../synth/reference_transport.js';

export function setupReferencePlayer(getAudio,onSnapshot,wantsFifos) {
  return setupReferenceTransport({getAudio,onSnapshot,wantsFifos,allowVgm:true,
    workerUrl:gb=>gb ? new URL('./pcm-dmg-worker.mjs',import.meta.url)
      : new URL('../vgm_analyzer/gsf/worker.js',import.meta.url)
  }).reset;
}
