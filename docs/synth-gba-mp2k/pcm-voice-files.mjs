// SPDX-License-Identifier: BSD-3-Clause
// Keep old song bank/program references stable while giving each file a unique number.
export const voiceNumber=(bank,program)=>bank*128+program;
export function voiceAddress(number) {
  if (!Number.isInteger(number) || number<0 || number>16383) throw Error('Expected voice number 0–16383');
  return [Math.floor(number/128),number%128];
}
export function voiceDocument(voice,reed) {
  const {path,...settings}=voice;
  if (settings.squareDuty!==undefined || settings.wave || settings.noiseWidth) return {...settings,path};
  const preset=path ? (/\.wav$/i.test(path)?path+'.json':path) : reed;
  return {preset:'/presets/'+preset,...settings};
}
export function voiceDescriptor(doc,reed) {
  if (!doc || typeof doc!=='object' || Array.isArray(doc)) throw Error('Invalid voice definition');
  if (!Object.hasOwn(doc,'preset')) return doc;
  const {preset,...settings}=doc;
  if (typeof preset!=='string' || !/^\/presets\/[^/]+\.json$/i.test(preset)) throw Error('Invalid voice preset path');
  const name=preset.slice(9);
  const path=name===reed?'':name.replace(/(\.wav)\.json$/i,'$1');
  return {...settings,path};
}
