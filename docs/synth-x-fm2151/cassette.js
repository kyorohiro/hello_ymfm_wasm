// SPDX-License-Identifier: BSD-3-Clause
import {createStoredZipBytes,crc32} from '../vgm_analyzer/stored_zip.js';
import {readZipEntries,MAX_CASSETTE_BYTES} from '../vgm_analyzer/zip_reader.js';
import {sampleMetadata,decodeSample} from './sample-archive.js';
import {readVoices} from './voice-file.js';

import {isPsgPreset,readPsgPreset} from './psg-preset.js';

const format='tetorica-x-fm2151';
const encoder=new TextEncoder();
const decoder=new TextDecoder('utf-8',{fatal:true});

export function packCassette(source,presets,samples,library=null,projectFiles={}) {
  const manifest={format,version:1};
  const paths=Object.keys(projectFiles);
  if (paths.length) manifest.projectFiles=paths;
  if (library?.songs.length) manifest.library={...library,items:library.items.map(({file,...meta})=>meta)};
  const files=[
    {name:'cassette.json',data:encoder.encode(JSON.stringify(manifest))},
    {name:'index.js',data:encoder.encode(source)},
  ];
  for (const path of paths) if (!path.endsWith('/')) files.push({name:path.slice(1),data:encoder.encode(projectFiles[path])});
  for (const {path,file} of library?.items??[]) files.push({name:'vgm/'+path,data:file});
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
  const projectFiles=Object.create(null);
  for (const path of header.projectFiles ?? []) {
    if (typeof path!=='string' || !path.startsWith('/') || path==='/index.js' || /^\/(presets|samples|vgm)\//.test(path) ||
        path.slice(1).replace(/\/$/,'').split('/').some(part=>!part || part==='.' || part==='..' || part.includes('\\')) ||
        !(path.endsWith('/') || path.endsWith('.js')) || Object.hasOwn(projectFiles,path)) throw Error('Invalid project file.');
    projectFiles[path]=path.endsWith('/')?null:decoder.decode(await take(path.slice(1)));
  }
  for (const path of Object.keys(projectFiles)) {
    const parent=path.replace(/\/$/,'').replace(/[^/]+$/,'');
    if (parent!=='/' && !Object.hasOwn(projectFiles,parent)) throw Error('Missing project folder.');
  }
  const presets=Object.create(null), samples=new Map();
  for (const path of [...files.keys()]) {
    const voice=/^presets\/([^/\\]+(?:\.opm|\.(?:fm|psg)\.json))$/i.exec(path);
    if (voice) {
      const text=decoder.decode(await take(path));
      if (isPsgPreset(voice[1])) readPsgPreset(text);
      else if (readVoices(voice[1],text).length!==1) throw Error('Expected one voice in '+path);
      presets[voice[1]]=text;
    }
    const capture=/^samples\/sample-([1-9]\d*)\.adpcm$/.exec(path);
    if (capture) {
      const id=Number(capture[1]);
      if (!Number.isSafeInteger(id)) throw Error('Invalid sample number.');
      samples.set(id,decodeSample(await take(path.slice(0,-6)+'.json'),await take(path)));
    }
  }
  const library=header.library??null;
  if (library) {
    const {items,groups,songs}=library;
    if (![items,groups,songs].every(Array.isArray)) throw Error('Invalid song library.');
    for (const item of items) {
      for (const value of [item.name,item.path]) if (typeof value!=='string' || !/^[^/\\]+\.(vgm|vgz|mdx|pdx)$/i.test(value)) throw Error('Invalid song file name.');
      if ([item.root,item.relative].some(v=>v!=null && typeof v!=='string')) throw Error('Invalid archive path.');
      item.file=await take('vgm/'+item.path);
    }
    const valid=(i,list)=>Number.isInteger(i) && i>=0 && i<list.length;
    const isBank=i=>valid(i,items) && /\.pdx$/i.test(items[i].name);
    if (!groups.every(g=>Array.isArray(g) && g.every(isBank)) ||
        !songs.every(s=>Array.isArray(s) && s.length===3 && valid(s[0],items) && !isBank(s[0]) && valid(s[1],groups) && (s[2]===null || isBank(s[2])))) throw Error('Invalid song or PDX reference.');
  }
  if (files.size) throw Error('Unexpected cassette file: '+files.keys().next().value);
  return {source,presets,samples,...(library && {library}),...(header.projectFiles && {projectFiles})};
}
