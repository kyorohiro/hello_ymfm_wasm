// SPDX-License-Identifier: BSD-3-Clause
// Run only our own test sequences in disposable copies. No audio or ROM dumps.
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createGbsDriver,readGbsHeader} from '../vgm_analyzer/gbs/driver.js';
import {gbsTracks} from '../synth-dmg/gbs.js';
import {pulseFragment,lengthUnits,markerCalls,createPulseUpdates} from './timing.js';
import {songEntry} from './sequence.js';

const profiles={
  'Final Fantasy Adventure':{table:0x4a12,count:30,load:0x3fd4},
  'Final Fantasy Legend II':{table:0x49f5,count:19,load:0x3fdf}
};
const duty=0xe5;
const prefix=tempo=>[0xe7,tempo,0xe0,0,0x51,0xe4,0,0x52,0xd3];
const defaultLevel=[255,0x82];
const defaultPitch=[255,0];

function fixture(original){
  const h=readGbsHeader(original);
  const title=new TextDecoder().decode(original.slice(16,48)).split('\0')[0].trim();
  const profile=profiles[title];
  if(!profile||profile.count!==h.count||profile.load!==h.load||h.init!==h.load||
     h.play!==0x4000||original[14]||original[15])throw Error('Unrecognized test layout');
  const at=address=>112+address-h.load;
  const image=original.slice();
  for(let i=0;i<h.count;i++){
    const entry=at(profile.table)+6*i;
    const pointers=Object.values(songEntry(image,entry));
    assert(pointers.every(p=>p>=profile.table+6*h.count&&at(p)<image.length));
    // Cover index remapping by redirecting every entry. CH1 and CH3 only see END.
    image.set([0,0x50,255,0x4f,255,0x4f],entry);
  }
  image[at(0x4fff)]=0xff;
  return {title,run(sequence,level=defaultLevel,pitch=defaultPitch){
    const bytes=image.slice();
    bytes.set([...sequence,255],at(0x5000));
    bytes.set(level,at(0x5100));
    bytes.set(pitch,at(0x5200));
    const next=createGbsDriver(bytes,1);
    next(); // INIT
    return ()=>next().filter(e=>e.register>=6&&e.register<=9).map(e=>[e.register,e.value]);
  }};
}

function timing(run,tempo,codes,bounds){
  const sequence=prefix(tempo);
  for(const [i,code] of [...codes,0].entries())sequence.push(duty,(i%4)*64,code<<4);
  const next=run(sequence);
  const expected=markerCalls(tempo,codes);
  const observed=[];
  for(let call=1;call<=expected.at(-1)+2&&observed.length<expected.length;call++){
    for(const [r] of next())if(r===6)observed.push(call);
  }
  let units=0;
  for(const [i,code] of codes.entries()){
    units+=lengthUnits(code);
    const low=Math.floor(units/2)*256-tempo*(observed[i+1]-1);
    bounds.min=Math.max(bounds.min,low);
    bounds.maxExclusive=Math.min(bounds.maxExclusive,low+tempo);
  }
  assert.deepEqual(observed,expected,'E7='+tempo+' codes='+codes);
}

const cases=[
  [[2,242,3,146,4,82,255,18],[2,3,3,254,0,0,82]],
  [[1,242,1,146,0,0,81],[3,128,1,127,0,0,82]],
  [[255,130],[1,0,1,0,1,255,1,0,0,0,82]]
];
function tables(run,tempo,[volume,vibrato]){
  const next=run([...prefix(tempo),duty,128,0],volume,vibrato);
  const first=next();
  const index=first.findIndex(([r])=>r===6);
  assert(index>=0);
  assert.deepEqual(first.slice(index,index+4),[[6,128],[7,volume[1]],[8,6],[9,135]]);
  const advance=createPulseUpdates({period:1798,
    volume:{bytes:Uint8Array.from(volume),address:0x5100},
    vibrato:{bytes:Uint8Array.from(vibrato),address:0x5200}});
  advance();
  for(let call=2;call<=48;call++){
    assert.deepEqual(next(),advance(),'E7='+tempo+' table '+volume.join(',')+' call '+call);
  }
}

function boundaries(run,tempo,notes,markers){
  const volume=[2,242,1,146,4,82,0,0,81],vibrato=[1,1,3,2,2,3,0,0,82];
  const next=run([...prefix(tempo),...notes.flatMap((op,i)=>markers?[duty,i%4*64,op]:[op])],volume,vibrato);
  const expected=pulseFragment(tempo,notes,{period:1798,
    volume:{bytes:Uint8Array.from(volume),address:0x5100},
    vibrato:{bytes:Uint8Array.from(vibrato),address:0x5200}});
  next();
  for(const [i,{start,end,writes,updates}] of expected.entries()){
    let pos=0;
    for(let call=Math.max(2,start);call<end;call++){
      const row=call===start?(markers?[[6,i%4*64],...writes]:writes.slice()):[];
      if(updates[pos]?.call===call)row.push(...updates[pos++].writes);
      assert.deepEqual(next(),row,'T='+tempo+' notes='+notes+' markers='+markers+' PLAY '+call);
    }
  }
  assert.deepEqual(next(),[[8,255],[9,7]],'END '+tempo+' '+notes);
}

if(process.argv.length<3)throw Error('Pass paths to local GBS / ZIP files');
for(const path of process.argv.slice(2)){
  const {tracks}=await gbsTracks(new File([await readFile(path)],path));
  const programs=new Set([...tracks.values()].map(t=>t.bytes));
  assert(programs.size,'No GBS programs');
  for(const bytes of programs){
    const bounds={min:-Infinity,maxExclusive:Infinity};
    const {title,run}=fixture(bytes);
    let timings=0,modulations=0;
    for(let t=1;t<=255;t++){
      for(let code=0;code<13;code++){timing(run,t,[code],bounds);timings++;}
      timing(run,t,[12,12,8,5,12,11],bounds);timings++;
    }
    for(const tempo of [64,128,192])for(const pair of cases){tables(run,tempo,pair);modulations++;}
    let transitions=0;
    for(const t of [24,64,100,128,192,255])for(let code=0;code<13;code++){
      for(const key of [0,14,15])for(const markers of [true,false]){
        boundaries(run,t,[0x90,code*16+key,0x80],markers);
        transitions++;
      }
    }
    for(let t=1;t<=255;t++)for(const markers of [true,false]){
      for(const notes of [[0xc0,0xc0,0x80],[0xc0,0x9e,0x80],[0xc0,0x9f,0x80],
                          [0x90,0x9f,0x9e,0x80],[0x90,0xcf,0xcf,0x80]]){
        boundaries(run,t,notes,markers);
        transitions++;
      }
    }
    const sha256=createHash('sha256').update(bytes).digest('hex');
    console.log({title,sha256,timings,modulations,transitions,bounds});
  }
}
