// SPDX-License-Identifier: BSD-3-Clause
// Local-only comparison. Print aggregate counts, never music or register data.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {estimateSonic1Hold,advanceDACIdle,triggerDAC,renderDAC,dacClock} from '../docs/synth-smps/dac.js';
import {parseSonic1} from '../docs/synth-smps/driver.js';
import {startClock,advance} from '../docs/synth-smps/clock.js';
import {sonic1PSG,sonic1DAC} from '../docs/synth-smps/sonic1_banks.js';

const [root,archive,helper,limit='7200',z80]=process.argv.slice(2);
const frames=Number(limit);
assert.ok(Number.isInteger(frames) && frames>0 && frames<=7200);
const rom=execFileSync('unzip',['-p',archive],{maxBuffer:524289});
assert.equal(rom.length,524288);
const psg=sonic1PSG(readFileSync(join(root,'PSG.lst')));
const dac=sonic1DAC([81,82,83].map(n=>readFileSync(join(root,'DAC','DAC_'+n+'.bin'))));
const files=readdirSync(root);
const categories=['key','pitch','psg','other','ordered'];
const totals=Object.fromEntries(categories.map(k=>[k,{reference:0,actual:0,differentFrames:0}]));
let compared=0;
const held=[],requests=[],afterRequest=[];
const windows=[];
let openFrames=0,retunes=0;
const errors=[],validation=[],onsets=[];
function compareBus(bytes,offset,clock,carry,id,songErrors) {
  const track=clock.tracks[0];
  const earlyReturn=track.label==='DAC' && track.lastFrame===clock.frame && track.last?.op===0xf2;
  const event=clock.dac?.event;
  let start,request,release,delay,code;
  while(bytes[offset]!==255) {
    assert.ok(offset+6<=bytes.length);
    const type=bytes[offset],value=bytes[offset+1],cycle=bytes.readUInt32LE(offset+2);
    offset+=6;
    if(type===0 && value===1) {
      assert.equal(start,undefined);
      assert.equal(release,undefined);
      assert.equal(cycle,20);
      start=cycle;
    } else {
      assert.ok(start!==undefined);
      if(type===0) {
        assert.equal(value,0);
        release=cycle;
        held.push(cycle-start);
        const estimate=estimateSonic1Hold(clock,carry);
        if(clock.dac && !clock.restore) assert.equal(clock.dac.pauseCycles,estimate);
        const error=Math.abs(estimate-Math.round((cycle-start)*7/15));
        errors.push(error);
        songErrors.push(error);
        if(id>12) validation.push(error);
        if(request!==undefined) onsets.push(error);
        if(z80) windows.push({start,request,release});
        if(request!==undefined) afterRequest.push(cycle-request);
        start=request=undefined;
      } else if(type===1) {
        assert.equal(code,undefined);
        requests.push(cycle);
        code=value;
        request=cycle;
      } else {
        assert.equal(type,2);
        assert.equal(code,undefined);
        assert.equal(delay,undefined);
        delay=value;
        retunes++;
      }
    }
  }
  // F2 on DAC bypasses the normal bus release on this call. The caller
  // outside UpdateMusic is not emulated, so do not invent an end time.
  assert.equal(start!==undefined,earlyReturn);
  assert.equal(!!clock.dacBusHeld,earlyReturn);
  if(earlyReturn) openFrames++;
  else assert.ok(release>20);
  assert.equal(code,event>=136 ? 131 : event);
  assert.equal(delay,event>=136 ? dac.get(event).delay : undefined);
  return offset+1;
}
function stats(values) {
  values.sort((a,b)=>a-b);
  return {count:values.length,min:values[0],median:values[values.length>>1],
    p95:values[Math.floor(values.length*0.95)],max:values.at(-1)};
}
for(let id=1;id<=19;id++) {
  const prefix=id.toString(16).padStart(2,'0').toUpperCase();
  const matches=files.filter(name=>name.startsWith(prefix+' ') && /\.smp$/i.test(name));
  assert.equal(matches.length,1,prefix);
  const song=parseSonic1(readFileSync(join(root,matches[0])));
  assert.ok(rom.includes(song.bytes),prefix+' SMP is not in this ROM');
  song.psg=psg;
  if(!song.tracks.some(t=>t.label==='FM6')) song.dac=dac;
  const trace=execFileSync(helper,[id,frames],{input:rom,maxBuffer:32*1024*1024});
  const bus=execFileSync(helper,[id,frames,'--bus'],{input:rom,maxBuffer:32*1024*1024});
  let pos=0,busPos=0;
  const actual=[];
  const clock=startClock(song,(reg,v,port)=>actual.push(port<<16|reg<<8|v),v=>actual.push(2<<16|v));
  const first={},songErrors=[];
  for(let i=1;i<=frames && !clock.ended;i++) {
    const ref=[];
    while(trace[pos]!==255) {
      assert.ok(pos+2<trace.length);
      ref.push(trace[pos++]<<16|trace[pos++]<<8|trace[pos++]);
    }
    pos++;
    actual.length=0;
    if(clock.dac) clock.dac.event=undefined;
    const carry=clock.accumulator!==1;
    advance(clock);
    busPos=compareBus(bus,busPos,clock,carry,id,songErrors);
    compared++;
    for(const k of categories) {
      const filter=w=>{
        const r=w>>8&255;
        return k==='ordered' || (w>>16===2?'psg':r===0x28?'key':r>=0xa0&&r<=0xa6?'pitch':'other')===k;
      };
      const a=actual.filter(filter), b=ref.filter(filter);
      const t=totals[k];
      t.actual+=a.length;
      t.reference+=b.length;
      if(a.length!==b.length || a.some((v,j)=>v!==b[j])) {
        t.differentFrames++;
        first[k]??=i;
      }
    }
  }
  if(songErrors.length) console.log(prefix,'absolute hold error (Z80 cycles)',stats(songErrors));
  if(first.ordered) console.log(prefix,first);
}
console.log({errors:stats(errors),validation:stats(validation),onsets:stats(onsets)});
console.log({compared,totals});
console.log({openFrames,held:stats(held),requests:stats(requests),afterRequest:stats(afterRequest),retunes});
assert.equal(totals.ordered.differentFrames,0);
if(frames===7200) {
  assert.equal(compared,83535);
  assert.equal(openFrames,9);
  assert.ok(stats(validation).p95<=100,"Sonic 1 validation hold error exceeded 100 Z80 cycles at P95");
  assert.ok(stats(onsets).p95<=260,"Sonic 1 request frame hold error exceeded 260 Z80 cycles at P95");
  assert.deepEqual(stats(held),{count:83526,min:1118,median:3432,p95:6868,max:57452});
  assert.deepEqual(stats(requests),{count:4040,min:568,median:620,p95:860,max:1126});
  assert.deepEqual(stats(afterRequest),{count:4040,min:1442,median:7118,p95:11338,max:56470});
  assert.equal(retunes,392);
  assert.equal(totals.ordered.reference,292826);
}

// Exercise the existing renderer at cycle resolution. While frozen the Z80
// cannot observe a new request, so its idle phase stops at bus assertion.
function checkNextWrite(playing,mailbox,release,expected) {
  const pause=release-10510;
  let now=playing ? 10000 : pause ? 10510 : mailbox;
  let first;
  const stream={bank:dac,write() { if(now>=10510) first??=now; }};
  const output={left:new Float32Array(257),right:new Float32Array(257)};
  const chip={generateStereoView(n) { now+=n; return output; }};
  function until(end) {
    while(now<end) renderDAC(stream,chip,Math.min(257,end-now),dacClock);
  }
  advanceDACIdle(stream,now,dacClock);
  triggerDAC(stream,playing ? 129 : 130);
  if(playing) until(10510);
  stream.pauseCycles=pause;
  until(expected+1);
  assert.equal(first,expected);
}

// Optional isolated timing probes. Never replay a song's drum sequence.
// Reset the Z80 for each distinct case, then weight by observed occurrences.
function measureHolds() {
  const cases=new Map();
  const onset=[],ongoing=[];
  function probe(playing,mailbox,release) {
    const key=[playing,mailbox,release].join(' ');
    if(!cases.has(key)) cases.set(key,cases.size);
    return cases.get(key);
  }
  // $81 requested at 10000 has its first pair at 10411 and 10809.
  // Assert the bus between those two writes in every active-stream probe.
  const cycle=c=>10500+Math.ceil(c*7/15);
  const activeControl=probe(1,0,10510);
  for(const {start,request,release} of windows) {
    assert.equal(cycle(start),10510);
    const end=cycle(release);
    ongoing.push([probe(1,0,end),end]);
    if(request!==undefined) {
      const at=cycle(request);
      onset.push([probe(0,at,end),probe(0,at,10510),end]);
    }
  }
  const input=Buffer.concat([readFileSync(join(root,'Z80Drv.bin')),Buffer.from([...cases.keys()].join('\n')+'\n')]);
  const times=execFileSync(z80,['--holds'],{input,encoding:'utf8'}).trim().split(/\s+/).map(Number);
  assert.equal(times.length,cases.size);
  for(const [key,index] of cases) checkNextWrite(...key.split(' ').map(Number),times[index]);
  assert.equal(times[activeControl],10809);
  const playing=ongoing.map(([index,end])=>{
    const extra=times[index]-times[activeControl];
    assert.equal(extra,end-10510);
    return extra;
  });
  const idle=onset.map(([index,control,end])=>{
    assert.equal(times[index]-end,410+((5-10510)%21+21)%21);
    return times[index]-times[control];
  });
  const extraZ80Cycles={idle:stats(idle),playing:stats(playing)};
  console.log({distinctProbes:cases.size,extraZ80Cycles});
  if(frames===7200) {
    assert.deepEqual(extraZ80Cycles.idle,{count:4040,min:687,median:3324,p95:5298,max:26349});
    assert.deepEqual(extraZ80Cycles.playing,{count:83526,min:522,median:1601,p95:3205,max:26811});
  }
}
if(z80) measureHolds();
