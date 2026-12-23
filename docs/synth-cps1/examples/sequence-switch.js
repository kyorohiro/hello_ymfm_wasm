// SPDX-License-Identifier: BSD-3-Clause
// Host commands in Code. The two .seq files stay unchanged.
const options = Object.freeze({version: '4.25', okiMode: 'driver'});
const bass = await cps1.sequence.load('/sequences/bass-and-drums.seq', options);
const lead = await cps1.sequence.load('/sequences/fm-bend.seq', options);

await bass.play();
await sleep(0.65);
bass.fade(0xf9, 255); // Start fading out. This call returns immediately.
await sleep(2.4);
bass.stop();
await lead.play();
