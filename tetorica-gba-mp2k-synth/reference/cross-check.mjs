// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {captureTrace} from './trace.mjs';
import {loopWave,loopStart,sweepBends} from './stimulus.mjs';
import {keyFrequency,createSampleVoice} from '../pcm-voice.mjs';
import {Mp2kInstrument} from '../instrument.mjs';
import {PcmChannel} from '../pcm-channel.mjs';
import {PcmReverb} from '../pcm-reverb.mjs';

const [klonoa,guilty]=process.argv.slice(2);
if (!guilty) throw Error('Pass Klonoa and Guilty Gear GSF ZIP paths');
const title='01b Title.minigsf', dealer='01 Soul Dealer.minigsf';
const bytes=(trace,side)=>Int8Array.from(trace[side],e=>e.value);
const run=(mode)=>captureTrace(klonoa,title,1,mode,36);

for (const [archive,track,length,start,divider,floorKey] of [
  [klonoa,title,224,480,1254,36],[guilty,dealer,96,224,2926,35]]) {
  for (let key=33;key<=40;key++) {
    const t=captureTrace(archive,track,1,'sweep-'+key,36);
    const timer=[...t.readIntervals].sort((a,b)=>b[1]-a[1])[0][0];
    assert.equal(timer,divider);
    const first=t.pitchClocks[0];
    const changes=new Map(t.pitchClocks.map((clk,i)=>[Math.round((clk-first)/280896),t.pitch[i]]));
    const reader=createSampleVoice(Int8Array.from([...loopWave,99]),loopStart,1,divider/2);
    const channel=new PcmChannel(reader,{attack:255,decay:255,sustain:255,release:128},{volume:127,pan:64});
    const a=new Int8Array(t.A.length),b=new Int8Array(a.length);
    let hz,firstDifference=-1;
    const rounding=[];
    for (const [frame,bend] of sweepBends.entries()) {
      hz=changes.get(frame) ?? hz;
      const model=keyFrequency(13379*1024,key,60,bend);
      
      const outside=key+bend/32<floorKey;
      if (outside) {
        assert.ok(hz>60000);
        if(firstDifference<0) firstDifference=frame;
      } else if(hz!==model) {
        rounding.push([bend,hz,model]);
      }
      reader.setFrequency(outside ? model : hz);
      channel.advanceFrame();
      const pos=start+frame*length;
      channel.renderInto(a.subarray(pos,pos+length),b.subarray(pos,pos+length));
    }
    const expectedRounding=key===39 ? [[-17,3858,3859]] : key===40 ? [[-49,3858,3859]] : [];
    assert.deepEqual(rounding,expectedRounding);
    const boundary=sweepBends.findIndex(v=>key+v/32<floorKey);
    assert.equal(firstDifference,boundary);
    for (const [side,actual] of [['A',a],['B',b]]) {
      const end=start+sweepBends.length*length;
      assert.ok(t[side].length>=end);
      const mismatch=actual.subarray(0,end).findIndex((v,i)=>v!==t[side][i].value);
      if (boundary<0) assert.equal(mismatch,-1);
      else assert.ok(mismatch>=start+boundary*length && mismatch<start+(boundary+1)*length,track+' '+key+' '+side+' '+mismatch);
    }
  }
  console.log(track+' keys 33–40, 65 bends each: RAM and first divergent FIFO update checked.');
}

for (const bg of [0,1]) for (const request of [1,8,12,'spare']) {
  const spare=request==='spare', priority=spare ? 1 : request;
  const t=run('players-'+(bg===0?'bg-first':'fx-first')+'-'+request);
  const chip=new Mp2kInstrument();
  chip.setVoiceLimit(4);chip.reverbDepth=0;
  chip.sample={samples:new Int8Array(5).fill(127),rate:13379,rootKey:60,playbackRate:'fixed',
    loop:true,loopStart:0,adsr:{attack:255,decay:255,sustain:255,release:128}};
  const a=new Int8Array(t.A.length),b=new Int8Array(a.length);
  for (let frame=0;frame<=5;frame++) {
    if (frame<(spare ? 3 : 4)) chip.noteOn(frame,bg,48+frame,8,32+16*frame);
    if (frame===5) chip.noteOn(10,1-bg,72,priority,127);
    const start=480+frame*224,end=frame===5?a.length:start+224;
    chip.render(a.subarray(start,end),b.subarray(start,end));
  }
  const attacks=t.slotEvents.filter(r=>r[2]===18).map(r=>[r[1],r[3]]);
  const expected=[[0,48],[1,49],[2,50]];
  if (!spare) expected.push([3,51]);
  if (spare || (bg===1 && priority>=8)) expected.push([3,72]);
  assert.deepEqual(attacks,expected);
  assert.deepEqual(a,bytes(t,'A'));assert.deepEqual(b,bytes(t,'B'));
}
console.log('Two players: all eight BGM/SFX allocation and FIFO comparisons match.');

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
