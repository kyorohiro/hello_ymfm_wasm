// Pause a VGM to capture CH1. If Auto apply is off, save /presets/ch1.json first.
const psg = await useSoundChip("t6w28");
const captured = psg.readPreset("/presets/ch1.json");
psg.setKeyboardChannels([CH2, CH3]);
psg.setPreset(CH1, captured);

// Hear the stored period and stereo levels before changing the pitch.
psg.keyOn(CH1);
await sleep(0.6);
psg.keyOff(CH1);
await sleep(0.15);

if (captured.attenuation.every(level => level === 15)) {
  log("CH1 was silent on both sides. Playing the phrase at attenuation 7.");
  psg.setAttenuation(CH1, 7, 7);
}
for (const note of ["C4", "E4", "G4", "C5"]) {
  psg.noteOn(CH1, note);
  await sleep(0.22);
  psg.noteOff(CH1);
  await sleep(0.06);
}
psg.setPreset(CH1, captured);
