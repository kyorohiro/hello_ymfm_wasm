// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import factory from '../generated/ym2151_wasm.js';
import {Ym2151} from '../js/ym2151.js';
import {demoFm200, demoFm425, fm425VolumeWrites, fm425Patch, readFm425Table, auditionPatch, patchRegisterLines} from './sequencer/fm-audition.js';
import {Cps1Score} from './sequencer/score.js';
import {assembleSong} from './sequencer/assembler.js';

const source = 'TRACK FM1\nINSTR 0\nNOTE 13, 1\nINSTR 1\nNOTE 13, 1\nEND';
const options = {version:'4.25', base:0x4000, fmInstrumentTable:demoFm425};

test('two table entries change the YM2151 output for the same pitch on FM1', async () => {
  const score = Cps1Score.fromBinary(assembleSong(source, options), options);
  const module = await factory({wasmBinary:readFileSync(new URL('../generated/ym2151_wasm.wasm',import.meta.url))});
  const renders = [], pitches = [];
  for (let tick = 0; tick <= 3; tick++) {
    const rows = score.stepTick().instructions;
    if (!rows.length) continue;
    const [instrument,note] = rows;
    assert.equal(instrument.fmPatch.algorithm, tick === 0 ? 7 : 4);
    assert.equal(instrument.fmPatch.feedback, tick === 0 ? 0 : 4);
    pitches.push(note.fmPreview.writes.slice(-3));
    const chip = await Ym2151.create({moduleFactory:async () => module});
    try {
      for (const {register,value} of [...instrument.fmPatch.writes,...note.fmPreview.writes]) {
        chip.write(0,register); chip.write(1,value);
      }
      const pcm = chip.generateStereo(8192).left;
      assert.ok(pcm.some(v => v !== 0));
      renders.push(pcm.slice());
    } finally { chip.dispose(); }
  }
  assert.deepEqual(pitches[0],pitches[1]);
  assert.ok(renders[0].some((v,i) => v !== renders[1][i]));
});

test('4.25 table boundaries and per-operator register addressing', () => {
  for (const length of [0,39,41,5160]) assert.throws(() => readFm425Table(new Uint8Array(length)));
  const full = new Uint8Array(5120).fill(1);
  assert.equal(readFm425Table(full).length,128);
  full.fill(0,40,80);
  assert.equal(readFm425Table(full).length,1);
  assert.throws(() => readFm425Table(new Uint8Array(40)));
  const record = readFm425Table(demoFm425)[1];
  record[10] = 0x72;
  record[8] = 127;
  record[22] = 0x43;
  const regs = new Map([...fm425Patch(3,record).writes,...fm425VolumeWrites(3,record)].map(w => [w.register,w.value]));
  assert.equal(regs.get(0x23),0xe4);
  assert.equal(regs.get(0x63),4); // modulator wraps (16+2-13+127)
  assert.equal(regs.get(0x53),0x43);
  record[5] = 7;
  assert.equal(fm425VolumeWrites(3,record).find(w => w.register===0x63).value,127);
  assert.throws(() => new Cps1Score([{slot:'FM1',bytes:Uint8Array.of(0x17)}], {...options,version:'5.00'}));
});

test('signed instrument transpose follows the selected FM entry', () => {
  const bank = demoFm425.slice();
  bank[40] = 0xf4; // -12 semitones
  const text = source.replaceAll('NOTE 13', 'NOTE 25');
  const score = Cps1Score.fromBinary(assembleSong(text,options), {...options,fmInstrumentTable:bank});
  const first = score.stepTick().instructions[1].fmPreview.writes;
  score.stepTick(); score.stepTick();
  const second = score.stepTick().instructions[1].fmPreview.writes;
  assert.equal(first.at(-3).value - second.at(-3).value, 16);
  assert.deepEqual(first.slice(-2),second.slice(-2));
});

test('record byte 7 independently selects four key bits on FM8', async () => {
  const module = await factory({wasmBinary:readFileSync(new URL('../generated/ym2151_wasm.wasm',import.meta.url))});
  const bank = demoFm425.slice(0,40);
  const bytes = assembleSong('TRACK FM8\nINSTR 0\nNOTE 13, 1\nEND', options);
  for (let mask=0; mask<16; mask++) {
    bank[7] = 0x87 | (mask << 3); // Non-slot bits must not select the channel.
    const score = Cps1Score.fromBinary(bytes,{...options,fmInstrumentTable:bank});
    const [instrument,note] = score.stepTick().instructions;
    assert.equal(instrument.fmPatch.keyMask,mask);
    assert.deepEqual(note.fmPreview.writes.at(-1),{register:8,value:(mask<<3)|7});
    assert.equal(score.stepTick().gateReleases.length,mask ? 1 : 0);
  }

  // Enable AR on exactly one register slot. With the other three at AR=0,
  // any nonzero PCM identifies the slot actually keyed by the tested bit.
  for (let slot=0; slot<4; slot++) {
    bank.fill(0,24,28);
    bank[24+slot]=31;
    bank[8+slot*3]=0;
    const activeBits=[];
    for (const bit of [8,16,32,64]) {
      bank[7]=bit;
      const score=Cps1Score.fromBinary(bytes,{...options,fmInstrumentTable:bank});
      const [instrument,note]=score.stepTick().instructions;
      const chip=await Ym2151.create({moduleFactory:async()=>module});
      try {
        for (const {register,value} of [...instrument.fmPatch.writes,...note.fmPreview.writes]) {
          chip.write(0,register); chip.write(1,value);
        }
        if (chip.generateStereo(2048).left.some(v=>v!==0)) activeBits.push(bit);
      } finally { chip.dispose(); }
    }
    assert.deepEqual(activeBits,[[8],[32],[16],[64]][slot]);
  }
});

test('a new INSTR replaces the preceding note mask on the same track', () => {
  const bank = demoFm425.slice();
  bank[7] = 0x08;
  bank[47] = 0x40;
  const score = Cps1Score.fromBinary(assembleSong(source, options), {...options,fmInstrumentTable:bank});
  assert.deepEqual(score.stepTick().instructions[1].fmPreview.writes.at(-1), {register:8,value:8});
  assert.deepEqual(score.stepTick().gateReleases[0].write, {register:8,value:0});
  score.stepTick();
  assert.deepEqual(score.stepTick().instructions[1].fmPreview.writes.at(-1), {register:8,value:64});
});

test('1941 FM pan routes one sustained note left, centre and right with no retrigger', async () => {
  const options = {version:'2.00',base:0x4000,fmInstrumentTable:demoFm200};
  const text = 'TRACK FM3\nPAN 64\nINSTR 1\nTOGGLE_TIE\nNOTE 13, 1\nPAN 192\nREST 1\nPAN 128\nREST 1\nEND';
  const score = Cps1Score.fromBinary(assembleSong(text,options),options);
  const chip = await Ym2151.create({moduleFactory:factory, moduleOptions:{
    wasmBinary:readFileSync(new URL('../generated/ym2151_wasm.wasm',import.meta.url))}});
  let attacks = 0;
  try {
    for (let tick=0; tick<=6; tick++) {
      const frame=score.stepTick();
      assert.deepEqual(frame.gateReleases,[]);
      const writes=frame.instructions.flatMap(row=>row.fmPatch?.writes ?? row.fmPreview?.writes ?? []);
      for (const {register,value} of writes) {
        chip.write(0,register); chip.write(1,value);
        if (register===8 && (value & 120)) attacks++;
      }
      if (tick===0) assert.equal(writes[0].value,0x40);
      if (tick===3 || tick===6)
        assert.deepEqual(writes,[{register:0x22,value:tick===3 ? 0xc4 : 0x84}]);
      const {left,right}=chip.generateStereo(2048);
      // Skip the first frames on a route change (output pipeline).
      assert.equal(left.subarray(16).some(v=>v!==0),tick<6);
      assert.equal(right.subarray(16).some(v=>v!==0),tick>=3);
    }
    assert.equal(attacks,1);
  } finally { chip.dispose(); }
});

test('all FM PAN bytes during a tie and across instrument changes', () => {
  for (const early of [true,false]) {
    for (let pan=0;pan<256;pan++) {
      const score=new Cps1Score([{slot:'FM1',bytes:Uint8Array.of(
        8,0, 1,0x2d, 0x18,pan, 8,1, 0x17)}],early
        ? {version:'2.00',fmInstrumentTable:demoFm200} : options);
      score.stepTick();
      let frame;
      do { frame=score.stepTick(); } while (frame && !frame.instructions.length);
      const [command,reload]=frame.instructions;
      assert.equal(command.mnemonic,'PAN');
      assert.equal(score.getState().tracks.FM1.pan,pan);
      if (early) assert.deepEqual(command.fmPreview.writes,[{register:32,value:7|pan}]);
      else {
        assert.match(command.fmPreview.reason,/SF2CE/);
        assert.equal(command.fmPreview.writes,undefined);
      }
      assert.equal(reload.fmPatch.writes.find(w=>w.register===32).value,early ? 4|(pan&192) : 0xe4);
    }
  }
});

test('4.25 VOL latches during a held note and each attack rewrites TL before pitch', async () => {
  const module = await factory({wasmBinary:readFileSync(new URL('../generated/ym2151_wasm.wasm',import.meta.url))});
  for (const instrument of [0,1]) {
    const text = 'TRACK FM1\nVOL 127\nINSTR '+instrument+'\nTOGGLE_TIE\nNOTE 13, 1\nVOL 111\nREST 1\nNOTE 13, 1\nVOL 127\nTOGGLE_TIE\nNOTE 13, 1\nEND';
    const score = Cps1Score.fromBinary(assembleSong(text,options),options);
    const chip = await Ym2151.create({moduleFactory:async()=>module});
    const rms=[];
    try {
      for (let tick=0;tick<=9;tick++) {
        const frame=score.stepTick();
        const writes=frame.instructions.flatMap(row=>row.fmPatch?.writes ?? row.fmPreview?.writes ?? []);
        if(tick===3)assert.deepEqual(writes,[]);
        if([0,6,9].includes(tick)){
          assert.deepEqual(writes.slice(tick===0?-7:-6).map(w=>w.register),[96,104,112,120,40,48,...(tick===0?[8]:[])]);
          assert.equal(writes.slice(tick===0?-7:-6)[instrument?2:0].value,tick===6?37:21);
        }
        for(const {register,value} of writes){chip.write(0,register);chip.write(1,value);}
        const pcm=chip.generateStereo(8192).left.subarray(128);
        rms.push(Math.sqrt(pcm.reduce((sum,v)=>sum+v*v,0)/pcm.length));
      }
      assert.ok(rms[3]/rms[2]>0.9 && rms[3]/rms[2]<1.1);
      assert.ok(rms[7]/rms[2]>0.2 && rms[7]/rms[2]<0.3);
    }finally{chip.dispose();}
  }
});

test('volume latches are local and invalid operands preserve the last valid value',()=>{
  const text='TRACK FM1\nVOL 0\nVOL 255\nINSTR 1\nNOTE 13, 1\nEND\nTRACK FM2\nINSTR 1\nNOTE 13, 1\nEND';
  const rows=Cps1Score.fromBinary(assembleSong(text,options),options).stepTick().instructions;
  assert.equal(rows[1].fmPreview.reason,'Unverified FM volume');
  assert.equal(rows[3].fmPreview.writes[2].value,127);
  assert.equal(rows[5].fmPreview.writes[2].value,21);
});

test('held FM bend lowers and restores waveform frequency without another Key On', async () => {
  const text='TRACK FM1\nOCTAVE 4\nINSTR 0\nTOGGLE_TIE\nNOTE 2, 1\nBEND 128\nNOTE 2, 1\nBEND 0\nTOGGLE_TIE\nNOTE 2, 1\nEND';
  const score=Cps1Score.fromBinary(assembleSong(text,options),options);
  const chip=await Ym2151.create({moduleFactory:factory,moduleOptions:{
    wasmBinary:readFileSync(new URL('../generated/ym2151_wasm.wasm',import.meta.url))}});
  let attacks=0;
  const periods=[];
  try {
    for(let tick=0;tick<=6;tick++) {
      const frame=score.stepTick();
      const writes=frame.instructions.flatMap(row=>row.fmPatch?.writes ?? row.fmPreview?.writes ?? []);
      if(tick===3 || tick===6) assert.deepEqual(writes.map(w=>w.register),[96,104,112,120,0x28,0x30]);
      for(const {register,value} of writes) {
        chip.write(0,register); chip.write(1,value);
        if(register===8 && (value & 120)) attacks++;
      }
      const samples=chip.generateStereo(32768).left;
      let first=0,last=0,count=0;
      for(let i=129;i<samples.length;i++) if(samples[i-1]<=0 && samples[i]>0) {
        if(!count) first=i;
        last=i; count++;
      }
      assert.ok(count>32);
      periods.push((last-first)/(count-1));
    }
    assert.equal(attacks,1);
    assert.ok(Math.abs(periods[3]/periods[0] - 2**(0.5/12)) < .002);
    assert.ok(Math.abs(periods[6]/periods[0] - 1) < .002);
  } finally { chip.dispose(); }
});

test('4.25 loads operator parameter groups before TL on all eight channels',()=>{
  const record=readFm425Table(demoFm425)[0];
  for(let i=20;i<40;i++) record[i]=i;
  for(let ch=0;ch<8;ch++){
    const {writes}=fm425Patch(ch,record);
    const order=[0x20,0x40,0x48,0x50,0x58,0x80,0x88,0x90,0x98,
      0xa0,0xa8,0xb0,0xb8,0xc0,0xc8,0xd0,0xd8,0xe0,0xe8,0xf0,0xf8];
    assert.deepEqual(writes.map(w=>w.register),order.map(a=>a+ch));
    assert.deepEqual(writes.slice(1,21).map(w=>w.value),Array.from(record.slice(20)));
    assert.deepEqual(fm425VolumeWrites(ch,record).map(w=>w.value),[21,127,127,127]);
  }
});

test('4.25 grouped and slot-major writes render identical stereo for atomic batches',async()=>{
  const module=await factory({wasmBinary:readFileSync(new URL('../generated/ym2151_wasm.wasm',import.meta.url))});
  const score=Cps1Score.fromBinary(assembleSong(source,options),options);
  const frames=Array.from({length:4},()=>score.stepTick());
  async function render(legacy){
    const chip=await Ym2151.create({moduleFactory:async()=>module});
    const pcm=[];
    try{
      for(const frame of frames){
        for(const row of frame.instructions){
          let writes=row.fmPatch?.writes??row.fmPreview?.writes??[];
          if(legacy && row.fmPatch){
            const slot=a=>a===32?-1:(a&24);
            writes=[...writes].sort((a,b)=>slot(a.register)-slot(b.register)||a.register-b.register);
          }
          for(const {register,value} of writes){
            chip.write(0,register);
            chip.write(1,value);
          }
        }
        const {left,right}=chip.generateStereo(2048);
        pcm.push(left.slice(),right.slice());
      }
      return pcm;
    }finally{chip.dispose();}
  }
  const current=await render(false);
  assert.ok(current.some(channel=>channel.some(v=>v!==0)));
  assert.deepEqual(current,await render(true));
});

test('patch view decodes actual register addresses and preserves both bus orders',()=>{
  const record=readFm425Table(demoFm425)[1];
  for(let ch=0;ch<8;ch++){
    for(const writes of [[...fm425Patch(ch,record).writes,...fm425VolumeWrites(ch,record)],auditionPatch(ch,0)]){
      const [mask,...lines]=patchRegisterLines(writes,4);
      assert.equal(mask,'Slot 1 Off (OP1) · Slot 2 On (OP3) · Slot 3 Off (OP2) · Slot 4 Off (OP4)');
      const text=lines.join(' ');
      const words=Array.from(text.matchAll(/\$([0-9A-F]{2})←\$([0-9A-F]{2})/g),
        ([,r,v])=>({register:parseInt(r,16),value:parseInt(v,16)}));
      assert.deepEqual(words,writes);
      for(const [base,name] of [[64,'DT1/MUL'],[96,'TL'],[128,'KS/AR'],[160,'AM/D1R'],[192,'DT2/D2R'],[224,'D1L/RR']])
        for(let slot=0;slot<4;slot++)
          assert.ok(text.includes('S'+(slot+1)+' '+name+' $'+(base+slot*8+ch).toString(16).toUpperCase()+'←'));
    }
  }
});

test('all eight algorithms keep modulator TL fixed across every audition volume',()=>{
  const carriers=[[3],[3],[3],[3],[2,3],[1,2,3],[1,2,3],[0,1,2,3]];
  const record=demoFm425.slice(0,40);
  const base=[16,24,32,40];
  for(let slot=0;slot<4;slot++) record[8+slot*3]=base[slot]-16;
  for(let alg=0;alg<8;alg++){
    record[5]=0x38|alg;
    for(let volume=0;volume<=127;volume++){
      const levels=base.map((tl,slot)=>({
        register:0x67+8*slot,
        value:carriers[alg].includes(slot)?Math.min(127,tl+130-volume):tl
      }));
      const patch=fm425Patch(7,record,0x80,volume);
      assert.deepEqual(patch.writes[0],{register:0x27,value:0xb8|alg});
      assert.equal(patch.writes.length,21);
      assert.deepEqual(fm425VolumeWrites(7,record,volume),levels);
    }
  }
});

test('4.25 key-dependent TL follows transposition and keeps register slot order',()=>{
  const bank=demoFm425.slice(0,40);
  for(let slot=0;slot<4;slot++)bank.set([0,[0,1,8,15][slot],0],8+3*slot);
  const text='TRACK FM1\nINSTR 0\nVOL 127\nOCTAVE 3\nNOTE 1, 1\nTRANSPOSE 12\nNOTE 1, 1\nEND';
  const score=Cps1Score.fromBinary(assembleSong(text,options),{...options,fmInstrumentTable:bank});
  const attacks=[];
  while(!score.ended)for(const row of score.stepTick().instructions){
    if(row.mnemonic==='NOTE')attacks.push(row.fmPreview.writes.slice(0,4).map(w=>w.value));
  }
  assert.deepEqual(attacks,[[19,19,24,28],[19,19,26,33]]);
});

test('SF2CE $19 weights each operator on the next note and leaves OKI alone',()=>{
  const record=demoFm425.slice(0,40);
  record[5]=8;
  for(let i=0;i<4;i++) record.set([0,0,[0x70,0x30,0,0x70][i]],8+3*i);
  const opts={...options,fmInstrumentTable:record};
  const bytes=assembleSong(`TRACK FM1
INSTR 0
VOL 96
TL_BIAS 0
NOTE 13, 1
TL_BIAS 255
NOTE 13, 1
END
TRACK OKI1
TL_BIAS 17
REST 1
END`,opts);
  const score=Cps1Score.fromBinary(bytes,opts);
  const levels=[];
  while(!score.ended){
    const frame=score.stepTick();
    assert.equal(frame.fault,null);
    for(const row of frame.instructions){
      if(row.mnemonic==='NOTE') levels.push(row.fmPreview.writes.slice(0,4).map(w=>w.value));
    }
  }
  assert.deepEqual(levels,[[29,21,16,63],[3,11,16,37]]);
  assert.equal(score.getState().tracks.OKI1.tlBias,null);
  score.reset();
  assert.equal(score.getState().tracks.FM1.tlBias,127);
  for(const v of [60,63,64,67,188,195])
    assert.deepEqual(fm425VolumeWrites(0,record,96,0,v).map(w=>w.value),[16,16,16,50]);
  assert.throws(()=>assembleSong('TRACK FM1\nTL_BIAS 1\nEND',{version:'2.00',base:0}),/TL_BIAS/);
});

test('SF2CE master attenuates carriers independently of TL bias and VOL',()=>{
  const record=demoFm425.slice(0,40);
  record[5]=4;
  for(let i=0;i<4;i++) record.set([0,0,0x70],8+3*i);
  const levels=(m,v=127,b=127)=>fm425VolumeWrites(0,record,v,12,b,m).map(w=>w.value);
  assert.deepEqual(levels(127),[3,3,6,6]);
  assert.deepEqual(levels(64),[3,3,69,69]);
  assert.deepEqual(levels(64,96,0),[29,29,126,126]);
  for(const m of [0,1,128,200,255]) assert.deepEqual(levels(m),[3,3,127,127]);
});

test('SF2CE master follows execution order, survives stepping and resets with score',()=>{
  const record=demoFm425.slice(0,40);
  record[5]=7;
  for(let i=0;i<4;i++) record.set([0,0,0],8+3*i);
  const opts={...options,fmInstrumentTable:record};
  const bytes=assembleSong(`TRACK FM1
INSTR 0
NOTE 13, 1
NOTE 13, 1
END
TRACK FM3
INSTR 0
NOTE 13, 1
NOTE 13, 1
END
TRACK OKI2
MASTER_VOL 64
REST 2
END`,opts);
  const score=Cps1Score.fromBinary(bytes,opts);
  for(const step of ['stepTick','stepInstruction']){
    score.reset();
    const levels=[];
    while(!score.ended){
      const frame=score[step]();
      assert.equal(frame.fault,null);
      for(const row of frame.instructions){
        if(row.mnemonic==='NOTE') levels.push([row.slot,row.fmPreview.writes[0].value]);
        if(row.mnemonic==='MASTER_VOL') assert.equal(row.fmPreview,undefined);
      }
    }
    assert.deepEqual(levels,[['FM1',19],['FM3',82],['FM1',82],['FM3',82]]);
  }
});

test('SF2CE refreshes TL on tied notes even without a pitch change or another Key On',()=>{
  const record=demoFm425.slice(0,40);
  record[5]=7;
  for(let i=0;i<4;i++) record.set([0,0,0x70],8+3*i);
  const opts={...options,fmInstrumentTable:record};
  const bytes=assembleSong(`TRACK FM1
INSTR 0
TOGGLE_TIE
NOTE 13, 1
VOL 96
NOTE 13, 1
TL_BIAS 0
NOTE 17, 1
MASTER_VOL 64
TOGGLE_TIE
NOTE 17, 1
END`,opts);
  const score=Cps1Score.fromBinary(bytes,opts);
  const notes=[];
  while(!score.ended){
    const frame=score.stepTick();
    assert.equal(frame.fault,null);
    for(const row of frame.instructions)
      if(row.mnemonic==='NOTE') notes.push(row.fmPreview.writes);
  }
  assert.deepEqual(notes.map(w=>w[0].value),[6,37,63,126]);
  assert.deepEqual(notes.map(w=>w.some(r=>r.register===8)),[true,false,false,false]);
});
