// SPDX-License-Identifier: BSD-3-Clause
// Keep old song bank/program references stable while giving each file a unique number.
export const voiceNumber=(bank,program)=>bank*128+program;
export function voiceAddress(number) {
  if (!Number.isInteger(number) || number<0 || number>16383) throw Error('Expected voice number 0–16383');
  return [Math.floor(number/128),number%128];
}
// PCM payloads contain signed 8-bit samples including the interpolation lookahead.
export function packVoice(voice,id) {
  const {owned,path,...settings}=voice;
  if (!owned) return {doc:settings};
  const chunks=[],locations=new Map();
  let size=0;
  function pack(sound) {
    if (sound.keys) return {...sound,keys:Object.fromEntries(Object.entries(sound.keys).map(([key,entry])=>
      [key,{...entry,sample:pack(entry.sample)}]))};
    if (!sound.samples) return sound;
    const {samples,wav,...params}=sound;
    if (!locations.has(samples)) {
      locations.set(samples,size);
      chunks.push(samples);
      size+=samples.length;
    }
    return {...params,pcm:{file:id+'.voice.dat',offset:locations.get(samples),length:samples.length}};
  }
  const doc={...settings,sound:pack(owned)};
  const bytes=new Uint8Array(size);
  let offset=0;
  for (const chunk of chunks) {bytes.set(chunk,offset);offset+=chunk.length;}
  return {doc,bytes:size?bytes:undefined};
}
export function voiceDescriptor(doc,reed,id,bytes) {
  if (doc?.sound) {
    const {sound,...settings}=doc;
    const payloads=new Map();
    function unpack(value,allowMapping) {
      if (allowMapping && ['key-split','drum-kit'].includes(value.type)) {
        const keys={};
        for (const [key,entry] of Object.entries(value.keys)) {
          if (!/^(0|[1-9]\d*)$/.test(key) || +key>127 || !Number.isInteger(entry.playKey) || entry.playKey<0 || entry.playKey>127)
            throw Error('Invalid voice key mapping');
          keys[key]={playKey:entry.playKey,sample:unpack(entry.sample,false)};
        }
        return {type:value.type,keys};
      }
      if (!value.pcm && ['square1','square2','wave','noise'].includes(value.type)) return value;
      const {pcm,...params}=value;
      if (!pcm || pcm.file!==id+'.voice.dat' || !bytes || !Number.isInteger(pcm.offset) || pcm.offset<0 ||
          !Number.isInteger(pcm.length) || pcm.length<2 || pcm.offset+pcm.length>bytes.length || !(params.rate>0))
        throw Error('Invalid PCM data for V'+id);
      const key=pcm.offset+'/'+pcm.length;
      if (!payloads.has(key)) payloads.set(key,new Int8Array(bytes.buffer,bytes.byteOffset+pcm.offset,pcm.length));
      return {...params,wav:pcm.file+'@'+pcm.offset,samples:payloads.get(key)};
    }
    return {...settings,path:'',owned:unpack(sound,true)};
  }
  if (!doc || typeof doc!=='object' || Array.isArray(doc)) throw Error('Invalid voice definition');
  if (!Object.hasOwn(doc,'preset')) return {path:'',...doc};
  const {preset,...settings}=doc;
  if (typeof preset!=='string' || !/^\/presets\/[^/]+\.json$/i.test(preset)) throw Error('Invalid voice preset path');
  const name=preset.slice(9);
  const path=name===reed?'':name.replace(/(\.wav)\.json$/i,'$1');
  return {...settings,path};
}
