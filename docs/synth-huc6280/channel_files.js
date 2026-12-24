// SPDX-License-Identifier: BSD-3-Clause
import {createHuc6280CodeEdit} from './code_parameter_edit.js?v=huc-shared-channels-1';

export function channelPath(target){
  if(target==='synth')return '/presets/auto.huc6280.json';
  if(!Number.isInteger(target)||target<0||target>5)throw RangeError('Expected CH1–CH6');
  return '/presets/ch'+(target+1)+'.huc6280.json';
}

// Restore only fields owned by this channel. The PCM sample belongs to Auto,
// and a CH2–6 preset must never change the shared LFO.
export function channelPatch(previous,next,ch){
  if(ch<4&&next.source==='noise')throw Error('Noise is available on CH5 and CH6 only.');
  const edit=createHuc6280CodeEdit(previous,next,ch);
  if(!edit)return null;
  for(const path of Object.keys(edit.changes)){
    if(path==='dda.data'||path==='dda.name'||(ch!==0&&path.startsWith('lfo.')))delete edit.changes[path];
  }
  return Object.keys(edit.changes).length?edit:null;
}
