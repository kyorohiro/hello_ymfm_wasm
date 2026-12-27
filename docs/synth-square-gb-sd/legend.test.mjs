// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {readGbsHeader,createGbsDriver} from '../vgm_analyzer/gbs/driver.js';
import {observeSequence,describeInstruction,linkFetches} from './analyzer/gbs_sequence.js';
import {compareFetches} from './driver/sequence.js';
import {runLegendSequence} from './driver/legend_sequence.js';
import {legendInstruction} from './analyzer/legend.js';

test('I and III use the same note nibbles and different control ranges',()=>{
  const decode=(profile,ch,...values)=>legendInstruction(Uint8Array.from(values),profile,ch);
  assert.equal(decode('ffl1',1,0x23).name,'NOTE +2 · length code 3');
  assert.equal(decode('ffl3',1,0x23).name,'NOTE +2 · length code 3');
  assert.equal(decode('ffl3',4,0x23).name,'NOISE 2 · length code 3');
  assert.equal(decode('ffl1',3,0xf8,1).data.length,2);
  assert.equal(decode('ffl3',3,0xf8,1,2).data.length,3);
  assert.equal(decode('ffl3',4,0xe6,2).name,'STEREO');
  assert.equal(decode('ffl3',2,0xe6).name,'OCTAVE 6');
  assert.deepEqual(decode('ffl3',2,0xfb,2,0,0x50).args,[2,0x5000]);
  assert.equal(decode('ffl1',2,0xf6).name,'UNKNOWN');
  assert.throws(()=>decode('ffl3',2,0xfe,0,0),/Truncated/);
});

// Optional uncompressed user files. Never store the source or a trace.
for(const [profile,count,channels,total] of [['ffl1',17,3,31820],['ffl3',20,4,67467]]){
  const path=process.env[profile.toUpperCase()+'_RAW'];
  test(profile+' · all tracks, dispatch boundaries and unchanged APU output',{skip:!path},()=>{
    const bytes=new Uint8Array(readFileSync(path));
    const digest=createHash('sha256').update(bytes).digest('hex');
    const {load}=readGbsHeader(bytes);
    const slots=new Set();
    let observed=0;
    for(let t=1;t<=count;t++){
      const driver=observeSequence(bytes,t,digest),baseline=createGbsDriver(bytes,t);
      for(let i=0;i<7200;i++)assert.deepEqual(driver.next(),baseline());
      const sequence=driver.sequence();
      assert.equal(sequence?.profile,profile);
      assert.equal(sequence.listingOnly,true);
      assert.deepEqual(compareFetches(bytes,t,sequence,7199),{matched:sequence.events.length,error:null});
      slots.add(sequence.slot);
      assert.equal(new Set(sequence.events.map(e=>e.channel)).size,channels);
      observed+=sequence.events.length;
      for(const e of linkFetches(sequence.events,7200)){
        const row=describeInstruction(bytes,load,profile,e);
        assert.notEqual(row.name,'UNKNOWN');
        if(e.next!==undefined&&e.next!==e.address+row.data.length)
          assert(row.branch&&row.args.at(-1)===e.next);
      }
    }
    assert.equal(slots.size,count);
    assert.equal(observed,total);
  });
}

function commands(profile,values){
  const first=profile==='ffl1',bytes=new Uint8Array(112+0x1100);
  bytes[4]=1;bytes[7]=0x40;
  bytes[112+(first?12:9)]=1;
  const offset=112+(first?0x635:0x82f);
  bytes.set([0,80,0,79,0,79,0,79],offset);
  bytes[112+0xf00]=255;
  bytes.set(values,112+0x1000);
  return runLegendSequence(bytes,1,profile,50).events;
}

test('I drains four initial ticks, then counts additional loop passes',()=>{
  const events=commands('ffl1',[0xe0,60,0xf9,0xde,0xfc,3,80,0xff]);
  assert.deepEqual(events.filter(e=>e.channel===1).map(e=>[e.call,e.address-0x5000]),
    [[1,0],[1,2],[1,3],[1,4],[1,3],[2,4],[2,7]]);
  assert.throws(()=>commands('ffl1',[0xfe,0,80]),/Instruction limit/);
  assert.equal(commands('ffl1',[0x0f,255]).filter(e=>e.channel===1).length,1);
});

test('III advances twice on carry, including a tempo change and counted loop',()=>{
  const events=commands('ffl3',[0xf7,128,0xf3,2,0xdf,0xf2,4,80,0xff]);
  assert.deepEqual(events.filter(e=>e.channel===2).map(e=>[e.call,e.address-0x5000]),
    [[1,0],[1,2],[1,4],[3,5],[3,4],[5,5],[5,8]]);
  assert.throws(()=>commands('ffl3',[0xf1,0,80]),/Instruction limit/);
});

// Run synthetic rests through each original interpreter. Preserve the
// wrapper, but redirect every part to scratch space in this in-memory copy.
for(const profile of ['ffl1','ffl3']){
  const path=process.env[profile.toUpperCase()+'_RAW'];
  test(profile+' · duration index across all channels on the original CPU',{skip:!path},()=>{
    const original=new Uint8Array(readFileSync(path)),{load}=readGbsHeader(original);
    const digest=createHash('sha256').update(original).digest('hex');
    const first=profile==='ffl1',base=0x7000,at=a=>112+a-load;
    assert(original.length<at(base));
    const bytes=new Uint8Array(at(0x8000));
    bytes.set(original);
    const slot=bytes[112+(first?12:9)],n=first?3:4;
    const table=at(first?0x4635:0x482f)+(slot-1)*n*2;
    for(let j=0;j<n;j++)bytes.set([0,0x70+j],table+j*2);
    const rests=Array.from({length:16},(_,i)=>0xd0+i);
    for(let j=0;j<n;j++)bytes.set([...(j?[]:first?[0xe0,60]:[0xf7,128]),...rests,255],at(base+256*j));
    const driver=observeSequence(bytes,1,digest);
    for(let i=0;i<1500;i++)driver.next();
    const sequence=driver.sequence();
    assert.equal(sequence.profile,profile);
    assert.equal(sequence.events.length,n*(rests.length+1)+1);
    assert.deepEqual(compareFetches(bytes,1,sequence,1499),{matched:sequence.events.length,error:null});
  });
}


test('III · CH4 selects NR43 with the high nibble',{skip:!process.env.FFL3_RAW},()=>{
  const original=new Uint8Array(readFileSync(process.env.FFL3_RAW));
  const {load}=readGbsHeader(original),at=a=>112+a-load;
  const bytes=new Uint8Array(at(0x8000));
  bytes.set(original);
  const table=at(0x482f)+(bytes[112+9]-1)*8;
  for(let j=0;j<4;j++)bytes.set([0,0x70+j],table+j*2);
  bytes.set([0xf7,128,255],at(0x7000));
  bytes[at(0x7100)]=bytes[at(0x7200)]=255;
  bytes.set([0x2e,0x2f,0x3f,255],at(0x7300));
  const next=createGbsDriver(bytes,1),noise=[];
  for(let i=0;i<20;i++)for(const w of next())if(w.register===0x12)noise.push(w.value);
  assert.deepEqual(noise.slice(0,3),[2,2,3].map(id=>bytes[at(0x4619)+id]));
});

import {modelWindow,compareWrites} from './driver/apu.js';
import {captureWindow} from './analyzer/gbs_playback.js';
import {importTracks} from './project/import.js';
import {streamApu} from './driver/apu.js';
import {streamGbs} from './stream_player.js';
import {compileProject,runProject,sequencePath,readSequence,sequenceText} from './project/files.js';
import {projectZip,importProject} from './project/archive.js';
import {compileLegend} from './project/legend.js';

test('Legend dialects validate lengths, CH4, branch labels and source lines',()=>{
  const compile=(text,ch=1,profile='ffl1')=>compileLegend({base:0x5000,text},ch,profile);
  const p=compile('start:\nNOTE 2, 6\nREST 8\nHOLD 8\nJUMP start');
  assert.deepEqual([...p.rows.values()].map(r=>r.op),[0x26,0xc8,0xd8,0xfe]);
  assert.deepEqual(p.rows.get(0x5003).args,[0x5000]);
  assert.equal(p.lines.get(0x5000),2);
  assert.equal(compile('NOTE 2, 15').rows.get(0x5000).op,0x2f);
  assert.equal(compile('WAIT_0F').rows.get(0x5000).op,0x0f);
  assert.throws(()=>compile('NOTE 0, 15'),/Line 1/);
  assert.throws(()=>compile('NOISE 5, 3',1,'ffl3'),/Invalid/);
  assert.throws(()=>compile('JUMP missing'),/Missing target/);
  assert.throws(()=>compile('DUTY 256',2,'ffl3'),/byte/);
  assert.equal(compile('NOISE 5, 15',4,'ffl3').rows.get(0x5000).op,0x5f);
});

for(const [profile,count,total] of [['ffl1',17,250079],['ffl3',20,308236]]){
  const path=process.env[profile.toUpperCase()+'_RAW'];
  test(profile+' · unlimited Project follows long repeat exits against GBS',{skip:!path},async()=>{
    const bytes=new Uint8Array(readFileSync(path));
    const digest=createHash('sha256').update(bytes).digest('hex');
    const fs=await importProject(projectZip(importTracks(bytes,profile,digest)));
    for(let t=1;t<=count;t++){
      const ref=streamGbs(createGbsDriver(bytes,t));
      const {programs}=compileProject(fs,sequencePath(t));
      const next=streamApu(null,t,profile,programs);
      for(let i=0;i<36000;i++){
        const tick=next(),expected=ref();
        assert.equal(tick.sample,expected.sample);
        assert.deepEqual(tick.words,expected.words,'Track '+t+' · PLAY '+i);
        if(tick.done)break;
      }
    }
  });
  test(profile+' · original vs independent driver and standalone ZIP at 120 seconds',{skip:!path},async()=>{
    const bytes=new Uint8Array(readFileSync(path));
    const digest=createHash('sha256').update(bytes).digest('hex');
    const fs=await importProject(projectZip(importTracks(bytes,profile,digest)));
    let writes=0,edited=false,previews=0,limited=0;
    const cursorLimits=[];
    const tables=linkTables(fs);
    for(const {path,data} of fs.list()){
      if(!/\/(volume|vibrato)_/.test(path))continue;
      const {bytes,base}=readTable(data,path);
      assert(sections(bytes,base,profile).length);
    }
    for(let t=1;t<=count;t++){
      const ref=captureWindow(createGbsDriver(bytes,t),120).trace;
      const file=sequencePath(t);
      const standalone=runProject(fs,file,120);
      const seen=new Set();
      for(const n of standalone.notes){
        const id=[n.ch,n.env,n.mod,n.macros,n.wave,n.duty,n.pan,n.level,n.tempo,n.ch===4?n.key:0,n.call%3].join(',');
        if(seen.has(id))continue;
        seen.add(id);
        const {ticks,limit}=auditionProjectNote(tables,profile,n,60);
        assert(ticks.length>0);
        assert.equal(ticks.length<180,!!limit);
        previews++;
        if(limit){
          limited++;
          // Compare to the pre-M6.3 restart to explain every new cutoff.
          if(profile==='ffl1'&&!auditionProjectNote(tables,profile,
            {...n,panCursor:undefined,attackTempo:undefined},60).limit){
            assert.match(limit,/Missing driver byte at \$69AC/);
            cursorLimits.push([t,n.ch,n.call,ticks.length]);
          }
        }
      }
      for(const model of [modelWindow(bytes,t,profile,120),standalone])
        assert.equal(compareWrites(ref,model.trace,model),null);
      writes+=ref.words.length;
      if(edited)continue;
      const parts=readSequence(fs.get(file).data,profile);
      const part=parts[profile==='ffl1'?1:4];
      const match=/^(NOTE|NOISE) (\d+),/m.exec(part.text);
      if(!match)continue;
      part.text=part.text.replace(match[0],match[1]+' '+((Number(match[2])+1)%12)+',');
      fs.writeText(file,sequenceText(parts));
      const changed=runProject(fs,file,120).trace;
      edited=!!compareWrites(ref,changed);
    }
    assert.equal(writes,total);
    assert.deepEqual(cursorLimits,profile==='ffl1'?[
      [7,2,1182,93],[7,2,1212,62],[7,2,1243,31],[7,2,1799,92],[7,2,1860,31]
    ]:[]);
    assert.deepEqual([previews,limited-cursorLimits.length],profile==='ffl1'?[789,92]:[603,0]);
    assert(edited);
  });
}

// Inject short, synthetic control probes into RAM copies only. Exercise
// a held note, a rest and a restart independently of the original score.
for(const profile of ['ffl1','ffl3']){
  const path=process.env[profile.toUpperCase()+'_RAW'];
  test(profile+' · timed pitch, level, hold and rest on the reference CPU',{skip:!path},()=>{
    const original=new Uint8Array(readFileSync(path)),{load}=readGbsHeader(original);
    const first=profile==='ffl1',at=a=>112+a-load,bytes=new Uint8Array(at(0x8000));
    assert(original.length<at(0x7000));
    bytes.set(original);
    const slot=bytes[112+(first?12:9)];
    const table=at(first?0x4635:0x482f)+(slot-1)*(first?6:8);
    for(let i=0;i<(first?3:4);i++){
      bytes.set([0,112+i],table+2*i);
      const controls=[];
      if(first){
        if(!i)controls.push(0xe0,60);
        controls.push(0xef,0xf1);
      }else{
        if(!i)controls.push(0xf7,128);
        if(i!==3)controls.push(0xe2,0xf4,0,0x76);
        if(i===2)controls.push(0xf0,32,0xf8,0,0x77);
        else controls.push(0xf0,0,0x75);
      }
      bytes.set([...controls,0x09,0xc9,0xd9,0x1a,255],at(0x7000+i*256));
    }
    bytes.set([2,0xa1,255,0x82],at(0x7500));
    bytes.set([1,0,1,2,1,255,0,0,0x76],at(0x7600));
    const ref=captureWindow(createGbsDriver(bytes,1),5).trace;
    const model=modelWindow(bytes,1,profile,5);
    assert.equal(compareWrites(ref,model.trace,model),null);
  });
}

import {newProject,linkTables,auditionProjectNote,readTable} from './project/files.js';
import {legendInstructions} from './project/legend.js';
import {legendTableAt} from './project/legend_tables.js';
import {hover,suggestions,signature} from './sequencer/language.js';
import {sections} from './table_editor.js';

for(const profile of ['ffl1','ffl3']){
  const first=profile==='ffl1';
  test(profile+' · driver-specific completions, hover and pointer navigation',()=>{
    const entries=legendInstructions(profile,1);
    assert.equal(suggestions('NOTE 0, ',8,entries).length,first?15:16);
    assert.equal(suggestions('NOTE 1, ',8,entries).length,16);
    assert.equal(suggestions('OCTAVE ',7,entries).length,first?5:8);
    assert.match(hover('NOTE 0, 2',2,entries).entry.description,/Length code/);
    assert.equal(entries.has('MACRO'),first);
    assert(!entries.has('NOISE'));
    if(!first)assert(legendInstructions(profile,4).has('NOISE'));
    const tables=linkTables(newProject(profile));
    const hit=legendTableAt(tables,profile,1,first?'MACRO $00':'ENVELOPE $00, $50',first?7:15);
    assert.equal(hit.path,'/tables/volume/volume_lead.dat');
    const data=newProject(profile).get(hit.path);
    const {base,bytes}=readTable(data.data,data.path);
    assert.equal(sections(bytes,base,profile)[0].jump,base);
  });
  test(profile+' · original template, isolated attacks and table edits',async()=>{
    const fs=await importProject(projectZip(newProject(profile)));
    const render=()=>runProject(fs,'/sequences/main.seq',5);
    const {notes,trace}=render();
    assert.deepEqual(notes.map(n=>n.ch),first?[1,3]:[1,3,4]);
    const play=(n,midi=60)=>auditionProjectNote(linkTables(fs),profile,n,midi).ticks.flat();
    const pulse=play(notes[0]);
    assert.notDeepEqual(pulse,play(notes[0],61));
    assert(play(notes[1]).some(w=>w>>8===32));
    if(!first)assert.deepEqual(play(notes[2]),play(notes[2],72));
    for(const [name,from,to,n] of [['volume_lead','B2','82',0],['vibrato_lead','03 FD','03 FB',0],['wave_triangle','01','AB',1]]){
      const path='/tables/'+name.split('_')[0]+'/'+name+'.dat',before=play(notes[n]);
      const old=fs.get(path).data;
      fs.writeText(path,old.replace(from,to));
      assert.notDeepEqual(play(notes[n]),before);
      assert.notDeepEqual(render().trace,trace);
      fs.writeText(path,old);
    }
  });
}

test('I · F5 saves an independent byte without changing the test attack',{skip:!process.env.FFL1_RAW},()=>{
  const original=new Uint8Array(readFileSync(process.env.FFL1_RAW));
  const {load}=readGbsHeader(original),at=a=>112+a-load;
  assert(original.length<at(0x7000));
  const bytes=new Uint8Array(at(0x8000));
  bytes.set(original);
  const table=at(0x4635)+(bytes[124]-1)*6;
  for(let i=0;i<3;i++)bytes.set([0,0x70+i],table+2*i);
  for(let i=0;i<3;i++){
    const base=0x7000+256*i,field=0xce18+32*i;
    for(let j=0;j<3;j++)bytes[at(0x7000+256*j)]=255;
    let reference;
    for(let value=0;value<256;value++){
      bytes.set([0xe0,60,0xef,0xf2,0xf5,value,0x04,0xce,255],at(base));
      const driver=createGbsDriver(bytes,1);
      const writes=Array.from({length:24},()=>driver());
      const {ram}=driver.save();
      assert.equal(ram[field],value);
      ram[field]=0;
      if(!value)reference={ram,writes};
      else{
        assert(Buffer.from(ram.buffer).equals(reference.ram),'unexpected RAM change');
        assert.deepEqual(writes,reference.writes);
      }
    }
    for(const next of [0,1,255]){
      bytes.set([0xe0,60,0xef,0xf2,0xf6,next,0x70,0x04,0xce,255],at(base));
      const reads=[];
      const driver=createGbsDriver(bytes,1,{onRomRead(a){if(a>=base&&a<base+10)reads.push(a-base);}});
      driver();
      assert.throws(()=>driver(),/instruction budget/);
      assert.deepEqual(reads,[0,1,2,3,4]);
    }
  }
});

import {legendSymbols,legendSuggestions} from './project/legend_tables.js';
import {fileChange} from './project/file_actions.js';
import {instrumentFields} from './project/instrument_editor.js';

for(const profile of ['ffl1','ffl3']){
  const first=profile==='ffl1',song='/sequences/main.seq';
  test(profile+' · symbolic and legacy table operands give identical writes',()=>{
    const fs=newProject(profile),named=runProject(fs,song,4);
    const source=fs.get(song).data;
    assert.match(source,/volume_lead/);
    fs.writeText(song,source.replaceAll('volume_lead',first?'$00':'$00, $50')
      .replaceAll('vibrato_lead',first?'$40':'$00, $51').replace('duty_square','$80')
      .replace('wave_triangle',first?'0':'$00, $52'));
    assert.deepEqual(runProject(fs,song,4).trace,named.trace);
    const op=first?'MACRO':'ENVELOPE',line=op+' volume_lead';
    const tables=linkTables(fs),symbols=()=>legendSymbols(tables,profile);
    assert.equal(legendTableAt(tables,profile,1,line,line.length).path,'/tables/volume/volume_lead.dat');
    const items=legendSuggestions(symbols,legendInstructions(profile,1).get(op),line,line.length);
    assert(items.some(s=>s.label==='volume_lead'));
    assert.equal(items.some(s=>s.label==='vibrato_lead'),first);
    fs.writeText(song,source.replace('volume_lead','wave_triangle'));
    assert.throws(()=>compileProject(fs,song),/Unknown .* table/);
  });
  test(profile+' · allocate, undo, duplicate and play new tables after ZIP round trip',async()=>{
    let fs=newProject(profile);
    for(const role of ['volume','vibrato','wave']){
      const to='/tables/'+role+'/'+role+'_test.dat';
      const result=fileChange(fs,{action:'newTable',to});
      assert.deepEqual(result.undo(result.fs).list(),fs.list());
      fs=fileChange(result.fs,{action:'duplicate',from:to,to:to.replace('_test','_copy')}).fs;
      const tables=linkTables(fs),entry=legendSymbols(tables,profile).get(role.toUpperCase()+'_COPY');
      assert(Number.isInteger(entry.value));
      if(!first&&role!=='wave')assert.equal(tables.bank[entry.base+3]+256*tables.bank[entry.base+4],entry.base);
      const notes=runProject(fs,song,4).notes;
      const fields=instrumentFields(notes[role==='wave'?1:0],{profile,notes,tables});
      assert(fields.some(f=>f.choices.some(([,label])=>label.includes(role+'_copy.dat'))));
    }
    fs.writeText(song,fs.get(song).data.replaceAll('_lead','_copy').replace('_triangle','_copy'));
    assert(runProject(await importProject(projectZip(fs)),song,4).notes.length);
  });
}
test('III · SETUP accepts mixed references and resolves both spans',()=>{
  const tables=linkTables(newProject('ffl3')),symbols=()=>legendSymbols(tables,'ffl3');
  for(const [ch,line,bytes] of [[1,'SETUP vibrato_lead, volume_lead, $80, 3',[0,81,0,80,128,3]],
    [2,'SETUP 128, $00, $51, volume_lead, 0, 3',[128,0,81,0,80,0,3]],
    [3,'SETUP vibrato_lead, $40, wave_triangle, 3',[0,81,64,0,82,3]]]){
    const result=compileLegend({base:0x5000,text:line,legendSymbols:symbols},ch,'ffl3');
    assert.deepEqual(result.rows.get(0x5000).args,bytes);
    for(const m of line.matchAll(/\w+_\w+/g))
      assert(legendTableAt(tables,'ffl3',ch,line,m.index).path.endsWith(m[0]+'.dat'));
  }
});
test('III · completion and signature after two named SETUP arguments',()=>{
  const entries=legendInstructions('ffl3',1);
  const line='SETUP vibrato_lead, volume_lead, ';
  assert.equal(signature(line,line.length,entries).signatures[0].parameters[2].label,'duty');
  assert.equal(suggestions(line,line.length,entries).length,4);
});
test('I · legacy driver paths stay usable and ambiguous names fail with the line number',()=>{
  let fs=newProject('ffl1');
  const from='/tables/volume/volume_lead.dat',to='/tables/driver/volume_lead.dat';
  fs=fileChange(fs,{action:'rename',from,to}).fs;
  assert(runProject(fs,'/sequences/main.seq',4).notes.length);
  fs=fileChange(fs,{action:'duplicate',from:to,to:from}).fs;
  assert.throws(()=>compileProject(fs,'/sequences/main.seq'),/Line 3 .*Ambiguous table/);
});
