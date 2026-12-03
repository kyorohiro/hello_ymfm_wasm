// Change the notes, then press Apply to hear the next phrase.
const psg = await useSoundChip("t6w28");
psg.setKeyboardChannels([CH2, CH3]);
psg.setAttenuation(CH1, 6, 6);

liveLoop("pocket", async () => {
  for (const note of ["C4", "E4", "G4", "E4"]) {
    psg.noteOn(CH1, note);
    await sleep(0.18);
    psg.noteOff(CH1);
    await sleep(0.07);
  }
});
