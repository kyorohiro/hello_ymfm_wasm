// SPDX-License-Identifier: BSD-3-Clause
import {compareFetches} from '../driver/sequence.js';
import {observeSequence} from './gbs_sequence.js';
import {captureWindow} from './gbs_playback.js';
self.onmessage=async({data})=>{
  try{
    const hash=await self.crypto.subtle?.digest('SHA-256',data.bytes);
    const digest=Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
    const driver=observeSequence(data.bytes,data.track,digest);
    const report=captureWindow(driver.next,data.seconds);
    report.sequence=driver.sequence();
    if(report.sequence){
      try{
        const {matched,error}=compareFetches(data.bytes,data.track,report.sequence,report.trace.frames.length-2);
        report.fetchCheck=error?'First mismatch after '+matched+' commands · '+error:
          matched+' commands matched · PC, channel and PLAY order';
      }catch(error){
        report.fetchCheck='Comparison stopped · '+error.message;
      }
    }
    self.postMessage(report,Object.values(report.trace).map(array=>array.buffer));
  }catch(error){self.postMessage({error:error.message});}
};
