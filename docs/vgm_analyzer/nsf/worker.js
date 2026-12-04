// SPDX-License-Identifier: BSD-3-Clause
import {captureNsf} from './driver.js';
self.onmessage=({data:{module,bytes,track,seconds,fadeSeconds,banked}})=>{
  try{const result=captureNsf(module,bytes,track,seconds,fadeSeconds,banked);self.postMessage(result,[result.buffer]);}
  catch(error){self.postMessage({error:error.message});}
};
