// SPDX-License-Identifier: BSD-3-Clause
// Inspect the first FM note and the drum entry in the browser console.
const seq = await cps1.sequence.load('/sequences/duet.seq');
await seq.play();
await sleep(0.45);
seq.pause();
console.log(seq.getState());
console.table(seq.getTrace());
await sleep(0.25);
seq.resume();
