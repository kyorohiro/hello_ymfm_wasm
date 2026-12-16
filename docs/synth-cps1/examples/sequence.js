// SPDX-License-Identifier: BSD-3-Clause
// Inspect the first FM note and the drum entry in the browser console.
const song = await cps1.sequence.load('/sequences/duet.seq');
await song.play();
await sleep(0.45);
song.pause();
console.log(song.getState());
console.table(song.getTrace());
await sleep(0.25);
song.resume();
