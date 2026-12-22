// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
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
test('reject unresolved FM effect instruments, shared LFO and mixed tracks',()=>{
  assert.throws(()=>prepare('5.02',0,[8,3,23]),/Missing FM/);
  const table=bank.slice();
  table[1]=1;
  assert.throws(()=>prepare('5.02',0,[8,0,23],table),/Shared LFO/);
  const image=new Uint8Array(27);
  image[2]=25;
  image[18]=26;
  image.fill(23,25);
  assert.throws(()=>prepareEffect5(image,'5.02',[],6,0,bank),/separate FM and OKI/);
});
