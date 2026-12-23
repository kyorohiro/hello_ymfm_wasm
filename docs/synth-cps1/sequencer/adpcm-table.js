// SPDX-License-Identifier: BSD-3-Clause
import {inspectSample,drawWave} from '../sample-view.js';
import {readOkiInstrumentTable} from './oki-phrase.js';

// One spelling per sample, starting with the octave toggle cleared.
// NOTE accepts codes 1–31, so the final octave can reach ID 127.
export function sampleCommand(version,id) {
  if (!version.startsWith('5.')) return id ? 'INSTR '+id : 'Unavailable';
  const toggle=id>=96, pitch=toggle?id-24:id;
  const octave=Math.min(7,Math.floor(pitch/12));
  return (toggle?'TOGGLE_OCTAVE\n':'')+'OCTAVE '+octave+'\nNOTE '+(pitch-12*octave+1)+', 1';
}

export function assignSample(bytes,index,id) {
  const count=bytes ? readOkiInstrumentTable(bytes).length : 0;
  if(!Number.isInteger(index)||index<0||index>count||index>=128||
     !Number.isInteger(id)||id<1||id>127) throw RangeError('Invalid OKI assignment');
  const result=new Uint8Array(Math.max(bytes?.length??0,4*(index+1)));
  if(bytes) result.set(bytes);
  if(index===count) {
    result.set([128,id,0,0],4*index);
    // Keep padding after an imported terminator from becoming new entries.
    if(result.length>4*(index+1)) result[4*(index+1)]&=127;
  }
  else result[4*index+1]=id;
  return result;
}

export function renderAdpcm(root,{version,rom,names,ids,bytes,apply}) {
  const mapped=version==='4.25', late=version.startsWith('5.');
  const assignments=bytes?readOkiInstrumentTable(bytes):[];
  const used=new Set(assignments);
  const table=document.createElement('table');
  const head=table.createTHead().insertRow();
  for(const label of [mapped?'INSTR':'Command','Sample ID','Sample','Waveform']) {
    const th=document.createElement('th');
    th.textContent=label;
    head.append(th);
  }
  const body=table.createTBody();
  function row(id,index) {
    const tr=body.insertRow();
    const cmd=tr.insertCell(), number=tr.insertCell(), name=tr.insertCell(), wave=tr.insertCell();
    const valid=ids.includes(id);
    name.textContent=valid?(names[id]||'—'):'Empty';
    number.textContent=id;
    if(!mapped) cmd.textContent=sampleCommand(version,id);
    else if(index!==undefined) {
      cmd.textContent='INSTR '+index;
      const picker=document.createElement('select');
      picker.setAttribute('aria-label','INSTR '+index+' sample ID');
      for(const n of new Set([id,...ids.filter(n=>n>0)]))
        picker.add(new Option(String(n)+(n<1||n>127?' (invalid)':''),String(n)));
      picker.onchange=()=>apply(assignSample(bytes,index,Number(picker.value)));
      number.replaceChildren(picker);
    } else if(id && assignments.length<128) {
      const add=document.createElement('button');
      add.textContent='+ INSTR '+assignments.length;
      add.onclick=()=>apply(assignSample(bytes,assignments.length,id));
      cmd.append(add);
    } else cmd.textContent=id?'Unassigned':'Unavailable';
    if(valid) {
      const canvas=document.createElement('canvas');
      canvas.width=220; canvas.height=36;
      wave.append(canvas);
      return {canvas,id};
    }
  }
  const waves=assignments.map(row);
  for(const id of ids) if(!used.has(id)) waves.push(row(id));
  if(!body.rows.length) {
    const empty=body.insertRow().insertCell();
    empty.colSpan=4;
    empty.textContent='No samples in this ROM.';
  }
  const hint=document.createElement('small');
  hint.textContent=late?'Examples start with TOGGLE_OCTAVE off. A toggle stays active until toggled again.':
    mapped?'Choose a Sample ID for each INSTR. The mapping is saved in the cassette.':
    'INSTR selects the sample. NOTE triggers it.';
  root.replaceChildren(hint,table);
  // Decode only visible rows, sharing peaks for repeated sample IDs.
  const peaks=new Map();
  const observer=new IntersectionObserver(entries=>{
    for(const {target,isIntersecting} of entries) if(isIntersecting) {
      observer.unobserve(target);
      const id=Number(target.dataset.id);
      if(!peaks.has(id)) peaks.set(id,inspectSample(rom,id,target.width));
      const {min,max,message}=peaks.get(id);
      target.title=message;
      if(min) drawWave(target,min,max);
    }
  });
  for(const wave of waves) if(wave) {
    wave.canvas.dataset.id=wave.id;
    observer.observe(wave.canvas);
  }
  return ()=>observer.disconnect();
}

// Store assignments as ordinary numbers. Preserve unparsed bytes from binary
// imports separately so changing an ID cannot rewrite the rest of a record.
export function encodeAdpcmMap(bytes) {
  const ids=readOkiInstrumentTable(bytes);
  const data={driver:'4.25',instruments:{...ids}};
  if(bytes.length!==ids.length*4 || bytes.some((b,i)=>i%4!==1 && b!==(i%4===0?128:0)))
    data.template=Array.from(bytes,(b,i)=>i<ids.length*4 && i%4===1?0:b);
  return JSON.stringify(data,null,2);
}

export function decodeAdpcmMap(text) {
  const {driver,instruments,template}=JSON.parse(text);
  if(driver!=='4.25'||!instruments||typeof instruments!=='object')throw Error('Invalid ADPCM table.');
  const keys=Object.keys(instruments);
  if(!keys.length||keys.length>128||keys.some((key,i)=>key!==String(i)))
    throw Error('Expected 1–128 consecutive INSTR numbers starting at 0.');
  const byte=n=>Number.isInteger(n)&&n>=0&&n<=255;
  if(template!==undefined&&(!Array.isArray(template)||template.length>512||!template.every(byte)))
    throw Error('Invalid ADPCM template.');
  const bytes=template?Uint8Array.from(template):new Uint8Array(keys.length*4);
  if(template && readOkiInstrumentTable(bytes).length!==keys.length)throw Error('ADPCM table size mismatch.');
  for(const key of keys){
    const id=instruments[key];
    if(!byte(id))throw Error('Invalid ADPCM sample ID at INSTR '+key);
    if(!template)bytes[4*key]=128;
    bytes[4*key+1]=id;
  }
  return bytes;
}
