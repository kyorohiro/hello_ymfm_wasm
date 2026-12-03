// AUTO leaves CH3 and Noise to the accompaniment. Play A–K over it.
const psg = await useSoundChip("t6w28");
const dac = await useSoundChip("ngpdac");
psg.setKeyboardChannels([CH1, CH2]);
psg.setAttenuation(CH3, 7, 9);
psg.setAttenuation(CH4, 11, 8);
psg.setNoise("white", 38);

liveLoop("pocket-groove", async () => {
  for (const note of ["C3", "G2", "Bb2", "G2"]) {
    psg.noteOn(CH3, note);
    dac.play("left", "/presets/dac/kick.wav");
    await sleep(0.15);
    psg.noteOff(CH3);
    psg.keyOn(CH4);
    await sleep(0.045);
    psg.noteOff(CH4);
    await sleep(0.105);
  }
});
