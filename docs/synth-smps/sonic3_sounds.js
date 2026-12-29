// SPDX-License-Identifier: BSD-3-Clause
import {addDrumEdits} from './sonic3_drum_edit.js';
import {reachable} from './instructions.js';
import {sonic3FM,sonic3PSG} from './sonic3_fm.js';

// Never expose sequence bytes as instruments when the FM pointer lies inside
// an overlapping extraction. Only complete, local 25-byte records are editable.
export function localVoiceCount(song,folder) {
  if(song.global) return 0;
  try {
    const end=song.base+song.bytes.length;
    let limit=end;
    for(const t of song.tracks) for(const row of reachable(song,t,end).values()) {
      if(row.next>song.voice) limit=Math.min(limit,row.pc);
    }
    // Some rips contain another song's full span before their own tracks.
    for(const other of folder?.songs.values()??[]) {
      if(other.bankId===song.bankId && other.voice===song.voice)
        limit=Math.min(limit,other.base+other.bytes.length);
    }
    return Math.max(0,Math.min(128,Math.floor((limit-song.voice)/25)));
  } catch { return 0; }
}

const isControl=v=>v>=0x80 && v<=0x84;

export function soundBank(folder) {
  const banks=new Map();
  function add(key,bytes) {
    const original=bytes.slice();
    const sound={original,bytes,draft:bytes.slice(),
      get dirty(){return this.draft.some((v,i)=>v!==bytes[i]);},
      get changed(){return bytes.some((v,i)=>v!==original[i]);},
      apply(){bytes.set(this.draft);},
      discard(){this.draft.set(bytes);},
      restore(){this.draft.set(original);}};
    banks.set(key,sound);
  }
  for(let i=0;i<35;i++) add('fm:'+i,folder.shared.subarray(i*25,i*25+25));
  for(let i=1;i<=39;i++) {
    const p=0x1387+2*(i-1);
    const start=folder.driver[p]+256*folder.driver[p+1];
    let end=start;
    while(folder.driver[end]<128 && end-start<256) end++;
    if(start<0x13d5 || end>=(folder.knuckles?0x1618:0x161a) || start===end) continue;
    const key='psg:'+i;
    add(key,folder.driver.subarray(start,end));
    Object.assign(banks.get(key),{start,control:folder.driver[end]});
  }
  // The first two modulation IDs share a suffix. Keep a single draft for
  // the entire table, and bind playback reads to the same driver image.
  if(folder.bank) {
    const runs=[];
    for(const [id,data] of folder.bank) {
      const p=0x130e+2*(id-1),start=folder.driver[p]+256*folder.driver[p+1];
      const bytes=folder.driver.subarray(start,start+data.length);
      if(start<0x131e || start+data.length>0x1387 || !data.every((v,i)=>bytes[i]===v))
        throw Error('Modulation table does not match driver');
      folder.bank.set(id,bytes);
      const stop=data.findIndex(isControl);
      if(stop<0) throw Error('Missing modulation control');
      runs.push({id,start:start-0x131e,length:stop,control:data[stop]});
    }
    add('mod',folder.driver.subarray(0x131e,0x1387));
    banks.get('mod').runs=runs;
  }
  if(folder.drums) addDrumEdits(banks,folder.drums);
  return banks;
}

export function restoreSounds(folder,records=[]) {
  if(!Array.isArray(records)) throw Error('Invalid sound bank');
  const used=new Set();
  for(const {key,applied,draft} of records) {
    const sound=folder.sounds.get(key);
    if(!sound || used.has(key)) throw Error('Unknown or duplicate sound '+key);
    used.add(key);
    for(const values of [applied,draft??applied]) {
      if(!Array.isArray(values) || (sound.valid?!sound.valid(values):values.length!==sound.bytes.length) ||
        values.some(v=>!Number.isInteger(v)||v<0||v>(key.startsWith('psg:')?127:255)))
        throw Error('Invalid sound data for '+key);
    }
    if(key==='mod') {
      const allowed=new Set(sound.runs.flatMap(r=>Array.from({length:r.length},(_,i)=>r.start+i)));
      for(const values of [applied,draft??applied]) {
        if(values.some((v,i)=>allowed.has(i)?isControl(v):v!==sound.original[i]))
          throw Error('Cannot edit modulation controls');
      }
    }
    if(sound.files) {
      sound.draft=Uint8Array.from(applied);
      sound.apply();
      sound.draft=Uint8Array.from(draft??applied);
      continue;
    }
    sound.bytes.set(applied);
    sound.draft.set(draft??applied);
  }
}

export function saveSounds(folder) {
  return [...folder.sounds].filter(([,s])=>s.changed||s.dirty).map(([key,s])=>
    ({key,applied:[...s.bytes],draft:s.dirty?[...s.draft]:undefined}));
}

// Exercise the Sonic 3 pitch table and native slot order on an isolated
// channel. A private copy keeps PSG preview edits out of sequence playback.
export function soundPreview(folder,bytes,write,envelope=0) {
  const driver=folder.driver.slice();
  const psg=!!envelope;
  const song={profile:'sonic3',knuckles:folder.knuckles,global:true,divider:1,offset:p=>p,
    bytes:null};
  const track={label:psg?'PSG1':'FM1',pc:psg?2:0,transpose:0,volume:0,envelope};
  const update=()=>{if(psg) driver.set(bytes,folder.sounds.get('psg:'+envelope).start);};
  let channel,held;
  function play(note) {
    if(!note) {
      channel=null;
      return psg?write(0x9f):write(0x28,0,0);
    }
    update();
    held=note;
    song.bytes=Uint8Array.of(0xef,0,note,0,0xf2);
    channel=(psg?sonic3PSG:sonic3FM)(song,track,{driver,shared:bytes},write);
    channel.tick();
  }
  return {play,refresh(){
    update();
    if(channel && !psg) {
      channel.state.pc=0;
      // HOLD updates registers without another key-off / key-on pair.
      song.bytes=Uint8Array.of(0xef,0,0xe7,held,0,0xf2);
      channel.state.wait=1;
      channel.tick();
    }
  },tick(){
    if(!channel || !psg) return;
    channel.state.wait=2;
    channel.tick();
  }};
}

export function soundTarget(song,row,label) {
  if(row.modulation>=1 && row.modulation<=8) return 'mod:'+row.modulation;
  if(label==='DAC' && row.op>128 && row.op<224) return 'dac:'+row.op;
  if(label.startsWith('PSG')) {
    const id=row.op===0xef || row.op===0xf5?row.raw.at(-1):null;
    return id?'psg:'+id:null;
  }
  if(row.op!==0xef || !label.startsWith('FM')) return null;
  const owner=row.musicId===undefined?song:song.folder.songs.get(row.musicId);
  if(!owner || owner.bankId!==song.bankId) throw Error('Cannot resolve external FM bank');
  if(!owner.global && owner!==song && row.musicId!==song.musicId)
    return {musicId:row.musicId,key:'local:'+row.instrument};
  return (owner.global?'fm:':'local:')+row.instrument;
}
