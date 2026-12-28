// SPDX-License-Identifier: BSD-3-Clause
import {crc32} from '../vgm_analyzer/stored_zip.js';
import {readZipEntries} from '../vgm_analyzer/zip_reader.js';
import {prepareBank} from './sfx.js';

const size=512*1024;

// Only the Japanese retail layout verified in SOURCES.md. Copy each region
// so neither the project nor its ZIP retains the cartridge backing buffer.
export function sonic1Effects(rom) {
  if(rom.length!==size || crc32(rom)!==0xafe05eee)
    throw Error('Expected a Japanese Sonic 1 ROM (512 KiB, CRC32 AFE05EEE).');
  const view=new DataView(rom.buffer,rom.byteOffset,rom.byteLength);
  const pointer=i=>view.getUint32(0x78b44+4*i);
  const files=Array.from({length:49},(_,i)=>{
    const start=pointer(i);
    // D0 follows the 48 regular effects and ends with one FM voice.
    const end=i===48 ? start+view.getUint16(start)+25 : pointer(i+1);
    if(start<0x78c08 || end<=start || end>size) throw Error('Invalid Sonic 1 effect offsets.');
    const name=(0xa0+i).toString(16).toUpperCase()+'.sfx';
    return {name,bytes:new Uint8Array(rom.subarray(start,end))};
  });
  return prepareBank(files,'sonic1');
}

export async function readSonic1Effects(file) {
  if(file.size>1024*1024) throw Error('Select a Sonic 1 ROM or single-ROM ZIP up to 1 MiB.');
  let bytes=new Uint8Array(await file.arrayBuffer());
  if(/\.zip$/i.test(file.name)) {
    const entries=await readZipEntries(bytes,crc32);
    const images=entries.filter(e=>!e.path.endsWith('/') && !/(^|\/)(__MACOSX\/|\._)/.test(e.path));
    if(images.length!==1) throw Error('Choose a ZIP containing just one Sonic 1 ROM.');
    bytes=await images[0].read();
  }
  return sonic1Effects(bytes);
}
