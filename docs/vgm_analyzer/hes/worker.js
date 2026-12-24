// SPDX-License-Identifier: BSD-3-Clause
import {captureHes} from './capture.js';
self.onmessage = ({data}) => {
  try {
    const result = captureHes(data.buffer, {track:data.track, seconds:data.seconds, fadeSeconds:data.fadeSeconds, maxCommands:data.maxCommands});
    self.postMessage(result, [result.buffer]);
  } catch (error) {
    self.postMessage({error:error.message});
  }
};
