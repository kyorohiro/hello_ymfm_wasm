// SPDX-License-Identifier: BSD-3-Clause
import {createHesMachine} from './machine.js';

// The file inspectors read a short finite preview. Playback and the live
// monitor each execute the driver on demand and retain only one event batch.
const songs = new WeakMap();
export function registerContinuousHes(buffer, input, track) {
  songs.set(buffer, {input, track});
}
export function useContinuousHes(parser, buffer) {
  const song = songs.get(buffer);
  if (!song) return parser;
  parser.header = {...parser.header, totalSamples:0};
  const reset = parser.reset.bind(parser);
  let machine, events, index, frame;
  parser.reset = () => {
    reset();
    events = [];
    index = frame = 0;
    machine = createHesMachine(song.input, song.track, (at, register, value) => {
      wait(at);
      events.push({type:'huc6280-write',register,value,chipIndex:0});
    });
  };
  function wait(at) {
    if (at > frame) events.push({type:'wait',samples:at-frame});
    frame = at;
  }
  parser.step = () => {
    if (index === events.length) {
      events.length = index = 0;
      const target = frame + 256;
      machine.runTo(target);
      wait(target);
    }
    return events[index++];
  };
  parser.reset();
  return parser;
}
