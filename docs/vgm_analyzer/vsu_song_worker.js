// SPDX-License-Identifier: BSD-3-Clause
import {analyzeVsuTimeline} from './vsu_song_timeline.js';

self.onmessage = async ({data}) => {
  try {
    const response = await fetch(new URL('../synth-vsu/vsu.wasm', import.meta.url));
    if (!response.ok) throw Error('Could not load the VSU core.');
    const {instance} = await WebAssembly.instantiate(await response.arrayBuffer());
    const chart = analyzeVsuTimeline(instance.exports, data, progress => self.postMessage({progress}));
    self.postMessage({chart}, [chart.min.buffer, chart.max.buffer, chart.attacks.buffer]);
  } catch (error) { self.postMessage({error:error.message}); }
};
