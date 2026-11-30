// SPDX-License-Identifier: BSD-3-Clause
import {analyzeVsuNotes, analyzeVsuTimeline} from './vsu_song_timeline.js';

self.onmessage = async ({data}) => {
  try {
    const response = await fetch(new URL('../synth-vsu/vsu.wasm', import.meta.url));
    if (!response.ok) throw Error('Could not load the VSU core.');
    const {instance} = await WebAssembly.instantiate(await response.arrayBuffer());
    const report = progress => self.postMessage({progress});
    if (data.sheet) {
      const result = analyzeVsuNotes(instance.exports, data.plan, report, {onsetsOnly:true});
      self.postMessage({result});
      return;
    }
    if (data.midi) {
      const {exportNoteAnalysisMidi} = await import('./vgm_midi.js');
      const result = exportNoteAnalysisMidi(analyzeVsuNotes(instance.exports, data.plan, report), data.midi);
      self.postMessage({result}, [result.bytes.buffer]);
      return;
    }
    const chart = analyzeVsuTimeline(instance.exports, data, report);
    self.postMessage({chart}, [chart.min.buffer, chart.max.buffer, chart.attacks.buffer]);
  } catch (error) { self.postMessage({error:error.message}); }
};
