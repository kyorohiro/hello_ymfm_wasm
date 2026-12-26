/**
 * @file gameboyapu.js
 * 実行環境: Browser / Node.js
 * 依存: WASM（moduleFactory と moduleOptions で読み込み方法を注入）。
 * チップ操作・PCM 生成に DOM・AudioContext は不要。ローダーは実行環境に合わせて渡す。
 */
export const GAMEBOY_APU_CLOCK = 4194304;
/**
 * Validate Game Boy APU generation settings.
 * @param {{clock?: number, sampleRate?: number}} [options={}] Chip clock in Hz and PCM samples per second.
 * @returns {void}
 * @throws {RangeError} For an invalid clock or sample rate.
 */
export function validateGameboyApu({clock=GAMEBOY_APU_CLOCK,sampleRate=44100}={}) {
  if(!Number.isInteger(clock)||clock<=0||clock>0x3fffffff||!Number.isInteger(sampleRate)||sampleRate<=0||sampleRate>384000)
    throw new RangeError('Invalid Game Boy APU clock or sample rate');
}
/**
 * GameboyApu chip instance backed by WASM. No AudioContext or playback device is created.
 * Use create() to initialize and dispose() to release native resources.
 * Register writes program the chip; generateStereo() advances it to produce PCM.
 */
export class GameboyApu {
  #states = new WeakMap();
  /**
   * Initialize GameboyApu and its native WASM module.
   * The generated module factory is injected so browser and Node callers can choose asset loading.
   * @param {import("./soundchip.js?v=pokey-prepare-1").SoundChipOptions} [options={}] Chip and Emscripten initialization settings.
   * @param {import('./soundchip.js?v=pokey-prepare-1').WasmModuleFactory} options.moduleFactory Generated WASM module factory.
   * @param {import('./soundchip.js?v=pokey-prepare-1').WasmModuleOptions} [options.moduleOptions] Forwarded loader options, e.g. wasmBinary or locateFile.
   * @param {number} [options.clock] Input chip clock in Hz.
   * @param {number} [options.sampleRate=44100] Generated PCM frames per second.
   * @returns {Promise<GameboyApu>} Ready-to-use chip; the caller must dispose it.
   */
  static async create({moduleFactory,moduleOptions,clock=GAMEBOY_APU_CLOCK,sampleRate=44100}={}) {
    validateGameboyApu({clock,sampleRate});
    if(typeof moduleFactory!=='function')throw new Error('moduleFactory is required');
    const module=await moduleFactory({...moduleOptions});
    const api={};
    for(const [name,ret,args] of [
      ['create','number',2],['destroy',null,1],['reset',null,1],['write',null,3],
      ['sample_rate','number',1],['set_mute_mask',null,2],['generate',null,4]])
      api[name]=module.cwrap(`gameboy_apu_${name}`,ret,Array(args).fill('number'));
    const handle=api.create(sampleRate,clock);
    if(!handle)throw new Error('Could not create Game Boy APU');
    return new GameboyApu(module,handle,api);
  }
  /**
   * Wrap native resources allocated by create(); prefer the asynchronous factory.
   * @param {Object} module Initialized Emscripten module.
   * @param {number} handle Native chip handle owned by this instance.
   * @param {Object} api Bound native entry points.
   */
  constructor(module,handle,api){this.module=module;this.handle=handle;this.api=api;this.ptr=0;this.capacity=0;}
  /**
   * Reject operations on a disposed native handle.
   * @returns {void}
   * @throws {Error} When the chip has been disposed.
   */
  assertAlive(){if(!this.handle)throw new Error('GameboyApu is disposed');}
  supportsState(){return !!this.handle && typeof this.module._gameboy_apu_save_state==='function' && typeof this.module._gameboy_apu_load_state==='function';}
  saveState(){
    if(!this.supportsState())throw new Error('Game Boy state saving unavailable');
    const size=this.module._gameboy_apu_save_state(this.handle,0),ptr=this.module._malloc(size);
    if(!ptr)throw new Error('Game Boy state allocation failed');
    try{
      this.module._gameboy_apu_save_state(this.handle,ptr);
      const bytes=new Uint8Array(this.module.HEAPF32.buffer,ptr,size).slice();
      const state=Object.freeze({byteLength:size});this.#states.set(state,bytes);return state;
    }finally{this.module._free(ptr);}
  }
  validateState(state){if(!this.supportsState()||!this.#states.has(state))throw new Error('Invalid or foreign Game Boy state');}
  loadState(state){
    this.validateState(state);
    const bytes=this.#states.get(state),ptr=this.module._malloc(bytes.length);
    if(!ptr)throw new Error('Game Boy state allocation failed');
    try{
      new Uint8Array(this.module.HEAPF32.buffer,ptr,bytes.length).set(bytes);
      if(!this.module._gameboy_apu_load_state(this.handle,ptr,bytes.length))throw new Error('Invalid native Game Boy state');
    }finally{this.module._free(ptr);}
  }
  /**
   * Reset synthesis state for a new playback pass. Reapply voice and key registers afterward.
   * @returns {void}
   */
  reset(){this.assertAlive();this.api.reset(this.handle);}
  // offset is relative to GB I/O 0xFF10 (0x00-0x2F): see third_party/mame-gameboy/README.md.
  /**
   * Write a register directly without rendering audio.
   * @param {number} offset I/O address relative to 0xFF10; sound registers occupy 0x00..0x2F.
   * @param {number} value Register byte, 0..255.
   * @returns {void}
   */
  writeRegister(offset,value){
    this.assertAlive();
    if(!Number.isInteger(offset)||offset<0||offset>0xff||!Number.isInteger(value)||value<0||value>255)
      throw new RangeError('Invalid Game Boy APU register write');
    this.api.write(this.handle,offset,value);
  }
  /**
   * Set native channel mute bits; a set bit suppresses that channel.
   * @param {number} mask Integer bit mask in the native chip channel layout.
   * @returns {void}
   */
  setMuteMask(mask){this.assertAlive();this.api.set_mute_mask(this.handle,mask);}
  /**
   * Return the configured PCM output rate.
   * @returns {number} Stereo frames per second.
   */
  sampleRate(){this.assertAlive();return this.api.sample_rate(this.handle);}
  #reserve(frames,pairsPerFrame){
    this.assertAlive();
    if(!Number.isInteger(frames)||frames<0||frames>0x1000000)throw new RangeError('Invalid frame count');
    const pairs=frames*pairsPerFrame;
    if(pairs>this.capacity){
      const ptr=this.module._malloc(pairs*8);
      if(!ptr)throw new Error('Game Boy APU audio buffer allocation failed');
      if(this.ptr)this.module._free(this.ptr);
      this.ptr=ptr;this.capacity=pairs;
    }
  }
  /**
   * Eight planar outputs (CH1 L, CH1 R, …, CH4 R), including routing and mute.
   * Advances the same chip clock as generateStereo. Each plane spans frames samples.
   * @param {number} frames Nonnegative integer frame count.
   * @returns {Float32Array} Owned copy of all eight planes.
   */
  generateChannels(frames){
    if(!this.module._gameboy_apu_generate_channels)throw new Error('Game Boy channel output unavailable');
    this.#reserve(frames,4);
    if(!frames)return new Float32Array(0);
    this.module._gameboy_apu_generate_channels(this.handle,this.ptr,frames);
    return this.module.HEAPF32.slice(this.ptr/4,this.ptr/4+8*frames);
  }
  /**
   * Generate PCM synchronously, advancing the chip by the requested number of frames.
   * Returned arrays are copied from WASM memory and survive later generation/disposal.
   * @param {number} frames Nonnegative integer stereo frame count.
   * @returns {{left: Float32Array, right: Float32Array}} Owned PCM arrays at sampleRate().
   */
  generateStereo(frames){
    this.#reserve(frames,1);
    const rightPtr=this.ptr+this.capacity*4;
    this.api.generate(this.handle,this.ptr,rightPtr,frames);
    return {left:new Float32Array(this.module.HEAPF32.subarray(this.ptr/4,this.ptr/4+frames)),
      right:new Float32Array(this.module.HEAPF32.subarray(rightPtr/4,rightPtr/4+frames))};
  }
  /**
   * Release native chip state and allocated WASM buffers. Do not use the chip afterward.
   * @returns {void}
   */
  dispose(){if(this.ptr)this.module._free(this.ptr);if(this.handle)this.api.destroy(this.handle);this.ptr=0;this.handle=0;this.capacity=0;}
}
