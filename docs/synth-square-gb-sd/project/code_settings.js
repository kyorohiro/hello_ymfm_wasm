// SPDX-License-Identifier: BSD-3-Clause
import {createDriverInstrument} from '../driver/apu.js';
import {linkTables,newProject} from './files.js';
import {instrumentPath,readInstrument} from './instruments.js';
import {compileEffect} from './effects.js';
import {savedEffect} from './effect_player.js';

function range(key,value,max=255){
  if(!Number.isInteger(value)||value<0||value>max)throw RangeError(key+' must be 0–'+max);
  return value;
}
function fields(obj,keys){
  if(!obj||typeof obj!=='object'||Array.isArray(obj))throw TypeError('Expected settings object');
  for(const key of Object.keys(obj))if(!keys.includes(key))throw Error('Unsupported setting: '+key);
}
export function codeEffect(fs,profile,source){
  if(typeof source==='string')return savedEffect(fs,profile,source);
  fields(source,['ch1','ch4']);
  const lines=[];
  for(const [name,rows] of Object.entries(source)){
    if(!Array.isArray(rows))throw TypeError('Expected SFX rows');
    const pulse=name==='ch1';
    for(const row of rows){
      if(row==='END'||row==='ENDLOOP'){
        lines.push(name.toUpperCase()+' '+row);
        continue;
      }
      if(row&&typeof row==='object'&&Object.hasOwn(row,'loop')){
        fields(row,['loop']);
        if(row.loop!=='FOREVER'&&!Number.isInteger(row.loop))throw Error('Invalid LOOP count');
        lines.push(name.toUpperCase()+' LOOP '+row.loop);
        continue;
      }
      fields(row,['ticks','envelope','volume','direction','pace',...(pulse?
        ['sweep','duty','frequency','trigger','lengthEnable','nr14Unused']:['polynomial','shift','width','divisor'])]);
      const {ticks,volume=10,direction='down',pace=0,width=15,trigger=true,lengthEnable=false}=row;
      range('ticks',ticks,profile==='ffl1'?223:238);
      if(!['up','down'].includes(direction)||![7,15].includes(width)||
        typeof trigger!=='boolean'||typeof lengthEnable!=='boolean')throw Error('Invalid SFX settings');
      if('envelope' in row&&['volume','direction','pace'].some(k=>k in row))throw Error('Choose raw envelope or volume settings');
      if('polynomial' in row&&['width','shift','divisor'].some(k=>k in row))throw Error('Choose polynomial or noise settings');
      const env=range('envelope',row.envelope??(range('volume',volume,15)<<4|(direction==='up'?8:0)|range('pace',pace,7)));
      const pitch=pulse?range('frequency',row.frequency,2047):0;
      const bytes=pulse?[range('sweep',row.sweep??0),range('duty',row.duty??128),env,
        pitch&255,pitch>>8|(range('nr14Unused',row.nr14Unused??0,7)<<3)|(trigger?128:0)|(lengthEnable?64:0)]:
        [env,range('polynomial',row.polynomial??(range('shift',row.shift??4,15)<<4|(width===7?8:0)|range('divisor',row.divisor??3,7)))];
      lines.push(name.toUpperCase()+' '+ticks+' '+bytes.map(v=>v.toString(16).padStart(2,'0')).join(' '));
    }
  }
  return compileEffect(lines.join('\n'),profile,'Code');
}

// One envelope byte per row. A single envelope has no next row.
function volumeBytes(value){
  if(typeof value==='string'||value instanceof Uint8Array)return value;
  const fixed=!Array.isArray(value);
  if(!fixed&&!value.some(row=>typeof row==='object'))return value;
  return (fixed?[value]:value).flatMap(row=>{
    fields(row,fixed?['initial','direction','pace']:['duration','initial','direction','pace']);
    const {initial,direction,pace}=row;
    if(direction!=='down'&&direction!=='up')throw Error('Expected direction up or down');
    return [fixed?1:range('duration',row.duration),
      range('initial',initial,15)<<4|(direction==='up'?8:0)|range('pace',pace,7)];
  });
}

// Only the private bank
// for this attack is patched. Never allocate over Project data or save it.
function inline(programs,kind,data,first){
  const bytes=Array.from(data,v=>range(kind,v));
  if(kind==='wave'||kind==='duty'){
    if(kind==='wave'&&bytes.length!==16)throw Error('Expected 16 packed wave bytes');
  }else{
    if(!bytes.length||bytes.length%2||bytes.some((v,i)=>!(i%2)&&!v))throw Error('Expected nonzero duration/value pairs');
    if(first&&bytes.length>252)throw Error('Macro too long');
  }
  const size=bytes.length+(kind==='wave'||kind==='duty'?0:first?2:3);
  let base=0x4000;
  for(let i=base;i<0x8000&&i<base+size;i++){
    const used=programs.files.find(f=>i>=f.base&&i<f.end);
    if(used){base=used.end;i=base-1;}
  }
  if(base+size>0x8000)throw Error('No space for '+kind+' table');
  if(kind!=='wave'&&kind!=='duty')bytes.push(...(first?[0,0]:[0,base&255,base>>8]));
  programs.bank.set(bytes,base);
  programs.files.push({kind:programs.legend?'driver':kind,base,end:base+size});
  return base;
}

export function channelVoice(fs,profile,ch,source,changes={}){
  range('channel',ch,profile==='ffl3'?3:2);
  const first=profile==='ffl1',third=profile==='ffl3',legend=first||third;
  const wav=ch===2,noise=ch===3;
  const saved=typeof source==='string'||source?.format!==undefined;
  let n={ch:ch+1,address:0,call:1,pan:legend?17:3};
  if(saved){
    const file=typeof source==='string'?instrumentPath.test(source)&&fs.get(source):
      {path:'Code',data:JSON.stringify(source)};
    if(!file)throw Error('Unknown Project instrument: '+source);
    n=readInstrument(file,profile);
    if(n.ch!==ch+1&&(ch>1||n.ch>2))throw Error('Instrument channel type does not match');
    n.ch=ch+1;
  }else if(first){
    Object.assign(n,{tempo:60,level:12,macros:[0,0,0,0],wave:wav?0x69bd:undefined});
  }else if(third){
    Object.assign(n,{tempo:128,level:64,duty:128,env:0x5000,mod:0x5100,wave:wav?0x5200:undefined,key:0});
  }else n.duty=128;
  const keys=wav?['wave','vibrato','level']:noise?['volume','key']:['volume','vibrato','duty'];
  if(first)keys.push('level');
  if(!saved&&source!==undefined)fields(source,keys);
  fields(changes,keys);
  const options={...(saved?{}:source),...changes};
  const explicitVolume=options.volume!==undefined&&typeof options.volume!=='string';
  const fixed=explicitVolume&&!Array.isArray(options.volume)&&!(options.volume instanceof Uint8Array);
  if(explicitVolume)options.volume=volumeBytes(options.volume);
  const useProject=saved||Object.values(options).some(v=>typeof v==='string');
  const programs=linkTables(useProject?fs:newProject(profile));
  // linkTables creates a private bank per channel. Keep edits local and reserve
  // relocated ranges so subsequent inline setVolume/setWave calls avoid them.
  if(saved&&source.tables!==undefined){
    if(!Array.isArray(source.tables))throw Error('Expected an array of instrument tables');
    const used=new Set();
    for(const {kind,base,bytes} of source.tables){
      if(!(legend?kind==='driver':['volume','vibrato','wave'].includes(kind))||
          !Number.isInteger(base)||base<0||!Array.isArray(bytes)||!bytes.length||
          base+bytes.length>programs.bank.length)throw Error('Invalid instrument table');
      const end=base+bytes.length;
      const existing=programs.find(kind,base);
      if(existing?end>existing.end:programs.files.some(f=>base<f.end&&end>f.base))
        throw Error('Overlapping instrument tables');
      for(const [i,b] of bytes.entries()){
        range('table byte',b);
        if(used.has(base+i))throw Error('Overlapping instrument tables');
        used.add(base+i);
      }
      programs.bank.set(bytes,base);
      if(!existing)programs.files.push({kind,base,end});
    }
  }
  programs.legend=legend;
  // Explicit references use Project addresses, including the original redirects.

  for(const [key,value] of Object.entries(options)){
    if(key==='duty'){
      n.duty=range('duty',value,3)<<6;
      if(first){
        const base=inline(programs,'duty',[n.duty|63,0,0],true);
        programs.bank.set([base&255,base>>8],0x69ae+n.macros[2]*2);
      }
    }else if(key==='key')n.key=range('noise key',value,11);
    else if(key==='level'){
      if(first)n.level=range('level',value,15);
      else if([0,32,64,96].includes(value))n.level=n.volume=value;
      else throw Error('Expected Wave level 0/32/64/96');
    }else if(typeof value==='string'){
      const kind=legend?'driver':key;
      if(value.startsWith('/')){
        const file=programs.files.find(f=>f.kind===kind&&f.path===value);
        if(!file)throw Error('Invalid '+kind+' table path');
        n[key]=file.base;
      }else n[key]=programs.resolveTable(kind,value.toUpperCase());
    }else if(!Array.isArray(value)&&!(value instanceof Uint8Array))throw Error('Expected '+key+' table name or bytes');
  }
  if(!saved&&third&&useProject){
    // III imports can place macros anywhere. Never assume template pointers.
    if(!wav&&options.volume===undefined)options.volume=[10,0xb2,18,0x72];
    if(!noise&&options.vibrato===undefined)options.vibrato=[3,0,3,3,3,0,3,253];
    if(wav&&options.wave===undefined)throw Error('Specify the Project wave table');
  }
  if(!saved&&!legend){
    const fallback=useProject?linkTables(newProject(profile)):programs;
    for(const [key,name] of [[wav?'wave':'volume',wav?'TRIANGLE':'LEAD'],['vibrato','STEADY']]){
      if(options[key]!==undefined)continue;
      const file=fallback.find(key,fallback.resolveTable(key,name));
      if(!useProject)n[key]=file.base;
      else options[key]=fallback.bank.slice(file.base,file.end-(key==='wave'?0:3));
    }
    if(wav)n.volume??=32;
  }
  for(const key of ['volume','vibrato','wave']){
    const value=options[key];
    if(value===undefined)continue;
    let base=typeof value==='string'?n[key]:inline(programs,key,value,first);
    if(key==='volume'&&explicitVolume){
      programs.volumeEnd=base+value.length;
      programs.fixedEnvelope=fixed;
    }
    if(first&&key!=='wave'){
      const i=key==='volume'?0:1;
      const pointer=[0x6870,0x68d3][i]+n.macros[i]*2;
      programs.bank.set([base&255,base>>8],pointer);
    }else n[third?({volume:'env',vibrato:'mod',wave:'wave'})[key]:key]=base;
  }
  const access=programs.access;
  programs.access=(kind,addr,length)=>{
    const region=programs.find(kind,addr);
    if(region&&!region.path&&addr+length<=region.end)return;
    access(kind,addr,length);
  };
  return createDriverInstrument(null,profile,loop=>{
    if(!programs.volumeEnd)return programs;
    return {...programs,holdAt:loop&&!programs.fixedEnvelope?undefined:programs.volumeEnd};
  },n);
}
