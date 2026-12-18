// SPDX-License-Identifier: BSD-3-Clause
// Original test tracks for MAME's private in-memory CPS1 image.
import {Cps1Score} from '../docs/synth-cps1/sequencer/score.js';
import {assembleSong} from '../docs/synth-cps1/sequencer/assembler.js';
import {demoFm200, fm200Levels, demoFm425, fm425VolumeWrites} from '../docs/synth-cps1/sequencer/fm-audition.js';

import {PlaybackClock} from '../docs/synth-cps1/sequencer/audition-clock.js';
import {eventsForTick} from '../docs/synth-cps1/sequencer/dispatch.js';

function master425(writer,group,mode='mixed'){
  const held=mode==='held', tie=mode==='tie';
  const base=0x23b6, version='4.25', patch={}, expected=[], tracks=[];
  const fmInstrumentTable=new Uint8Array(8*40);
  for(let ch=0;ch<8;ch++){
    const record=demoFm425.slice(0,40);
    record[5]=8|ch;
    for(let i=0;i<4;i++) record.set([2*i,0,((7-i)<<4)|i],8+3*i);
    fmInstrumentTable.set(record,40*ch);
    const slot='FM'+(ch+1);
    tracks.push('TRACK '+slot,'TEMPO 256','INSTR '+ch,'GATE 192','REST 1');
    if(held){
      tracks.push('NOTE 13, 3','NOTE 13, 1');
    }else for(let i=0;i<32;i++){
      if(slot===writer) tracks.push('MASTER_VOL '+(group*32+i));
      if(tie && (i===0 || i===31)) tracks.push('TOGGLE_TIE');
      if(mode==='mixed' || tie) tracks.push('VOL '+[127,96,64,0][i%4],'TL_BIAS '+[127,64,0,255][(i>>2)%4]);
      tracks.push(tie && i%4>=2?'NOTE 17, 1':'NOTE 13, 1');
    }
    tracks.push('REST 1','END');
  }
  if(writer.startsWith('OKI')){
    tracks.push('TRACK '+writer,'TEMPO 256','REST 1');
    if(held) tracks.push('REST 1','MASTER_VOL 64','REST 3');
    else for(let i=0;i<32;i++) tracks.push('MASTER_VOL '+(group*32+i),'REST 1');
    tracks.push('REST 1','END');
  }
  const bytes=assembleSong(tracks.join('\n'),{version,base});
  bytes.forEach((v,i)=>patch[base+i]=v);
  fmInstrumentTable.forEach((v,i)=>patch[0x1222+i]=v);
  const score=Cps1Score.fromBinary(bytes,{version,base,fmInstrumentTable});
  const clock=new PlaybackClock(false);
  let end;
  while(!score.ended){
    const frame=clock.advance(score,{live:true});
    if(frame.fault) throw Error(frame.fault.message);
    const update=frame.timeMs/16;
    if(frame.tick===(held?18:99)) end=update;
    for(const event of eventsForTick(frame))
      for(const {register,value} of event.fmPreview?.writes ?? []) expected.push([update,register,value]);
  }
  if(!end) throw Error('Missing end update');
  return {name:'bus-master-'+writer+'-'+mode+'-'+group,early:false,patch,end,expected};
}

const batches=[];
if(process.argv[2]==='--tie425'){
  for(const writer of ['OKI1','FM4','OKI2']) batches.push(master425(writer,3,'tie'));
}else if(process.argv[2]==='--master425'){
  for(const mode of ['default','mixed'])
    for(let group=0;group<8;group++) batches.push(master425('OKI1',group,mode));
  for(const writer of ['FM4','OKI2']) batches.push(master425(writer,3));
  batches.push(master425('OKI1',0,'held'));
}else if(process.argv[2]==='--levels200'){
  for(const baseLevels of [[11,22,33,44],[128,240,0,127]]){
    const patch={}, expected=[], tracks=[];
    const fmInstrumentTable=new Uint8Array(256);
    for(let ch=0;ch<8;ch++){
      const record=demoFm200.slice(0,32);
      record.set([120, ch%2 ? 1 : 0, 2, 30, 17, 35, 65, 56+ch]);
      record.set(baseLevels,12);
      fmInstrumentTable.set(record,ch*32);
      record.forEach((value,i)=>patch[0x10db+32*ch+i]=value);
      tracks.push('TRACK FM'+(ch+1),'TEMPO 256','PAN '+[0,1,16,32,64,128,192,255][ch],'INSTR '+ch,'PAN '+(baseLevels[0]===128?1:0),'PAN 64','OCTAVE 3','NOTE 1, 1');
      const levels=fm200Levels(ch,record).map(w=>w.value);
      for(const vol of [100,0,1,126,127,128,255]){
        tracks.push('VOL '+vol,'REST 1');
        levels.push(...fm200Levels(ch,record,vol,baseLevels[0]===128?ch|1:ch).map(w=>w.value));
      }
      tracks.push('END');
      expected.push(levels);
    }
    const song=assembleSong(tracks.join('\n'),{version:'2.00',base:0x1f16});
    song.forEach((value,i)=>patch[0x1f16+i]=value);
    const score=Cps1Score.fromBinary(song,{version:'2.00',base:0x1f16,fmInstrumentTable});
    const windows={};
    for(const row of score.stepTick().instructions){
      if(['INSTR','PAN'].includes(row.mnemonic))
        windows[row.pc+1]=(row.fmPatch??row.fmPreview).writes.map(w=>[w.register,w.value]);
    }
    if(Object.keys(windows).length!==32)throw Error('Missing PAN or INSTR window');
    batches.push({patch,expected,windows,start:'2.00 '+baseLevels.join(','),endSilence:true});
  }
}else if(process.argv[2]==='--bias425'){
  for(let group=0;group<8;group++){
    const patch={}, expected=[], tracks=[];
    for(let ch=0;ch<8;ch++){
      const record=demoFm425.slice(0,40);
      record[5]=ch;
      for(let slot=0;slot<4;slot++)
        record.set([slot*2,0,(((ch+slot+group)&7)<<4)|slot],8+3*slot);
      record.forEach((v,i)=>patch[0x1222+ch*40+i]=v);
      tracks.push('TRACK FM'+(ch+1),'TEMPO 512','INSTR '+ch,'VOL 96');
      const levels=[];
      for(let i=0;i<32;i++){
        const bias=group*32+i;
        tracks.push('TL_BIAS '+bias,'NOTE 1, 1');
        levels.push(...fm425VolumeWrites(ch,record,96,0,bias).map(w=>w.value));
      }
      tracks.push('END');
      expected.push(levels);
    }
    assembleSong(tracks.join('\n'),{version:'4.25',base:0x23b6}).forEach((v,i)=>patch[0x23b6+i]=v);
    batches.push({patch,expected,start:'bias '+group});
  }
}else for(const start of [0,4,8,12,'volume']){
  const scaling=start!=='volume';
  const patch={}, expected=[], tracks=[];
  function place(address,bytes){
    for(const value of bytes)patch[address++]=value;
  }
  for(let ch=0;ch<8;ch++){
    const record=demoFm425.slice(0,40);
    record[5]=scaling?7:ch;
    for(let slot=0;slot<4;slot++){
      record.set(scaling?[0,start+slot,0]:[slot*3,0,(ch<<4)|slot],8+3*slot);
    }
    place(0x1222+40*ch,record);
    const levels=[];
    tracks.push('TRACK FM'+(ch+1),'TEMPO 512','INSTR '+ch,'OCTAVE '+ch);
    const volumes=scaling?Array(12).fill(127):[127,126,119,111,96,80,64,32,0];
    for(const [i,vol] of volumes.entries()){
      tracks.push('VOL '+vol,'NOTE '+(i+1)+', 1');
      levels.push(...fm425VolumeWrites(ch,record,vol,ch*12+i).map(w=>w.value));
    }
    expected.push(levels);
  }
  const song=assembleSong(tracks.join('\n').replaceAll('\nTRACK','\nEND\nTRACK')+'\nEND',
    {version:'4.25',base:0x23b6});
  place(0x23b6,song);
  batches.push({patch,expected,start});
}
console.log(JSON.stringify(batches));
