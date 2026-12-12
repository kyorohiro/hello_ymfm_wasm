// SPDX-License-Identifier: BSD-3-Clause
import {createStoredZipBytes,crc32} from '../vgm_analyzer/stored_zip.js';
import {readZipEntries,MAX_CASSETTE_BYTES} from '../vgm_analyzer/zip_reader.js';
import {sampleMetadata,decodeSample} from './sample-archive.js';
import {parseOpm} from '../synth-cps1/opm.js';

const format='tetorica-x-fm2151';
const encoder=new TextEncoder();
const decoder=new TextDecoder('utf-8',{fatal:true});

export function packCassette(source,presets,samples) {
  const files=[
    {name:'cassette.json',data:encoder.encode(JSON.stringify({format,version:1}))},
    {name:'index.js',data:encoder.encode(source)},
  ];
  for (const [name,text] of Object.entries(presets)) files.push({name:'presets/'+name,data:encoder.encode(text)});
  for (const [id,sample] of samples) {
    const stem='samples/sample-'+id;
    files.push({name:stem+'.adpcm',data:sample.bytes},{name:stem+'.json',data:sampleMetadata(sample)});
  }
  if (files.reduce((size,file)=>size+file.data.length,0)>MAX_CASSETTE_BYTES) throw Error('Cassette exceeds 16 MiB.');
  const bytes=createStoredZipBytes(files);
  if (bytes.length>MAX_CASSETTE_BYTES+65536) throw Error('Cassette ZIP is too large.');
  return bytes;
}

export async function unpackCassette(file) {
  if (file.size>MAX_CASSETTE_BYTES+65536) throw Error('Cassette ZIP is too large.');
  const entries=await readZipEntries(new Uint8Array(await file.arrayBuffer()),crc32);
  const files=new Map(entries.map(entry=>[entry.path,entry]));
  async function take(path) {
    const entry=files.get(path);
    if (!entry) throw Error('Missing '+path);
    files.delete(path);
    return entry.read();
  }
  if (files.size!==entries.length) throw Error('Duplicate cassette path.');
  const header=JSON.parse(decoder.decode(await take('cassette.json')));
  if (header.format!==format || header.version!==1) throw Error('Expected an X FM2151 Synth cassette.');
  const source=decoder.decode(await take('index.js'));
  const presets=Object.create(null), samples=new Map();
  for (const path of [...files.keys()]) {
    const voice=/^presets\/([^/\\]+\.opm)$/i.exec(path);
    if (voice) {
      const text=decoder.decode(await take(path));
      if (parseOpm(text).length!==1) throw Error('Expected one voice in '+path);
      presets[voice[1]]=text;
    }
    const capture=/^samples\/sample-([1-9]\d*)\.adpcm$/.exec(path);
    if (capture) {
      const id=Number(capture[1]);
      if (!Number.isSafeInteger(id)) throw Error('Invalid sample number.');
      samples.set(id,decodeSample(await take(path.slice(0,-6)+'.json'),await take(path)));
    }
  }
  if (files.size) throw Error('Unexpected cassette file: '+files.keys().next().value);
  return {source,presets,samples};
}
