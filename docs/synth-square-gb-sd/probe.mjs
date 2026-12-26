// SPDX-License-Identifier: BSD-3-Clause
// Run only our own test sequences in disposable copies. No audio or ROM dumps.
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createGbsDriver,readGbsHeader} from '../vgm_analyzer/gbs/driver.js';
import {gbsTracks} from '../synth-dmg/gbs.js';
import {tempoMarkers,pulseFragment,lengthUnits,markerCalls,createPulseUpdates} from './timing.js';
import {outputTrace,outputEngine,measure} from './output.mjs';
import {checkSweep,checkNested,checkFlow,checkPulseFlow,checkPitch,checkPulseLimits,checkPair,checkWave,checkStereo,checkVibratoSwitch,checkVolumeSwitch} from './flow_probe.mjs';
import {endingTrace} from './endings.mjs';
import {checkRestart} from "./restart_probe.mjs";
import {checkE4Sites} from './survey_e4.mjs';
import {checkTempoHolds,checkVibratoTiming} from './vibrato_probe.mjs';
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
  // Verify the observed SM83 handler before classifying the dispatch.
  if(title==='Final Fantasy Adventure'){
    const pc=at(0x4361);
    assert(original[pc]===0xc3&&new DataView(original.buffer,original.byteOffset).getUint16(pc+1,true)===0x4361,
      'Expected JP to the same address');
  }else assert.equal(original[at(0x4357)],0xc9,'Expected RET');
  const image=original.slice();
  for(let i=0;i<h.count;i++){
    const entry=at(profile.table)+6*i;
    const pointers=Object.values(songEntry(image,entry));
    assert(pointers.every(p=>p>=profile.table+6*h.count&&at(p)<image.length));
    // Cover index remapping by redirecting every entry. CH1 and CH3 only see END.
    image.set([0,0x50,255,0x4f,255,0x4f],entry);
  }
  image[at(0x4fff)]=0xff;
  function start(sequence,level,pitch,{pulse,wave,waveBank,onRomRead,initAsPlay=false}={}){
    const bytes=image.slice();
    for(const [track,address,offset] of [[pulse,0x5300,2],[wave,0x5400,4]]){
      if(!track)continue;
      bytes.set([...track,255],at(address));
      for(let i=0;i<h.count;i++)bytes.set([address&255,address>>8],at(profile.table)+6*i+offset);
    }
    bytes.set([...sequence,255],at(0x5000));
    bytes.set(level,at(0x5100));
    bytes.set(pitch,at(0x5200));
    if(waveBank)bytes.set(waveBank,at(0x5500));
    if(initAsPlay)bytes.set(bytes.subarray(8,10),10);
    return createGbsDriver(bytes,1,{onRomRead});
  }
  return {title,start,run(sequence,level=defaultLevel,pitch=defaultPitch){
    const next=start(sequence,level,pitch);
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

async function checkOutput(start,legend){
  const engine=await outputEngine(44100);
  try{
    for(let d=0;d<4;d++)for(const mode of ['rest','end','late']){
      const next=start([...prefix(128),duty,d<<6,0x80,...(mode==='rest'?[0x8f,0x80]:[])],
        [255,240],[255,0],mode==='late'?{pulse:[0x0f]}:{});
      let frame=0;
      const trace=Array.from({length:104},(_,call)=>{
        const events=next();
        for(const e of events)if(e.type==='wait')frame+=e.samples;
        assert.equal(frame,Math.round(call*70224*44100/4194304));
        return events.filter(({register:r})=>(r>=6&&r<=9)||(r>=20&&r<=22))
          .map(e=>[e.register,e.value]);
      });
      const expected=outputTrace(legend,d,mode);
      assert.deepEqual(trace,expected,mode+' duty '+d);
      const result=measure(engine,trace);
      assert(result.before.ac>0.15&&result.during.ac<0.003);
      if(mode==='rest')assert(result.after.ac>0.15);
      if(legend)assert(result.tail.mean>0.24&&result.tail.ac<0.0002);
      else assert(Math.abs(result.tail.mean)<0.19);
      if(d===2)console.log(mode,result.during);
    }
  }finally{engine.dispose();}
}

function checkEndings(start,legend){
  let count=0;
  const lengths=[5,8,9];
  for(const tempo of [64,128,192])for(const cycling of [false,true])for(const restFirst of [false,true])
    for(const a of lengths)for(const b of lengths)for(const c of lengths){
      const config={legend,tempo,cycling,restFirst,codes:[a,b,c]};
      const expected=endingTrace(config);
      const next=start([...prefix(tempo),duty,64,b<<4],
        cycling?[1,242,1,146,0,0,81]:[255,240],
        cycling?[1,1,1,3,0,0,82]:[255,0],{
          pulse:[...prefix(tempo).slice(2),duty,128,a<<4,...(restFirst?[0x9f]:[])],
          wave:[c<<4|15]
        });
      next();
      for(let i=1;i<expected.length;i++){
        const row=next().filter(e=>e.register!==undefined).map(e=>[e.register,e.value]);
        assert.deepEqual(row,expected[i],JSON.stringify(config)+' PLAY '+i);
      }
      count++;
    }
  return count;
}

function checkDispatch(start,legend){
  let cases=0;
  for(const [channel,address] of [['pulse',0x5300],['wave',0x5400]]){
    for(const before of [[],[0x9f]])for(const after of [[0x8f],[0xff],[0x9f,0x8f]]){
      const target=address+before.length,entry=before.length?9:1;
      const base={pulse:[15],wave:[15]};
      const run=(extra,onRomRead)=>start([...prefix(128),0x90,0x80,0x90],
        defaultLevel,defaultPitch,{...base,[channel]:[...before,...extra,...after],onRomRead});
      let armed=false,operand=false,handler=0;
      const next=run([0xe7],addr=>{
        if(addr===target)armed=true;
        if(!armed)return;
        if(addr===target+1)operand=true;
        if(addr===(legend?0x4357:0x4361))handler++;
      });
      const control=run([]);
      for(let call=0;call<entry;call++)assert.deepEqual(next(),control());
      assert(!armed);
      if(legend){
        for(let call=entry;call<=40;call++)assert.deepEqual(next(),control());
        assert.equal(handler,1);
        assert(operand);
      }else{
        assert.throws(next,/instruction budget/);
        assert(handler>90000);
        assert(!operand);
      }
      cases++;
    }
  }
  return cases;
}

function checkTempo(start){
  let cases=0;
  for(const a of [64,100,128,192,255])for(const b of [32,99,128,201,255,0]){
    for(const codes of [[9,8,9],[12,12,8],[8,12,12]]){
      const tempos=[a,b,a];
      const sequence=prefix(a);
      codes.forEach((code,i)=>{
        if(i)sequence.push(0xe7,tempos[i]);
        sequence.push(duty,i*64,code<<4);
      });
      const next=start([...sequence,duty,192,0],defaultLevel,defaultPitch);
      next();
      const actual=[];
      for(let call=1;call<=512;call++){
        if(next().some(e=>e.register===6))actual.push(call);
        if(actual.length===4)break;
      }
      assert.deepEqual(actual,tempoMarkers(tempos,codes),'Tempo '+tempos+' codes '+codes);
      cases++;
    }
  }
  // Zero from the first note. Check that the tables keep advancing.
  const next=start([...prefix(0),duty,128,0x90,duty,64,0x90],
    [1,242,1,146,0,0,81],[1,1,1,3,0,0,82],{pulse:[15],wave:[15]});
  next();
  for(let call=1;call<=512;call++){
    const row=next().filter(e=>e.register>=6&&e.register<=9).map(e=>[e.register,e.value]);
    const expected=call%6===0?[[8,9],[9,7],[7,146],[9,135]]:[[8,7],[9,7],[7,242],[9,135]];
    if(call===1)assert.deepEqual(row.filter(([r])=>r===6),[[6,128]]);
    else assert.deepEqual(row,call%3===0?expected:[]);
  }
  return cases+1;
}

if(process.argv.length<3)throw Error('Pass paths to local GBS / ZIP files');
for(const path of process.argv.slice(2)){
  const {tracks}=await gbsTracks(new File([await readFile(path)],path));
  const programs=new Set([...tracks.values()].map(t=>t.bytes));
  assert(programs.size,'No GBS programs');
  for(const bytes of programs){
    const bounds={min:-Infinity,maxExclusive:Infinity};
    const {title,start,run}=fixture(bytes);
    console.log(title,'CH2 duty 50% · 44100 Hz · PLAY 15–24');
    console.log('CH2 E4 bus markers',checkE4Sites(start,createHash('sha256').update(bytes).digest('hex')));
    const legend=title==='Final Fantasy Legend II';
    console.log("Tempo hold cases",checkTempoHolds(start,legend));
    console.log("Vibrato timing cases",checkVibratoTiming(start,legend));
    console.log("Restart cases",checkRestart(start,legend));
    console.log("Sweep cases",checkSweep(start,legend));
    console.log("Nested cases",checkNested(start,legend));
    console.log("Volume switch cases",checkVolumeSwitch(start,legend));
    console.log("Vibrato switch cases",checkVibratoSwitch(start,legend));
    console.log("Stereo cases",checkStereo(start,legend));
    console.log("Wave cases",checkWave(start,legend));
    console.log("Pair cases",checkPair(start,legend));
    console.log("Limit cases",checkPulseLimits(start,legend));
    console.log("Pitch cases",checkPitch(start,legend));
    console.log("Pulse flow cases",checkPulseFlow(start,legend));
    console.log('Flow cases',checkFlow(start,legend));
    console.log('Dispatch cases',checkDispatch(start,legend),'tempo cases',checkTempo(start));
    console.log('Ending cases',checkEndings(start,legend));
    await checkOutput(start,legend);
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
