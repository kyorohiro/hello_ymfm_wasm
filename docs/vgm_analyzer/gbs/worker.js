import {captureGbs} from './driver.js';
self.onmessage=({data:{buffer,track,seconds,fadeSeconds}})=>{
  try {
    const result=captureGbs(new Uint8Array(buffer),track,seconds,fadeSeconds);
    self.postMessage(result,[result.buffer]);
  } catch(error){self.postMessage({error:error.message});}
};
