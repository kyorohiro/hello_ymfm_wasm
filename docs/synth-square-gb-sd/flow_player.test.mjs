// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {frame,playAt,flowPlayer} from './flow_player.js';

test('all 600 audio intervals map exactly to PLAY with a final silent END',()=>{
  for(let i=0;i<600;i++){
    assert.equal(playAt(frame(i),601),i+1);
    assert.equal(playAt(frame(i+1)-1,601),i+1);
  }
  assert.equal(playAt(frame(600),601),601);
});

test('pause keeps the sample offset, step moves to the next boundary and resume reuses the buffer',t=>{
  let paint;
  const events=[],starts=[];
  const buffer={length:frame(24),sampleRate:44100};
  const context={currentTime:0,createBufferSource(){
    return {
      connect(){},disconnect(){},stop(){assert.equal(this.onended,null);},
      start(time,offset){
        assert.equal(this.buffer,buffer);
        starts.push(Math.round(offset*44100));
      }
    };
  }};
  t.after(()=>{delete globalThis.requestAnimationFrame;delete globalThis.cancelAnimationFrame;});
  globalThis.requestAnimationFrame=fn=>{paint=fn;return 1;};
  globalThis.cancelAnimationFrame=()=>{paint=null;};
  const player=flowPlayer(context,buffer,25,(state,n)=>events.push([state,n]));
  player.step();
  assert.deepEqual(events.at(-1),['Paused',1]);
  assert.equal(starts.length,0);
  player.toggle();
  context.currentTime=(frame(7)+131)/44100;
  paint();
  assert.deepEqual(events.at(-1),['Playing',8]);
  player.toggle();
  assert.equal(paint,null);
  assert.deepEqual(events.at(-1),['Paused',8]);
  context.currentTime=10;
  player.toggle();
  player.toggle();
  player.step();
  assert.deepEqual(events.at(-1),['Paused',9]);
  player.resume();
  assert.deepEqual(starts,[0,frame(7)+131,frame(8)]);
  player.stop();
  assert.equal(paint,null);
});
