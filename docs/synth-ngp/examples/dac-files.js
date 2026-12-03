// Menu → Import → WAV / FLAC… adds your file under /samples/.
// Replace either path below, e.g. "/samples/snare.flac", then press Apply.
const dac = await useSoundChip("ngpdac");
const left = "/presets/dac/kick.wav";
const right = "/presets/dac/rim.flac";

liveLoop("dac-files", async () => {
  dac.play("left", left);
  await sleep(0.35);
  dac.play("right", right);
  await sleep(0.35);
});
