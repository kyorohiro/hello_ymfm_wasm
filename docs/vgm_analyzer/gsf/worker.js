// SPDX-License-Identifier: BSD-3-Clause
import {openGsfRenderer} from './renderer.js';

let renderer;
self.onmessage = async ({data}) => {
  const {id,method} = data;
  try {
    if (method === 'open') {
      renderer = await openGsfRenderer(data.path,data.files);
      self.postMessage({id,value:{totalFrames:renderer.totalFrames}});
    } else if (method === 'skip') {
      self.postMessage({id,value:renderer.skip(data.frames,data.muteMask)});
    } else if (method === 'render') {
      if (data.mix) renderer.setMix(data.mix.direct,data.mix.apu);
      const value = renderer.process(data.muteMask,2048,true,data.captureWaves,data.captureRegisters);
      self.postMessage({id,value},value.waves ? [value.left.buffer,value.right.buffer,value.waves.buffer] : [value.left.buffer,value.right.buffer]);
    } else throw new Error('Unknown GSF worker operation.');
  } catch (error) {
    self.postMessage({id,error:error.message});
  }
};
