// SPDX-License-Identifier: BSD-3-Clause
import {isStaffRollRequest} from './sonic3_clock.js';
import {sonic3Effect} from './sonic3_effect.js';
import {crc32} from '../vgm_analyzer/stored_zip.js';
import {readZipEntries} from '../vgm_analyzer/zip_reader.js';
import {decodeSonic3} from './sonic3.js';
import {hex} from './driver.js';

const channels=new Map([[2,'FM3'],[4,'FM4'],[5,'FM5'],[128,'PSG1'],[160,'PSG2'],[192,'PSG3']]);

// Only retain decoded metadata, never a view into the user's image.
export function sfxHeaders(pointers,bytes) {
  if(pointers.length!==346 || bytes.length!==32768) throw Error('Invalid SFX bank size');
  const word=(data,i)=>data[i]+256*data[i+1];
  function offset(address) {
    if(!(address>=0x8000 && address<=0xffff)) throw Error('Invalid SFX pointer');
    return address-0x8000;
  }
  return Array.from({length:173},(_,index)=>{
    const address=word(pointers,index*2),h=offset(address);
    const count=bytes[h+3];
    if(!count || count>4 || h+4+6*count>bytes.length) throw Error('Invalid SFX header');
    const tracks=Array.from({length:count},(_,i)=>{
      const t=h+4+i*6,label=channels.get(bytes[t+1]),pc=word(bytes,t+2);
      if(!label || bytes[t]!==128) throw Error('Invalid SFX channel');
      const first=decodeSonic3({offset,bytes},pc,label);
      return {label,pc,transpose:(bytes[t+4]<<24)>>24,attenuation:bytes[t+5],first:first.name};
    });
    return {id:index+0x33,address,voice:word(bytes,h),divider:bytes[h+2],tracks};
  });
}

export function sfxRequests(rows,knuckles) {
  return rows.filter(r=>!isStaffRollRequest(r.id,knuckles));
}

export async function inspectSfx(file,folder) {
  if(file.size>16*1024*1024) throw Error('Select a ROM or ZIP up to 16 MiB.');
  let rom=new Uint8Array(await file.arrayBuffer());
  if(/\.zip$/i.test(file.name)) {
    const entries=await readZipEntries(rom,crc32);
    if(entries.length!==1) throw Error('Select a ZIP containing one ROM.');
    rom=await entries[0].read();
  }
  const driver=rom.subarray(0xe6000,0xe7c00),bank=rom.subarray(0xf8000,0x100000);
  if(rom.length!==0x200000 || crc32(driver)!==0x60294dc3 || crc32(bank)!==0x9afbfd54)
    throw Error('Expected the Sonic 3 retail driver and SFX bank in a 2 MiB unheadered image.');
  const pointers=driver.subarray(0x167e,0x17d8);
  if(folder?.knuckles && !pointers.every((v,i)=>v===folder.driver[0x167e+i]))
    throw Error('The loaded driver uses a different SFX pointer table.');
  return {rows:sfxRequests(sfxHeaders(pointers,bank),folder?.knuckles),bank:bank.slice()};
}

const lists=new WeakMap();
export function showSfx(folder,play) {
  const input=document.getElementById('s3Rom'),body=document.getElementById('s3Requests');
  const status=document.getElementById('s3RomStatus');
  function draw({rows,bank}={}) {
    body.replaceChildren();
    status.textContent=rows?rows.length+' requests · '+new Set(rows.map(r=>r.address)).size+' distinct headers':'No ROM loaded';
    for(const r of rows??[]) {
      const tr=body.insertRow();
      const button=document.createElement('button');
      button.textContent='Play $'+hex(r.id);
      button.onclick=()=>{
        try {
          const make=row=>({...sonic3Effect(row,bank,folder),effectName:'$'+hex(row.id)});
          const effect=make(r);
          if(r.id===0x33) effect.alternate=make(rows[1]);
          play(effect);
        } catch(error) { document.getElementById('s3Playing').textContent=error.message; }
      };
      tr.insertCell().append(button);
      const lines=fn=>r.tracks.map(fn).join('\n');
      for(const value of ['$'+hex(r.address,4),'$'+hex(r.voice,4),r.divider,
        lines(t=>t.label),lines(t=>'$'+hex(t.pc,4)),lines(t=>t.transpose),lines(t=>t.attenuation),lines(t=>t.first)]) {
        const cell=tr.insertCell();
        cell.style.whiteSpace='pre';
        cell.textContent=value;
      }
    }
  }
  draw(lists.get(folder));
  input.disabled=false;
  input.onchange=async function load() {
    const file=input.files[0];
    if(!file) return;
    input.value='';
    input.disabled=true;
    status.textContent='Reading SFX headers…';
    try {
      const data=await inspectSfx(file,folder);
      if(input.onchange!==load) return;
      lists.set(folder,data);
      draw(data);
    } catch(error) {
      if(input.onchange===load) status.textContent=error.message;
    } finally {
      if(input.onchange===load) input.disabled=false;
    }
  };
}
