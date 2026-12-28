// SPDX-License-Identifier: BSD-3-Clause
// Load the binaries before Code enables its network guard. Keyboard and
// previews can then instantiate independent chips during a live loop.
function cachedFactory(url) {
  let pending;
  return factory=>async options=>{
    pending??=fetch(url).then(response=>{
      if(!response.ok) throw Error('Could not load '+url.pathname);
      return response.arrayBuffer();
    }).catch(error=>{pending=null; throw error;});
    return factory({...options,wasmBinary:new Uint8Array(await pending)});
  };
}

export const ymFactory=cachedFactory(new URL('../generated/ym2612_wasm.wasm',import.meta.url));
export const psgFactory=cachedFactory(new URL('../generated/segapsg_wasm.wasm',import.meta.url));
