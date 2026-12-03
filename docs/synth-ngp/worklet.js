// SPDX-License-Identifier: BSD-3-Clause
import {T6W28} from './t6w28.js';
class PocketProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.chip=new T6W28(sampleRate);
    this.port.onmessage=({data:[port,byte]})=>this.chip.write(port,byte);
  }
  process(_,outputs) {
    this.chip.render(outputs[0][0],outputs[0][1]);
    return true;
  }
}
registerProcessor('tetorica-t6w28',PocketProcessor);
