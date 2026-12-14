// SPDX-License-Identifier: BSD-3-Clause
import {formatOpmVoice,parseOpm} from '../synth-cps1/opm.js';

export const voiceExtension=name=>/\.fm\.json$/i.test(name)?'.fm.json':'.opm';
const source='Tetorica X FM2151 Synth';

export function encodeVoice(name,channel,mask,lfo,noise) {
  const {pan,feedback,algorithm,ams,pms,operators}=channel;
  const patch={pan,feedback,algorithm,ams,pms,operators};
  const stem=name.slice(0,-voiceExtension(name).length);
  if (voiceExtension(name)==='.opm') return formatOpmVoice(stem,{...patch,keyMask:mask},lfo,noise,source);
  return JSON.stringify({chip:'YM2151',version:1,name:stem,patch,mask,lfo,noise},null,2)+'\n';
}

export function readVoices(name,text) {
  if (voiceExtension(name)==='.opm') return parseOpm(text);
  const v=JSON.parse(text);
  if (v?.chip!=='YM2151' || v.version!==1 || typeof v.name!=='string' || /[\r\n]/.test(v.name) ||
      !Array.isArray(v.patch?.operators) || v.patch.operators.length!==4 || !Number.isInteger(v.mask) || v.mask<0 || v.mask>15) throw Error('Invalid YM2151 FM JSON voice.');
  // Validate every saved parameter against the same hardware ranges used for OPM.
  const [normalized]=parseOpm(formatOpmVoice('voice',{...v.patch,keyMask:v.mask},v.lfo,v.noise,source));
  function matches(reference,value) {
    if (typeof reference!=='object') return reference===value;
    return value!=null && Object.keys(reference).every(key=>matches(reference[key],value[key]));
  }
  for (const field of ['patch','lfo','noise']) if (!matches(normalized[field],v[field])) throw Error('Invalid YM2151 '+field);
  return [{...normalized,name:v.name}];
}
