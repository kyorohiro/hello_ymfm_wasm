// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {assembleTrack} from './sequencer/assembler.js';
import {fmBasePitch} from './sequencer/fm-note.js';
import {trackFields} from './sequencer/inspection.js';
import {Cps1Track} from './sequencer/track.js';

function makeTrack(source, version = '4.25') {
  const options = {version, base: 0x4000};
  return new Cps1Track(assembleTrack(source, options), options);
}

test('assembled phrase repeats with independent instruction and tick stepping', () => {
  for (const version of ['4.25','5.00']) {
    const track = makeTrack('INSTR 2\nGATE 128\nriff:\nNOTE 3, 3\nLOOP 0, 2, riff\nEND', version);
    assert.equal(track.advanceTick(), false);
    track.stepInstruction();
    track.stepInstruction();
    for (const remaining of [2,1,0]) {
      assert.equal(track.stepInstruction().pc, 0x4004);
      assert.equal(track.getState().wait, 12);
      assert.equal(track.getState().gate, 6);
      for (let i = 1; i <= 12; i++) {
        assert.equal(track.stepInstruction(), null);
        assert.equal(track.advanceTick(), true);
        assert.equal(track.getState().gate, Math.max(6-i, 0));
      }
      assert.equal(track.stepInstruction().mnemonic, 'LOOP');
      assert.equal(track.getState().loops[0]?.remaining ?? 0, remaining);
    }
    assert.equal(track.stepInstruction().mnemonic, 'END');
    assert.equal(track.getState().tick, 36);
    assert.equal(track.stepInstruction(), null);
    track.reset();
    assert.equal(track.getState().pc, 0x4000);
    assert.equal(track.getState().instrument, null);
  }
});

test('5.02 loop break restores the persistent table before NEXT_TABLE', () => {
  const track = makeTrack('again:\nLOOP_BREAK 2, $20, done\nLOOP 2, 1, again\ndone:\nNEXT_TABLE\nREST 3\nREST 3\nEND','5.02');
  const names = Array.from({length:5}, () => track.stepInstruction().mnemonic);
  assert.deepEqual(names,['LOOP_BREAK','LOOP','LOOP_BREAK','NEXT_TABLE','REST']);
  assert.equal(track.getState().wait,84);
  assert.equal(track.getState().gate,0);
  assert.equal(track.getState().noteFlags,0x20);
  assert.deepEqual(track.getState().loops,[null,null,null,null]);
  for (let i=0; i<84; i++) track.advanceTick();
  track.stepInstruction();
  assert.equal(track.getState().wait,8);
});

test('faults preserve current PC; a zero-wait jump is single-steppable', () => {
  for (const [source, msg] of [['DB $1B, 0', /unknown/], ['DB 5, 0', /truncated/]]) {
    const track = makeTrack(source);
    const before = track.getState();
    assert.throws(() => track.stepInstruction(), msg);
    assert.deepEqual(track.getState(),before);
  }
  const track = makeTrack('a:\nGOTO a');
  for (let i=0;i<4;i++) assert.equal(track.stepInstruction().pc,0x4000);
  const outside = makeTrack('GOTO $1234');
  outside.stepInstruction();
  assert.throws(() => outside.stepInstruction(), /1234.*outside/);
});

test('3.50 resumes immediately after zero duration and reuses the counter at a different PC', () => {
  const track = makeTrack('NEXT_TABLE\nREST 1\nGOTO second\nfirst:\nLOOP 0, 1, first\nsecond:\nLOOP 0, 2, first','3.50');
  track.stepInstruction();
  track.stepInstruction();
  assert.equal(track.advanceTick(), false);
  track.stepInstruction();
  track.stepInstruction();
  assert.equal(track.getState().loops[0].counter,2);
  track.stepInstruction();
  assert.equal(track.getState().loops[0].counter,1);
  assert.equal(track.stepInstruction().fetchCount,2);
  assert.equal(track.getState().loops[0],null);
});

test('zero count falls through and an inner slot can restart on every outer pass',()=>{
  const version='2.00';
  const track=makeTrack(`zero:
LOOP 0, 0, zero
outer:
inner:
LOOP 1, 1, inner
LOOP 2, 1, outer
END`,version);
  const counters=[];
  for(let i=0;i<8;i++){
    track.stepInstruction();
    counters.push(track.getState().loops.map(loop=>loop?.remaining??0).join(''));
  }
  assert.deepEqual(counters,['0000','0100','0000','0010','0110','0010','0000','0000'],version);
  assert.ok(track.ended);
});

test('all break slots clear at raw count one and merge flags',()=>{
  for(const version of ['2.00','3.50','4.25','5.00','5.02']){
    for(let slot=0;slot<4;slot++){
      const track=makeTrack(`OCTAVE 5
TOGGLE_TIE
again:
LOOP_BREAK ${slot}, $20, done
LOOP ${slot}, 2, again
done:
NOTE 17, 1
END`,version);
      track.stepInstruction();
      track.stepInstruction();
      const measured=['2.00','3.50','4.25'].includes(version);
      for(const remaining of (version==='2.00' ? [null,2] : [null,2,1])){
        assert.equal(track.getState().loops[slot]?.remaining??null,remaining);
        assert.equal(track.stepInstruction().mnemonic,'LOOP_BREAK');
        if(remaining===(version==='2.00'?2:1)) break;
        assert.equal(track.getState().noteFlags,measured?0x40:0x45);
        assert.equal(track.stepInstruction().mnemonic,'LOOP');
      }
      assert.equal(track.getState().loops[slot],null);
      assert.equal(track.getState().noteFlags,measured?0x20:0x25);
      assert.equal(track.stepInstruction().mnemonic,'NOTE');
      assert.equal(track.getState().wait,2);
    }
  }
});

test('every leading byte executes one step or faults without consuming an unknown command',()=>{
  const operands=new Map([[0x06,'gateFactor'],[0x07,'volume'],[0x08,'instrument'],[0x0a,'globalTransposeRaw'],
    [0x0b,'transposeRaw'],[0x0c,'bendRaw'],[0x0d,'portamentoRate'],[0x18,'pan'],[0x1a,'masterVolume']]);
  for(const version of ['2.00','3.50','4.25','5.00','5.02']){
    const relative=version.startsWith('5.');
    for(let op=0;op<256;op++){
      const context=version+' $'+op.toString(16);
      const branch=op>=0x0e && op<=0x16;
      const target=relative?[255,op===0x16?253:252]:[0x40,0];
      const bytes=branch?[op,...(op===0x16?[]:[2]),...target]:[op,5,6];
      const track=new Cps1Track(Uint8Array.from(bytes),{version,base:0x4000});
      if(version==='2.00' ? op>=0x1a && op<0x20 : !relative && op>=0x1b && op<0x20){
        const before=track.getState();
        assert.throws(()=>track.stepInstruction(),/unknown instruction/,context);
        assert.deepEqual(track.getState(),before,context);
        continue;
      }
      const row=track.stepInstruction();
      const state=track.getState();
      assert.equal(row.bytes[0],op,context);
      const taken=(op>=0x0e && op<=0x11)||op===0x16;
      assert.equal(state.pc,0x4000+(taken?0:row.bytes.length),context);
      assert.equal(state.ended,op===0x17,context);
      if(op<5) assert.equal(state.noteFlags,[32,64,16,8,5][op],context);
      if(op===5) assert.equal(state.tempoRaw,0x0506,context);
      if(op===9) assert.equal(state.fmOctave ?? state.noteFlags,5,context);
      if(operands.has(op)) assert.equal(state[operands.get(op)],
        op===0x18 && (relative || version==='3.50')?null:5,context);
      if(op>=0x0e && op<=0x11) assert.equal(state.loops[op-0x0e].remaining,2,context);
      if(op>=0x20){
        const duration=[0,3,6,12,24,48,96,192][op>>5];
        assert.equal(state.noteCode,(op&31)||null,context);
        assert.equal(state.wait,duration,context);
        assert.equal(state.gate,0,context);
      }
    }
  }
});

test('1941 skips a literal byte and faults at the first out-of-table opcode',()=>{
  const track=makeTrack('SKIP_BYTE $17\nDB $1A','2.00');
  const before=track.getState();
  assert.deepEqual(track.stepInstruction().bytes,[0x19,0x17]);
  assert.deepEqual(track.getState(),{...before,pc:0x4002});
  assert.throws(()=>track.stepInstruction(),/unknown instruction/);
  assert.equal(track.getState().pc,0x4002);
  assert.throws(()=>makeTrack('MASTER_VOL 1','2.00'),/MASTER_VOL/);
  assert.throws(()=>makeTrack('SKIP_BYTE 1','4.25'),/SKIP_BYTE/);
  assert.deepEqual(makeTrack('MASTER_VOL 1').stepInstruction().bytes,[0x1a,1]);
});

test('active slots follow the RAM byte across PCs, including a smaller operand',()=>{
  for(const [version,expected] of [['2.00',[1,2,3]],['3.50',[4,3,2]],['4.25',[4,3,2]],['5.00',[4,3,2]],['5.02',[4,3,2]]]){
    const track=makeTrack('LOOP 0, 4, a\na:\nLOOP 0, 4, b\nb:\nLOOP 0, 1, c\nc:\nEND',version);
    for(const counter of expected){
      track.stepInstruction();
      assert.equal(track.getState().loops[0].counter,counter);
    }
    track.reset();
    assert.equal(track.getState().loops[0],null);
  }
});

test('all four loop slots nest independently on measured revisions',()=>{
  for(const version of ['2.00','3.50','4.25','5.00','5.02']){
    const track=makeTrack('inner:\nLOOP 0, 1, inner\nLOOP 1, 1, inner\nLOOP 2, 1, inner\nLOOP 3, 1, inner\nEND',version);
    for(let i=1;i<=30;i++){
      assert.equal(track.stepInstruction().mnemonic,'LOOP');
      if(i===26)assert.deepEqual(track.getState().loops.map(l=>l?.counter??0),[1,1,1,1]);
    }
    assert.deepEqual(track.getState().loops,[null,null,null,null]);
    assert.equal(track.stepInstruction().mnemonic,'END');
  }
});

test('LOOP_BREAK keeps the FM octave independent of flags and consumes NEXT_TABLE once',()=>{
  for(const version of ['2.00','4.25']){
    const track=makeTrack(`OCTAVE 3
LOOP 0, 1, setup
setup:
NOTE_STATE $7D
LOOP_BREAK 0, $20, notes
END
notes:
NOTE 2, 2
NOTE 2, 2
END`,version);
    for(let i=0;i<4;i++)track.stepInstruction();
    assert.equal(track.getState().noteFlags,0x35);
    assert.equal(track.stepInstruction().durationTicks,9);
    const state=track.getState();
    assert.equal(state.noteFlags,0x24);
    assert.equal(trackFields(state,0)['Octave offset'],36);
    assert.equal(fmBasePitch(state,0),36*64);
    while(track.advanceTick()){}
    assert.equal(track.stepInstruction().durationTicks,4);
  }
});

test('FM octave offset wraps at one byte and the two-octave toggle is independent',()=>{
  for(const version of ['2.00','4.25']){
    const track=makeTrack('OCTAVE 255\nTOGGLE_OCTAVE\nOCTAVE 3\nEND',version);
    for(const offset of [244,268,60]){
      track.stepInstruction();
      assert.equal(trackFields(track.getState(),0)['Octave offset'],offset);
    }
  }
});

test('break tie flag, pending attack and rest bit follow measured FM and OKI RAM',()=>{
  for(const version of ['2.00','4.25'])for(const slot of ['FM1','OKI1']){
    const options={version,slot,base:0x8100};
    const track=new Cps1Track(assembleTrack(`LOOP 0, 1, setup
setup:
NOTE_STATE $20
LOOP_BREAK 0, $48, notes
notes:
NOTE 2, 2
NOTE 2, 2
REST 2
END`,options),options);
    for(let i=0;i<3;i++)track.stepInstruction();
    assert.equal(track.getState().noteFlags,0x48);
    const earlyOki=slot==='OKI1' && version==='2.00';
    for(const flags of earlyOki?[0x88,0x08,0x09]:[0xc8,0xc8,0xc9]){
      assert.equal(track.stepInstruction().durationTicks,6);
      assert.equal(track.getState().noteFlags,flags);
      while(track.advanceTick()){}
    }
  }
});

test('3.50 skips PAN, latches $19 and has no control entries past $1A',()=>{
  const track=makeTrack('PAN 64\nTL_BIAS 54\nDB $1B, $17','3.50');
  track.stepInstruction();
  assert.equal(track.getState().pan,null);
  assert.equal(track.stepInstruction().bytes[0],0x19);
  assert.equal(track.getState().tlBias,54);
  assert.throws(()=>track.stepInstruction(),/unknown/);
  assert.equal(track.getState().pc,0x4004);
  assert.throws(()=>makeTrack('VIB_RATE 1','3.50'),/unavailable/);
});

test('5.x preserves each skipped opcode and stores software modulation operands',()=>{
  for(const version of ['5.00','5.02']){
    const track=makeTrack('PAN 64\nSKIP_BYTE 23\nMASTER_VOL 1\nVIB_DEPTH 255\nSKIP_1C 23\nVIB_RATE 54\nVIB_FLAGS 195\nSKIP_1F 23\nVIB_FLAGS 54\nEND',version);
    for(let op=0x18;op<=0x1f;op++){
      const row=track.stepInstruction();
      assert.equal(row.bytes[0],op);
      assert.deepEqual([...assembleTrack(row.mnemonic+' '+row.operands[0],{version})],row.bytes);
    }
    track.stepInstruction();
    const state=track.getState();
    assert.equal(state.pan,null);
    assert.equal(state.vibratoIndex,127);
    assert.equal(state.vibratoRate,54);
    assert.equal(state.vibratoFlags,246);
    assert.equal(trackFields(state)['Vibrato rate'],54);
    assert.equal(track.stepInstruction().mnemonic,'END');
    track.reset();
    assert.equal(track.getState().vibratoRate,null);
  }
});

test('3.50 and later LOOP zero keeps branching with revision-specific break reads',()=>{
  for(const version of ['3.50','4.25','5.00','5.02'])for(const slot of ['FM1','OKI1']){
    for(let i=0;i<4;i++){
      const relative=version.startsWith('5.');
      const bytes=Uint8Array.of(0x12+i,8,0,relative?4:8,0x0e+i,0,...(relative?[0xff,0xf8]:[0,0]),0x17);
      const track=new Cps1Track(bytes,{version,slot});
      for(let turn=0;turn<3;turn++){
        assert.equal(track.stepInstruction().fetchCount,relative?1:2);
        assert.equal(track.stepInstruction().target,0);
        assert.equal(track.getState().pc,0);
        assert.equal(track.getState().loops[i],null);
      }
      bytes[5]=1;
      const once=new Cps1Track(bytes,{version,slot});
      once.stepInstruction();
      once.stepInstruction();
      assert.equal(once.getState().loops[i].counter,1);
      assert.equal(once.stepInstruction().fetchCount,undefined);
      assert.equal(once.getState().pc,8);
      assert.equal(once.getState().noteFlags,8);
      assert.equal(once.getState().loops[i],null);
    }
  }
});

test('5.x combined duration flags select table 3 for one event on both chips',()=>{
  const waits=[36,60,84,36,60,84,108];
  for(const version of ['5.00','5.02'])for(const slot of ['FM1','OKI1']){
    for(const setup of [[4,0x30],[0,2],[2,0],[9,0x30]]){
      for(const pitch of [0,13])for(const [i,ticks] of waits.entries()){
        const bytes=Uint8Array.of(...setup,32*(i+1)+pitch,0x60);
        const track=new Cps1Track(bytes,{version,slot});
        while(track.getState().pc<setup.length)track.stepInstruction();
        assert.equal(trackFields(track.getState())['Next table'],3);
        const row=track.stepInstruction();
        assert.equal(row.durationTable,3);
        assert.equal(track.wait,ticks);
        assert.equal(track.getState().noteFlags,0x20);
        assert.equal(trackFields(track.getState())['Next table'],'Off');
        for(let j=0;j<ticks;j++)track.advanceTick();
        assert.equal(track.stepInstruction().durationTicks,8);
      }
    }
  }
});
