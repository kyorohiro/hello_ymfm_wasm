// SPDX-License-Identifier: BSD-3-Clause
import {loadPlaygroundCassette} from '../playground/playground_cassette.js';
import {createStoredZipBytes,crc32} from '../vgm_analyzer/stored_zip.js';
import {createDefaultPreset,readPreset,encodeBase64,decodeBase64,MAX_ADPCM_BYTES} from './preset.js';

export const SAMPLE_SUFFIX = '.opna-adpcm-b.zip';
export const isSamplePath = path => path.toLowerCase().endsWith(SAMPLE_SUFFIX);
const FORMAT = 'tetorica-fm2608-adpcm-b-sample';

export function writeSample(sound) {
  const {name,adpcm} = readPreset(sound);
  const {address,start,end,data,...voice} = adpcm;
  const bytes = decodeBase64(data).subarray(start-address,end-address);
  const manifest = {format:FORMAT,version:1,name,start,...voice};
  return createStoredZipBytes([
    {name:'sample.json',data:new TextEncoder().encode(JSON.stringify(manifest,null,2)+'\n')},
    {name:'sample.adpcm-b',data:bytes},
  ]);
}

export async function readSample(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length > MAX_ADPCM_BYTES+16384) throw Error('Invalid OPNA sample archive size.');
  const {files,directories} = await loadPlaygroundCassette(bytes,{crc32});
  const info = files.get('sample.json'), payload = files.get('sample.adpcm-b');
  if (directories.length || files.size !== 2 || !info || info.length > 8192 || !payload ||
      !payload.length || payload.length % 32 || payload.length > MAX_ADPCM_BYTES) throw Error('Invalid OPNA sample archive contents.');
  const {format,version,name,start,sampleRate,rootNote,volume,left,right,repeat} = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(info));
  if (format !== FORMAT || version !== 1 || !Number.isInteger(start)) throw Error('Invalid OPNA sample manifest.');
  return readPreset({...createDefaultPreset(),name,adpcm:{address:start,start,end:start+payload.length,
    sampleRate,rootNote,volume,left,right,repeat,data:encodeBase64(payload)}});
}
