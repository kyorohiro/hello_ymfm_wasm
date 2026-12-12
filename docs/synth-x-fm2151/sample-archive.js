// SPDX-License-Identifier: BSD-3-Clause
import {createStoredZipBytes,crc32} from '../vgm_analyzer/stored_zip.js';
import {readZipEntries,MAX_CASSETTE_BYTES} from '../vgm_analyzer/zip_reader.js';
import {validateChipClock} from '../js/playground_chip_clock.js';

const metadataLimit = 4096;
export function sampleMetadata({clock,divisor,pan,flags,range}) {
  const metadata = {format:'tetorica-msm6258',version:1,clock,divisor,pan,flags,range};
  return new TextEncoder().encode(JSON.stringify(metadata,null,2)+'\n');
}
export function packSample(sample) {
  return createStoredZipBytes([
    {name:'sample.json',data:sampleMetadata(sample)},
    {name:'sample.adpcm',data:sample.bytes},
  ]);
}
export async function unpackSample(file) {
  if (file.size > MAX_CASSETTE_BYTES+65536) throw Error('Sample ZIP is too large.');
  const entries=await readZipEntries(new Uint8Array(await file.arrayBuffer()),crc32,MAX_CASSETTE_BYTES+metadataLimit);
  const header=entries.find(entry=>entry.path==='sample.json');
  const audio=entries.find(entry=>entry.path==='sample.adpcm');
  if (entries.length!==2 || !header || !audio) throw Error('Expected sample.json and sample.adpcm in the ZIP.');
  return decodeSample(await header.read(),await audio.read());
}
export function decodeSample(data,bytes) {
  if (data.length>metadataLimit) throw Error('Sample metadata is too large.');
  const {format,version,clock,divisor,pan,flags,range}=JSON.parse(new TextDecoder().decode(data));
  validateChipClock(clock);
  if (format!=='tetorica-msm6258' || version!==1 || ![512,768,1024].includes(divisor) ||
      ![0,1,2,3].includes(pan) || !Number.isInteger(flags) || flags<0 || flags>255 || !(flags&4) ||
      typeof range!=='string') throw Error('Invalid MSM6258 sample settings.');
  if (!bytes.length) throw Error('Empty ADPCM sample.');
  return {bytes,clock,divisor,pan,flags,range};
}
