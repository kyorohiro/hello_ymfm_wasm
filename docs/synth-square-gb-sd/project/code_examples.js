// SPDX-License-Identifier: BSD-3-Clause
export function example(name='square-gb'){
  if(name==='noise')return `const gb = await useSoundChip("square-gb");
await gb.playSfx({
  ch4: [{ ticks: 12, volume: 10, direction: "down", pace: 2,
          divisor: 3, shift: 4, width: 15 }]
});
`;
  if(name!=='square-gb')throw Error('Unknown Code example');
  return `const gb = await useSoundChip("square-gb");
gb.setInstrument(CH1, { duty: 2, releaseMs: 18, volume: { initial: 9, direction: "down", pace: 6 }, vibrato: [3, 0, 3, 3, 3, 0, 3, 253] });
setBpm(240);
liveLoop("lead", async () => {
  const note = choose(scale("E3", "minorPentatonic", 2));
  gb.noteOn(CH1, note);
  await beat(0.35);
  gb.noteOff(CH1);
  await beat(0.15);
});
`;
}

export function defaultScripts(){
  return [
    {path:'/index.js',data:example()},
    {path:'/examples/square-gb.js',data:example()},
    {path:'/examples/sfx-noise.js',data:example('noise')}
  ];
}
