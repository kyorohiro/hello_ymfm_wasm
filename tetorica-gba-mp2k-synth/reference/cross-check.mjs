// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {captureTrace} from './trace.mjs';
import {loopWave,loopStart,sweepBends,returnBends} from './stimulus.mjs';
import {keyFrequency,createSampleVoice} from '../pcm-voice.mjs';
import {Mp2kInstrument} from '../instrument.mjs';
import {PcmChannel} from '../pcm-channel.mjs';
import {PcmReverb} from '../pcm-reverb.mjs';

const [klonoa,guilty]=process.argv.slice(2);
if (!guilty) throw Error('Pass Klonoa and Guilty Gear GSF ZIP paths');
const title='01b Title.minigsf', dealer='01 Soul Dealer.minigsf';
const bytes=(trace,side)=>Int8Array.from(trace[side],e=>e.value);
const run=(mode)=>captureTrace(klonoa,title,1,mode,36);

// Select candidate arithmetic on Klonoa only; do not use the two held-out rates here.
function roundingCandidates() {
  const result=[];
  for(let bits=12;bits<=32;bits++) for(const endpoint of [Math.floor,Math.round,Math.ceil])
    for(const interpolate of [v=>v,Math.floor,Math.round]) {
      const scale=2**bits;
      result.push({bits,endpoint,interpolate,predict(raw,offset) {
        const lower=Math.floor(offset);
        const ratio=n=>endpoint(scale*2**(n/12));
        const value=ratio(lower)+(offset-lower)*(ratio(lower+1)-ratio(lower));
        return Math.floor(raw*interpolate(value)/(1024*scale));
      }});
    }
  return result;
}
let candidates=roundingCandidates();
for (const [archive,track,length,start,divider,floorKey] of [
  [klonoa,title,224,480,1254,36],[guilty,dealer,96,224,2926,35]]) {
  const cases=Array.from({length:8},(_,i)=>[i+33,13379*1024]);
  // The final two sample headers were reserved for validation after choosing the model.
  for (const raw of [44100*1024+341,22050*1024+777,96000*1024+127,32000*1024+511,11025*1024])
    for (const key of [39,48,60,67,72]) cases.push([key,raw]);
  for(const key of [39,48,60,67,72]) for (const raw of [13379*1024,32000*1024+511])
    cases.push([key,raw,true]);
  for (const [key,raw,up] of cases) {
    const bends=up ? returnBends : sweepBends;
    const t=captureTrace(archive,track,1,(up ? 'sweep-up-' : 'sweep-')+key+'-'+raw,up ? 60 : 36);
    const timer=[...t.readIntervals].sort((a,b)=>b[1]-a[1])[0][0];
    assert.equal(timer,divider);
    const first=t.pitchClocks[0];
    const changes=new Map(t.pitchClocks.map((clk,i)=>[Math.round((clk-first)/280896),t.pitch[i]]));
    const reader=createSampleVoice(Int8Array.from([...loopWave,99]),loopStart,1,divider/2);
    const channel=new PcmChannel(reader,{attack:255,decay:255,sustain:255,release:128},{volume:127,pan:64});
    const a=new Int8Array(t.A.length),b=new Int8Array(a.length);
    let hz,firstDifference=-1;

    for (const [frame,bend] of bends.entries()) {
      hz=changes.get(frame) ?? hz;
      const model=keyFrequency(raw,key,60,bend);

      const outside=key+bend/32<floorKey;
      if (!up && archive===klonoa && !outside && raw!==32000*1024+511 && raw!==11025*1024) {
        candidates=candidates.filter(c=>c.predict(raw,key-60+bend/32)===hz);
      }
      if (outside) {
        assert.ok(hz>60000);
        if(firstDifference<0) firstDifference=frame;
      } else assert.equal(hz,model,track+' key '+key+' bend '+bend+' header '+raw);
      reader.setFrequency(model);
      channel.advanceFrame();
      const pos=start+frame*length;
      channel.renderInto(a.subarray(pos,pos+length),b.subarray(pos,pos+length));
    }
    const boundary=bends.findIndex(v=>key+v/32<floorKey);
    assert.equal(firstDifference,boundary);
    for (const [side,actual] of [['A',a],['B',b]]) {
      const end=start+bends.length*length;
      assert.ok(t[side].length>=end);
      const mismatch=actual.subarray(0,end).findIndex((v,i)=>v!==t[side][i].value);
      if (boundary<0) assert.equal(mismatch,-1);
      else assert.ok(mismatch>=start+boundary*length && mismatch<start+(boundary+1)*length,track+' '+key+' '+side+' '+mismatch);
    }
  }
  console.log(track+' '+cases.length+' sweeps: RAM and both FIFOs checked using the Synth pitch model.');
}

assert.equal(candidates.length,1);
assert.equal(candidates[0].bits,22);
assert.equal(candidates[0].endpoint,Math.floor);
assert.equal(candidates[0].interpolate,Math.floor);

let Processor;
globalThis.AudioWorkletProcessor=class {port={postMessage(){}}};
globalThis.registerProcessor=(_,value)=>{Processor=value;};
await import('../worklet.mjs');

function playerInstrument(chip=new Mp2kInstrument()) {
  chip.setVoiceLimit(4);chip.reverbDepth=0;
  chip.sample={samples:new Int8Array(5).fill(127),rate:13379,rootKey:60,playbackRate:'fixed',
    loop:true,loopStart:0,adsr:{attack:255,decay:255,sustain:255,release:128}};
  return chip;
}
for (const bg of [0,1]) for (const request of [1,8,12,'spare']) {
  const spare=request==='spare', priority=spare ? 1 : request;
  const t=run('players-'+(bg===0?'bg-first':'fx-first')+'-'+request);
  const processor=new Processor(),chip=playerInstrument(processor.chip);
  const a=new Int8Array(t.A.length),b=new Int8Array(a.length);
  const chord=Array.from({length:spare?3:4},(_,i)=>({frame:i,id:i+1,key:48+i,track:0,priority:8,velocity:32+16*i,sound:0}));
  for (const player of [0,1]) processor.port.onmessage({data:{type:'schedule',sequence:1+player,owner:1+player,
    effect:player===1,sounds:new Map([[0,chip.sample]]),endFrame:50,
    events:player===bg ? chord : [{frame:5,id:10,key:72,track:0,priority,velocity:127,sound:0}]}});
  chip.render(a.subarray(480),b.subarray(480));
  const attacks=t.slotEvents.filter(r=>r[2]===18).map(r=>[r[1],r[3]]);
  const expected=[[0,48],[1,49],[2,50]];
  if (!spare) expected.push([3,51]);
  if (spare || (bg===1 && priority>=8)) expected.push([3,72]);
  assert.deepEqual(attacks,expected);
  assert.deepEqual(a,bytes(t,'A'));assert.deepEqual(b,bytes(t,'B'));
}
console.log('Two players: all eight BGM/SFX allocation and FIFO comparisons match.');

// Note 49 releases on update 4. Inspect its physical slot immediately before reuse.
for (const bg of [0,1]) for (const when of [5,11,12,13]) {
  const t=run('players-'+(bg===0?'bg-first':'fx-first')+'-release-'+when);
  const history=t.slotEvents.filter(r=>r[1]===1);
  const index=history.findIndex(r=>r[2]===18 && r[3]===72 && r[4]===1);
  assert.ok(index>0);
  const previous=history[index-1];
  assert.deepEqual([previous[2],previous[3],previous[5]],
    [when<12 ? 81 : 0,49,when===5 ? 127 : 1]);
  const chip=playerInstrument();
  const a=new Int8Array(t.A.length), b=new Int8Array(a.length);
  for (let frame=0;frame<=when;frame++) {
    if(frame<4) chip.noteOn(frame,bg,48+frame,8,32+16*frame);
    if(frame===4) chip.noteOff(1);
    if(frame===when) chip.noteOn(10,1-bg,72,1,127);
    const start=480+224*frame, end=frame===when?a.length:start+224;
    chip.render(a.subarray(start,end),b.subarray(start,end));
  }
  assert.deepEqual(chip.slots.map(v=>v.key),[48,72,50,51]);
  assert.deepEqual(a,bytes(t,'A'));assert.deepEqual(b,bytes(t,'B'));
}
console.log('Two players: eight key-off boundary cases match slots and both FIFOs.');

// Two concurrent releases on different player tracks at equal priority.
for (const bg of [0,1]) for(const firstOn of [0,1]) for(const firstOff of [0,1]) {
  const t=run('players-'+(bg===0?'bg-first':'fx-first')+'-pair-'+firstOn+'-'+firstOff);
  const chip=playerInstrument();
  const a=new Int8Array(t.A.length),b=new Int8Array(a.length);
  for(let frame=0;frame<=8;frame++) {
    if(frame<4) {
      const player=frame<2 ? (firstOn^frame) : frame-2;
      const key=frame<2 ? 48+player : 50+player;
      chip.noteOn(key,player^bg,key,8,(frame<2 ? 40 : 80)+16*player);
    }
    if(frame===4 || frame===6) chip.noteOff(48+(firstOff^Number(frame===6)));
    if(frame===8) chip.noteOn(72,1-bg,72,8,127);
    const pos=480+frame*224;
    chip.render(a.subarray(pos,frame===8?a.length:pos+224),b.subarray(pos,frame===8?b.length:pos+224));
  }
  const hit=t.slotEvents.findIndex(r=>r[2]===18 && r[3]===72);
  assert.ok(hit>=0);
  const chosen=t.slotEvents[hit][1];
  const higherTrack=1-bg;
  assert.equal(chosen,firstOn^higherTrack);
  for(const player of [0,1]) {
    const slot=firstOn^player;
    const before=t.slotEvents.slice(0,hit).filter(r=>r[1]===slot && r[3]===48+player);
    // Frame 7 is the last completed envelope update before the request. The
    // other slot can also be sampled at frame 8 in the probe's scan order.
    assert.ok(before.some(r=>r[2]===81 && r[5]===(player===firstOff ? 15 : 63)));
  }
  assert.equal(chip.slots[chosen].key,72);
  assert.deepEqual(a,bytes(t,'A'));assert.deepEqual(b,bytes(t,'B'));
}
console.log('Two simultaneous releases: eight onset, release and track-order permutations match both FIFOs.');

for(const [archive,track,length,start,coefficient] of [
  [klonoa,title,224,480,627],[guilty,dealer,96,224,1463]]) {
  for(const key of [67,72,79]) for(const loop of [1,2,3]) {
    const t=captureTrace(archive,track,1,'short-loop-'+loop+'-'+key,12);
    const bends=[0,32,63,-17,0];
    const hz=bends.map(b=>keyFrequency(13379*1024,key,60,b,12));
    const observed=hz.slice();
    const unusual=archive===guilty && key>=72;
    if(unusual) {
      observed[2]=6850048;
      if(key===79) observed[1]=6850048;
    }
    assert.deepEqual(t.pitch,observed.filter((v,i)=>!i || observed[i-1]!==v));
    function compareFifo(frequencies) {
      const reader=createSampleVoice(Int8Array.from([...loopWave,99]),loopWave.length-loop,frequencies[0],coefficient);
      const channel=new PcmChannel(reader,{attack:255,decay:255,sustain:255,release:128},{volume:127,pan:64});
      const a=new Int8Array(t.A.length),b=new Int8Array(a.length);
      for(let frame=0;start+frame*length<a.length;frame++) {
        reader.setFrequency(frequencies[Math.min(Math.floor(frame/2),frequencies.length-1)]);
        channel.advanceFrame();
        const pos=start+frame*length;
        channel.renderInto(a.subarray(pos,pos+length),b.subarray(pos,pos+length));
      }
      return [a,b].map((v,i)=>v.findIndex((sample,j)=>sample!==t[i?'B':'A'][j].value));
    }
    const firstMismatch=unusual ? start+(key===79?2:4)*length+1 : -1;
    assert.deepEqual(compareFifo(hz),[firstMismatch,firstMismatch],track+' model FIFO, key '+key+' loop '+loop);
    if(unusual) {
      assert.deepEqual(compareFifo(observed),[-1,-1],track+' measured pitch FIFO, key '+key+' loop '+loop);
    }
  }
}
console.log('Short loops: 18 traces checked including six Guilty Gear high-bend divergences.');

// Examine actual ROM fetches on the first anomalous bend update. At these
// speeds the driver reads a new pair for every output sample.
for(const key of [72,79]) for(const rate of [512,1024,2048,4096,8192,13379]) {
  const t=captureTrace(guilty,dealer,1,'short-loop-3-'+key+'-'+rate,12);
  const bends=[0,32,63,-17,0], critical=key===72 ? 4 : 2;
  const frequency=bends.map((bend,i)=>i===2 || (key===79 && i===1) ? rate*512 : keyFrequency(rate*1024,key,60,bend,12));
  assert.deepEqual(t.pitch,frequency.filter((v,i)=>!i || frequency[i-1]!==v));
  const reads=t.sampleReads;
  const entries=reads.flatMap((r,i)=>r[3] ? [i] : []);
  const start=entries[critical];
  assert.ok(start!==undefined && entries[critical+1]-start>=96*2);
  const wave=Int8Array.from([...loopWave,99]);
  const read=createSampleVoice(wave,4,frequency[0],1463);
  const channel=new PcmChannel(read,{attack:255,decay:255,sustain:255,release:128},{volume:127,pan:64});
  const a=new Int8Array(t.A.length),b=new Int8Array(a.length);
  let index=0,phase=0;
  for(let frame=0,pos=224;pos<a.length;frame++,pos+=96) {
    const hz=frequency[Math.min(4,Math.floor(frame/2))];
    read.setFrequency(hz);
    channel.advanceFrame();
    channel.renderInto(a.subarray(pos,pos+96),b.subarray(pos,pos+96));
    if(frame>critical) continue;
    for(let j=0;j<96;j++) {
      const step=(hz*1463)>>>0;
      if(frame===critical) {
        for(let neighbor=0;neighbor<=1;neighbor++) {
          const [offset,accumulator,increment]=reads[start+2*j+neighbor];
          assert.deepEqual([offset,accumulator,increment],[index+neighbor,phase,step]);
        }
      }
      const advance=(phase+step)>>>0;
      index+=advance>>>23;
      if(index>=7) index=4+(index-7)%3;
      phase=(advance & 0xc07fffff)>>>0;
    }
  }
  assert.deepEqual(a,bytes(t,'A'));assert.deepEqual(b,bytes(t,'B'));
}
console.log('Guilty Gear cursor: six sample rates at two keys match ROM addresses, accumulator and FIFO.');

for(let rotation=0;rotation<3;rotation++) for(const reverse of [0,1]) {
  const t=run('players-bg-first-trio-'+rotation+'-'+reverse);
  const chip=playerInstrument();
  const a=new Int8Array(t.A.length), b=new Int8Array(a.length);
  for(let frame=0;frame<=9;frame++) {
    for(let track=0;track<3;track++) {
      if(frame===(track+rotation)%3) chip.noteOn(48+track,track,48+track,8,48+16*track);
      if(frame===4+(reverse ? 2-track : track)) chip.noteOff(48+track);
    }
    if(frame===3) chip.noteOn(51,0,51,8,96);
    if(frame>=8) chip.noteOn(64+frame,2,64+frame,8,frame===8?127:110);
    const pos=480+frame*224;
    chip.render(a.subarray(pos,frame===9?a.length:pos+224),b.subarray(pos,frame===9?b.length:pos+224));
  }
  const attacks=t.slotEvents.filter(r=>r[2]===18).map(r=>[r[1],r[3]]);
  for(let track=0;track<3;track++) assert.ok(attacks.some(([slot,key])=>slot===(track+rotation)%3 && key===48+track));
  assert.deepEqual(attacks.slice(-2),[[(2+rotation)%3,72],[(1+rotation)%3,73]]);
  assert.deepEqual(a,bytes(t,'A'));assert.deepEqual(b,bytes(t,'B'));
}
console.log('Three release candidates: six physical-slot and release orders match both FIFOs.');

// The reference trace records the stored attack priority and physical slot.
for (const [pattern, priorities] of Object.entries({
  'low-first':[2,12,8], 'low-second':[12,2,8], equal:[8,8,8]
})) {
  for (let order=0; order<6; order++) for (const reverse of [0,1]) {
    const mode='players-bg-first-trio-'+order+'-'+reverse+'-'+pattern;
    const t=run(mode);
    const chip=playerInstrument();
    const a=new Int8Array(t.A.length), b=new Int8Array(a.length);
    const attacks=t.slotEvents.filter(row=>row[2]===18);
    assert.equal(attacks.length,6,mode);
    for (let frame=0; frame<=9; frame++) {
      let attack;
      for (let track=0; track<3; track++) {
        if (frame===((order<3 ? track : 2-track)+order)%3) {
          attack=48+track;
          chip.noteOn(attack,track,attack,priorities[track],48+16*track);
        }
        if (frame===4+(reverse ? 2-track : track)) chip.noteOff(48+track);
      }
      if (frame===3 || frame>=8) {
        attack=frame===3 ? 51 : 64+frame;
        chip.noteOn(attack,2,attack,8,frame===3 ? 96 : frame===8 ? 127 : 110);
      }
      const pos=480+(frame+1)*224; // Allow one update for track initialization.
      chip.render(a.subarray(pos,frame===9 ? a.length : pos+224),
                  b.subarray(pos,frame===9 ? b.length : pos+224));
      if (attack!==undefined) {
        const ref=attacks.find(row=>row[3]===attack);
        assert.ok(ref,mode+' key '+attack);
        assert.equal(ref[4],attack<=50 ? priorities[attack-48] : 8);
        assert.equal(chip.slots.findIndex(slot=>slot?.id===attack),ref[1],mode+' key '+attack);
      }
    }
    assert.deepEqual(a,bytes(t,'A'),mode);
    assert.deepEqual(b,bytes(t,'B'),mode);
  }
}
console.log('Mixed release priorities: 36 cases match physical slots and both FIFOs.');

for (const [length,short,long] of [[304,1216,1520],[448,896,1344]]) {
  const dry=run('f'+length+'-impulse'),wet=run('f'+length+'-reverb');
  const right=bytes(dry,'A'),left=bytes(dry,'B');
  for(const [input,side] of [[right,'A'],[left,'B']]) {
    const first=input.findIndex(v=>v!==0);
    assert.equal(input.filter(v=>v!==0).length,1);
    const arrivals=wet[side].flatMap((e,i)=>i>first && e.value ? [[i-first,e.value]]:[]).slice(0,2);
    assert.deepEqual(arrivals,[[short,15],[long,15]]);
  }
  new PcmReverb(64,short,long).process(right,left);
  assert.deepEqual(right,bytes(wet,'A'));assert.deepEqual(left,bytes(wet,'B'));
}
console.log('304 and 448 samples/update: both reverb taps and complete FIFO outputs match.');

const tail=captureTrace(guilty,dealer,1,'tail-48-24',36);
const channel=new PcmChannel(()=>127,{attack:64,decay:192,sustain:80,release:128},
  {volume:127,pan:64,pseudoEcho:{level:48,frames:24}});
const a=new Int8Array(tail.A.length),b=new Int8Array(a.length);
for(let pos=416;pos<a.length;pos+=96) {
  if(pos===416+6*96) channel.envelope.keyOff();
  channel.advanceFrame();channel.renderInto(a.subarray(pos,pos+96),b.subarray(pos,pos+96));
}
assert.deepEqual(a,bytes(tail,'A'));assert.deepEqual(b,bytes(tail,'B'));
assert.ok(tail.state.some(e=>(e.status&4) && e.level===48));
console.log('Guilty Gear: 24-update pseudo echo matches through silence.');

for (const [archive,track,selectorBase,ratioBase,keys,widths] of [
  [guilty,dealer,0x08743a4c,0x08743b00,[72,79,80,81],[2,6,12]],
  [klonoa,title,0x08117a74,0x08117b28,[35,36,37],[2,6]]
]) {
  const high=archive===guilty;
  const bends=high ? returnBends : [...sweepBends,...sweepBends.slice(0,-1).reverse()];
  const equivalent=new Map();
  for (const key of keys) for(const width of widths) for(const control of [false,true]) {
    const mode='lookup-'+key+'-'+width+(control?'-control':'');
    const t=captureTrace(archive,track,1,mode,60);
    assert.equal(t.lookups.length,bends.length,mode);
    for(const [i,bend] of bends.entries()) {
      const {hz,accesses}=t.lookups[i];
      const position=key+bend*width/64, lower=Math.floor(position);
      const endpoints=[];
      assert.equal(accesses.length,4,mode);
      for(let n=0;n<2;n++) {
        const selector=accesses[2*n],ratio=accesses[2*n+1];
        assert.equal(selector.width,1);
        assert.equal(selector.address,selectorBase+lower+n);
        assert.equal(ratio.width,4);
        assert.equal(ratio.address,ratioBase+4*(selector.value&15));
        const index=lower+n;
        if(high ? index>=82 : index<=35) {
          const edited=control && index===(high?82:35);
          assert.equal(selector.value,edited?0x10:0);
          assert.equal(ratio.value,0x80000000);
        }
        endpoints.push(BigInt(ratio.value) >> BigInt(selector.value>>4));
      }
      const fraction=BigInt((position-lower)*256);
      const delta=BigInt.asUintN(32,endpoints[1]-endpoints[0]);
      const scale=BigInt.asUintN(32,endpoints[0]+(delta*fraction>>8n));
      assert.equal(hz,Number((scale*BigInt(13379*1024))>>32n),mode+' bend '+bend);
      const common=position+'/'+control;
      if(equivalent.has(common)) assert.equal(hz,equivalent.get(common));
      equivalent.set(common,hz);
      if(position===(high?82:35)) assert.equal(hz,13379*(control?256:512));
    }
  }
  console.log(track+' boundary sweep and single-byte control match all pitch writes.');
}
