// SPDX-License-Identifier: BSD-3-Clause
import {Mp2kInstrument,clockHz} from '../instrument.mjs';
import {SquareOutput} from '../pcm-square.mjs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const archive=process.argv[2];
if (!archive) throw Error('Pass the Klonoa GSF ZIP path');
const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
for (const [key,period] of [[48,1046],[60,1547],[72,1797]]) {
  for (const duty of [0,1,2,3]) {
    const trace=execFileSync(process.execPath,[capture,archive,'01b Title.minigsf','28','1','square1-'+key+'-'+duty],
      {encoding:'utf8',stdio:['ignore','pipe','pipe']});
    const lines=trace.trim().split('\n');
    const writes=lines.filter(line=>line.includes(',Q,')).map(line=>{
      const [clock,event,address,value]=line.split(',');
      assert.equal(event,'Q');
      return {clock:Number(clock),address:Number(address),value:Number(value)};
    });
    const onset=writes.findIndex(w=>w.address===2);
    assert.ok(onset>=0);
    const note=writes.slice(onset);
    assert.deepEqual(note.map(w=>[w.address,w.value]),[
      [2,duty<<6],[4,period&255],[5,period>>8],[3,0xf8],[5,0x80|(period>>8)],[3,8],[5,0x80],
    ]);
    assert.equal(Math.round((note[6].clock-note[4].clock)/280896),8);
    const edges=lines.filter(line=>line.includes(',Y,')).map(line=>line.split(',').map(Number));
    const rate=edges[0][2];
    const chip=new Mp2kInstrument({trackPresetsOnly:true}),osc=new SquareOutput();
    chip.trackSamples[0]={type:'square1',duty};
    chip.noteOn(1,0,key,8,127);
    const phaseEdges=[];
    let elapsed=0,last=0;
    for (let frame=0;frame<9;frame++) {
      if (frame===8) chip.noteOff(1);
      chip.advance();
      const end=Math.round((frame+1)*280896*rate/clockHz);
      for (;elapsed<end;elapsed++) {
        const sign=Math.sign(osc.next(chip.square,rate));
        if (sign!==last) phaseEdges.push([elapsed,sign]);
        last=sign;
      }
    }
    assert.equal(edges[0][3],-1);
    assert.equal(edges.at(-1)[3],0);
    // The reference accounts for driver execution before the register writes.
    assert.ok(Math.abs(edges.at(-1)[0]-edges[0][0]-phaseEdges.at(-1)[0])<rate/1000);
    for (let j=0;j<phaseEdges.length-4;j++) {
      assert.equal(phaseEdges[j][1],edges[j][3]);
      assert.ok(Math.abs(phaseEdges[j][0]-(edges[j][0]-edges[0][0]))<=2,'pulse edge '+j);
    }
  }
}
console.log('MP2K square 1: 3 keys × 4 duties, period, gate and release writes match.');

for (const [order,expected] of [['first',[0]],['second',[3,0]],['together',[0]],['switch',[0,3]]]) {
  const trace=execFileSync(process.execPath,[capture,archive,'01b Title.minigsf','28','1','square1-60-0-'+order],
    {encoding:'utf8',stdio:['ignore','pipe','pipe']});
  const duties=trace.split('\n').filter(line=>line.includes(',Q,2,')).map(line=>Number(line.split(',')[3])>>6);
  assert.deepEqual(duties,expected);
  const chip=new Mp2kInstrument({trackPresetsOnly:true});
  chip.trackSamples[0]={type:'square1',duty:0};
  chip.trackSamples[1]={type:'square1',duty:3};
  const observed=[];
  let previous;
  for (let frame=0;frame<14;frame++) {
    if (frame===(order==='second'?4:0)) chip.noteOn(1,0,60);
    if (order==='switch') {
      if (frame===4) chip.trackSamples[0]=chip.trackSamples[1];
      if (frame===10) chip.noteOn(3,0,60);
    } else if (frame===(order==='first'?4:0)) chip.noteOn(2,1,72);
    if (frame===(order==='second'?12:8)) chip.noteOff(1);
    if (order!=='switch' && frame===(order==='first'?12:8)) chip.noteOff(2);
    chip.advance();
    if (chip.square && chip.square!==previous) observed.push(chip.square.duty);
    previous=chip.square;
  }
  assert.deepEqual(observed,duties);
}
console.log('PSG output edges, gate duration, track contention and held program changes match.');
