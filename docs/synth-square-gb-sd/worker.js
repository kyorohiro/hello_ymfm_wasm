// SPDX-License-Identifier: BSD-3-Clause
import {analyze} from './observe.js';
self.onmessage=({data})=>{
  try{self.postMessage(analyze(data,data.seconds));}
  catch(error){self.postMessage({error:error.message});}
};
