// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareEffect5} from './sequencer/effect-song5.js';
import {assembleSong} from './sequencer/assembler.js';
import {OkiPoll5} from './sequencer/oki-audition.js';

for(const version of ['5.00','5.02']){
  const prepare=(text,priority=6)=>prepareEffect5(assembleSong(text,{version,base:0}),version,[1,2],priority,0);
  for(let i=0;i<4;i++)test(version+' paired OKI'+(i+1)+' retains ownership across rests and resumes on END',()=>{
    const text='TRACK OKI'+(i+1)+'\nTEMPO 512\nVOL 6\nNOTE 2, 1\nREST 1\nVOL 8\nNOTE 3, 1\nEND';
    const poll=new OkiPoll5(), mask=1<<i;
    const states=[],writes=[];
    for(let n=0;n<12;n++){
      if([1,2,3].includes(n))poll.loadSong(prepare(text,n===2?5:6));
      poll.advanceSongs();
      const accepted=poll.request(i,[131+n,16*mask]);
      assert.equal(accepted,n===0||n>=8);
      const response=poll.scan([1,3,5,8,10].includes(n)?mask:0);
      if(response)writes.push(...response.commands);
      states.push(poll.slots[i]?.phase??0);
    }
    assert.deepEqual(states,[2,1,2,1,2,3,2,1,1,2,1,2]);
    assert.deepEqual(writes,[131,16*mask,8*mask,129,16*mask+2,8*mask,129,16*mask+2,130,16*mask,8*mask,8*mask,140,16*mask,8*mask,142,16*mask]);
  });
  test(version+' effect END requests stop without a replacement BGM note',()=>{
    const poll=new OkiPoll5();
    poll.loadSong(prepare('TRACK OKI1\nTEMPO 768\nVOL 8\nNOTE 2, 1\nEND'));
    poll.advanceSongs();
    assert.deepEqual(poll.scan(0).commands,[129,16]);
    poll.advanceSongs();
    assert.deepEqual(poll.scan(1).commands,[8]);
    poll.scan(0);
    assert.equal(poll.slots[0],null);
  });
  test(version+' separate priority per slot, stop one, replace the other',()=>{
    const poll=new OkiPoll5();
    poll.requestEffect([129,1,16,7]);
    poll.loadSong(prepare('TRACK OKI1\nNOTE 3, 1\nEND\nTRACK OKI2\nNOTE 2, 2\nEND'));
    poll.advanceSongs();
    assert.deepEqual(poll.priorities,[7,6,null,null]);
    assert.equal(poll.stopEffects(1),8);
    assert.ok(poll.songs[1]);
    assert.ok(poll.requestEffect([128,2,32,6]));
    assert.equal(poll.songs[1],null);
  });
  test(version+' reject unsupported or infinite effect scores before playback',()=>{
    assert.throws(()=>prepare('TRACK FM1\nEND'),/OKI1/);
    assert.throws(()=>prepare('TRACK OKI1\nagain:\nGOTO again'),/finite/);
    assert.throws(()=>prepare('TRACK OKI1\nVOL 9\nNOTE 2, 1\nEND'),/VOL/);
    assert.throws(()=>prepare('TRACK OKI1\nNOTE 6, 1\nEND'),/Empty/);
  });
}
