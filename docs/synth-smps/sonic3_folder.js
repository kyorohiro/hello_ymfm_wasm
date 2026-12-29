// SPDX-License-Identifier: BSD-3-Clause
import {soundBank} from './sonic3_sounds.js';
import {crc32} from '../vgm_analyzer/stored_zip.js';
import {parseSonic3,sonic3Modulations} from './sonic3.js';
import {sonic3Clock} from './sonic3_clock.js';

// DAC.ini sections use note bytes. The Z80 request latch uses the low 7 bits.
export function sonic3Drums(text,knuckles=false) {
  const drums=new Map();
  let drum;
  for(const line of text.split(/\r?\n/)) {
    const row=line.split(';')[0].trim();
    if(!row) continue;
    if(row.startsWith('[')) {
      if(!/^\[[89a-f][\da-f]\]$/i.test(row)) throw Error('Invalid DAC section '+row);
      const id=parseInt(row.slice(1,3),16)&127;
      if(!id || drums.has(id)) throw Error('Invalid or duplicate DAC ID '+row);
      drum={};
      drums.set(id,drum);
    } else if(drum) {
      const match=/^(Compr|File|Rate)\s*=\s*(.+)$/i.exec(row);
      if(!match) throw Error('Invalid DAC entry '+row);
      const key=match[1].toLowerCase(),value=match[2];
      if(Object.hasOwn(drum,key)) throw Error('Duplicate DAC field '+key);
      if(key==='file' && !/^DAC[\\/]DAC_[\da-f]{2}\.bin$/i.test(value)) throw Error('Invalid DAC path');
      if(key==='rate' && !/^0x[\da-f]{2}$/i.test(value)) throw Error('Invalid DAC rate');
      drum[key]=key==='rate'?Number(value):value.replaceAll('\\','/');
    }
  }
  for(const [id,d] of drums) {
    if(knuckles && !Object.keys(d).length) { drums.delete(id); continue; }
    if(d.compr!=='DPCM' || !d.file || d.rate===undefined) throw Error('Invalid DPCM entry '+id);
  }
  if(!drums.size) throw Error('No DAC entries');
  return drums;
}

// Paths are relative to the selected retail folder. Accept File objects or
// byte arrays so the browser and local comparison use the same resolver.
export async function sonic3Folder(files) {
  const paths=new Map();
  for(const [name,file] of files) {
    if(!/^(?:[^/]+\.s3k|Z80Drv(?:_Final)?\.bin|InsSet\.17D8\.bin|Modulat\.lst|DAC\.ini|DAC\/DAC_[\da-f]{2}\.bin)$/i.test(name) ||
       name.startsWith('._')) continue;
    const key=name.toLowerCase();
    if(paths.has(key)) throw Error('Duplicate S3K path '+name);
    paths.set(key,{name,file});
  }
  const originals=new Map();
  async function read(path,max=65535) {
    const file=paths.get(path.toLowerCase())?.file;
    if(!file) throw Error('Missing S3K file '+path);
    if((file.size??file.length)>max) throw Error('Oversized '+path);
    const data=file instanceof Uint8Array?file:new Uint8Array(await file.arrayBuffer());
    if(!data.length || data.length>max) throw Error('Invalid size for '+path);
    originals.set(paths.get(path.toLowerCase()).name,data);
    return data;
  }
  const knuckles=paths.has('z80drv_final.bin');
  if(knuckles && paths.has('z80drv.bin')) throw Error('Choose one retail driver folder at a time');
  const driver=(await read(knuckles?'Z80Drv_Final.bin':'Z80Drv.bin',7168)).slice();
  if(driver.length!==7168 || crc32(driver)!==(knuckles?0xa64b864d:0x60294dc3))
    throw Error(knuckles?'Expected retail Sonic & Knuckles Z80Drv_Final.bin':'Expected retail Sonic 3 Z80Drv.bin');
  const shared=(await read('InsSet.17D8.bin',875)).slice();
  if(shared.length!==875) throw Error('Expected 35 shared FM voices');
  const bank=sonic3Modulations(await read('Modulat.lst'));
  const drums=sonic3Drums(new TextDecoder().decode(await read('DAC.ini')),knuckles);
  const samples=new Map();
  for(const drum of drums.values()) {
    const path=drum.file.toLowerCase();
    if(!samples.has(path)) samples.set(path,await read(path));
    drum.bytes=samples.get(path);
  }
  const entries=[];
  for(const {name} of paths.values()) {
    if(/\.s3k$/i.test(name)) entries.push([name,await read(name,32768)]);
  }
  const {songs,bankAt}=sonic3Music(driver,entries,knuckles);
  return collection({knuckles,driver,shared,bank,drums,originals,songs,bankAt});
}

// The final Knuckles driver selects the cartridge using bank bit 6.
// Keep its shared tables even for sequences addressed in the second cart.
export function lockOnSources(sk,s3) {
  if(!sk.knuckles || s3.knuckles) throw Error('Choose Sonic & Knuckles and Sonic 3 in the labelled fields.');
  const songs=new Map(),drums=new Map();
  for(let id=1;id<=0x33;id++) {
    const page=sk.driver[0xb65+id-1],remote=!!(page&0x40);
    const song=(remote?s3:sk).songs.get(id+128);
    const ptr=0x1618+2*(id-1);
    const address=sk.driver[ptr]+256*sk.driver[ptr+1];
    // $2E is a second request for the same $18 header. Edit it once.
    if(id===0x2e && songs.get(0x98)?.bankId===page && songs.get(0x98).base===address) continue;
    // The standalone .s3k rip embeds the preceding shared span in $0D.
    const base=remote && id===0x0d && address===0x9345 && song?.base===0x90cf?0x90cf:address;
    if(!song || song.bankId+(remote?0x50:0)!==page ||
        song.base!==base || song.base+song.bytes.length>65536)
      throw Error('Missing or mismatched lock-on song $'+id.toString(16));
    songs.set(id+128,{...song,knuckles:true,bankId:page});
  }
  for(let id=1;id<=0x44;id++) {
    const page=sk.driver[0xd6+id],remote=!!(page&0x40);
    const drum=(remote?s3:sk).drums.get(id);
    if(!drum || (remote && s3.driver[0xdc+id]+0x40!==page))
      throw Error('Missing or mismatched lock-on DAC $'+(id+128).toString(16));
    drums.set(id,{...drum,file:(remote?'S3/':'SK/')+drum.file});
  }
  return {songs,drums};
}

export async function sonic3LockOn(knucklesFiles,sonic3Files) {
  const sk=await sonic3Folder(knucklesFiles),s3=await sonic3Folder(sonic3Files);
  const {songs,drums}=lockOnSources(sk,s3);
  const originals=new Map();
  for(const [prefix,folder] of [['SK/',sk],['S3/',s3]])
    for(const [name,data] of folder.originals) originals.set(prefix+name,data);
  return collection({...sk,songs,drums,originals,bankAt:bankReader(songs),lockOn:true});
}

function collection({knuckles,driver,shared,bank,drums,originals,songs,bankAt,lockOn=false}) {
  function clock(id,{ym,psg,request,onVoice}) {
    if(lockOn && id===0xae) id=0x98;
    if(!songs.has(id)) throw Error('Missing S3K music ID '+id);
    return sonic3Clock(songs.get(id),{musicId:id,driver,bank,shared,songs,bankAt,onVoice},
      {ym,psg,request:value=>{
        const drum=drums.get(value);
        if(!drum) throw Error('Missing DAC.ini entry for request '+value);
        request(value,drum);
      }});
  }
  return {lockOn,knuckles,sounds:soundBank({knuckles,driver,shared,bank,drums}),originals,driver,shared,bank,songs,drums,bankAt,clock};
}

export function sonic3Music(driver,entries,knuckles=false) {
  const songs=new Map();
  for(const [name,data] of entries) {
    if(!/\.s3k$/i.test(name)) continue;
    const id=parseInt(/^([\da-f]{2})[ ._-]/i.exec(name)?.[1],16);
    if(!(id>=1 && id<=(knuckles?0x33:0x32)) || songs.has(id+128)) throw Error('Invalid or duplicate S3K music ID in '+name);
    const song=parseSonic3(data,name);
    if(song.base<32768) throw Error('Invalid music bank address in '+name);
    song.knuckles=knuckles;
    song.bankId=knuckles?driver[0xb65+id-1]:driver[0xb48+id-1]&15;
    song.path=name;
    songs.set(id+128,song);
  }
  if(!songs.size) throw Error('No retail .s3k files');
  return {songs,bankAt:bankReader(songs)};
}

function bankReader(songs) {
  return function bankAt(owner,address,len) {
    const sources=[...songs.values()].filter(s=>s.bankId===owner.bankId &&
      s.base<=address && address+len<=s.base+s.bytes.length);
    if(sources.length!==1) throw Error('Missing or ambiguous S3K bank span');
    const source=sources[0],start=address-source.base;
    return source.bytes.subarray(start,start+len);
  };
}
