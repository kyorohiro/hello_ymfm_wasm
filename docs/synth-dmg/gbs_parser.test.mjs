import test from 'node:test';
import assert from 'node:assert/strict';
import {createGbsParser} from './gbs_parser.js';

// Each tick increments B and a RAM byte, then writes both to the APU.
function counter(){
  const bytes=new Uint8Array(144);
  bytes.set([71,66,83,1,1,1,0,4,0,4,8,4,254,255]);
  bytes.set([0x21,0,0xc0,0x06,0,0xc9],112);
  bytes.set([0x04,0x34,0x78,0xe0,0x12,0x7e,0xe0,0x17,0xc9],120);
  const parser=createGbsParser({bytes,track:1});parser.reset();return parser;
}

test('GBS retains CPU, RAM, timing and pending writes past two minutes and across restores',()=>{
  const parser=counter(),targets={gameboyDmg:{writeRegister(){}}};
  let frames=0,ticks=0,checkpoint;
  while(frames<44100*300){
    const event=parser.playStep(targets);
    if(event.type!=='wait')continue;
    frames+=event.samples;ticks++;
    assert.equal(frames,Math.round(ticks*70224*44100/4194304));
    assert.equal(parser.playStep(targets).value,ticks&255);
    if(!checkpoint&&frames>=44100*120)checkpoint=parser.savePlaybackState();
    assert.equal(parser.playStep(targets).value,ticks&255);
  }
  assert.equal(checkpoint.pending.length,1);
  const restored=counter();
  for(let attempt=0;attempt<2;attempt++){
    restored.loadPlaybackState(checkpoint);
    let tick=Math.ceil(120*4194304/70224);
    assert.equal(restored.playStep(targets).value,tick&255);
    for(let i=0;i<500;i++){
      const wait=restored.playStep(targets);
      const at=n=>Math.round(n*70224*44100/4194304);
      assert.equal(wait.samples,at(tick+1)-at(tick));
      tick++;
      assert.equal(restored.playStep(targets).value,tick&255);
      assert.equal(restored.playStep(targets).value,tick&255);
    }
  }
});
