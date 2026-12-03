// Left: CH3 tone. Right: periodic Noise (CH4).
const psg = await useSoundChip("t6w28");
psg.setKeyboardChannels([CH1, CH2]);
psg.setAttenuation(CH3, 9, 15);
psg.setAttenuation(CH4, 15, 7);

liveLoop("noise-clock", async () => {
  psg.setPeriod(CH3, 256);
  psg.keyOn(CH3);
  psg.setNoise("periodic", 32);
  psg.keyOn(CH4);

  // Keep the left tone steady while the right noise clock slows down.
  await sleep(0.4);
  for (const period of [64, 128]) {
    psg.setNoise("periodic", period);
    await sleep(0.4);
  }

  // Leave the noise at 128 and change only the left tone.
  for (const period of [192, 128, 96]) {
    psg.setPeriod(CH3, period);
    await sleep(0.4);
  }
  psg.noteOff(CH3);
  psg.noteOff(CH4);
  await sleep(0.3);
});
