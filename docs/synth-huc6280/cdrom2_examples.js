// SPDX-License-Identifier: BSD-3-Clause
// Original, generated sounds: no disc audio or game assets are embedded.
const demoWav=`const frames = 44100 * 2;
const wav = new Uint8Array(44 + frames * 4);
const view = new DataView(wav.buffer);
const tag = (offset, value) => [...value].forEach((c, i) => { wav[offset + i] = c.charCodeAt(0); });
tag(0, "RIFF"); view.setUint32(4, wav.length - 8, true); tag(8, "WAVE");
tag(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
view.setUint16(22, 2, true); view.setUint32(24, 44100, true);
view.setUint32(28, 44100 * 4, true); view.setUint16(32, 4, true);
view.setUint16(34, 16, true); tag(36, "data"); view.setUint32(40, frames * 4, true);
for (let i = 0; i < frames; i++) {
  view.setInt16(44 + i * 4, Math.round(Math.sin(2 * Math.PI * 330 * i / 44100) * 6000), true);
  view.setInt16(46 + i * 4, Math.round(Math.sin(2 * Math.PI * 440 * i / 44100) * 6000), true);
}
`;
export const PC_ENGINE_CODE_EXAMPLES=Object.freeze({
  '/examples/huc6280.js': `const pce = await useSoundChip("huc6280");
setBpm(120);

// Use the sound edited above. This loop is software performance, not a chip sequencer.
liveLoop("pce-melody", async () => {
  const state = await pce.getState();
  const channel = state.editorSource === "noise" ? CH5 : CH1;
  const note = choose(scale("E3", "minorPentatonic", 2));
  if (state.editorLfoEnabled && state.editorLfoMode === "follow") {
    await pce.setNote(CH2, note); // CH2 supplies the hardware LFO to CH1.
  }
  await pce.noteOn(channel, note);
  await beat(0.25);
  await pce.noteOff(channel); // Uses the software envelope; keyOff is the raw gate.
  await beat(0.25);
});
`,
  '/examples/huc6280-timed.js': `const pce = await useSoundChip("huc6280");
// Worklet sample timing, separate from beat()/BPM. The controls still edit this chip.
// Raw gates deliberately bypass the Synth's Software Envelope.
await pce.setNote(CH1, "E3");
await pce.keyOn(CH1);
const pulse = pce.build(b => {
  b.atSample(0).setVolume(CH1, 24);
  b.atSeconds(0.05).setVolume(CH1, 12);
  b.atSeconds(0.1).setVolume(CH1, 6);
  b.atSeconds(0.15).setVolume(CH1, 12);
});
const snapshot = await pce.captureState();
console.table(await pce.compile(pulse, { initialState: snapshot }));
await pce.schedule(pulse, { name: "volume-pulse", repeatSeconds: 0.2 });
// Apply replaces the named pattern atomically. Stop cancels it and releases notes.
// await pce.clearSchedule("volume-pulse");
`,
  '/examples/msm5205.js': `const adpcm = await useSoundChip("msm5205");
// Generate PCM in software, then encode it for the chip's 4-bit ADPCM RAM.
// This is a sample player, not a pitched noteOn instrument.
const samples = new Float32Array(8000);
for (let i = 0; i < samples.length; i++) {
  samples[i] = Math.sin(2 * Math.PI * 220 * i / 8000) * 0.25;
}
await adpcm.loadSample({sampleRate: 8000, channels: [samples]}, {rate: 12});
await adpcm.play({loop: true});
// Rate code 12 = 8 kHz. Raw offsets and lengths use nibbles, not bytes.
// Stop ends this Code session; Apply keeps the current session.
`,
  '/examples/msm5205-selection.js': `const adpcm = await useSoundChip("msm5205");
// In MSM5205, Save selection and then Load selected sample.
// Or replace the next line with const path = "/samples/kick.adpcm";
const path = (await adpcm.getState()).sample?.path;
if (!path?.endsWith(".adpcm")) {
  console.log("Load a saved .adpcm file in MSM5205 first.");
} else {
  const sample = await adpcm.loadMemory(path);
  console.log(path, sample.frames, (await adpcm.getState()).defaults);
  await adpcm.play(); // Rate, Loop and valid length come from the saved pair.
  // For one pass at 8 kHz instead, use await adpcm.play({rate: 12, loop: false});
}
`,
  '/examples/cdda.js': `const cd = await useSoundChip("cdda");
setBpm(120);
// To play the track already loaded in the CD-DA tab, use await cd.play().
// The generated example below replaces that shared UI track.
// A Files path is also accepted: await cd.load("/audio/track.wav");
// Use a 44.1 kHz stereo PCM16 WAV, or a track manifest. CD-DA is separate
// from VGM; it has no oscillator or noteOn API.
${demoWav}await cd.load(wav);
// BPM changes the restart interval; the track still plays at 44.1 kHz.
liveLoop("cd-track", async () => {
  await cd.play();
  await beat(4);
});
`,
  '/examples/cdrom2.js': `// Three independent sources on one Synth clock. Stop ends all three.
const cd = await useSoundChip("cdda");
const psg = await useSoundChip("huc6280");
const adpcm = await useSoundChip("msm5205");
${demoWav}
await cd.load(wav); // Or load a Files path, e.g. "/album.cue".
await adpcm.loadSample({sampleRate:8000,channels:[Float32Array.from(
  {length:1200},(_,i)=>.45*Math.sin(i*.09)*Math.exp(-i/250))]},{rate:12});
await psg.initialize();
await psg.setWaveform(CH1,Array.from({length:32},(_,i)=>i));
await psg.setVolume(CH1,18);
await psg.setPan(CH1,15,15);
await cd.play(undefined,{offset:0.25,end:1.75,loop:true});
liveLoop("cdrom2",async()=>{
  await adpcm.play({loop:false});
  await psg.noteOn(CH1,"C3");
  await sleep(.20);
  await psg.noteOff(CH1);
  await sleep(.55);
});
`,
});

/** Add missing examples only. Existing user files and the input mode stay put. */
export function addPcEngineCodeExamples(project){
  const fold=path=>path.normalize('NFC').toLowerCase();
  const occupied=new Set([...project.fs.list().map(file=>file.path),...project.fs.listDirectories()].map(fold));
  const entries=Object.entries(PC_ENGINE_CODE_EXAMPLES).filter(([path])=>!occupied.has(fold(path)))
    .map(([path,data])=>({path,type:'text',data}));
  if(entries.length)project.importFiles(entries);
  return entries.map(entry=>entry.path);
}
