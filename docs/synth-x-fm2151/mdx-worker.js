// SPDX-License-Identifier: BSD-3-Clause
import {mdxPlayback} from './mdx-playback.js';

self.onmessage=({data})=>{
  try {
    const bytes=mdxPlayback(data.bytes,data.bank);
    self.postMessage({bytes},[bytes.buffer]);
  } catch(error) {self.postMessage({error:error.message});}
};
