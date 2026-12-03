// Left: CH3 tone. Right: short bursts of periodic Noise on CH4.
const psg = await useSoundChip("t6w28");
psg.setKeyboardChannels([CH1, CH2]);
const phrase = psg.build(b => {
  b.setAttenuation(CH3, 8, 15).setAttenuation(CH4, 15, 7);
  b.setPeriod(CH3, 192).keyOn(CH3);
  for (let i = 0; i < 8; i++) {
    b.atSeconds(i * 0.25);
    if (i < 4) b.setNoise("periodic", [32, 64, 96, 128][i]);
    else b.setPeriod(CH3, [192, 128, 96, 64][i - 4]);
    b.keyOn(CH4).atSeconds(i * 0.25 + 0.12).keyOff(CH4);
  }
  b.atSeconds(2).keyOff(CH3);
});
await psg.schedule(phrase, { name: "noise-beat", repeatSeconds: 2.25 });
