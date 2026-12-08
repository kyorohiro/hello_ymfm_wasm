// Edit the notes and press Apply to restart the phrase.
const pcm = await useSoundChip("mp2k");
pcm.setPreset(CH1, "/demo-bass.wav.json");

liveLoop("bass", async () => {
  for (const note of ["C2", "G2", "A#2", "G2"]) {
    pcm.noteOn(CH1, note);
    await sleep(0.18);
    pcm.noteOff(CH1);
    await sleep(0.07);
  }
});
