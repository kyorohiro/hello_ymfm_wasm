// Watch CH1's L att. and R att. in the T6W28 tab while the note holds.
const psg = await useSoundChip("t6w28");
psg.setKeyboardChannels([CH2, CH3]);

liveLoop("stereo-pan", async () => {
  psg.setAttenuation(CH1, 6, 15); // Left. 15 silences a side.
  psg.noteOn(CH1, "C4");
  await sleep(0.6);
  psg.setAttenuation(CH1, 8, 8); // Centre, same period.
  await sleep(0.6);
  psg.setAttenuation(CH1, 15, 6); // Right.
  await sleep(0.6);
  psg.noteOff(CH1);
  await sleep(0.3);
});
