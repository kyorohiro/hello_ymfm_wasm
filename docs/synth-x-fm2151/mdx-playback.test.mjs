import assert from 'node:assert/strict';
import test from 'node:test';
import {unpackX68Lzx} from './lzx.js';
import {compileMdxTimeline,encodeMdxTimeline,mdxPlayback,prepareMdxPlayback} from './mdx-playback.js';
import {MdxRepeatParser} from './mdx-repeat-player.js';
import {readMdx,readMdxLayout,readPdxLayout} from './mdx.js';

import {MockSoundEngine,drainPlayer} from '../../tetorica_src/runtime/test-support/vgm-engine-mock.js';
import {Ym2612VGM} from '../js/ym2612vgm.js';
import {VgmPlayer} from '../js/vgmplayer.js';
import {createOki6258Registers,oki6258Divisor} from '../vgm_analyzer/oki6258_samples.js';

import {song,trackSong} from '../../test/support/x-mdx-score.mjs';
test('a zero voice offset is accepted for a nine-track PDX score with eight inactive FM tracks',()=>{
  const mdx=song([0xf1,0],'KIT',[0x80,7,0xf1,0]).slice(0,-28);
  const table=new DataView(mdx.buffer,7);
  const pdx=new Uint8Array(769),sample=new DataView(pdx.buffer);
  sample.setUint32(0,768);sample.setUint32(4,1);pdx[768]=0x42;
  const control=mdxPlayback(mdx,pdx);
  table.setUint16(0,0);
  assert.deepEqual(readMdx(mdx).voices,[]);
  assert.deepEqual(mdxPlayback(mdx,pdx),control);
  mdx[27]=0x80;
  assert.throws(()=>readMdx(mdx),/Invalid MDX voice offset/);
});
test('recognizes the observed LZX MDX signatures at the start of the score',()=>{
  for(const [branch,version] of [[0x32,'0.31'],[0x32,'0.32'],[0x4a,'0.42']]){
    const mdx=song([0xf1,0]);
    mdx.set([0x60,0x26,0x60,branch,...new TextEncoder().encode('LZX '+version)],4);
    assert.throws(()=>readMdx(mdx),/Invalid LZX .* stream header/);
    mdx[7]=0;
    assert.throws(()=>readMdx(mdx),/Invalid MDX voice offset/);
  }
});
test('X68000 LZX wrappers decode overlapping short, long and extended copies',()=>{
  for(const [branch,version,start] of [[0x32,'0.31',122],[0x32,'0.32',140],[0x4a,'0.42',164]]){
    const stream=[0x82,65,0xff,0xff,0xf9,0xa0,0xff,0xf8,3,0xff,0xf8,0];
    const packed=new Uint8Array(start+stream.length),view=new DataView(packed.buffer);
    packed.set([0x60,0x26,0x60,branch,...new TextEncoder().encode('LZX '+version)]);
    view.setUint32(start-4,0x7fffff4c);
    view.setUint32(18,10);
    packed.set(stream,start);
    assert.deepEqual(unpackX68Lzx(packed),new Uint8Array(10).fill(65));
    assert.throws(()=>unpackX68Lzx(packed.slice(0,-1)),/Truncated/);
    packed[start+2]=0xfe;
    assert.throws(()=>unpackX68Lzx(packed),/copy range/);
    packed[start+2]=0xff;
    view.setUint32(18,11);
    assert.throws(()=>unpackX68Lzx(packed),/unpacked length/);
    view.setUint32(18,0xffffffff);
    assert.throws(()=>unpackX68Lzx(packed),/size limit/);
  }
});
test('an aligned Michiko trailer after the final voice preserves import and playback',()=>{
  const plain=song([0xfd,0,0x80,7,0xf1,0]).slice(0,-1);
  const trailer=new TextEncoder().encode('Michiko');
  const signed=Uint8Array.from([...plain,...trailer]);
  assert.deepEqual(readMdx(signed),readMdx(plain));
  assert.deepEqual(mdxPlayback(signed),mdxPlayback(plain));
  for(const malformed of [
    plain.slice(0,-3),
    Uint8Array.from([...plain.slice(0,-1),...trailer]),
    Uint8Array.from([...plain.slice(0,-27),...trailer]),
    Uint8Array.from([...plain,...trailer.slice(0,-1),0])
  ]) assert.throws(()=>readMdx(malformed),/Incomplete MDX voice/);
  // Put a track immediately after the signature, making the voice table non-final.
  const internal=Uint8Array.from([...signed,0xf1,0]);
  new DataView(internal.buffer,4).setUint16(18,signed.length-4);
  assert.throws(()=>readMdx(internal),/Incomplete MDX voice/);
});

test('appended LH1 members share the final operator byte with the last MDX voice',()=>{
  const plain=song([0xfd,0,0x80,7,0xf1,0]).slice(0,-1);
  function member(name) {
    const header=new Uint8Array(24+name.length);
    header[0]=header.length-2;
    header.set(new TextEncoder().encode('-lh1-'),2);
    header[7]=header[11]=3;
    header[21]=name.length;
    header.set(new TextEncoder().encode(name),22);
    header[1]=header.subarray(2).reduce((a,b)=>a+b,0)&255;
    return [...header,1,2,3];
  }
  const first=member('song.doc'), second=member('song.pdx');
  plain[plain.length-1]=first[0];
  const archive=Uint8Array.from([...plain.slice(0,-1),...first,...second,0,255]);
  assert.deepEqual(readMdx(archive),readMdx(plain));
  assert.deepEqual(mdxPlayback(archive),mdxPlayback(plain));
  for (const offset of [plain.length,plain.length+first.length,archive.length-2]) {
    const broken=archive.slice();
    broken[offset]^=1;
    assert.throws(()=>readMdx(broken),/Incomplete MDX voice/);
  }
});

test('a final 26-byte FM voice imports and plays with a zero OP4 D1L/RR byte',()=>{
  const first=song([0xfd,59,0x80,7,0xf1,0]).slice(0,-1);
  const last=first.slice(-27);
  last[0]=59;
  last[25]=0xfa;
  const complete=Uint8Array.from([...first,...last]);
  const short=complete.slice(0,-1);
  assert.equal(readMdx(short).voices.length,2);
  assert.deepEqual(readMdx(short),readMdx(complete));
  assert.deepEqual(mdxPlayback(short),mdxPlayback(complete));
  const internal=Uint8Array.from([...short,0xf1,0]);
  new DataView(internal.buffer,4).setUint16(18,short.length-4);
  assert.throws(()=>readMdx(internal),/Incomplete MDX voice/);
  assert.throws(()=>mdxPlayback(short.slice(0,-2)),/Incomplete MDX voice/);
});

test('23- and 25-byte EOF voices zero only the missing D1L/RR registers',()=>{
  const first=song([0xfd,59,0x80,7,0xf1,0]).slice(0,-1);
  for (const length of [23,25]) {
    const last=first.slice(-27);
    last[0]=59;
    last.set([0x41,0x52,0x63,0x74],19);
    last.fill(0xa7,23,length);
    const full=Uint8Array.from([...first,...last]);
    const short=full.slice(0,full.length-27+length);
    assert.deepEqual(readMdx(short),readMdx(full));
    assert.deepEqual(mdxPlayback(short),mdxPlayback(full));
    const internal=Uint8Array.from([...short,0xf1,0]);
    new DataView(internal.buffer,4).setUint16(18,short.length-4);
    assert.throws(()=>readMdx(internal),/Incomplete MDX voice/);
    for (const [offset,value] of [[0,0],[2,0],[2,0x10]]) {
      const ambiguous=short.slice();
      ambiguous[first.length+offset]=value;
      assert.throws(()=>readMdx(ambiguous),/Incomplete MDX voice/);
    }
  }
});

test('two repeated notes produce separate gates at the Timer B rate',()=>{
  const vgm=mdxPlayback(song([0xff,215,0xfd,0,0xfb,0x83,0xf6,2,0,0x80,47,0xf5,0xff,0xfb,0xf1,0]));
  const view=new DataView(vgm.buffer);
  assert.equal(view.getUint32(0x18,true),Math.round(96*41*1024*44100/4000000));
  const gates=[],tl=[];
  let t=0;
  for(let i=64;i<vgm.length;) {
    const op=vgm[i++];
    if(op===0x61){t+=view.getUint16(i,true);i+=2;}
    else if(op===0x54){const reg=vgm[i++],value=vgm[i++];if(reg===8)gates.push([t,value]);if(reg===0x60)tl.push(value);}
    else {assert.equal(op,0x66);break;}
  }
  assert.equal(tl.at(-1),3);
  assert.deepEqual(gates,[[0,120],[Math.round(t/2),0],[Math.round(t/2),120],[t,0]]);
});
test('first FM voice is written at delayed key-on and uses the latest selection, pan and volume',()=>{
  const end=[0xf1,0];
  function trace(notes) {
    const base=song([0xfd,0,...notes,...end]);
    const patch=base.slice(-28,-1);
    patch[0]=1;patch[1]=7;patch[3]=31;patch[7]=35;
    const bytes=Uint8Array.from([...base.slice(0,-1),...patch,255]);
    return compileMdxTimeline(bytes).events.filter(e=>e.register===0x20 ||
      e.register===0x40 || e.register===0x60 || (e.register===8 && e.value));
  }
  const setup=[3,0xfd,1,0xfc,1,0xfb,11,3,0xf0,4];
  assert.deepEqual(trace(setup),[]);
  const writes=trace([...setup,0xa0,15]);
  assert.deepEqual(writes.map(e=>[e.tick,e.register,e.value]),[
    [12,0x20,71],[12,0x40,31],[12,0x60,48],[12,8,120]
  ]);
});

test('later FM voice changes wait for the note deadline, including tied notes and rests',()=>{
  for (const tied of [false,true]) for (const rest of [false,true]) for (const delay of [0,3,9]) {
    const notes=[0xfd,0,0xeb,2,0,4,1,0,...(tied?[0xf7]:[]),0xa0,7,
      0xfd,1,0xfc,1,0xfb,11,...(rest?[7]:[]),0xf0,delay,0xf7,0xac,7,7,0xf1,0];
    const base=song(notes,'',[0xf1,0],4);
    const voice=(id,algorithm,mask,start)=>[id,algorithm,mask,...Array.from({length:24},(_,i)=>start+i)];
    const bytes=Uint8Array.from([...base.slice(0,-28),...voice(0,4,15,1),...voice(1,7,3,31),255]);
    const {events}=compileMdxTimeline(bytes);
    const due=(rest?16:8)+delay;
    assert.deepEqual(events.filter(e=>e.register===0x40).map(e=>[e.tick,e.value]),[[0,1],[due,31]]);
    assert.deepEqual(events.filter(e=>e.register===0x20).map(e=>[e.tick,e.value]),[[0,196],[due,71]]);
    const keys=events.filter(e=>e.register===8 && e.value);
    assert.deepEqual(keys.map(e=>[e.tick,e.value]),tied && !rest?[[0,120]]:[[0,120],[due,24]]);
    const cycle=[0,1,2,3,4,3,2,1];
    for (let tick=8;tick<=due;tick++) {
      const tl=reg=>events.filter(e=>e.register===reg && e.tick<=tick).at(-1).value;
      assert.equal(tl(0x60),tick<due?5:48+cycle[tick%8]);
      assert.equal(tl(0x70),50+cycle[tick%8]);
    }
  }
});

test('FM pan is latched at the next scheduled note without reloading the voice',()=>{
  const end=[0xf1,0];
  function panWrites(notes) {
    return compileMdxTimeline(song(notes.concat(end),'',end,4)).events
      .filter(e=>e.register===0x20).map(e=>[e.tick,e.value]);
  }
  for (const tied of [false,true]) for (const rest of [false,true]) {
    for (const delay of [0,3,9]) for (const pan of [0,1,2,3]) {
      const notes=[0xfd,0,...(tied?[0xf7]:[]),0xa0,7,0xfe,0x20,0xab,0xfc,pan,
        ...(rest?[7]:[]),0xf0,delay,0xf7,0xac,7,7];
      const events=compileMdxTimeline(song(notes.concat(end),'',end,4)).events;
      assert.deepEqual(events.filter(e=>e.register===0x20).map(e=>[e.tick,e.value]),
        [[0,196],[8,171],[(rest?16:8)+delay,(pan<<6)|4]]);
      assert.deepEqual(events.filter(e=>e.register===0x40).map(e=>e.tick),[0]);
    }
  }
  const raw=[0xa0,7,0xfe,0x20,0xab];
  assert.deepEqual(panWrites([...raw,7,0xac,7]),[[8,171]]);
  assert.deepEqual(panWrites([...raw,0xfc,1,3,0xfc,2,7,0xac,7]),[[8,171],[20,128]]);
  assert.deepEqual(panWrites([...raw,0xfc,1,7]),[[8,171]]);
});

test('undefined FM voice selections preserve the current patch and start with no active operators',()=>{
  const note=[0xa4,7],end=[0xf1,0],valid=[0xfd,0],missing=[0xfd,107];
  for (const prefix of [[],[...valid,...note]]) {
    const suffix=[...note,...valid,...note,...end];
    const actual=mdxPlayback(song([...prefix,...missing,...suffix]));
    assert.deepEqual(actual,mdxPlayback(song([...prefix,...suffix])));
  }
  const engine=new MockSoundEngine(),gates=[];
  engine.writeYm2151=(reg,value)=>{if(reg===8) gates.push(value);};
  const player=new VgmPlayer(engine);
  player.load(mdxPlayback(song([...missing,...note,...valid,...note,...end])));
  player.play();
  drainPlayer(player);
  assert.deepEqual(gates.filter(value=>value&120),[120]);
});

test('reports external banks, unsupported instructions and truncated notes',()=>{
  assert.throws(()=>mdxPlayback(song([0xf1,0],'KIT')),/PDX KIT/);
  assert.throws(()=>mdxPlayback(song([0xec,0])),/Truncated/);
  assert.throws(()=>mdxPlayback(song([0x83])),/Truncated/);
});

test('extended PDX tables retain empty banks, sparse slots and absolute offsets',()=>{
  const bytes=new Uint8Array(3*768+2),view=new DataView(bytes.buffer);
  // Bank 0 is empty. The first sample in file order belongs to bank 2.
  view.setUint32(96*8,2305);view.setUint32(96*8+4,1);
  view.setUint32(287*8,2304);view.setUint32(287*8+4,1);
  bytes.set([0xab,0xcd],2304);
  const {bankCount,samples}=readPdxLayout(bytes);
  assert.equal(bankCount,3);
  assert.deepEqual(samples.map(s=>[s.slot,...s.bytes]),[[96,0xcd],[287,0xab]]);
});
test('compact 26- and 64-slot PDX banks retain slot numbers and absolute sample offsets',()=>{
  for (const slots of [26,64]) {
    function makeBank(tableSize) {
      const bytes=new Uint8Array(tableSize+4),view=new DataView(bytes.buffer);
      view.setUint32(0,tableSize+2);
      view.setUint32(4,2);
      view.setUint32(8,tableSize);
      view.setUint32(12,1);
      view.setUint32((slots-1)*8,tableSize+1);
      view.setUint32((slots-1)*8+4,1);
      bytes.set([0x12,0x34,0x56,0x78],tableSize);
      return bytes;
    }
    const compact=makeBank(slots*8),full=makeBank(768);
    assert.deepEqual(readPdxLayout(compact),readPdxLayout(full));
    const mdx=song([0xf1,0],'KIT',[0x81,3,0x80+slots-1,3,0xf1,0]);
    assert.deepEqual(mdxPlayback(mdx,compact),mdxPlayback(mdx,full));
    new DataView(compact.buffer).setUint32(4,3);
    assert.throws(()=>readPdxLayout(compact),/Invalid PDX sample 0/);
  }
});

test('truncated consecutive PDX samples retain their declared lengths and zero ADPCM bytes',()=>{
  for (const lastOffset of [772,774]) {
    const data=new Uint8Array(772),table=new DataView(data.buffer);
    table.setUint32(0,768);table.setUint32(4,2);
    table.setUint32(8,770);table.setUint32(12,4);
    table.setUint32(24,lastOffset);table.setUint32(28,3);
    data.set([0x12,0x34,0x56,0x78],768);
    const full=new Uint8Array(lastOffset+3);full.set(data);
    assert.deepEqual(readPdxLayout(data),readPdxLayout(full));
    const mdx=song([0xf1,0],'KIT',[0x81,7,0x83,7,0xf1,0]);
    assert.deepEqual(mdxPlayback(mdx,data),mdxPlayback(mdx,full));
    table.setUint32(24,800);
    assert.throws(()=>readPdxLayout(data),/Invalid PDX sample 1/);
    table.setUint32(24,lastOffset);table.setUint32(28,0xffffffff);
    assert.throws(()=>readPdxLayout(data),/Invalid PDX sample 1/);
  }
});

test('embedded PDX labels and a DOS document leave hardware slot numbers intact',()=>{
  for (const [prefix,slot] of [
    [[0,0,0,4,0xf0,0x39,0,0],10],
    [new TextEncoder().encode('E-mu SYSTEMS '),2],
    [new TextEncoder().encode('ABC notes\r\n\x1a'),97]
  ]) {
    const offset=slot<96 ? 768 : 1536;
    const bytes=new Uint8Array(offset+2),view=new DataView(bytes.buffer);
    view.setUint32(slot*8,offset);view.setUint32(slot*8+4,2);
    bytes.set([0xab,0xcd],offset);
    const plain=readPdxLayout(bytes);
    bytes.set(prefix);
    assert.deepEqual(readPdxLayout(bytes),plain);
    assert.deepEqual(plain.samples.map(s=>[s.slot,...s.bytes]),[[slot,0xab,0xcd]]);
    view.setUint32(slot*8,1);
    assert.throws(()=>readPdxLayout(bytes),/Invalid PDX sample|No ADPCM samples/);
  }
});

test('padding before single-bank samples does not expose a partial second table',()=>{
  const bytes=new Uint8Array(1601),view=new DataView(bytes.buffer);
  view.setUint32(0,1600);view.setUint32(4,1);
  view.setUint32(768,1550);view.setUint32(772,1);
  assert.equal(readPdxLayout(bytes).bankCount,1);
  assert.deepEqual(readPdxLayout(bytes).samples.map(s=>s.slot),[0]);
  view.setUint32(0,767);
  assert.throws(()=>readPdxLayout(bytes),/Invalid PDX sample 0/);
});

test('PDX slots, rate, pan and stop reach MSM6258 alongside FM writes',()=>{
  const bank=new Uint8Array(772),v=new DataView(bank.buffer);
  for(const [slot,offset] of [[5,768],[17,770]]) {
    v.setUint32(slot*8,offset);v.setUint32(slot*8+4,2);
  }
  bank.set([0x12,0x34,0x56,0x78],768);
  const pcm=[0xed,0,0xfc,1,0x85,3,0xed,4,0xfc,2,0x91,3,0xf1,0];
  const bytes=mdxPlayback(song([0xfd,0,0x80,7,0xf1,0],'KIT',pcm),bank);
  const engine=new MockSoundEngine(),writes=[],gates=[];
  const regs=createOki6258Registers(8000000,6);
  engine.writeYm2151=(r,v)=>{if(r===8) gates.push(v);};
  engine.writeOki6258=(r,v)=>{
    regs.write(r,v);
    if(r===1) writes.push([engine.frames,v,regs.state.clock/oki6258Divisor(regs.state.divider),regs.state.pan]);
  };
  const player=new VgmPlayer(engine);player.load(bytes);player.play();drainPlayer(player,128);
  assert.deepEqual(writes.map(w=>w.slice(1)),[[18,3906.25,1],[52,3906.25,1],[86,15625,2],[120,15625,2]]);
  assert.equal(writes[0][0],0);
  assert.equal(writes[2][0],Math.round(4*56*1024*44100/4000000));
  assert.deepEqual(gates,[120,0]);
  assert.equal(regs.state.playing,false);
});

test('an empty tied PDX slot suppresses all retriggers through the end of the tie',()=>{
  const pdx=new Uint8Array(769),table=new DataView(pdx.buffer);
  table.setUint32(0,768);table.setUint32(4,1);pdx[768]=0x77;
  const end=[0xf1,0];
  const ticks=(notes)=>compileMdxTimeline(song(end,'KIT',[...notes,...end]),pdx)
    .events.filter(event=>event.register==='sample').map(event=>event.tick);
  assert.deepEqual(ticks([0xf7,0x81,7,0xf7,0x80,7,0x80,7,0x80,7]),[24]);
  assert.deepEqual(ticks([0x81,7,0xf7,0x80,7,0x80,7,0x80,7]),[8,24]);
});

test('PCM key-on delay can outlast the gate until the next note replaces it',()=>{
  const pdx=new Uint8Array(769),table=new DataView(pdx.buffer);
  table.setUint32(0,768);table.setUint32(4,1);
  function trace(delay,tie) {
    const notes=[0xf8,4,0xf0,delay,...(tie?[0xf7]:[]),0x80,7,0xf0,0,0xf8,8,0x80,7,0xf1,0];
    return compileMdxTimeline(song([0xf1,0],'KIT',notes),pdx).events
      .filter(e=>e.register==='sample' || e.register==='stop').map(e=>[e.tick,e.register]);
  }
  assert.deepEqual(trace(3,false),[[3,'sample'],[4,'stop'],[8,'sample'],[16,'stop']]);
  assert.deepEqual(trace(4,false),[[4,'sample'],[16,'stop']]);
  assert.deepEqual(trace(7,true),[[7,'sample'],[16,'stop']]);
  assert.deepEqual(trace(8,true),[[8,'sample'],[16,'stop']]);
});

test('pending PCM8 note reads the bank selected during its first rest',()=>{
  const bank=new Uint8Array(1538),table=new DataView(bank.buffer);
  for (const [slot,offset] of [[0,1536],[96,1537]]) {
    table.setUint32(slot*8,offset);
    table.setUint32(slot*8+4,1);
  }
  const end=[0xf1,0],tracks=Array.from({length:16},()=>end);
  tracks[0]=[0xe8,31,...end];
  tracks[8]=[0xfb,15,0xfc,1,0xf0,9,0x80,7,0xfd,1,7,...end];
  const {events}=compileMdxTimeline(trackSong(tracks,'KIT'),bank);
  const starts=events.filter(e=>e.register==='sample').map(e=>[e.tick,e.value]);
  assert.deepEqual(starts,[[9,96]]);
  assert.deepEqual(events.filter(e=>e.register==='stop').map(e=>e.tick),[16]);
});

test('PCM delay continues during a sync wait, including the final tick of a scanned prefix',()=>{
  const bank=new Uint8Array(769),table=new DataView(bank.buffer);
  table.setUint32(0,768);table.setUint32(4,1);
  const score=song([31,0xf1,0],'KIT',[0xf0,13,0x80,7,0xee,0xf1,0]);
  for (const limit of [12,13,14,Infinity]) {
    const {events}=compileMdxTimeline(score,bank,null,limit);
    assert.deepEqual(events.filter(e=>e.register==='sample').map(e=>e.tick),limit<13?[]:[13]);
  }
});

// Relative KC/KF trajectories sampled once per MXDRVg tick (see REFERENCES.md).
function registerTrace(commands,count,read,algorithm=7,otherTrack=[0xf1,0]) {
  const vgm=mdxPlayback(song([0xff,216,0xfd,0,...commands,0xf1,0],'',otherTrack,algorithm));
  const trace=[];
  const registers=new Uint8Array(256);
  for(let i=64;i<vgm.length;) {
    const op=vgm[i++];
    if(op===0x54) {
      const register=vgm[i++],value=vgm[i++];
      registers[register]=value;
    } else if(op===0x61) {
      const wait=vgm[i]+256*vgm[i+1];i+=2;
      const ticks=Math.round(wait/(44100*0.01024));
      for(let t=0;t<ticks;t++) trace.push(read(registers));
    } else {assert.equal(op,0x66);break;}
  }
  return trace.slice(0,count);
}
test('MXDRVg FM key-on deadline runs during sync wait with or without a later signal',()=>{
  for (const signal of [false,true]) for (const delay of [8,13,17,19,25,29]) {
    // The sender follows FM A in scan order: signal at 16, resume at 17.
    const sender=signal?[15,0xef,0,31,0xf1,0]:[55,0xf1,0];
    const notes=[0xf8,8,0xf0,delay,0xa0,7,0xee,7,0xf0,0,0xac,7];
    const actual=registerTrace(notes,32,r=>[Boolean(r[8]&0x78),r[0x28]],7,sender);
    const expected=Array.from({length:32},(_,tick)=>[
      tick>=delay || (signal && tick>=25),signal && tick>=25?58:42
    ]);
    assert.deepEqual(actual,expected,'signal='+signal+' delay='+delay);
  }
});

test('MXDRVg FM gate and pitch across delayed key-on, gate-off and note boundaries',()=>{
  for (const tied of [false,true]) for (const delay of [0,3,4,5,7,8,9]) {
    const notes=[0xf8,4,0xf0,delay,...(tied?[0xf7]:[]),0xa0,7,0xf8,8,0xf0,0,0xac,7,7];
    const actual=registerTrace(notes,17,r=>[Boolean(r[8]&0x78),r[0x28]]);
    const expected=Array.from({length:17},(_,tick)=>{
      const firstOn=tick>=delay && tick<8 && (tied || delay>=4 || tick<4);
      return [firstOn || (tick>=8 && tick<16),tick<8?42:58];
    });
    assert.deepEqual(actual,expected,'tie='+tied+' delay='+delay);
  }
});
test('MXDRVg delayed FM key-on after an incoming tie preserves pitch and gate order',()=>{
  const sequence=(tied,delay)=>[0xf7,0x94,7,0xf8,4,0xf0,delay,...(tied?[0xf7]:[]),
    0xa0,7,0xf8,8,0xf0,0,0xac,7,7];
  for (const tied of [false,true]) for (const delay of [0,3,4,5,7,8,9]) {
    const actual=registerTrace(sequence(tied,delay),25,r=>[Boolean(r[8]&0x78),r[0x28]]);
    const expected=Array.from({length:25},(_,tick)=>{
      const regated=delay>=4 && delay<8 && tick>=8+delay;
      const on=tick<12 || (tick<16 && (tied || regated)) || (tick>=16 && tick<24);
      return [on,tick<8?26:tick<16?42:58];
    });
    assert.deepEqual(actual,expected,'incoming tie, outgoing tie='+tied+' delay='+delay);
  }
  // At the boundary both writes happen in one tick; a sampled register alone misses the restart.
  const mdx=song([0xfd,0,...sequence(false,4),0xf1,0]);
  const gates=compileMdxTimeline(mdx).events.filter(e=>e.register===8).map(e=>[e.tick,e.value]);
  assert.deepEqual(gates,[[0,120],[12,0],[12,120],[24,0]]);
});
test('delayed FM key-ons cross rests until the next note replaces them',()=>{
  for (const tied of [false,true]) {
    for (const delay of [0,5,8,9,12,16,17,20,24,25]) {
      for (const restLength of [4,8,16]) {
        const rests=Array(16/restLength).fill(restLength-1);
        const notes=[0xf8,4,0xf0,delay,...(tied?[0xf7]:[]),0xa0,7,...rests,
          0xf8,8,0xf0,0,0xac,3,3];
        const actual=registerTrace(notes,32,r=>[Boolean(r[8]&0x78),r[0x28]]);
        const restEnd=8+(Math.floor(Math.max(0,delay-8)/restLength)+1)*restLength;
        const offTick=!tied && delay===0 ? 4 : restEnd;
        const expected=Array.from({length:32},(_,t)=>[
          (delay<24 && t>=delay && t<offTick) || (t>=24 && t<28),t<24?42:58,
        ]);
        assert.deepEqual(actual,expected,'tie='+tied+' delay='+delay+' rest='+restLength);
      }
    }
  }
});
function pitchTrace(commands,count) {
  return registerTrace(commands,count,r=>{
    const kc=r[0x28];
    return ((kc>>4)*12+(kc&15)-((kc&15)>>2)-32)*64+(r[0x30]>>2);
  });
}
test('a round trip between FM A and PCM P resumes FM on the next tick',()=>{
  // A signals P at tick 8 then waits. P returns the signal in the same tick.
  const actual=mdxPlayback(song([0xff,216,7,0xef,8,0xee,0xa0,3,0xf1,0],'',[0xee,0xef,0,0xf1,0]));
  const control=mdxPlayback(song([0xff,216,8,0xa0,3,0xf1,0]));
  assert.deepEqual(actual,control);
});
test('a pending self-signal satisfies just one wait',()=>{
  const actual=mdxPlayback(song([0xef,0,0xef,0,0xee,0xa0,7,0xee,0xa1,7,0xf1,0]));
  assert.deepEqual(actual,mdxPlayback(song([0xa0,7,0xf1,0])));
  assert.throws(()=>mdxPlayback(song([0xef,16])),/Invalid MDX sync target/);
});

test('MXDRVg FM pitch trajectories for saw, square, triangle and coarse triangle',()=>{
  for(const [mode,expected] of [
    [0,[0,1,-2,-1,0,1,-2,-1]],
    [1,[0,1,1,1,1,-1,-1,-1]],
    [2,[1,2,3,2,1,0,-1,0]],
    [6,[256,512,768,512,256,0,-256,0]]
  ]) assert.deepEqual(pitchTrace([0xec,mode,0,4,1,0,0xa0,7],8),expected);
});
test('MXDRVg random pitch holds signed draws for the requested period',()=>{
  for(const [mode,period,depth,expected] of [
    [3,1,8,[0,57,-517,685,562,-191,-672,454]],
    [3,2,255,[0,-8,-8,64,64,-86,-86,-71]],
    [3,4,1,[0,7,7,7,7,-65,-65,-65]],
    [7,1,8,[0,0,0,0,0,0,0,0]]
  ]) assert.deepEqual(pitchTrace([0xec,mode,0,period,0,depth,0xa0,7],8),expected);
  assert.deepEqual(pitchTrace([0xe9,3,0xec,3,0,4,0,8,0xa0,5,0xa0,7],14),
    [0,0,0,57,57,57,0,0,0,-517,-517,-517,-517,685]);
});

test('FM pitch modulation during a sync wait matches uninterrupted ticks in MXDRVg',()=>{
  const pitch=r=>[r[0x28],r[0x30]];
  for (const signal of [false,true]) for (const shape of [0,1,2,3]) {
    for (const lag of [0,3]) for (const delay of [0,13]) {
      const lead=[0xec,shape,0,4,...(shape===3?[0,8]:[1,0]),0xe9,lag,0xf0,delay,0xf7,0xa0,7];
      const sender=signal?[15,0xef,0,31,0xf1,0]:[55,0xf1,0];
      const trace=middle=>registerTrace([...lead,...middle,0xf0,0,0xac,7],32,pitch,7,sender);
      assert.deepEqual(trace([0xee,7]),trace([signal?16:47]),[signal,shape,lag,delay].join('/'));
    }
  }
});

test('two unsignalled FM parts with random vibrato end at the last active track',()=>{
  const phrase=[0xfd,0,0xec,3,0,1,0,8,0xf7,0xa0,7];
  const songWith=tail=>trackSong([[...phrase,...tail],[...phrase,...tail],[31,0xf1,0],
    ...Array.from({length:6},()=>[0xf1,0])],'');
  const waiting=compileMdxTimeline(songWith([0xee,0xf1,0]));
  const continuous=compileMdxTimeline(songWith([23,0xf1,0]));
  const pitch=timeline=>timeline.events.filter(e=>e.register>=0x28 && e.register<=0x31);
  assert.equal(waiting.lastTick,32);
  assert.deepEqual(pitch(waiting),pitch(continuous));
});

test('two FM parts draw random pitch in tick and track order',()=>{
  const track=[0xfd,0,0xec,3,0,1,0,1,0xa0,15,0xf1,0];
  const {events}=compileMdxTimeline(trackSong([track,track,...Array.from({length:7},()=>[0xf1,0])],''));
  const actual=[];
  let kc=0;
  for(const e of events) {
    if(e.register===0x28) kc=e.value;
    if(e.register===0x30) actual.push(((kc>>4)*12+(kc&15)-((kc&15)>>2)-32)*64+(e.value>>2));
  }
  assert.deepEqual(actual.slice(0,9),[0,7,85,-24,56,102,89,-26,-46]);
});

test('pitch LFO delay restarts at note boundaries, and off/on disables/restarts modulation',()=>{
  const setup=[0xec,2,0,4,1,0];
  assert.deepEqual(pitchTrace([0xe9,3,...setup,0xa0,5,0xa0,5],12),[0,0,1,2,3,2,0,0,1,2,3,2]);
  assert.deepEqual(pitchTrace([...setup,0xa0,3,0xec,0x80,0xa0,3,0xec,0x81,0xa0,3],12),
    [1,2,3,2,0,0,0,0,1,2,3,2]);
});
test('MXDRVg pitch LFO waits for delayed FM key-on and preserves phase on a tie',()=>{
  const setup=[0xec,2,0,4,1,0];
  for (const [delay,wait,tied,expected] of [
    [3,0,false,[1,2,3,2,1,0,-1,0,1,2,3,2,1,0,-1,0]],
    [3,1,false,[1,1,1,1,2,3,2,1,0,0,0,1,2,3,2,1]],
    [3,3,false,[1,1,1,0,0,1,2,3,2,2,2,0,0,1,2,3]],
    [3,3,true, [1,1,1,0,0,1,2,3,2,2,2,1,0,-1,0,1]],
    [7,3,false,[1,1,1,1,1,1,1,0,0,0,0,0,0,0,0,0]],
    [8,3,false,[1,1,1,1,1,1,1,1,2,2,2,2,2,2,2,2]],
    [9,3,false,[1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1]],
  ]) {
    const notes=[0xe9,wait,...setup,0xf0,delay,...(tied?[0xf7]:[]),0xa0,7,0xa0,7];
    assert.deepEqual(pitchTrace(notes,16),expected,'key delay='+delay+' LFO delay='+wait+' tie='+tied);
  }
  assert.deepEqual(pitchTrace([0xe9,3,0xec,3,0,4,0,8,0xf0,3,0xa0,7,0xa0,7],16),
    [0,0,0,0,0,0,-517,-517,-517,-517,-517,0,0,0,685,685]);
});
test('pitch LFO delay starts on the pending FM key-on inside a rest',()=>{
  const prefix=[0xe9,3,0xec,2,0,4,1,0,0xf0];
  for (const [delay,expected] of [
    [8,[0,0,1,2,3,2,1,0]],
    [9,[1,0,0,1,2,3,2,1]],
    [20,[1,1,1,1,1,1,1,1]],
  ]) {
    assert.deepEqual(pitchTrace([...prefix,delay,0xa0,7,7,0xf0,0,0xa0,7],16).slice(8),expected);
  }
});
test('full linear playback bounds instructions per track and across the song',()=>{
  const end=[0xf1,0];
  const track=n=>{
    const body=Array(n).fill(0);
    const back=-(body.length+3);
    return [0xf6,255,0,...body,0xf5,back>>8,back,0xfd,0,0xa0,7,...end];
  };
  const score=parts=>trackSong([...parts,...Array(9-parts.length).fill(end)],'');
  const reference=[...Array(996).fill(127),11,0xfd,0,0xa0,7,...end];
  assert.deepEqual(mdxPlayback(score([track(500),track(500)])),mdxPlayback(score([reference,reference])));
  assert.throws(()=>mdxPlayback(score([track(1000)])),/sequence limit/);
  assert.throws(()=>mdxPlayback(score(Array(8).fill(track(500)))),/sequence limit/);
});

test('dense pitch modulation in consecutive repeats preserves the ordered KC and KF writes',async()=>{
  const score=count=>{
    const phrase=note=>[0xf6,count,0,note,255,0xf5,0xff,0xfb];
    const track=[0xfd,0,0xec,2,0,4,1,0,...phrase(0xa0),...phrase(0xa1),0xf1,0];
    return trackSong([track,track,...Array.from({length:7},()=>[0xf1,0])],'');
  };
  const short=score(2);
  assert.deepEqual(mdxPlayback(short),encodeMdxTimeline(compileMdxTimeline(short)));
  const dense=score(255);
  assert.throws(()=>compileMdxTimeline(dense),/event limit/);
  const {bytes,repeat}=await prepareMdxPlayback(dense);
  assert.equal(repeat,undefined);
  assert.equal(new DataView(bytes.buffer).getUint32(0x18,true),
    Math.round(2*255*256*56*1024*44100/4000000));
});

test('portamento accumulates signed fractional pitch and resets on the next note',()=>{
  assert.deepEqual(pitchTrace([0xf2,1,128,0xa0,5,0xa0,2],9),[0,1,3,4,6,7,0,0,0]);
  assert.deepEqual(pitchTrace([0xf2,255,128,0xa0,5,0xa0,2],9),[0,-1,-1,-2,-2,-3,0,0,0]);
});

test('MXDRVg volume LFO drives carrier TL independently of modulator TL',()=>{
  for(const [mode,expected] of [
    [0,[0,1,2,3,0,1,2,3]],
    [1,[0,0,0,0,1,1,1,1]],
    [2,[0,1,2,3,4,3,2,1]]
  ]) {
    const trace=registerTrace([0xeb,mode,0,4,1,0,0xa0,7],8,
      r=>[r[0x60],r[0x68],r[0x70],r[0x78]],4);
    assert.deepEqual(trace,expected.map(offset=>[0,0,21+offset,21+offset]));
  }
});
test('standalone FM tremolo keeps clocking through sync waits and delays from key-on',()=>{
  const offsets=[[0,1,2,3],[0,0,0,0,1,1,1,1],[0,1,2,3,4,3,2,1]];
  for (const signal of [false,true]) for (const [shape,cycle] of offsets.entries()) {
    for (const lag of [0,3]) for (const delay of [0,3,13,19]) {
      const notes=[0xeb,shape,0,4,1,0,0xe9,lag,0xf0,delay,0xf7,0xa0,7,0xee,7,0xf0,0,0xac,7];
      const sender=signal?[15,0xef,0,31,0xf1,0]:[55,0xf1,0];
      const actual=registerTrace(notes,32,r=>[r[0x60],r[0x68],r[0x70],r[0x78]],4,sender);
      for (let tick=delay;tick<32;tick++) {
        const keyOn=signal && tick>=25?25:delay;
        const phase=lag?Math.max(0,tick-keyOn-lag+1):tick;
        const tl=21+cycle[phase%cycle.length];
        assert.deepEqual(actual[tick],[0,0,tl,tl],[signal,shape,lag,delay,tick].join('/'));
      }
    }
  }
});

test('grouped operator levels preserve each carrier mask and register order during fade',()=>{
  for (let algorithm=0;algorithm<8;algorithm++) {
    const mdx=song([0xfd,0,0xeb,2,0,4,1,0,0xa0,15,0xe7,1,0,
      0xfb,15,0xa1,31,0xfe,0x60,127,0xa0,127,0xf1,0],'',[0xf1,0],algorithm);
    const separateWrites=encodeMdxTimeline(compileMdxTimeline(mdx));
    assert.deepEqual(mdxPlayback(mdx),separateWrites);
  }
});

test('FM volume updates only carriers when the final attenuation changes on a tick',()=>{
  const registers=[0x60,0x68,0x70,0x78],masks=[8,8,8,8,12,14,14,15];
  const raw=registers.flatMap(reg=>[0xfe,reg,97]);
  for (const [algorithm,mask] of masks.entries()) for (const tied of [false,true]) {
    for (const tail of [[7],[0xf0,3,0xac,7],[0xee]]) {
      for (const [commands,level] of [[[0xfb,8],null],[[0xfb,11],13],[[0xf9],18],[[0xfa],24],
        [[0xf9,0xfa],null],[[0xfb,149],null],[[0xfb,255],127]]) {
        const notes=[...(tied?[0xf7]:[]),0xa0,7,...raw,...commands,...tail,0xf0,0,0xa0,31];
        const trace=registerTrace(notes,32,r=>registers.map(reg=>r[reg]),algorithm,[15,0xef,0,31,0xf1,0]);
        const expected=registers.map((_,i)=>level!==null && (mask&(1<<i))?level:97);
        assert.deepEqual(trace.slice(8),Array(24).fill(expected));
      }
    }
  }
});

test('tremolo at maximum track attenuation preserves direct TL writes until attenuation falls',()=>{
  const registers=[0x60,0x68,0x70,0x78];
  const raw=registers.flatMap(reg=>[0xfe,reg,97]);
  // Base attenuation 124 plus triangle offsets 0,1,2,3,4,3,2,1.
  // Tick 5 is still at 127. Tick 6 drops to 126 and refreshes the carriers.
  const notes=[0xfb,252,0xeb,2,0,4,1,0,0xf7,0xa0,4,...raw,10];
  const trace=registerTrace(notes,8,r=>registers.map(reg=>r[reg]),4);
  assert.deepEqual(trace.slice(3),[
    [0,0,127,127],[0,0,127,127],[97,97,97,97],[97,97,126,126],[97,97,125,125]
  ]);
});

test('packed and unpacked FM volume steps agree across saturation, patch reload and fade',()=>{
  const louder=Array(19).fill(0xf9),quieter=Array(21).fill(0xfa);
  for (const initial of [0,15,128,255]) {
    const score=song([0xfd,0,0xfb,initial,...quieter,...louder,0xa0,7,
      0xe7,1,0,3,0xfe,0x60,99,...louder,0xfd,0,...quieter,0xa0,127,0xf1,0]);
    assert.deepEqual(mdxPlayback(score),encodeMdxTimeline(compileMdxTimeline(score)));
  }
});

test('volume LFO resumes from its start and honors note delay and fractional negative depth',()=>{
  const setup=[0xeb,2,0,4,255,128];
  const trace=registerTrace([0xe9,3,...setup,0xa0,7,0xeb,0x80,0xa0,3,0xeb,0x81,0xa0,5],18,r=>r[0x78]-21);
  assert.deepEqual(trace,[0,0,2,1,1,0,0,0,0,0,0,0,0,0,2,1,1,0]);
  assert.throws(()=>mdxPlayback(song([0xeb,3])),/volume LFO waveform 3/);
});

test('fade command on another track attenuates carriers at the MXDRVg interval and ends the song',()=>{
  for(const [speed,interval] of [[0,2],[10,7],[60,32]]) {
    const notes=Array.from({length:10},()=>[0xa0,255]).flat();
    const trace=registerTrace(notes,Infinity,r=>[r[0x60],r[0x78]],0,[3,0xe7,1,speed,0xf1,0]);
    assert.equal(trace.length,4+63*interval);
    for(const [tick,levels] of trace.entries())
      assert.deepEqual(levels,[0,21+Math.max(0,Math.floor((tick-4)/interval))]);
  }
});
test('MXDRVg tremolo continues through fade, saturation and a track volume change',()=>{
  const cycles=[
    {depth:[1,0],shapes:[[0,1,2,3],[0,0,0,0,1,1,1,1],[0,1,2,3,4,3,2,1]]},
    {depth:[255,128],shapes:[[2,1,1,0],[0],[2,1,1,0,0,0,1,1]]}
  ];
  for (const [algorithm,mask] of [[0,8],[4,12],[5,14],[7,15]]) {
    for (const [volume,base] of [[8,21],[252,124],[255,127]]) {
      for (const [speed,interval] of [[0,2],[2,3],[7,5]]) {
        for (const {depth,shapes} of cycles) for (const [shape,cycle] of shapes.entries()) {
          const notes=[0xfb,volume,0xeb,shape,0,4,...depth,0xf7,0xa0,15,0xfb,11,0xac,31];
          const fade=[3,0xe7,1,speed,55,0xf1,0];
          const actual=registerTrace(notes,32,r=>[r[0x60],r[0x68],r[0x70],r[0x78]],algorithm,fade);
          const expected=Array.from({length:32},(_,tick)=>{
            const fadeStep=Math.floor(Math.max(0,tick-4)/interval);
            const level=Math.min(127,(tick<16?base:13)+cycle[tick%cycle.length]+fadeStep);
            return [1,2,4,8].map(bit=>mask&bit?level:0);
          });
          assert.deepEqual(actual,expected,[algorithm,volume,speed,depth,shape].join('/'));
        }
      }
    }
  }
});

test('direct operator TL writes during fade last until the driver refreshes the carrier',()=>{
  const raw=[0x60,0x68,0x70,0x78].flatMap(reg=>[0xfe,reg,97]);
  for (const laterTrack of [false,true]) for (const at of [7,8,9]) {
    for (const [volume,base] of [[8,21],[252,124],[255,127]]) {
      const notes=[0xfb,volume,0xf7,0xa0,at-1,...(laterTrack?[]:raw),15-at,0xfb,11,0xac,31];
      const fade=[3,0xe7,1,0,at-5,...(laterTrack?raw:[]),55,0xf1,0];
      const trace=registerTrace(notes,32,r=>[r[0x60],r[0x78]],4,fade);
      let carrier=base,previous=base;
      for (let tick=0;tick<32;tick++) {
        const gain=Math.min(127,(tick<16?base:13)+Math.floor(Math.max(0,tick-4)/2));
        if (tick===at && !laterTrack) carrier=97;
        if (previous!==gain) carrier=gain;
        if (tick===at && laterTrack) carrier=97;
        assert.deepEqual(trace[tick],[tick<at?0:97,carrier],[laterTrack,at,volume,tick].join('/'));
        previous=gain;
      }
    }
  }
});
test('fade uses the selected voice levels and the loaded voice carrier mask until the note starts',()=>{
  const registers=[0x20,0x40,0x60,0x68,0x70,0x78];
  const end=[0xf1,0],raw=[0xfe,0x20,0xaf];
  for (const laterTrack of [false,true]) for (const at of [7,8]) {
    const notes=[0xfd,0,0xa0,at-1,...(laterTrack?[]:raw),15-at,0xfd,1,0xf0,3,0xac,15,...end];
    const fade=[3,0xe7,1,0,at-5,...(laterTrack?raw:[]),55,...end];
    const base=song(notes,'',fade);
    const voice=(id,alg,start)=>[id,alg,15,...Array.from({length:24},(_,i)=>start+i)];
    const bytes=Uint8Array.from([...base.slice(0,-28),...voice(0,4,1),...voice(1,7,31),255]);
    const timeline=compileMdxTimeline(bytes);
    assert.deepEqual(mdxPlayback(bytes),encodeMdxTimeline(timeline));
    const values=new Map();
    let index=0;
    for (let tick=0;tick<32;tick++) {
      while (index<timeline.events.length && timeline.events[index].tick===tick) {
        const e=timeline.events[index++];
        values.set(e.register,e.value);
      }
      const gain=21+Math.floor(Math.max(0,tick-4)/2);
      const expected=tick<16?[5,6,7+gain,8+gain]:
        tick<19?[5,6,37+gain,38+gain]:[35+gain,36+gain,37+gain,38+gain];
      assert.deepEqual(registers.map(r=>values.get(r)),[
        tick<at?196:tick<19?175:199,tick<19?1:31,...expected
      ]);
    }
  }
});
test('reissuing fade keeps the attenuation and restarts its timer',()=>{
  const trace=registerTrace([0xe7,1,0,0xa0,6,0xe7,1,10,0xa0,8],16,r=>r[0x78]-21);
  assert.deepEqual(trace,[0,0,1,1,2,2,3,3,3,3,3,3,3,3,4,4]);
  assert.throws(()=>mdxPlayback(song([0xe7,1])),/Truncated/);
  assert.throws(()=>mdxPlayback(song([0xe7,2])),/subcommand 2/);
});

test('hardware LFO sync pulses on delayed FM key-on, including MHOF, but skips legato',()=>{
  const setup=[0xea,0x42,210,255,0,0x70];
  const track=[0xff,216,0xfd,0,...setup,0xf0,2,0xf7,0xa0,7,0xa1,7,
    0xea,0x80,0xa2,7,0xea,0x81,0xa3,7,...[0xea,2,210,255,0,0x70],0xa4,7,0xf1,0];
  const vgm=mdxPlayback(song(track)),sync=[],keys=[];
  let frame=0;
  for(let i=64;i<vgm.length;) {
    const op=vgm[i++];
    if(op===0x61) {frame+=vgm[i]+256*vgm[i+1];i+=2;}
    else if(op===0x54) {
      const reg=vgm[i++],value=vgm[i++];
      if(reg===1) sync.push([frame,value]);
      if(reg===8 && (value&120)) keys.push(frame);
    } else {assert.equal(op,0x66);break;}
  }
  const at=tick=>Math.round(tick*44100*0.01024);
  assert.deepEqual(keys,[2,18,26,34].map(at));
  assert.deepEqual(sync,[2,18,26].flatMap(t=>[[at(t),2],[at(t)+1,0]]));
  assert.equal(frame,at(40));
});

test('long finite repeats use measured ticks and preserve a final-iteration exit',async()=>{
  const count=201;
  const body=[0x98,15,...Array(45).fill(127),0xf4,0,3,0x99,15];
  // F4 points to the operand of F5; F5 returns to the first byte of body.
  const back=-(body.length+3);
  const commands=[0xff,248,0xfd,0,0xf6,count,0,...body,0xf5,back>>8,back,0xf1,0];
  const original=song(commands);
  const {repeat}=await prepareMdxPlayback(original);
  assert.equal(repeat.extra,count-3);
  assert.equal(repeat.period,16+45*128+16);
  assert.equal(repeat.frames,Math.round((count*repeat.period-16)*8*1024*44100/4000000));
  assert.equal(readMdxLayout(original).sequences[0][5],count);

  // A changing track volume is carried into subsequent iterations.
  const changing=[...commands];
  changing.splice(7,0,0xfa);
  changing[changing.length-3]=(back-1)&255;
  await assert.rejects(prepareMdxPlayback(song(changing)),/playback sequence limit/);
});

test('short phrase repeats remain intact before a long streamed repeat',async()=>{
  const body=[0x98,15,...Array(45).fill(127)];
  const back=-(body.length+3);
  const mdx=song([0xff,248,0xfd,0,0xf6,12,0,0x99,7,0xf5,0xff,0xfb,
    0xf6,201,0,...body,0xf5,back>>8,back,0xf1,0]);
  const {bytes,repeat}=await prepareMdxPlayback(mdx);
  assert.equal(repeat.extra,198);
  const parser=new MdxRepeatParser(bytes,repeat);
  let frame=0,attacks=0;
  for (;;) {
    const event=parser.step();
    if(event.type==='end') break;
    if(event.type==='wait') frame+=event.samples;
    if(event.type==='ym2151-write' && event.register===8 && (event.value&120)) attacks++;
  }
  assert.equal(attacks,12+201);
  assert.equal(frame,Math.round((12*8+201*(16+45*128))*8*1024*44100/4000000));
});

test('nested rests on the ADPCM part preserve the full song clock',async()=>{
  const loop=(count,body)=>{
    const back=-(body.length+3);
    return [0xf6,count,0,...body,0xf5,back>>8,back];
  };
  const fm=[0xfd,0,0xa0,7,0xf1,0],end=[0xf1,0];
  const score=(timer,body)=>song(fm,'',[0xff,timer,...body,...end]);
  const short=loop(2,[1,...loop(3,[3]),0]);
  assert.deepEqual(mdxPlayback(score(255,short)),mdxPlayback(score(255,[29])));
  const long=loop(0,[...loop(100,[127]),1]);
  const ticks=256*(100*128+2);
  const playback=await prepareMdxPlayback(score(255,long));
  const frames=Math.round(ticks*1024*44100/4000000);
  assert.equal(new DataView(playback.bytes.buffer).getUint32(0x18,true),frames);
  await assert.rejects(prepareMdxPlayback(score(0,long)),/duration limit .*24 hours/);
  const bad=loop(2,[1]);bad[bad.length-1]++;
  assert.throws(()=>mdxPlayback(score(255,bad)),/Invalid MDX repeat/);
  assert.deepEqual(mdxPlayback(score(255,loop(2,[0xff,200,3]))),
    mdxPlayback(score(255,[0xff,200,3,0xff,200,3])));
});

test('independent FM loops retain their own periods and channel order on coincident attacks',async()=>{
  const end=[0xf1,0];
  function track(rest) {
    const body=[0xa0,0,...Array(31).fill(127),...rest];
    const back=-(body.length+3);
    return [0xfd,0,0xf6,255,0,...body,0xf5,back>>8,back,...end];
  }
  // Periods 4096 and 4160 meet again after 65 and 64 passes.
  const score=trackSong([track([126]),track([126,63]),...Array(7).fill(end)],'');
  const {bytes,repeat}=await prepareMdxPlayback(score);
  const parser=new MdxRepeatParser(bytes,structuredClone(repeat));
  const attacks=[];
  let frames=0;
  for (;;) {
    const e=parser.step();
    if (e.type==='end') break;
    if (e.type==='wait') frames+=e.samples;
    if (e.type==='ym2151-write' && e.register===8 && (e.value&120)) attacks.push([frames,e.value&7]);
  }
  const toFrames=tick=>Math.round(tick*56*1024*44100/4000000);
  const expected=[4096,4160].flatMap((period,ch)=>
    Array.from({length:255},(_,i)=>[toFrames(i*period),ch]));
  assert.deepEqual(attacks,expected.sort((a,b)=>a[0]-b[0] || a[1]-b[1]));
  assert.equal(frames,toFrames(4160*255));
  assert.equal(parser.header.totalSamples,frames);
});

test('a bounded timeline streams different consecutive repeats beyond one hour',async()=>{
  const loop=note=>[0xf6,250,0,note,127,127,0xf5,0xff,0xfa];
  const score=song([0xff,32,0xfd,0,...loop(0x98),...loop(0x99),0xf1,0]);
  assert.throws(()=>mdxPlayback(score),/duration limit/);
  const {bytes,repeat}=await prepareMdxPlayback(score);
  assert.equal(repeat.extra,0);
  const parser=new MdxRepeatParser(bytes,repeat);
  let frames=0,attacks=0;
  for(;;) {
    const event=parser.step();
    if(event.type==='end') break;
    if(event.type==='wait') frames+=event.samples;
    if(event.type==='ym2151-write' && event.register===8 && (event.value&120)) attacks++;
  }
  assert.equal(attacks,500);
  assert.equal(frames,Math.round(500*256*224*1024*44100/4000000));
  assert.equal(frames,parser.header.totalSamples);
});

test('verified FM repeats fit by encoded size and reject oversized command streams',async()=>{
  function denseScore(changes) {
    const body=Array.from({length:changes},()=>[0xfd,0,0xa0,0]).flat();
    const back=-(body.length+3);
    return song([0xf6,255,0,...body,0xf5,back>>8,back,0xf1,0]);
  }
  const {bytes,repeat}=await prepareMdxPlayback(denseScore(500));
  assert.equal(repeat.extra,252);
  assert.equal(repeat.period,500);
  const parser=new MdxRepeatParser(bytes,repeat);
  assert.equal(parser.header.totalSamples,Math.round(255*500*56*1024*44100/4000000));
  await assert.rejects(prepareMdxPlayback(denseScore(3600)),/playback .* limit/);
});

test('a dense FM repeat can stream alongside a repeating PDX sample',async()=>{
  const loop=body=>{
    const back=-(body.length+3);
    return [0xf6,255,0,...body,0xf5,back>>8,back,0xf1,0];
  };
  const fm=loop(Array.from({length:500},()=>[0xfd,0,0xa0,0]).flat());
  const pcm=loop([0x80,115,127,127,127]);
  const pdx=new Uint8Array(769),view=new DataView(pdx.buffer);
  view.setUint32(0,768);view.setUint32(4,1);pdx[768]=0x42;
  const {repeat}=await prepareMdxPlayback(song(fm,'KIT',pcm),pdx);
  assert.equal(repeat.extra,252);
  assert.equal(repeat.period,500);
  assert.deepEqual(repeat.timeline.samplesBySlot.get(0),Uint8Array.of(0x42));
});

test('a repeated rest advances the clock through a later note or the end of the track',async()=>{
  const rests=Array(32).fill(127);
  const back=-(rests.length+3);
  for (const suffix of [[],[0x98,7]]) {
    const mdx=song([0xfd,0,0x98,7,0xf6,255,0,...rests,0xf5,back>>8,back,...suffix,0xf1,0]);
    const {bytes,repeat}=await prepareMdxPlayback(mdx);
    const parser=new MdxRepeatParser(bytes,repeat);
    const attacks=[];
    let frames=0;
    for (;;) {
      const e=parser.step();
      if(e.type==='end') break;
      if(e.type==='wait') frames+=e.samples;
      if(e.type==='ym2151-write' && e.register===8 && (e.value&120)) attacks.push(frames);
    }
    const toFrames=ticks=>Math.round(ticks*56*1024*44100/4000000);
    const afterRests=8+255*32*128;
    assert.deepEqual(attacks,suffix.length ? [0,toFrames(afterRests)] : [0]);
    assert.equal(frames,toFrames(afterRests+(suffix.length?8:0)));
    assert.equal(parser.header.totalSamples,frames);
  }
});

test('streamed tempo changes preserve every key-on and the final wait across 201 passes',async()=>{
  const count=201;
  const body=[0x98,15,0xff,250,...Array(45).fill(127),0xf4,0,5,0xff,246,0x99,15];
  const back=-(body.length+3);
  const mdx=song([0xfd,0,0xff,252,3,0xf6,count,0,...body,0xf5,back>>8,back,7,0xf1,0]);
  const {bytes,repeat}=await prepareMdxPlayback(mdx);
  const parser=new MdxRepeatParser(bytes,repeat);
  const observed=[];
  let frames=0;
  for (;;) {
    const e=parser.step();
    if (e.type==='end') break;
    if (e.type==='wait') frames+=e.samples;
    if (e.type==='ym2151-write' && e.register===8 && (e.value&120)) observed.push(frames);
  }

  // Four intro ticks. Each new pass inherits the previous pass's last tempo.
  const sampleAt=counts=>Math.round(counts*7056/625);
  let counts=4*4;
  const expected=[];
  for (let i=0;i<count;i++) {
    expected.push(sampleAt(counts));
    counts+=16*(i===0?4:10)+45*128*6;
    if (i+1<count) {
      expected.push(sampleAt(counts));
      counts+=16*10;
    }
  }
  // The final repeat exit skips the last tempo write and second note.
  counts+=8*6;
  assert.deepEqual(observed,expected);
  assert.equal(frames,sampleAt(counts));
  assert.equal(parser.header.totalSamples,frames);
});

test('a streamed PCM8 fade preserves the last frame and both DMA streams across a checkpoint',async()=>{
  const end=[0xf1,0],bank=new Uint8Array(768+16000);
  for (let i=768;i<bank.length;i++) bank[i]=(i*17+(i>>3))&255;
  const table=new DataView(bank.buffer);
  table.setUint32(0,768);table.setUint32(4,16000);
  function score(rests,latePart) {
    const tracks=Array(16).fill(end);
    tracks[0]=[0xe8,0xff,0,...rests,0xff,236,6,0xe7,1,0,127,31,...end];
    for (const part of [0,7]) {
      const start=part===latePart?3:0;
      tracks[8+part]=[...rests,...(start?[start-1]:[]),0xfb,15,0xfc,part?2:1,
        0xed,0,0xf8,8,0x80,219,...end];
    }
    return trackSong(tracks,'KIT');
  }
  function readTail(parser,prefixFrames,verifyRestore) {
    const checkpointFrame=prefixFrames+10000;
    let frame=0,writes=[];
    const targets=[0,1].map(side=>({writeRegister(register,value) {
      if (frame>=checkpointFrame) writes.push([frame-prefixFrames,side,register,value]);
    }}));
    const chips={okim6258:targets[0],resolveChip:(_,side)=>targets[side]};
    const advance=count=>parser.consumeWait(chips,count,n=>{frame+=n;});
    let saved,remaining;
    function finish() {
      for (;;) {
        const event=parser.playStep(chips);
        if (event.type==='end') break;
        if (event.type!=='wait') continue;
        if (frame<checkpointFrame && frame+event.samples>checkpointFrame) {
          remaining=frame+event.samples-checkpointFrame;
          advance(checkpointFrame-frame);
          saved=parser.savePlaybackState();
          advance(remaining);
        } else advance(event.samples);
      }
      assert.equal(frame,parser.header.totalSamples);
      return {frames:frame-prefixFrames,writes};
    }
    const result=finish();
    assert.ok(saved && remaining>0);
    for (const side of [0,1]) {
      assert.ok(writes.some(([,chip,reg])=>chip===side && reg===1));
      assert.ok(writes.some(([,chip,reg,value])=>chip===side && reg===0 && value===1));
    }
    if (verifyRestore) {
      parser.reset();
      parser.loadPlaybackState(saved);
      frame=checkpointFrame;
      writes=[];
      advance(remaining);
      assert.deepEqual(finish(),result);
    }
    return result;
  }
  const rests=Array(625).fill(127); // Exactly 80,000 ticks; integral frame count.
  const prefixFrames=80000*256*7056/625;
  for (const latePart of [0,7]) {
    const short=readTail(new Ym2612VGM(mdxPlayback(score([],latePart),bank)),0,false);
    const long=await prepareMdxPlayback(score(rests,latePart),bank);
    assert.ok(long.repeat);
    assert.deepEqual(readTail(new MdxRepeatParser(long.bytes,long.repeat),prefixFrames,true),short);
  }
});

test('post-repeat fade matches linear FM writes and the final retimed ADPCM stop',async()=>{
  const period=5625;
  function loop(count,head) {
    const body=[...head,...Array(43).fill(127),104];
    const back=-(body.length+3);
    return [0xf6,count,0,...body,0xf5,back>>8,back];
  }
  function score(count) {
    return song([0xff,248,0xfd,0,...loop(count,[0x98,15]),0xe7,1,0,0xa0,255,0xf1,0],
      'KIT',[...loop(count,[15]),0xf7,0x80,7,0xed,0,0xf7,0x80,255,0xf1,0]);
  }
  const bank=new Uint8Array(768+8192),view=new DataView(bank.buffer);
  view.setUint32(0,768);view.setUint32(4,8192);
  // This period spans an integral number of samples; the two suffixes
  // therefore have identical rounding even though their start times differ.
  function tail(parser,count) {
    const start=count*period*8*7056/625;
    let frame=0;
    const writes=[];
    for (;;) {
      const e=parser.step();
      if (e.type==='end') break;
      if (e.type==='wait') frame+=e.samples;
      else if (frame>=start) writes.push([frame-start,e]);
    }
    assert.equal(frame,parser.header.totalSamples);
    return {writes,length:frame-start};
  }
  const linear=tail(new Ym2612VGM(mdxPlayback(score(4),bank)),4);
  const {bytes,repeat}=await prepareMdxPlayback(score(201),bank);
  const streamed=tail(new MdxRepeatParser(bytes,repeat),201);
  assert.deepEqual(streamed,linear);
  assert.ok(streamed.length>Math.round(126*8*7056/625));
  assert.ok(streamed.writes.some(([,e])=>e.type==='ym2151-write' && e.register===0x78));
});

test('fade within a long repeat follows reissued fade timing and drains active PCM',async()=>{
  const bank=new Uint8Array(768+8192),view=new DataView(bank.buffer);
  view.setUint32(0,768);
  view.setUint32(4,8192);
  const body=[0xe7,1,0,0x98,15,0xe7,1,12,0xa0,255,...Array(45).fill(127)];
  const back=-(body.length+3);
  function score(count) {
    return song([0xff,255,0xfd,0,0xf6,count,0,...body,0xf5,back>>8,back,0xf1,0],
      'KIT',[0xf7,0x80,255,0xed,0,0xf7,0x80,255,0xf1,0]);
  }
  const expected=mdxPlayback(score(4),bank);
  assert.throws(()=>mdxPlayback(score(201),bank),/sequence limit/);
  const {bytes}=await prepareMdxPlayback(score(201),bank);
  assert.deepEqual(bytes,expected);
  // Eight attenuation steps before the second fade, then 55 at eight ticks.
  const fmEnd=Math.round((16+55*8)*7056/625);
  assert.ok(new DataView(bytes.buffer).getUint32(0x18,true)>fmEnd);
});

test('repeated fade commands can reach silence several iterations into the original loop',async()=>{
  function score(count) {
    const body=[0xe7,1,0,0x98,9];
    const back=-(body.length+3);
    return song([0xfd,0,0xf6,count,0,...body,0xf5,back>>8,back,
      0xf6,201,0,...Array(45).fill(127),0xf5,0xff,0xd0,0xf1,0]);
  }
  // The second repeat would exceed the tick limit after the audible song.
  const short=song([0xfd,0,...Array.from({length:20},()=>[0xe7,1,0,0x98,9]).flat(),0xf1,0]);
  assert.deepEqual((await prepareMdxPlayback(score(201))).bytes,mdxPlayback(short));
});

test('synchronized fade prefixes preserve same-tick and next-tick signals at the scan boundary',async()=>{
  // A starts P at tick 126. P signals A back, so A wakes at tick 127,
  // resets the fade speed and keys on. The initial prefix ends at tick 126.
  function score(count) {
    const body=Array(45).fill(127);
    return song([0xff,248,0xfd,0,125,0xef,8,0xee,0xe7,1,8,0x98,255,
      0xf6,count,0,...body,0xf5,0xff,0xd0,0xf1,0],'',
      [0xee,0xef,0,0xe7,1,0,0xf1,0]);
  }
  const control=mdxPlayback(score(4));
  assert.throws(()=>mdxPlayback(score(201)),/sequence limit/);
  const {bytes}=await prepareMdxPlayback(score(201));
  assert.deepEqual(bytes,control);
  assert.equal(new DataView(bytes.buffer).getUint32(0x18,true),Math.round((127+63*6)*8*7056/625));
});

test('a fade behind an unsignalled wait cannot terminate another long track',async()=>{
  const body=Array(45).fill(127);
  const mdx=song([0xef,0,0xf6,201,0,...body,0xf5,0xff,0xd0,0xf1,0],'',
    [0xee,0xe7,1,0,0xf1,0]);
  await assert.rejects(prepareMdxPlayback(mdx),/sequence limit/);
});

test('long PCM8 fades retain both panned sample streams up to the final tick',async()=>{
  const length=8192,bank=new Uint8Array(768+2*length),v=new DataView(bank.buffer);
  for (const slot of [0,1]) {
    const offset=768+slot*length;
    v.setUint32(slot*8,offset);v.setUint32(slot*8+4,length);
    bank.fill(slot===0?0x15:0xba,offset,offset+length);
  }
  function score(count,fade=true) {
    const end=[0xf1,0],tracks=Array.from({length:16},()=>end);
    // Reissue the fade at tick 16 to move its end beyond the initial scan.
    tracks[0]=[0xe8,0xff,254,...(fade?[0xe7,1,0]:[]),15,...(fade?[0xe7,1,4]:[]),
      0xf6,count,0,...Array(45).fill(127),0xf5,0xff,0xd0,...end];
    tracks[8]=[0xfb,15,0xfc,1,0x80,255,...end];
    tracks[15]=[0xfb,15,0xfc,2,0x81,255,...end];
    return trackSong(tracks,'KIT');
  }
  const control=mdxPlayback(score(4),bank);
  assert.throws(()=>mdxPlayback(score(201),bank),/sequence limit/);
  const {bytes}=await prepareMdxPlayback(score(201),bank);
  assert.deepEqual(bytes,control);
  const header=new DataView(bytes.buffer);
  assert.ok(header.getUint32(0x90,true)&0x40000000);
  assert.equal(header.getUint32(0x18,true),Math.round((16+55*4)*2*7056/625));
  const blocks=[];
  for (let at=0x100;bytes[at]===0x67;) {
    const size=header.getUint32(at+3,true);
    blocks.push(bytes.subarray(at+7,at+7+size));
    at+=7+size;
  }
  assert.deepEqual(blocks.map(block=>block.length),[944,944]);
  assert.notDeepEqual(blocks[0],blocks[1]);
  await assert.rejects(prepareMdxPlayback(score(201,false),bank),/sequence limit/);
});

test('201 PCM8 repeats reuse stereo phrases and match linear audio through stop',async()=>{
  const bank=new Uint8Array(768+128),view=new DataView(bank.buffer);
  for (const slot of [0,1]) {
    const offset=768+slot*64;
    view.setUint32(8*slot,offset);view.setUint32(8*slot+4,64);
    for (let i=0;i<64;i++) bank[offset+i]=(slot?0xbc:0x23)^(i*37);
  }
  function score(padding,mode='rest',pans=[1,2],rates=[4,4],fade=null,postRepeatP=null) {
    const end=[0xf1,0],tracks=Array.from({length:16},()=>end);
    function repeat(body) {
      const back=-(body.length+3);
      return [0xf6,201,0,...body,0xf5,back>>8,back];
    }
    tracks[0]=[0xe8,0xff,255,...(fade?[...repeat([23]),...fade,127]:[]),...end];
    for (const [part,slot] of [[8,0],[15,1]]) {
      // Repeated PCM8-enable commands have no timing or sound effect. They
      // exceed the linear instruction budget without changing the control song.
      const note=0x80+slot;
      const notes={
        rest:[note,15,7],
        stopAtBoundary:[7,note,15],
        tied:[note,7,7,0xf7,note,7],
        staggered:slot?[note,11,7,0xf7,note,3]:[note,7,7,0xf7,note,7],
        alternating:slot?[7,note,7,7]:[note,7,7,0xf7,note,7],
        overlap:slot?[6,note,9,6]:[note,7,7,0xf7,note,7],
        retrigger:[note,23],
        continuous:[0xf7,note,23],
      };
      const body=[...Array(padding).fill(0xe8),...notes[mode]];
      tracks[part]=[0xfc,pans[slot],0xfb,15,0xed,rates[slot],...repeat(body),...(slot===0 && postRepeatP ? postRepeatP : fade?[note,219]:[]),...end];
    }
    return trackSong(tracks,'KIT');
  }
  const streamed=await prepareMdxPlayback(score(700),bank);
  assert.equal(streamed.repeat.extra,198);
  const linear=await prepareMdxPlayback(score(0),bank);
  assert.ok(!linear.repeat);

  const {Oki6258AudioEngine}=await import('../js/okim6258audioengine.js');
  const {default:factory}=await import('../generated/okim6258_wasm.js');
  async function render(song) {
    const chips=[];
    try {
      for(let i=0;i<2;i++) chips.push(await Oki6258AudioEngine.create({moduleFactory:factory,clock:8000000,flags:6,outputSampleRate:44100}));
      const targets=chips.map(chip=>({writeRegister:(r,v)=>chip.writeOki6258(r,v)}));
      const player=new VgmPlayer({
        sampleRate:()=>44100,reset:()=>chips.forEach(chip=>chip.reset()),
        vgmTargets:{okim6258:targets[0],resolveChip:(name,i)=>name==='okim6258'?targets[i]:undefined},
        processFrames(n){return {left:chips[0].processFrames(n).left,right:chips[1].processFrames(n).right};}
      });
      if(song.repeat) player.parser=new MdxRepeatParser(song.bytes,song.repeat);
      else player.load(song.bytes);
      player.play();
      const n=player.parser.header.totalSamples,out=[new Float32Array(n),new Float32Array(n)];
      for(let i=0;i<n;i+=128) {
        const size=Math.min(128,n-i);
        assert.equal(player.process(out[0].subarray(i,i+size),out[1].subarray(i,i+size),size),size);
      }
      assert.equal(player.process(new Float32Array(1),new Float32Array(1),1),0);
      return out;
    } finally {chips.forEach(chip=>chip.dispose());}
  }
  const output=await render(streamed);
  assert.ok(output.every(side=>side.some(value=>value!==0)));
  assert.notDeepEqual(output[0],output[1]);
  assert.deepEqual(output,await render(linear));
  for (const mode of ['stopAtBoundary','tied','staggered','alternating','retrigger']) {
    const held=await prepareMdxPlayback(score(700,mode),bank);
    assert.ok(held.repeat.start>=24 && held.repeat.start<48);
    assert.deepEqual(await render(held),await render(await prepareMdxPlayback(score(0,mode),bank)));
  }
  const swapped=await prepareMdxPlayback(score(700,'alternating',[2,1]),bank);
  assert.equal(swapped.repeat.extra,198);
  assert.deepEqual(await render(swapped),await render(await prepareMdxPlayback(score(0,'alternating',[2,1]),bank)));
  // Center and left meet on one tick. Only an actual phrase boundary is reusable.
  const centered=await prepareMdxPlayback(score(700,'alternating',[1,3]),bank);
  assert.equal(centered.repeat.extra,198);
  assert.deepEqual(await render(centered),await render(await prepareMdxPlayback(score(0,'alternating',[1,3]),bank)));
  async function checkContinuousMix(pdx,rates,pans,fade=null) {
    const full=score(700,'overlap',pans,rates,fade);
    assert.throws(()=>mdxPlayback(full,pdx),/sequence limit/);
    const prepared=await prepareMdxPlayback(full,pdx);
    const control=await prepareMdxPlayback(score(0,'overlap',pans,rates,fade),pdx);
    assert.deepEqual(prepared.bytes,control.bytes);
    assert.deepEqual(await render(prepared),await render(control));
  }
  await checkContinuousMix(bank,[4,4],[1,3]);
  await checkContinuousMix(bank,[4,4],[3,2]);
  // Both samples outlast the 126-tick fade even at the fastest PCM8 rate.
  const sustained=new Uint8Array(768+2*512),table=new DataView(sustained.buffer);
  for (const slot of [0,1]) {
    const offset=768+512*slot;
    table.setUint32(8*slot,offset);table.setUint32(8*slot+4,512);
    for (let i=0;i<512;i++) sustained[offset+i]=bank[768+64*slot+i%64];
  }
  const initialFade=[0xe7,1,0];
  await checkContinuousMix(sustained,[1,3],[1,3],initialFade);
  await checkContinuousMix(sustained,[3,1],[3,2],initialFade);
  async function checkFadeTiming(commands,timerCounts) {
    for (const [mode,pans] of [['rest',[1,2]],['overlap',[1,3]]]) {
      const build=padding=>score(padding,mode,pans,[1,3],commands);
      const prepared=await prepareMdxPlayback(build(700),sustained);
      assert.equal(Boolean(prepared.repeat),mode==='rest');
      const control={bytes:mdxPlayback(build(0),sustained)};
      const total=new DataView(prepared.bytes.buffer).getUint32(0x18,true);
      assert.equal(total,new DataView(control.bytes.buffer).getUint32(0x18,true));
      // A last mixed ADPCM byte can extend the rounded stop by one frame.
      const expected=Math.round((201*24+timerCounts)*7056/625);
      assert.ok(total===expected || total===expected+1, 'fade with '+timerCounts+' timer counts ended at '+total);
      const audio=await render(prepared);
      assert.ok(audio.every(side=>side.subarray(-128).some(value=>value!==0)));
      assert.deepEqual(audio,await render(control));
    }
  }
  // At tick 126 the original fade has already ended. Just before that,
  // changing the speed resets the interval until the next attenuation step.
  for (const [at,endTick] of [[123,133],[124,129],[125,130],[126,126]]) {
    await checkFadeTiming([...initialFade,at-1,0xe7,1,6],endTick);
  }
  // At Timer B 255 each tick takes one timer count. Switching to 250
  // adds five counts per remaining tick without changing the fade's end tick.
  const speed=[0xe7,1,6],tempo=[0xff,250];
  for (const [tempoTick,events] of [
    [123,[122,...tempo,0,...speed]],
    [124,[123,...tempo,...speed]],
    [124,[123,...speed,...tempo]],
    [125,[123,...speed,0,...tempo]],
    [129,[123,...speed,4,...tempo]],
    [130,[123,...speed,5,...tempo]]
  ]) {
    await checkFadeTiming([...initialFade,...events],129+5*Math.max(0,129-tempoTick));
  }
  // P changes sample after 12 ticks; W sustains throughout the fade. Slot 2
  // is a short copy of slot 1, so length alone controls natural completion.
  const tailBank=new Uint8Array(sustained.length+768+16);
  tailBank.set(sustained.subarray(768),1536);
  const slotOne=table.getUint32(8);
  tailBank.set(sustained.subarray(slotOne,slotOne+16),tailBank.length-16);
  const tailTable=new DataView(tailBank.buffer);
  for (const slot of [0,1]) {
    tailTable.setUint32(slot*8,table.getUint32(slot*8)+768);
    tailTable.setUint32(slot*8+4,table.getUint32(slot*8+4));
  }
  tailTable.setUint32(16,tailBank.length-16);tailTable.setUint32(20,16);
  // Bank 1 maps notes 0 and 2 to the long and short samples; note 1 is empty.
  tailBank.set(tailBank.subarray(8,16),96*8);
  tailBank.set(tailBank.subarray(16,24),98*8);
  const fadeFrame=tick=>Math.round((201*24+tick)*7056/625);
  for (const [mode,pans] of [['rest',[1,2]],['overlap',[3,2]]]) {
    const build=(padding,tail)=>score(padding,mode,pans,[1,3],initialFade,tail);
    const linear=tail=>({bytes:mdxPlayback(build(0,tail),tailBank)});
    async function compareTail(tail,explicit) {
      const expanded=await prepareMdxPlayback(build(700,tail),tailBank);
      assert.equal(Boolean(expanded.repeat),mode==='rest');
      const audio=await render(expanded);
      assert.deepEqual(audio,await render(linear(tail)));
      assert.deepEqual(audio,await render(linear(explicit)));
      return audio;
    }
    const silent=await render(linear([0x80,11,127]));
    for (const slot of [1,2]) for (const delay of [0,4,9]) {
      const note=0x80+slot;
      const tail=[0x80,11,0xf0,delay,note,199];
      const explicit=[0x80,11,...(delay?[delay-1]:[]),note,199-delay];
      const audio=await compareTail(tail,explicit);
      const first=audio[0].findIndex((v,i)=>v!==silent[0][i]);
      assert.ok(Math.abs(first-fadeFrame(12+delay))<16,'retrigger at tick '+(12+delay)+' frame '+first);
      const tailSounds=audio[0].subarray(-128).some(value=>value!==0);
      assert.equal(tailSounds,slot===1,'natural end of slot '+slot);
      assert.ok(audio[1].subarray(-128).some(value=>value!==0),'W remains audible');
    }
    // The second note continues the tie. Move the parameter writes from
    // tick 8 to the next untied note to test exactly when they take effect.
    const tied=[0xf7,0x80,7],continuation=[0x80,15];
    const changes=[[0xfb,8],[0xfc,2],[0xed,4]];
    for (const delay of [0,5]) {
      const next=[0xf0,delay,0x81,199];
      const unchanged=await render(linear([...tied,...continuation,...next]));
      for (let mask=1;mask<8;mask++) {
        const writes=changes.flatMap((command,index)=>mask&(1<<index)?command:[]);
        const tail=[...tied,...writes,...continuation,...next];
        const atRetrigger=[...tied,...continuation,...writes,...next];
        const audio=await compareTail(tail,atRetrigger);
        const onset=fadeFrame(24+delay);
        for (const side of [0,1]) {
          assert.deepEqual(audio[side].subarray(0,onset-1),unchanged[side].subarray(0,onset-1));
        }
        assert.ok(audio.some((wave,side)=>wave.subarray(onset).some((v,i)=>v!==unchanged[side][onset+i])),
          'control writes affect the next PCM8 note: '+[mode,mask,delay]);
      }
    }
    // Switch banks under the tie, sample the new bank on the next attack,
    // then return to bank 0. Explicit note numbers in bank 0 are the control.
    for (const delay of [0,5]) {
      const keyDelay=[0xf0,delay],back=[0xfd,0,0xf0,0,0x80,127];
      const lead=[...tied,...continuation,...keyDelay];
      const restControl=[...lead,23,...back];
      const rested=await render(linear(restControl));
      for (const [note,alias] of [[0,1],[1,null],[2,2]]) {
        const tail=[...tied,0xfd,1,...continuation,...keyDelay,0x80+note,23,...back];
        const explicit=alias===null?restControl:[...lead,0x80+alias,23,...back];
        const audio=await compareTail(tail,explicit);
        const attack=fadeFrame(24+delay),release=fadeFrame(48);
        const differs=audio[0].subarray(attack,release).some((v,i)=>v!==rested[0][attack+i]);
        assert.equal(differs,alias!==null,'bank 1 slot '+note);
        assert.ok(audio[0].subarray(release+16,release+128).some(v=>v!==0),'bank 0 sounds again');
      }
    }
    // Base attenuation 37 reaches the PCM8 mute threshold (43) at tick 12.
    const quiet=await render(linear([0x80,7,127]));
    for (const delay of [3,4,5]) {
      const setup=[0x80,7,0xfb,128+37];
      const audio=await compareTail([...setup,0xf0,delay,0x81,199],
        [...setup,delay-1,0x81,199-delay]);
      assert.equal(audio[0].every((v,i)=>v===quiet[0][i]),delay>=4,
        'fade attenuation at delayed tick '+(8+delay));
      assert.ok(audio[1].subarray(-128).some(value=>value!==0));
    }
  }
  // P stays keyed across the boundary, but its 15-byte sample runs out
  // 7.5 ticks after onset at F4. At F0 it lasts until the explicit stop.
  const short=bank.slice();
  new DataView(short.buffer).setUint32(4,15);
  const earlyEnd=await prepareMdxPlayback(score(700,'overlap',[1,3]),short);
  assert.equal(earlyEnd.repeat.extra,198);
  assert.deepEqual(await render(earlyEnd),await render(await prepareMdxPlayback(score(0,'overlap',[1,3]),short)));
  await checkContinuousMix(short,[0,4],[1,3]);
  await assert.rejects(prepareMdxPlayback(score(700,'continuous'),bank),/sequence limit/);
});

test('long mixed PCM8 phrases feed bytes at the chip clock on both outputs',()=>{
  const phrase=new Uint8Array(200000);
  const events=[0,1].map(side=>({tick:side*100,register:'sample',value:0,side}));
  const parser=new Ym2612VGM(encodeMdxTimeline({events,lastTick:2000,stereo:true,mixParts:true,
    usedSlots:new Set([0]),samplesBySlot:new Map([[0,phrase]])}));
  let frame=0;
  const counts=[0,0],start=[0,0],maxLead=[0,0];
  const chips=counts.map((_,side)=>({writeRegister(register,value){
    if(register===0 && value===2) start[side]=frame;
    if(register===1) {
      const expected=(frame-start[side])*7812.5/44100;
      maxLead[side]=Math.max(maxLead[side],Math.abs(counts[side]++-expected));
    }
  }}));
  const targets={okim6258:chips[0],resolveChip:()=>chips[1]};
  for(;;) {
    const event=parser.playStep(targets);
    if(event.type==='end') break;
    if(event.type==='wait') parser.consumeWait(targets,event.samples,n=>{frame+=n;});
  }
  assert.deepEqual(counts,[phrase.length,phrase.length]);
  assert.ok(start[1]>start[0]);
  for(const lead of maxLead) assert.ok(lead<1, 'stream drift in bytes: '+lead);
});
