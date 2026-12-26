// SPDX-License-Identifier: BSD-3-Clause
import {importTracks} from '../project/import.js';
import {saveProject} from '../project/files.js';
import {modelWindow,compareWrites} from '../driver/apu.js';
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
      report.digest=digest;
      try{
        const {matched,error}=compareFetches(data.bytes,data.track,report.sequence,report.trace.frames.length-2);
        report.fetchCheck=error?'First mismatch after '+matched+' commands · '+error:
          matched+' commands matched · PC, channel and PLAY order';
        if(!error&&!report.sequence.traceOnly){
          const model=modelWindow(data.bytes,data.track,report.sequence.profile,data.seconds);
          const mismatch=compareWrites(report.trace,model.trace,model);
          if(mismatch)report.fetchCheck+=' · '+mismatch;
          else{
            report.model=model.trace;
            report.reads=model.reads;
            report.notes=model.notes;
            report.fetchCheck+=' · '+model.trace.words.length+' APU writes matched including order and sample timing';
          }
        }
      }catch(error){
        report.fetchCheck='Comparison stopped · '+error.message;
      }
    }
    if(data.createProject&&report.model){
      try{report.project=saveProject(importTracks(data.bytes,report.sequence.profile,digest));}
      catch(error){report.importError=error.message;}
    }
    self.postMessage(report,[...Object.values(report.trace),...Object.values(report.model??{})].map(array=>array.buffer));
  }catch(error){self.postMessage({error:error.message});}
};
