// SPDX-License-Identifier: BSD-3-Clause
import {prepareMdxPlayback} from './mdx-playback.js';

self.onmessage=async ({data})=>{
  try {
    const song=await prepareMdxPlayback(data.bytes,data.bank);
    self.postMessage(song,[song.bytes.buffer]);
  } catch(error) {self.postMessage({error:error.message});}
};
