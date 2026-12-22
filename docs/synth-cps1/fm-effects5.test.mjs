// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {assembleSong} from './sequencer/assembler.js';
import {OkiPoll5} from './sequencer/oki-audition.js';
import {FmEffects5,musicWrites5} from './sequencer/fm-effects5.js';
import {prepareEffect5} from './sequencer/effect-song5.js';
import {fm5Patch} from './sequencer/fm-audition.js';

const bank=Uint8Array.from([7,4,6].flatMap(alg=>[120,0,0,0,0,0,0,192+alg,
  ...Array.from({length:20},(_,i)=>i+1),3,25,67,4]));
function prepare(version,ch,body,table=bank){
  const bytes=new Uint8Array(25+body.length);
  bytes[2+2*ch]=25;
  bytes.set(body,25);
  return prepareEffect5(bytes,version,[],6,0,table).fm;
}

for(const version of ['5.00','5.02'])test(version+' priority FM effect restores the latest music patch at END',()=>{
  for(let ch=0;ch<8;ch++){
    const fx=new FmEffects5(),out=[];
    fx.tempo=512;
    const write=(r,v)=>out.push([r,v]);
    function patch(id){
      const writes=fm5Patch(ch,bank.slice(id*32)).writes;
      for(const w of musicWrites5({slot:'FM'+(ch+1),mnemonic:'INSTR',fmPatch:true},writes))
        if(fx.accept(w.register,w.value,w.owner5,w.patch5))write(w.register,w.value);
      return writes.map(w=>[w.register,w.value]);
    }
    patch(0);
    const tracks=prepare(version,ch,[8,1,6,128,7,60,45,32,7,100,46,23]);
    const counts=[];
    let restore;
    for(let n=1;n<=8;n++){
      out.length=0;
      if(n<=3)fx.load({tracks,priority:n===2?5:6},write);
      fx.advance(write);
      if(n===4)restore=patch(2);
      assert.equal(fx.accept(8,120+ch),n===8);
      assert.equal(fx.accept(8,120+(ch+1)%8),true);
      counts.push(out.length);
    }
    assert.equal(counts[0],counts[2]);
    assert.deepEqual([counts[1],counts[3]],[1,1]);
    assert.deepEqual(out.slice(9),[[8,120+ch],[8,ch],...restore]);
    assert.equal(fx.tracks[ch],null);
  }
});
test('reject unresolved FM effect instruments, shared LFO',()=>{
  assert.throws(()=>prepare('5.02',0,[8,3,23]),/Missing FM/);
  const table=bank.slice();
  table[1]=1;
  assert.throws(()=>prepare('5.02',0,[8,0,23],table),/Shared LFO/);
});
for(const version of ['5.00','5.02'])test(version+' mixed TEMPO updates follow FM then OKI scan order',()=>{
  const bytes=assembleSong(`TRACK FM1
    INSTR 1
    GATE 128
    VOL 60
    NOTE 13, 1
    TEMPO 512
    REST 1
    VOL 100
    NOTE 14, 1
    END
  TRACK OKI1
    TEMPO 256
    VOL 6
    NOTE 2, 1
    REST 1
    TEMPO 768
    NOTE 3, 1
    REST 1
    END`,{version,base:0});
  const fx=new FmEffects5(), poll=new OkiPoll5();
  fx.tempo=poll.tempo=512;
  const passes=[],commands=[];
  for(let n=0;n<12;n++){
    if([1,2,3].includes(n)){
      const song=prepareEffect5(bytes,version,[1,2],n===2?5:6,0,bank);
      fx.load(song,()=>{});
      poll.loadSong(song);
    }
    fx.advance(()=>{});
    poll.advanceSongs();
    assert.equal(fx.tempo,poll.tempo);
    passes.push([fx.tempo,fx.tracks[0]?.cursor??0,poll.songs[0]?.cursor??0]);
    commands.push(...(poll.scan([1,3,5,8,10].includes(n)?1:0)?.commands??[]));
  }
  assert.deepEqual(passes,[[512,0,0],[256,1,1],[256,1,1],[256,1,1],
    [256,1,1],[256,1,1],[512,2,2],[768,2,3],[768,3,4],[768,0,0],[768,0,0],[768,0,0]]);
  assert.deepEqual(commands,[8,129,18,8,129,18,130,18]);
});

test('a shorter OKI track releases its slot while FM keeps changing tempo',()=>{
  const version='5.02';
  const bytes=assembleSong(`TRACK FM2
    TEMPO 768
    REST 1
    REST 1
    TEMPO 384
    REST 1
    END
  TRACK OKI2
    VOL 8
    NOTE 2, 1
    END`,{version,base:0});
  const song=prepareEffect5(bytes,version,[1],6,0,bank);
  const fm=new FmEffects5(),oki=new OkiPoll5();
  fm.load(song,()=>{});
  oki.loadSong(song);
  for(const tempo of [768,768,384,384,384]){
    fm.advance(()=>{});
    oki.advanceSongs();
    assert.equal(fm.tempo,tempo);
    assert.equal(oki.tempo,tempo);
    assert.equal(oki.peers.slots[1]?.cursor,fm.tracks[1]?.cursor);
    assert.equal(fm.peers.slots[1]?.cursor,oki.songs[1]?.cursor);
  }
  assert.equal(fm.tracks[1],null);
  assert.equal(oki.songs[1],null);
});

for(const version of ['5.00','5.02'])test(version+' independent priority challenges share only accepted tempo changes',async()=>{
  const {postEffect5}=await import('./timed-audio.js');
  const both=`TRACK FM1
    INSTR 1
    GATE 128
    VOL 60
    NOTE 13, 1
    TEMPO 512
    REST 1
    VOL 100
    NOTE 14, 1
    END
  TRACK OKI1
    TEMPO 256
    VOL 6
    NOTE 2, 1
    REST 1
    TEMPO 768
    NOTE 3, 1
    REST 1
    END`;
  const fmOnly=`TRACK FM1
    TEMPO 384
    INSTR 1
    VOL 90
    NOTE 15, 1
    REST 1
    NOTE 16, 1
    REST 1
    END`;
  const okiOnly=`TRACK OKI1
    TEMPO 512
    VOL 7
    NOTE 3, 1
    REST 1
    NOTE 2, 1
    END`;
  const fm=new FmEffects5(),oki=new OkiPoll5();
  fm.tempo=oki.tempo=512;
  const fmPort={postMessage:({fmEffect5})=>fm.load(fmEffect5.song,()=>{})};
  const okiPort={postMessage:({effect5})=>oki.loadSong(effect5.song)};
  const triggers=[null,[both,6],[fmOnly,7],[both,6],[okiOnly,5],[both,5],[okiOnly,7]];
  const states=[];
  for(let n=0;n<12;n++){
    if(triggers[n]){
      const [text,p]=triggers[n];
      const song=prepareEffect5(assembleSong(text,{version,base:0}),version,[1,2],p,0,bank);
      postEffect5(fmPort,okiPort,{song});
      assert.ok(oki.next!==null);
    }
    fm.advance(()=>{});
    oki.advanceSongs();
    assert.equal(fm.tempo,oki.tempo);
    assert.equal(fm.peers.slots[0]?.cursor,oki.songs[0]?.cursor);
    assert.equal(oki.peers.slots[0]?.cursor,fm.tracks[0]?.cursor);
    states.push([fm.tempo,fm.tracks[0]?.priority??0,oki.priorities[0]??0]);
  }
  assert.deepEqual(states,[[512,0,0],[256,6,6],[384,7,6],[256,7,6],
    [256,7,6],[256,7,6],[512,7,7],[512,7,7],[512,7,7],[512,7,7],[512,0,7],[512,0,0]]);
});

for(const version of ['5.00','5.02'])test(version+' direct OKI interruption cancels pending TEMPO until the slot retires',async()=>{
  const {postEffect5}=await import('./timed-audio.js');
  const fm=new FmEffects5(),oki=new OkiPoll5();
  fm.tempo=oki.tempo=512;
  const fmPort={postMessage:({fmEffect5:fx})=>fm.peers.direct(fx.record,fx.directId)};
  const okiPort={postMessage:({effect5:fx})=>oki.requestEffect(fx.record,null,0,44100,fx.directId)};
  const both=`TRACK FM1
    INSTR 1
    VOL 60
    NOTE 13, 1
    TEMPO 512
    REST 1
    NOTE 14, 1
    END
  TRACK OKI1
    TEMPO 256
    VOL 6
    NOTE 2, 1
    REST 1
    TEMPO 768
    NOTE 3, 1
    REST 1
    END`;
  const single=`TRACK OKI1
    TEMPO 384
    VOL 7
    NOTE 3, 1
    REST 1
    NOTE 2, 1
    END`;
  const tempos=[],owners=[],commands=[];
  for(let n=0;n<12;n++){
    if(n===1||n===6||n===10){
      const bytes=assembleSong(n===1?both:single,{version,base:0});
      const song=prepareEffect5(bytes,version,[1,2],n===1?6:n===6?5:4,0,bank);
      fm.load(song,()=>{});
      oki.loadSong(song);
    }
    if(n===2||n===5)postEffect5(fmPort,okiPort,{record:n===2?[128,3,17,5]:[128,4,18,6]});
    fm.advance(()=>{});
    oki.updateTracks(id=>fm.peers.retire(id));
    oki.advanceSongs();
    assert.equal(fm.tempo,oki.tempo);
    assert.equal(fm.peers.slots[0]?.priority??null,oki.priorities[0]);
    tempos.push(fm.tempo);
    owners.push(oki.priorities[0]);
    commands.push(...(oki.scan([1,3,5,7,10].includes(n)?1:0)?.commands??[]));
  }
  assert.deepEqual(tempos,[512,256,256,256,512,512,512,512,512,512,384,384]);
  assert.deepEqual(owners,[null,6,6,6,6,6,6,6,6,null,4,4]);
  assert.deepEqual(commands,[8,129,18,8,132,18,8,130,17]);
});

test('late OKI retirement cannot release a replacement',()=>{
  const {peers}=new FmEffects5();
  peers.direct([128,3,16,7],1);
  peers.direct([128,4,16,7],2);
  peers.retire(1);
  assert.equal(peers.slots[0].directId,2);
  peers.load([{index:0,events:[]}],7);
  peers.retire(2);
  assert.deepEqual(peers.slots[0].events,[]);
});
