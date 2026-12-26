// SPDX-License-Identifier: BSD-3-Clause
import {observeSequence} from './gbs_sequence.js';
import {captureWindow} from './gbs_playback.js';
self.onmessage=async({data})=>{
  try{
    const hash=await self.crypto.subtle?.digest('SHA-256',data.bytes);
    const digest=Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
    const driver=observeSequence(data.bytes,data.track,digest);
    const report=captureWindow(driver.next,data.seconds);
    report.sequence=driver.sequence();
    self.postMessage(report,Object.values(report.trace).map(array=>array.buffer));
  }catch(error){self.postMessage({error:error.message});}
};
