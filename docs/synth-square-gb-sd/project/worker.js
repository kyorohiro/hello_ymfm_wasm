// SPDX-License-Identifier: BSD-3-Clause
import {importTracks} from './import.js';
import {saveProject} from './files.js';

self.onmessage=({data})=>{
  try{
    const fs=importTracks(data.bytes,data.profile,data.digest);
    self.postMessage({project:saveProject(fs)});
  }catch(error){self.postMessage({error:error.message});}
};
