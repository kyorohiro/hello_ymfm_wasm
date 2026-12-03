// Open the DAC tab while running. Sweep Right Rate and compare with Left.
const dac = await useSoundChip("ngpdac");
const phrase = "/presets/dac/phrase.wav";
dac.setRate("left", 8000);
dac.setRate("right", 4000); // Half speed, one octave lower. Try 8000 or 16000.

liveLoop("dac-rate", async () => {
  dac.play("left", phrase);
  dac.play("right", phrase);
  await sleep(7); // The 3.2-second phrase lasts 6.4 seconds at half speed.
});
