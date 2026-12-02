// SPDX-License-Identifier: BSD-3-Clause
// Editable source only. Adding these files never starts an audio engine.
// Inlined in both starter files so each remains editable and self-contained.
const dacDrumBuilder = `/** @param {boolean} snare */
function makeDrum(snare) {
  const rate = 4000;
  let seed = 17;
  return fm.build(b => {
    b.setPan(CH6, true, true);
    b.writeDac(128);
    b.setDacEnabled(true);
    for (let i = 0; i < 800; i++) {
      const t = i / rate;
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const wave = snare ? seed / 2147483648 - 1 :
        Math.sin(2 * Math.PI * (65 * t + 2 * (1 - Math.exp(-42 * t))));
      b.atSeconds(t).writeDac(128 + Math.round(70 * wave * Math.exp(-24 * t)));
    }
    b.atSeconds(0.2).writeDac(128);
    b.setDacEnabled(false);
  });
}`;
export const FM_CODE_EXAMPLES = Object.freeze({
  '/examples/cdda.js': `const cd = await useSoundChip("cdda");
setBpm(120);

// Original stereo PCM16 / 44.1 kHz audio generated here: no external files.
// This replaces the track loaded in the CD-DA tab; UI and Code share its cursor.
const rate = 44100, seconds = 2, frames = rate * seconds;
const wav = new Uint8Array(44 + frames * 4);
const view = new DataView(wav.buffer);
/** @param {number} offset @param {string} text */
function tag(offset, text) { for (let i = 0; i < text.length; i++) wav[offset + i] = text.charCodeAt(i); }
tag(0, "RIFF"); view.setUint32(4, wav.length - 8, true); tag(8, "WAVE");
tag(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
view.setUint16(22, 2, true); view.setUint32(24, rate, true); view.setUint32(28, rate * 4, true);
view.setUint16(32, 4, true); view.setUint16(34, 16, true); tag(36, "data"); view.setUint32(40, frames * 4, true);
for (let frame = 0; frame < frames; frame++) {
  const t = frame / rate, fade = Math.min(1, t / 0.02, (seconds - t) / 0.05);
  const left = Math.sin(2 * Math.PI * 220 * t) * fade * 0.16;
  const right = Math.sin(2 * Math.PI * 330 * t) * fade * 0.16;
  view.setInt16(44 + frame * 4, Math.round(left * 32767), true);
  view.setInt16(46 + frame * 4, Math.round(right * 32767), true);
}
await cd.load(wav);
liveLoop("cd-audio", async () => {
  await cd.play(1);
  await beat(4);
});
`,
  '/examples/round-start.js': `const fm = await useSoundChip("ym2612");
const psg = await useSoundChip("segapsg");
setBpm(120);

// Select YM2612 / CH1 and play brass over the bass, drums and hats.
fm.setPreset(CH1, FM_PRESETS["four-op-brass"]);
fm.setPreset(CH2, FM_PRESETS["fm-bass"]);
fm.setPreset(CH4, FM_PRESETS["four-op-brass"]);
${dacDrumBuilder}
const kick = makeDrum(false), snare = makeDrum(true);
let step = 0;
liveLoop("round-start", async () => {
  if (step < 4) {
    fm.noteOn(CH4, [67, 72, 74, 79][step]);
    await beat(0.35);
    fm.noteOff(CH4);
    await beat(0.15);
  } else {
    const n = (step - 4) % 8;
    fm.noteOn(CH2, [36, 36, 43, 46, 41, 41, 43, 34][n]);
    if (n % 2 === 0) await fm.schedule(n % 4 === 0 ? kick : snare, {name:"round-drums"});
    psg.noise({type:"white", rate:"high", attenuation:12});
    await beat(0.09);
    psg.noiseOff();
    await beat(0.26);
    fm.noteOff(CH2);
    await beat(0.15);
  }
  step++;
});
`,
  '/examples/ch6-dac.js': `const fm = await useSoundChip("ym2612");
fm.setPreset(CH6, FM_PRESETS["fm-bass"]);
${dacDrumBuilder}
const kick = makeDrum(false);
// Watch YM2612 / CH6 alternate between the bass and the 8-bit DAC.
liveLoop("bass-to-dac", async () => {
  for (const note of [36, 43]) {
    fm.noteOn(CH6, note);
    await sleep(0.24);
    fm.noteOff(CH6);
    await sleep(0.06);
  }
  for (let hit = 0; hit < 2; hit++) {
    await fm.schedule(kick, {name:"ch6-hit"});
    await sleep(0.3);
  }
});
`,
  '/examples/ch3-special.js': `const fm = await useSoundChip("ym2612");
const notes = ["C4", "E4", "G4", "C5"]; // Try B4 for the last operator.
const operators = [OP1, OP2, OP3, OP4];
fm.setAlgo(CH3, 7, 0);
fm.setPan(CH3, true, true);
for (const op of operators) {
  fm.setOperator(CH3, op, {dt:0, multi:1, tl:38, ar:31, d1r:0, d2r:0, sl:0, rr:10});
}
liveLoop("one-channel-chord", async () => {
  for (const special of [false, true]) {
    fm.setChannel3SpecialMode(special);
    for (let i = 0; i < 4; i++) {
      const {block, fnum} = noteToBlockFnum(special ? notes[i] : notes[0]);
      if (i === 3) fm.setBlockFnum(CH3, block, fnum);
      else if (special) fm.setChannel3SpecialFrequency(operators[i], block, fnum);
    }
    fm.keyOn(CH3, operators);
    await sleep(0.8);
    fm.keyOff(CH3);
    fm.setChannel3SpecialMode(false);
    await sleep(0.2);
  }
});
`,
  '/examples/psg-tone3-noise.js': `const psg = await useSoundChip("segapsg");
const periods = [96, 192, 288, 384]; // Edit these and compare both phrases.
psg.setAttenuation(2, 15); // Silent Tone 3 still clocks the noise generator.
liveLoop("noise-clock", async () => {
  for (const rate of /** @type {const} */ (["medium", "tone3"])) {
    for (const period of periods) {
      psg.setPeriod(2, period);
      psg.noise({type:"periodic", rate, attenuation:7});
      await sleep(0.18);
      psg.noiseOff();
      await sleep(0.07);
    }
  }
});
`,
  '/examples/rf5c164-loop.js': `const pcm = await useSoundChip("rf5c164");
const sampleRate = 8192;
const attackEnd = 1024;
const wave = Float32Array.from({length:2048}, (_, i) => {
  const phase = 2 * Math.PI * i / 64;
  const attack = i < attackEnd ? (1 - i / attackEnd) * Math.sin(phase * 5) : 0;
  return 0.35 * Math.sin(phase) + 0.45 * attack;
});
// End marker jumps to loopStart. Try 0 to hear the bright attack on every pass.
const sample = await pcm.loadSample({sampleRate, channels:[wave]}, {loopStart:attackEnd});
pcm.setChannel(0, {...sample, volume:180, pan:{left:12, right:12}});
liveLoop("loop-point", async () => {
  await pcm.keyOn(0);
  await sleep(1.4);
  pcm.keyOff(0);
  await sleep(0.25);
});
`,
  '/examples/pwm-stereo.js': `const pwm = await useSoundChip("pwm");
const { sampleRate, clock } = await pwm.getState();
const cycle = 2048;
const tickRate = clock / (cycle - 1);
const midpoint = cycle / 2;

// Edit rightHz and Apply. Watch Left and Right in the 32X PWM tab.
const leftHz = 120;
const rightHz = 180;
let hit = 0;
liveLoop("pwm-stereo", async () => {
  const side = hit++ % 3; // Left, right, then both.
  /** @type {Parameters<typeof pwm.scheduleWrites>[0]} */
  const writes = [
    { frame: 0, register: 1, value: cycle },
    { frame: 0, register: 0, value: 5 },
  ];
  for (let i = 0; i < tickRate * 0.3; i++) {
    const t = i / tickRate;
    const frame = Math.round(t * sampleRate);
    const level = 420 * Math.min(1, t / 0.005) * Math.exp(-14 * t);
    /** @param {number} hz */
    const pulse = hz => midpoint + Math.round(level * Math.sin(2 * Math.PI * hz * t));
    writes.push({ frame, register: 2, value: side === 1 ? midpoint : pulse(leftHz) });
    writes.push({ frame, register: 3, value: side === 0 ? midpoint : pulse(rightHz) });
  }
  writes.push({ frame: Math.ceil(sampleRate * 0.3), register: 4, value: midpoint });
  await pwm.scheduleWrites(writes);
  await sleep(0.5);
});
`,
  '/examples/timed-operators.js': `const fm = await useSoundChip("ym2612");
setBpm(120);

// One audible operator, so changes to OP1 are easy to hear. Other CHs are free.
fm.setAlgo(CH1, 7);
fm.setPan(CH1, true, true);
fm.setOperators(CH1, [
  [OP1, { dt: 0, multi: 1, tl: 32, ar: 31, d1r: 0, d2r: 0, sl: 0, rr: 8 }],
  [OP2, { tl: 127 }], [OP3, { tl: 127 }], [OP4, { tl: 127 }],
]);

// Software timing; the hardware operator registers still make the sound.
// Recording does not read or change the chip. MULT shares a register with DT:
// changing MULT alone keeps the DT value present when the operation executes.
/** @param {number} seconds */
function operatorMotion(seconds) {
  return fm.build(b => {
    for (let i = 0; i < 32; i++) {
      const wave = (1 - Math.cos(i / 32 * Math.PI * 2)) / 2;
      b.atSeconds(i / 32 * seconds).setOperator(CH1, OP1, {
        tl: Math.round(24 + 32 * wave), multi: 1 + Math.round(3 * wave),
      });
    }
  });
}
const writes = await fm.compile(operatorMotion(1), { initialState: "client" });
console.log("Predicted register writes (port, register, value):", writes.length);
console.table(writes.slice(0, 8)); // 'writes' contains the full trace.

liveLoop("melody", async () => {
  fm.noteOn(CH1, choose(scale("E2", "minorPentatonic", 2)));
  await beat(0.4);
  fm.noteOff(CH1);
  await beat(0.1);
});

// Independent of the melody. Change these rates and Apply while notes continue.
liveLoop("operator-motion", async () => {
  const seconds = choose([0.25, 0.5, 1]);
  await fm.schedule(operatorMotion(seconds), {
    name: "operator-motion", repeatSeconds: seconds,
  });
  await beat(8);
});

// schedule() means accepted, not finished. Replacing the name restarts its phase.
// Stop / removing this liveLoop cancels its reservations. Removing only its
// schedule() line retains them; use fm.clearSchedule("operator-motion") to cancel.
// BPM changes the melody and rate-step spacing; seconds stays an absolute time.
`,
});

/** Supply missing examples without replacing edits or selecting a new file. */
export function addFmCodeExamples(project) {
  const fold = path => path.normalize('NFC').toLowerCase();
  const files = new Set(project.fs.list().map(file => fold(file.path)));
  const folders = new Set(project.fs.listDirectories().map(fold));
  const entries = Object.entries(FM_CODE_EXAMPLES).filter(([path]) => {
    const value = fold(path);
    if (files.has(value) || folders.has(value)) return false;
    const parts = value.split('/').filter(Boolean);
    return !parts.slice(0, -1).some((_, index) => files.has('/' + parts.slice(0, index + 1).join('/')));
  }).map(([path, data]) => ({path, type: 'text', data}));
  if (entries.length) project.fs.writeFiles(entries);
  return entries.map(entry => entry.path);
}
