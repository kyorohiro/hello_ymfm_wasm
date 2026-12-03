// Pocket Title — select AUTO and play a lead in C major over the title screen.
const psg = await useSoundChip("t6w28");
psg.setKeyboardChannels([CH1]);
psg.setAttenuation(CH2, 9, 7);
psg.setAttenuation(CH3, 6, 8);
psg.setAttenuation(CH4, 12, 10);

const eighth = 30 / 132; // 132 BPM, eight steps per bar.
const bars = [
  { bass: ["C3", "G2"], tune: ["E4", "", "G4", "A4", "", "G4", "E4", ""] },
  { bass: ["A2", "E3"], tune: ["E4", "", "A4", "C5", "", "B4", "A4", ""] },
  { bass: ["F2", "C3"], tune: ["F4", "", "A4", "G4", "", "F4", "D4", ""] },
  { bass: ["G2"],       tune: ["D4", "", "G4", "B4", "", "", "G4", ""] }
];
const fill = [96, 64, 32, 16]; // Faster noise clock on each hit. CH3 holds G2.

liveLoop("pocket-title", async () => {
  psg.setNoise("white", 48);
  for (const [barIndex, bar] of bars.entries()) {
    for (const [step, note] of bar.tune.entries()) {
      if (step === 0) psg.noteOn(CH3, bar.bass[0]);
      if (step === 4 && bar.bass[1]) psg.noteOn(CH3, bar.bass[1]);
      if (note) psg.noteOn(CH2, note);

      const inFill = barIndex === 3 && step >= 4;
      const hat = inFill || step % 2 === 1;
      if (inFill) psg.setNoise("white", fill[step - 4]);
      if (hat) psg.keyOn(CH4);
      await sleep(eighth * 0.2);
      if (hat) psg.keyOff(CH4);
      await sleep(eighth * 0.6);
      if (note) psg.noteOff(CH2);
      await sleep(eighth * 0.2);
    }
  }
  psg.noteOff(CH3);
});
