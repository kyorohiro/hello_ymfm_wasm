// SPDX-License-Identifier: BSD-3-Clause
import {VgmPlayer} from '../js/vgmplayer.js';
import {Ym2151AudioEngine} from '../js/ym2151audioengine.js';
import {Oki6258AudioEngine} from '../js/okim6258audioengine.js';
import fmFactory from '../generated/ym2151_wasm.js';
import pcmFactory from '../generated/okim6258_wasm.js';

class X68Song extends AudioWorkletProcessor {
  constructor({processorOptions}) {
    super();
    this.frames = 0;
    this.nextReport = 0;
    this.port.onmessage = ({data}) => {
      if (data.stop) this.finish();
      else if (data.levels) this.levels = data.levels;
      else this.paused = data.paused;
    };
    this.levels = processorOptions.levels;
    this.init(processorOptions).catch(error => this.finish(error.message));
  }
  async init({bytes,header,fmBinary,pcmBinary}) {
    if (fmBinary) this.fm = await Ym2151AudioEngine.create({ym2151ModuleFactory:fmFactory,
      ym2151ModuleOptions:{wasmBinary:fmBinary},ym2151Clock:header.ym2151Clock,outputSampleRate:sampleRate});
    if (!this.done && pcmBinary) this.pcm = await Oki6258AudioEngine.create({
      moduleFactory:()=>pcmFactory({wasmBinary:pcmBinary}),clock:header.okim6258Clock,
      flags:header.okim6258Flags,outputSampleRate:sampleRate});
    if (this.done) {this.dispose();return;}
    const engine = {
      sampleRate:()=>sampleRate,
      processFrames:n=>{
        const fm=this.fm?.processFrames(n), pcm=this.pcm?.processFrames(n);
        const out=fm ?? pcm;
        for (let i=0;i<n;i++) {
          out.left[i]=(fm?.left[i] ?? 0)*this.levels[0]+(pcm?.left[i] ?? 0)*this.levels[1];
          out.right[i]=(fm?.right[i] ?? 0)*this.levels[0]+(pcm?.right[i] ?? 0)*this.levels[1];
        }
        return out;
      },
      vgmTargets:{
        ym2151:this.fm && {writeRegister:(r,v)=>this.fm.writeYm2151(r,v)},
        okim6258:this.pcm && {writeRegister:(r,v)=>this.pcm.writeOki6258(r,v)},
      },
    };
    this.player = new VgmPlayer(engine);
    this.player.load(bytes);
    this.player.play();
    this.port.postMessage({ready:true});
  }
  dispose() {
    this.fm?.dispose(); this.pcm?.dispose();
    this.fm=this.pcm=null;
  }
  finish(error) {
    this.done=true;
    this.dispose();
    this.port.postMessage({done:true,error});
  }
  process(inputs,outputs) {
    if (this.done) return false;
    if (!this.player || this.paused) return true;
    try {
      const [left,right]=outputs[0];
      this.frames+=this.player.process(left,right,left.length);
      if (!this.player.playing && !this.player.queuedFrames) this.finish();
      else if (this.frames>=this.nextReport) {
        this.port.postMessage({seconds:this.frames/sampleRate});
        this.nextReport=this.frames+sampleRate/4;
      }
    } catch(error) {this.finish(error.message);}
    return !this.done;
  }
}
registerProcessor('x68-song',X68Song);
