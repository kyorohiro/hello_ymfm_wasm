// SPDX-License-Identifier: BSD-3-Clause
import {legendPath,legendSymbols} from './legend_tables.js';
import {createVirtualFileSystem} from '../../js/tetorica_virtual_files/filesystem.js';
import {defaultScripts} from './code_examples.js';
import {journeySongs} from './journey.js';
import {legendTemplate} from './legend_template.js';
import {compileLegend} from './legend.js';
import {compileSong} from '../sequencer/file.js';
import {instrumentPath,instrumentFile,readInstrument} from './instruments.js';
import {createDriverInstrument,modelWindow,auditionDriverNote} from '../driver/apu.js';
import {hex,reference} from '../sequencer/tables.js';

import {extensions,tableKind,checkPath} from './paths.js';

const format='tetorica-square-gb-project-1';
export {extensions};
export const sequencePath=n=>'/sequences/track-'+String(n).padStart(2,'0')+'.seq';
export const tablePath=(kind,name)=>'/tables/'+kind+'/'+name+'.'+extensions[kind];
const channels=[1,2,3];

export function projectFiles(profile,entries,source){
  if(!['ffa','ffl2','ffl1','ffl3'].includes(profile))throw Error('Unsupported profile');
  return createVirtualFileSystem([{path:'/project.json',data:JSON.stringify({format,profile,source},null,2)},...entries,...defaultScripts().filter(s=>!entries.some(e=>e.path===s.path))]);
}
export function sequenceText(parts){
  return (parts[4]?[1,2,3,4]:channels).map(ch=>{
    const {base,bounded,text}=parts[ch];
    return '[CH'+ch+' '+hex(base)+(bounded?' bounded':'')+']\n'+text+'\n';
  }).join('');
}
export function readSequence(text,profile){
  const parts={};
  let ch=0;
  for(const line of text.replace(/\r\n?/g,'\n').replace(/\n$/,'').split('\n')){
    const match=/^\[CH([1234]) \$([0-7][\da-f]{3})( bounded)?\]$/i.exec(line);
    if(match){
      if(Number(match[1])!==++ch)throw Error('Expected channels in order');
      parts[ch]={driverProfile:profile,base:parseInt(match[2],16),bounded:!!match[3],lines:[]};
    }else if(!ch)throw Error('Expected a project sequence header');
    else parts[ch].lines.push(line);
  }
  if(ch!==(profile==='ffl3'?4:3))throw Error('Wrong channel count');
  for(const part of Object.values(parts)){
    part.text=part.lines.join('\n');
    delete part.lines;
  }
  return parts;
}
export function tableText(base,bytes){
  return '@'+hex(base)+'\n'+Array.from(bytes,b=>hex(b,2).slice(1)).join(' ')+'\n';
}
export function readTable(data,path){
  const [head,...tokens]=data.trim().split(/\s+/);
  if(!/^@\$[0-7][\da-f]{3}$/i.test(head)||!tokens.length||tokens.some(t=>!/^[0-9a-f]{2}$/i.test(t)))throw Error('Expected @$address and hex bytes in '+path);
  const base=parseInt(head.slice(2),16);
  if(base+tokens.length>32768)throw Error('Table outside bank at '+path);
  return {base,bytes:Uint8Array.from(tokens,t=>parseInt(t,16))};
}
class MissingTableByte extends Error {}
export function linkTables(fs){
  const bank=new Uint8Array(32768),owners=[],names=new Map(),files=[];
  for(const {path,data} of fs.list()){
    const kind=tableKind(path);
    if(!kind)continue;
    const name=path.split('/').at(-1).split('.').slice(0,-1).join('.');
    const {base,bytes}=readTable(data,path);
    const key=kind+'/'+name.toUpperCase();
    names.set(key,names.has(key)?null:base);
    files.push({path,kind,base,end:base+bytes.length});
    bytes.forEach((byte,i)=>{
      if(owners[base+i])throw Error('Overlapping tables at '+hex(base+i));
      owners[base+i]=kind;
      bank[base+i]=byte;
    });
  }
  function resolveTable(kind,name){
    const key=kind+'/'+name;
    if(!names.has(key))throw Error('Unknown table '+key);
    if(names.get(key)===null)throw Error('Ambiguous table '+key+' · use its address');
    return names.get(key);
  }
  function access(kind,address,length){
    for(let i=address;i<address+length;i++)
      if(owners[i]!==kind)throw new MissingTableByte('Missing '+kind+' byte at '+hex(i)+' · check table range');
  }
  function tableAt(line,ch,column){
    const code=line.split(';')[0].trimEnd();
    const token=/\S+$/.exec(code);
    if(!token||column<token.index||column>code.length)return;
    const ref=reference(code,ch,resolveTable);
    if(ref?.address===undefined)return;
    const file=find(ref.kind,ref.address);
    if(file)return {...ref,path:file.path,offset:ref.address-file.base,from:token.index,end:code.length};
  }
  const find=(kind,address)=>files.find(f=>f.kind===kind&&address>=f.base&&address<f.end);
  return {bank,access,resolveTable,tableAt,find,files};
}
export function compileProject(fs,path){
  const {profile,format:id}=JSON.parse(fs.get('/project.json').data);
  if(format!==id||!['ffa','ffl2','ffl1','ffl3'].includes(profile))throw Error('Unsupported project');
  const parts=readSequence(fs.get(path).data,profile);
  const track=Number(/track-(\d+)\.seq$/.exec(path)?.[1]??1);
  return compileParts(fs,profile,parts,track);
}

export function compileParts(fs,profile,parts,track){
  const linked=linkTables(fs),{bank,access,resolveTable}=linked;
  for(const part of Object.values(parts))part.resolveTable=resolveTable;
  const programs={bank,access};
  if(profile==='ffl1'||profile==='ffl3'){
    let symbols;
    for(const part of Object.values(parts))part.legendSymbols=()=>symbols??=legendSymbols(linked,profile);
    for(const key of Object.keys(parts))programs[key]=compileLegend(parts[key],Number(key),profile);
  }else Object.assign(programs,compileSong(parts));
  return {track,profile,programs};
}

export function runProject(fs,path,seconds){
  const {track,profile,programs}=compileProject(fs,path);
  return {...modelWindow(null,track,profile,seconds,programs),programs};
}

// Cache only attack snapshots and source locations, never the APU trace or table bank.
export function createNoteLookup(run=runProject){
  let last;
  return {
    clear(){last=null;},
    read(fs,path,seconds){
      if(last?.fs===fs&&last.path===path&&last.seconds===seconds)return last.result;
      const {notes,programs}=run(fs,path,seconds);
      const result={notes,programs:{}};
      for(const ch of [1,2,3,4])if(programs[ch])result.programs[ch]={lines:programs[ch].lines};
      last={fs,path,seconds,result};
      return result;
    }
  };
}

export function projectNotes(result,ch,line){
  const program=result.programs[ch];
  return result.notes.filter(n=>n.ch===ch&&program.lines.get(n.address)===line);
}

// Read the current linked bank on every attack, including edits made after selection.
export function auditionProjectNote(tables,profile,note,midi){
  const step=auditionDriverNote(null,profile,tables,note,midi);
  const ticks=[];
  for(let i=0;i<180;i++){
    try{ticks.push(step());}
    catch(error){
      // A short attack may not have needed any more bytes in the imported song.
      if(!(error instanceof MissingTableByte)||!ticks.length)throw error;
      return {ticks,limit:error.message};
    }
  }
  return {ticks};
}

export function journeyProject(){
  return projectFiles('ffl2',[
    ...journeySongs().flatMap(({name,parts,code},i)=>[
      {path:'/sequences/'+name+'.seq',data:sequenceText(parts)},
      {path:i===0?'/index.js':'/examples/'+name+'.js',data:code}
    ]),
    {path:'/sfx/confirm.sfx',data:'CH1 4 00 40 61 39 87\nCH1 9 00 40 72 7B 87\n'},
    {path:'/sfx/cancel.sfx',data:'CH1 4 00 80 51 70 86\nCH1 8 00 80 52 E9 85\n'},
    {path:'/sfx/strike.sfx',data:'CH1 6 00 80 61 24 85\nCH4 4 31 44\n'},
    {path:'/sfx/recover.sfx',data:'CH1 5 00 40 41 59 86\nCH1 5 00 40 51 C4 86\nCH1 5 00 40 61 17 87\nCH1 12 00 40 62 2D 87\n'},
    {path:tablePath('volume','melody'),data:tableText(0x4200,[64,0xa4,0,0,0x42])},
    {path:tablePath('volume','echo'),data:tableText(0x4210,[64,0x62,0,0x10,0x42])},
    {path:tablePath('vibrato','steady'),data:tableText(0x418c,[64,0,0,0x8c,0x41])},
    // Delay six updates, then oscillate around the original period.
    {path:tablePath('vibrato','shimmer'),data:tableText(0x4220,[6,0,1,1,1,0,1,255,1,0,0,0x22,0x42])},
    {path:tablePath('wave','round'),data:tableText(0x4300,[
      0x8a,0xbd,0xee,0xff,0xee,0xdc,0xba,0x99,0x86,0x54,0x33,0x21,0x00,0x01,0x23,0x56
    ])}
  ]);
}

export function newProject(profile='ffa'){
  if(profile==='ffl1'||profile==='ffl3'){
    const {parts,tables}=legendTemplate(profile);
    return projectFiles(profile,[
      {path:'/sequences/main.seq',data:sequenceText(parts)},
      ...tables.map(({name,address,bytes})=>({path:legendPath(name),data:tableText(address,bytes)}))
    ]);
  }
  if(!['ffa','ffl2'].includes(profile))throw Error('No template for this driver');
  const initial=profile==='ffa'?0x4192:0x418c;
  return projectFiles(profile,[
    {path:'/sequences/main.seq',data:sequenceText({
      1:{base:0x5000,text:'DUTY $80\nVOLUME lead\nVIBRATO steady\nOCTAVE 3\nNOTE C, 24\nEND'},
      2:{base:0x6000,text:'TEMPO 128\nEND'},
      3:{base:0x7000,text:'END'}
    })},
    {path:tablePath('volume','lead'),data:tableText(0x4200,[32,0x92,0,0,0x42])},
    {path:tablePath('vibrato','steady'),data:tableText(initial,[16,0,0,initial&255,initial>>8])},
    {path:tablePath('wave','triangle'),data:tableText(0x4300,[1,35,69,103,137,171,205,239,254,220,186,152,118,84,50,16])}
  ]);
}
export function saveProject(fs){
  const text=JSON.stringify(fs.list().map(({path,data})=>({path,data})));
  // Never offer a download the same app cannot reopen.
  openProject(text);
  return text;
}
export function openProject(text){
  if(new TextEncoder().encode(text).length>2097152)throw Error('Project too large');
  const entries=JSON.parse(text);
  if(!Array.isArray(entries)||entries.length>512)throw Error('Invalid project');
  const paths=new Set();
  for(const item of entries){
    if(typeof item?.data!=='string'||typeof item.path!=='string')throw Error('Invalid project file');
    item.path=checkPath(item.path.normalize('NFC'));
    const key=item.path;
    if(!/\.(js|seq|sfx|json)$/.test(key)&&!tableKind(key)&&!(key.endsWith('/.keep')&&!item.data))
      throw Error('Invalid project file');
    const id=instrumentPath.test(key)?key.toLowerCase():key;
    if(paths.has(id))throw Error('Duplicate path '+item.path);
    paths.add(id);
  }
  const fs=createVirtualFileSystem(entries);
  const meta=JSON.parse(fs.get('/project.json')?.data??'{}');
  if(meta.format!==format||!['ffa','ffl2','ffl1','ffl3'].includes(meta.profile)||!entries.some(e=>e.path.endsWith('.seq')))throw Error('Unsupported project');
  projectInstruments(fs,meta.profile);
  for(const item of entries)if(item.path.endsWith('.seq'))readSequence(item.data,meta.profile);
  return fs;
}

export function projectInstruments(fs,profile){
  return fs.list().filter(f=>instrumentPath.test(f.path)).map(f=>readInstrument(f,profile));
}

export function saveInstrument(fs,name,attack,extra=[]){
  const {profile}=JSON.parse(fs.get('/project.json').data);
  const file=instrumentFile(name,profile,attack);
  if(fs.list().some(f=>f.path.toLowerCase()===file.path.toLowerCase()))throw Error('Name already in use');
  const added=[];
  try{
    for(const entry of extra){
      if(!tableKind(entry.path)||fs.get(entry.path))throw Error('Table already exists or invalid path');
      fs.writeText(entry.path,entry.data);
      added.push(entry.path);
    }
    createDriverInstrument(null,profile,()=>linkTables(fs),attack).noteOn(60);
    fs.writeText(file.path,file.data);
    added.push(file.path);
    saveProject(fs);
  }catch(error){
    for(const path of added)fs.delete(path);
    throw error;
  }
  return file.path;
}
