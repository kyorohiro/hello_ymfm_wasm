// One key-on. Each quieter echo is a new left/right attenuation pair.
const psg = await useSoundChip("t6w28");
psg.setKeyboardChannels([CH2, CH3]);
const phrase = psg.build(b => {
  b.setAttenuation(CH1, 5, 15).noteOn(CH1, "G4");
  b.atSeconds(0.18).setAttenuation(CH1, 15, 8);
  b.atSeconds(0.36).setAttenuation(CH1, 10, 15);
  b.atSeconds(0.54).setAttenuation(CH1, 15, 12);
  b.atSeconds(0.72).noteOff(CH1);
});
const writes = await psg.compile(phrase);
log(writes.length + " T6W28 port writes");
await psg.schedule(phrase, {name:"echo", repeatSeconds:1});
