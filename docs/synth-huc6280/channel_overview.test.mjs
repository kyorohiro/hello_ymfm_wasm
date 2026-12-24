// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {describeChannel} from './channel_overview.js';
import {createHuc6280RegisterState} from './song_state.js';
import {huc6280SongLiveView} from './song_live.js';

test('Overview matches individual controls and distinguishes LFO, Noise and missing DAC history',()=>{
  const model=createHuc6280RegisterState();
  assert.equal(describeChannel(model.snapshot(),0).source,'—');
  model.write(8,6);model.write(9,3);
  for(let ch=0;ch<6;ch++){
    model.write(0,ch);model.write(4,64);model.write(4,0);
    for(let n=0;n<32;n++)model.write(6,n);
    model.write(2,ch);model.write(3,0);model.write(5,0xf2);
    model.write(4,ch===3?223:159);if(ch>=4)model.write(7,139);
    const snapshot=model.snapshot(),card=describeChannel(snapshot,ch),view=huc6280SongLiveView(snapshot,ch);
    assert.equal(card.source.toLowerCase(),view.source);assert.equal(card.period,view.period);
    assert.equal(card.volume,view.preset.volume);assert.equal(card.balance,'15 / 2');
    if(ch<3)assert.deepEqual(card.samples,view.preset.wave);
    if(ch===3){assert.equal(card.samples,null);assert.equal(card.detail,'No DAC history');}
    if(ch>=4)assert.equal(card.detail,'Noise freq 11');
  }
  assert.match(describeChannel(model.snapshot(),0).lfo,/carrier · Rate 6 · Depth 3/);
  assert.match(describeChannel(model.snapshot(),1).lfo,/modulator/);
});
