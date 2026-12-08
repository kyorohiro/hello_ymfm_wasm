// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {createDrumActivity} from './opn_channel_activity.js';

test('one-shot buttons flash again on a retrigger and skip retained or seeked history', t => {
  const previousDocument = globalThis.document;
  globalThis.document = {hidden:false};
  t.after(() => {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  });
  let enabled = true;
  const flashes = [];
  const buttons = [0,1].map(channel => ({
    closest:() => null,
    getAnimations:() => flashes.filter(a => !a.cancelled && a.channel === channel),
    animate() {
      const animation = {channel, cancel() { this.cancelled = true; this.oncancel(); }};
      flashes.push(animation);
      return animation;
    },
  }));
  const activity = createDrumActivity({enabled:() => enabled, buttons:ch => [buttons[ch]], color:'orange', counter:'startCount'});
  const sample = (playback,position,...counts) => activity.observe(playback,position,counts.map((startCount,channel) => ({channel,startCount})));
  sample('playing',0,1,1);
  sample('playing',0.02,1,1);
  sample('playing',0.08,2,1);
  assert.deepEqual(flashes.map(f => f.channel),[0,1,0]);
  assert.equal(flashes[0].cancelled,true);
  sample('paused',0.08,2,1);
  assert.ok(flashes.every(f => f.cancelled));
  sample('playing',0.08,2,1);
  activity.observe('loading',2,null);
  sample('playing',2,12,4);
  assert.equal(flashes.length,3);
  sample('playing',2.1,12,5);
  assert.equal(flashes.length,4);
  enabled=false;
  sample('playing',2.2,13,5);
  enabled=true;
  sample('playing',2.3,13,5);
  assert.equal(flashes.length,4);
});
