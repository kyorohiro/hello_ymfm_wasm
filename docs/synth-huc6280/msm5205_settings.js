// SPDX-License-Identifier: BSD-3-Clause
import {crc32} from '../vgm_analyzer/stored_zip.js';

const format='tetorica-msm5205-v1';
const checksum=bytes=>crc32(bytes instanceof Uint8Array?bytes:new Uint8Array(bytes));
export function msmSettings({frames,rate,loop,bytes}){
  return {format,frames,rate,loop,...(bytes?{crc32:checksum(bytes)}:{})};
}
function parse(text){
  if(typeof text!=='string'||!text.includes(format))return null;
  const settings=JSON.parse(text);
  return settings?.format===format?settings:null;
}
export function readMsmSettings(text,bytes){
  const settings=parse(text);
  if(!settings)return null;
  const {frames,rate,loop}=settings;
  if(!Number.isInteger(frames)||frames<1||Math.ceil(frames/2)!==bytes.byteLength||
    !Number.isInteger(rate)||rate<0||rate>15||typeof loop!=='boolean')
    throw RangeError('Invalid MSM5205 settings or ADPCM length mismatch.');
  if(settings.crc32!==undefined&&settings.crc32!==checksum(bytes))
    throw Error('ADPCM does not match the saved settings. Restore the matching sample and JSON.');
  return settings;
}

// Never assume a neighboring JSON belongs to the sample by name alone.
export function msmFilePair(fs,path){
  if(!/\.adpcm(?:\.json)?$/i.test(path))return null;
  const audio=path.endsWith('.json')?path.slice(0,-5):path;
  const json=audio+'.json',file=fs.get(json);
  if(file?.type!=='text'||fs.get(audio)?.type!=='binary')return null;
  try{return parse(file.data)?[audio,json]:null;}catch{return null;}
}
