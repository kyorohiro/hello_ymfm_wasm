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
    if (frame===(order==='second'?4:0)) chip.noteOn(1,0,60,8,127);
    if (order==='switch') {
      if (frame===4) chip.trackSamples[0]=chip.trackSamples[1];
      if (frame===10) chip.noteOn(3,0,60,8,127);
    } else if (frame===(order==='first'?4:0)) chip.noteOn(2,1,72,8,127);
    if (frame===(order==='second'?12:8)) chip.noteOff(1);
    if (order!=='switch' && frame===(order==='first'?12:8)) chip.noteOff(2);
    chip.advance();
    if (chip.square && chip.square!==previous) observed.push(chip.square.duty);
    previous=chip.square;
  }
  assert.deepEqual(observed,duties);
}
console.log('PSG output edges, gate duration, track contention and held program changes match.');

for (const order of ['duet','first','second','together','kit']) {
  const kit=order==='kit';
  const duet=order==='duet' || kit;
  const mode=kit ? 'kit-square-duet' : (duet?'square1':'square2')+'-60-0-'+order;
  const trace=execFileSync(process.execPath,[capture,archive,'01b Title.minigsf','28','1',mode],
    {encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim().split('\n').map(row=>row.split(','));
  const writes=trace.filter(r=>r[1]==='Q');
  const start=Number(writes.find(r=>['2','8'].includes(r[2]))[0]);
  const chip=new Mp2kInstrument({trackPresetsOnly:true});
  chip.trackSamples[0]={type:duet?'square1':'square2',duty:0};
  chip.trackSamples[1]={type:'square2',duty:3};
  if (kit) chip.trackSamples[0]={keys:{
    62:{playKey:60,sample:{type:'square1',duty:0}},
    64:{playKey:67,sample:{type:'square2',duty:3}}
  }};
  const notes=[[],[]],gates=[[],[]],previous=[null,null];
  const late=order==='first' || duet;
  for (let f=0;f<14;f++) {
    if (f===(order==='second'?4:0)) chip.noteOn(1,0,kit?62:60,8,127);
    if (f===(late?4:0)) chip.noteOn(2,kit?0:1,kit?64:72,8,127);
    if (f===(order==='second'?12:8)) {
      if (kit) chip.releaseNotes(0,0,62);
      else chip.noteOff(1);
    }
    if (f===(late?12:8)) {
      if (kit) chip.releaseNotes(0,0,64);
      else chip.noteOff(2);
    }
    chip.advance();
    chip.squares.forEach((v,i)=>{
      if (!!v!==!!previous[i]) gates[i].push([f,v?15:0]);
      if (v && v!==previous[i]) notes[i].push([f,v.duty,2048-Math.round(131072/v.hz)]);
      previous[i]=v;
    });
  }
  for (let i=0;i<2;i++) {
    const dutyAddr=i===0?2:8;
    const ref=[];
    writes.forEach((r,j)=>{
      if (+r[2]!==dutyAddr) return;
      assert.equal(+writes[j+1][2],i===0 ? 4 : 12);
      assert.equal(+writes[j+2][2],i===0 ? 5 : 13);
      ref.push([Math.round((+r[0]-start)/280896),+r[3]>>6,+writes[j+1][3]+256*(+writes[j+2][3]&7)]);
    });
    assert.deepEqual(notes[i],ref,mode+' note writes');
    const levels=trace.filter(r=>r[1]===(i===0?'V':'H') && +r[0]>0).map(r=>[
      Math.round((+r[0]/48000*clockHz-start)/280896),+r[3]]);
    assert.deepEqual(gates[i],levels,mode+' output levels');
  }
}
console.log('Independent Square 1/2 gates and Square 2 track contention match SkyEmu.');
