import test from 'node:test';
import assert from 'node:assert/strict';
import {createOpnAdpcmMonitor, writeOpnAdpcm, opnAdpcmRows} from './opn_adpcm_monitor.js';

test('ADPCM-A retriggers flash only selected channels and preserve programmed addresses', () => {
  const state = createOpnAdpcmMonitor();
  assert.equal(writeOpnAdpcm(state, 1, 0x30, 0xff, 1), false);
  writeOpnAdpcm(state, 1, 0x1d, 0x12, 2);
  writeOpnAdpcm(state, 1, 0x15, 0x34, 3);
  writeOpnAdpcm(state, 1, 0, 0x21, 10);
  writeOpnAdpcm(state, 1, 0, 0x20, 20);
  assert.deepEqual(state.starts, [10,0,0,0,0,20,0]);
  writeOpnAdpcm(state, 1, 0, 0xa0, 30);
  assert.deepEqual(opnAdpcmRows(state,'A')[5].values, ['Stop','0x123400','0x0000FF',31,'L+R']);
  assert.deepEqual(state.starts, [10,0,0,0,0,0,0]);
});

test('ADPCM-B reset takes priority over start and seek reconstruction leaves its lamp off', () => {
  const state = createOpnAdpcmMonitor();
  writeOpnAdpcm(state, 0, 0x10, 0x90, 0);
  assert.equal(state.commands[6], 'Start');
  assert.equal(state.starts[6], 0);
  writeOpnAdpcm(state, 0, 0x10, 0x81, 100);
  assert.equal(state.commands[6], 'Reset');
  assert.equal(state.starts[6], 0);
  assert.equal(writeOpnAdpcm(state, 0, 0x1c, 0xff, 101), false);
});

test('OPNA Delta-T programmed byte ranges match Sample Explorer at external playback start', async () => {
  const {extractSamples} = await import('./sample_core.js');
  for (const mode of [0,1,2,3]) {
    const monitor = createOpnAdpcmMonitor('ym2608');
    const commands = [];
    for (const [reg,value] of [[1,mode],[2,2],[4,7],[12,255],[13,255],[0,0xa0]]) {
      writeOpnAdpcm(monitor,1,reg,value,1);
      commands.push(0x57,reg,value);
    }
    commands.push(0x62,0x66);
    const vgm = Buffer.alloc(0x100 + commands.length);
    vgm.write('Vgm '); vgm.writeUInt32LE(vgm.length-4,4); vgm.writeUInt32LE(0x171,8);
    vgm.writeUInt32LE(0xcc,0x34); vgm.writeUInt32LE(8000000,0x48); vgm.set(commands,0x100);
    const {samples:[sample]} = await extractSamples(vgm);
    const values = opnAdpcmRows(monitor,'B')[0].values;
    assert.deepEqual(values.slice(1,3).map(Number),[sample.byteStart,sample.byteEndExclusive-1]);
  }
});

test('OPNA links the external Delta-T start and clears it for CPU, recording or limit-wrapped starts', () => {
  const state = createOpnAdpcmMonitor('ym2608');
  const write = (reg,value,offset) => writeOpnAdpcm(state,1,reg,value,1,offset);
  write(4,7); write(9,0x34); write(10,0x12);
  write(0,0xa0,100);
  const trigger = state.lastTriggers[6];
  assert.deepEqual(trigger,{channel:1,commandEnd:100,rawStart:0,rawEnd:7,deltaN:0x1234,addressUnit:4});
  write(1,1); write(10,0x24); write(0,1);
  assert.equal(state.lastTriggers[6],trigger);
  for (const command of [0x80,0xe0]) {
    write(0,0xa0,110);
    assert.equal(state.lastTriggers[6].addressUnit,32);
    write(0,command,115);
    assert.equal(state.lastTriggers[6],null);
  }
  write(12,3); write(13,0); write(0,0xa0,120);
  assert.equal(state.lastTriggers[6],null);
});

test('ADPCM-A last hits retain their ROM version across stops, ROM patches, chip selection and seek',async()=>{
  const {createAdpcmAHitCursor}=await import('./opn_adpcm_a_waves.js');
  const block=(chip,offset,length,byte)=>[0x67,0x66,0x82,(8+length)&255,(8+length)>>8,0,chip?128:0,
    0,1,0,0,offset,0,0,0,...Array(length).fill(byte)];
  const commands=[...block(0,0,128,1),0x59,0,1,0x70,
    ...block(0,128,128,2),0x59,0,3,...block(1,0,256,7),0xa9,0,1,0x70,
    ...block(0,0,128,3),0x59,0,0x81,0x70,0x59,0,1,0x70,0x66];
  const bytes=Buffer.alloc(256+commands.length);
  bytes.write('Vgm ');bytes.writeUInt32LE(bytes.length-4,4);bytes.writeUInt32LE(0x171,8);
  bytes.writeUInt32LE(204,0x34);bytes.writeUInt32LE(0x40000000+8000000,0x4c);bytes.set(commands,256);
  const a=createAdpcmAHitCursor(bytes,0),b=createAdpcmAHitCursor(bytes,1);
  a.seek(0);assert.ok(a.hits[0].present);
  a.seek(1);const before=a.hits[0];assert.equal(before.present,null);
  assert.equal(before.bytes[200],2);assert.equal(a.hits[1],before);
  a.seek(2);assert.equal(a.hits[0],before);
  a.seek(3);assert.equal(a.hits[0].bytes[0],3);assert.equal(a.hits[1].bytes[0],1);
  b.seek(3);assert.equal(b.hits[0].bytes[0],7);assert.equal(b.hits[1],null);
  a.seek(1);assert.deepEqual(a.hits[0].bytes,before.bytes);
});

test('Delta-T snapshots follow starts while rate changes, resets and ROM edits leave the last wave intact',async()=>{
  const {createAdpcmBWaveCursor}=await import('./opn_adpcm_a_waves.js');
  const block=(type,second,value)=>[0x67,0x66,type,8,1,0,second?128:0,0,1,0,0,0,0,0,0,...Array(256).fill(value)];
  const commands=[...block(0x83,false,1),...block(0x83,true,2),...block(0x82,false,9),
    0x58,0x1a,0x20,0x58,0x10,0x80,0xa8,0x10,0x80,0x70,
    0x58,0x1a,0x40,...block(0x83,false,3),0x70,0x58,0x10,0x81,0x70,
    0x58,0x10,0x80,0x58,0x1a,0,0x70,0x58,0x12,1,0x58,0x10,0x80,0x66];
  const bytes=Buffer.alloc(256+commands.length);
  bytes.write('Vgm ');bytes.writeUInt32LE(bytes.length-4,4);bytes.writeUInt32LE(0x171,8);
  bytes.writeUInt32LE(204,0x34);bytes.writeUInt32LE(0xc0000000+8000000,0x4c);bytes.set(commands,256);
  const cursor=createAdpcmBWaveCursor(bytes,0),other=createAdpcmBWaveCursor(bytes,1);
  cursor.seek(0);const original=cursor.hit;
  assert.equal(original.page.bytes[0],1);assert.equal(cursor.rate,8000000/144/8);
  other.seek(4);assert.equal(other.hit.page.bytes[0],2);
  cursor.seek(1);assert.equal(cursor.hit,original);assert.equal(cursor.rate,8000000/144/4);
  cursor.seek(2);assert.equal(cursor.hit,original);
  cursor.seek(3);assert.equal(cursor.hit.page.bytes[0],3);assert.equal(cursor.rate,0);
  cursor.seek(4);assert.equal(cursor.hit.address,256);assert.equal(cursor.hit.page,undefined);
  cursor.seek(0);assert.equal(cursor.hit.page.bytes[0],1);assert.equal(cursor.deltaN,0x2000);
});

test('OPNA Delta-T captures external RAM at Start across CPU writes, limit wrap, chip instances and rewind',async()=>{
  const {createOpnaDeltaWaveCursor}=await import('./opn_adpcm_a_waves.js');
  const block=(second,byte)=>[0x67,0x66,0x81,24,0,0,second?128:0,16,0,0,0,0,0,0,0,...Array(16).fill(byte)];
  const commands=[...block(false,1),...block(true,2),
    0x57,2,1,0x57,4,2,0x57,12,1,0x57,13,0,0x57,10,0x20,0x57,0,0xa0,
    0xa7,0,0xa0,0x70,0x57,0,0x60,0x57,8,7,0x56,0x2e,0,0x70,
    0x57,0,0xa0,0x70,0x57,0,0x80,0x70,0x57,1,1,0x57,0,0xa0,0x66];
  const bytes=Buffer.alloc(256+commands.length);
  bytes.write('Vgm ');bytes.writeUInt32LE(bytes.length-4,4);bytes.writeUInt32LE(0x171,8);
  bytes.writeUInt32LE(204,0x34);bytes.writeUInt32LE(0x40000000+8000000,0x48);bytes.set(commands,256);
  const a=createOpnaDeltaWaveCursor(bytes,0),b=createOpnaDeltaWaveCursor(bytes,1);
  a.seek(0);const first=a.hit;
  assert.equal(first.address,4);assert.equal(first.page.bytes.length,256);
  assert.equal(first.page.bytes[0],1);
  b.seek(4);assert.deepEqual([...b.hit.page.bytes],[2,2,2,2]);
  a.seek(1);assert.equal(a.hit,first);assert.equal(a.prescale,3);assert.equal(a.rate,8000000/72/8);
  a.seek(2);assert.equal(a.hit.page.bytes[0],7);assert.equal(a.hit.page.bytes[8],7);
  assert.equal(first.page.bytes[0],1);
  a.seek(3);assert.equal(a.hit.mode,'CPU-driven playback');
  a.seek(4);assert.equal(a.hit.address,32);assert.equal(a.hit.page,undefined);
  a.seek(0);assert.deepEqual(a.hit.page.bytes,first.page.bytes);assert.equal(a.prescale,6);
});

for (const kind of ['ym2608','ym2610','ym2610b']) {
  test(kind+' waveform applies the End rule only when the preview reaches the latched End',async()=>{
    const {mountAdpcmBWave}=await import('./opn_adpcm_a_waves.js');
    const {decodePlayedCycle}=await import('../../test/helpers/fm2608_adpcm_cycle.mjs');
    const {decodeAdpcm}=await import('../synth-fm2608/preset.js');
    const opna=kind==='ym2608', opcode=opna?0x57:0x58, base=opna?0:0x10;
    const write=(reg,value)=>[opcode,base+reg,value];
    const page=new Uint8Array(256).fill(0x08);
    page.set([0x77,0x72],254);
    const block=[0x67,0x66,opna?0x81:0x83,8,1,0,0,0,2,0,0,0,0,0,0,...page];
    const commands=[...block,...write(1,1),...write(4,opna?7:0),...write(0,0xa0),0x70,
      ...write(4,opna?15:1),0x70,...write(0,0xa0),0x70,0x66];
    const buffer=Buffer.alloc(256+commands.length);
    buffer.write('Vgm ');buffer.writeUInt32LE(buffer.length-4,4);buffer.writeUInt32LE(0x171,8);
    buffer.writeUInt32LE(204,0x34);
    buffer.writeUInt32LE(8000000+(kind==='ym2610b'?0x80000000:0),opna?0x48:0x4c);
    buffer.set(commands,256);

    const bars=[],status={};
    const context={fillRect(x,y,width,height){if(this.fillStyle==='#a5df69')bars.push([y,height]);}};
    const canvas={width:128,height:24,getContext:()=>context};
    const details={querySelector:selector=>selector==='canvas'?canvas:status};
    const view=mountAdpcmBWave({querySelector:()=>details},buffer,()=>0,()=>kind);
    details.open=true;
    function check(position,expected,label) {
      view.render(position,false);
      assert.equal(canvas.hidden,false);
      assert(status.textContent.endsWith(label),status.textContent);
      const columns=128;
      assert.equal(bars.length,columns);
      for(let i=0;i<columns;i++) {
        const bucket=expected.subarray(Math.ceil(i*expected.length/columns),Math.ceil((i+1)*expected.length/columns));
        const low=Math.min(...bucket),high=Math.max(...bucket);
        assert.deepEqual(bars[i],[12-high*12,Math.max(1,(high-low)*12)]);
      }
      bars.length=0;
    }
    check(0,decodePlayedCycle(page),' · 509 samples');
    view.render(1,false);
    assert(status.textContent.endsWith(' · 509 samples'),'End edits take effect at the next start');
    assert.equal(bars.length,0);
    check(2,decodeAdpcm(page),' · first 512 samples');
    check(0,decodePlayedCycle(page),' · 509 samples');
  });
}
