# Tetorica MEA8000 Synth

Serve the repository's docs directory over localhost and open /synth-mea8000/.
Keyboard shares the FM2612 Guitar, Bass and Ukulele fretboard. Select strings,
fret position and octave, or use Left/Right for the fret and Up/Down for the
string window. Play using a physical key or pointer. Out-of-range initial pitch
bytes are disabled. One hardware voice is shared by Keyboard and Code; the
most recent trigger takes the voice. Play saved pitch uses the preset byte.

Select a speech frame to edit it. Earlier/Later move it, Duplicate inserts a
copy, and Delete removes it. Retrigger to hear a changed onset.

Files shows presets and JavaScript together. Save preset as… creates a named
copy. + JS creates a script. Right-click a file for Duplicate, Rename and Delete.
Auto apply accepts edits immediately; switching it off keeps a working copy
(marked *) until Save, Save all or Discard. Both layers survive a reload in the
same browser origin. Presets from the earlier prototype appear in /presets/saved/.
A preset stores version 1, its initial pitch byte and an array of four-byte frames.

Synth mode pairs the MEA8000 / Mixer row with a separate Keyboard / Code row.
Code mode puts Code, MEA8000, Mixer and Keyboard in one row. Changing panels
keeps live loops running. Mixer sets the chip level and the header Master sets the final output level. Each ranges from 0 to 480 percent and starts at 100 percent. Selecting a preset in Files updates the visible instrument panel. An open Code panel shows its JSON as a read-only preview. Selecting a script returns to the editor.

The hamburger menu exports a .cassette.zip with the saved presets and scripts
at their Files paths. Import restores the working drafts, Auto apply setting,
selected voice, script and mixer volume. New Cassette resets the project to
the included presets and examples. Import and New stop the current performance.

Code uses the Playground runtime and FM2612 Monaco adapter (textarea fallback).
Run starts the saved script, Apply updates its named live loops, and Stop releases
the Code-owned note. With Auto apply off, save a script before running edits.
The default /index.js plays the current voice. /examples/noise-length.js reads
/presets/さ.json and alternates short and long noise frames. Scripts can read
another saved preset by absolute Files path with speech.readPreset(path).
Open `/examples/formant-sweep.js`, select Spectrum and press Run. Follow F2 from
740 Hz to 2400 Hz and back. Change `targetF2` from 27 to 17 (1179 Hz) and press
Apply to shorten the sweep. Set `frameMs` to 64 to double its duration.
The editor consumes typing; the physical fretboard works outside text fields.

The initial pitch byte and 32-bit frames follow the nominal-clock Philips format.
The original examples approximate Japanese vowel sounds. The keyboard mapping,
last-frame sustain with stable pitch, and 6 ms release are instrument behavior.
The floating-point filter model, noise source, clipping and output gain have not
been calibrated against hardware. The command/status interface and REQ timing are
outside this prototype. No external speech ROM or recorded phoneme data is used.

References: Philips 1986 IC01 data book, MEA8000, especially “Speech code input
buffer” and the frame tables; MAME mea8000.cpp for comparison of field decoding.

- https://bitsavers.trailing-edge.com/components/philips/_dataBooks/1986_IC01_Philips_Radio_Audio_and_Associated_Systems.pdf#page=44
- https://github.com/mamedev/mame/blob/master/src/devices/sound/mea8000.cpp

Run the model checks with `node --test docs/synth-mea8000/*.test.mjs` from the repository root.

Frame bytes (hex) accepts four bytes with optional spaces. Apply bytes updates
the selected frame. The bit map groups the fields from bit 7 to bit 0 and
underlines the bits changed by the last edit. Undo frame edit restores the
selected frame's previous settings, including a whole vowel-pad drag. Its
history is local to the open voice.

Switch the byte inspector from Edit to Live to inspect the last frame sequence
sent by Code, Keyboard or the preset preview. The playback marker follows the
processor. Select a frame and choose **Edit as new preset…** to save the entire
last transmission (initial pitch and all frame bytes) under a new name in
`/presets/`. The editor opens at the selected frame, including after Stop.
Click a frame to inspect its bits independently. Underlined bits
differ from the same frame position in the previous transmission. Stop retains
the last sequence. Live inspection leaves the preset and its undo history intact.

Keyboard defaults to **Phrase**. Choose **Frame** to sustain the selected frame and edit it while holding a key. F4 is fixed at 3500 Hz. BW4 controls its bandwidth.

Open `/presets/あ → い.json` and hold a key in Phrase to hear the two vowel targets at one pitch. In Frame, select the first frame and hold the same key while dragging the dot from marker 1 to marker 2. For each preset, the numbered rings show the starting F1/F2 positions of its frames.

In Code, `setPreset(CH1, preset)` prepares a copy for the next `keyOn(CH1)`.
During a Code-owned note it also replaces the frame sequence, keeping the current
pitch and playback position. At the next frame boundary the voice advances to
the next index, capped at the new final frame. A one-frame preset therefore
updates a sustained sound. Its initial pitch byte takes effect on the next key-on.
`keyOff(CH1)` cuts immediately. `noteOff(CH1)` applies the 6 ms release.
These gates are Tetorica instrument controls. `noteOn` still defaults to the
current channel settings. Code and Keyboard share the frame editor. While Code plays,
the MEA8000 panel follows the sounding frame. After Stop, the last settings are
available for keyboard audition. Code writes update the instrument in memory;
use Save preset as… to keep a copy in Files.

```js
const speech = await useSoundChip("mea8000");
const preset = speech.selectedPreset();
preset.frames = [preset.frames[0]];
speech.setPreset(CH1, preset);
speech.keyOn(CH1);
await sleep(0.25);
preset.frames[0][1] = (preset.frames[0][1] & 0xe0) | 27; // F2 index
speech.setPreset(CH1, preset);
await sleep(0.25);
speech.keyOff(CH1);
```

Like the YM2612 preset and operator setters, MEA8000 accepts partial updates.
Frame indices start at zero. Frequency and bandwidth fields accept exact chip
table values in Hz. A pitch-only change sets the next key-on pitch byte.
A complete version-1 preset still replaces the whole sequence.

```js
speech.setFrame(CH1, 0, {f2Hz: 2400, bw1Hz: 125});
speech.setPreset(CH1, {pitch: 65, frames: {0: {durationMs: 64}}});
```

Run `/examples/held-frame.js` with Spectrum open. Each loop holds one note:
first listen to the starting frame, then watch F2 move, then hear the change in
BW2 while the F2 marker stays still. Edit `targetF2Hz` or `targetBW2Hz` and
press Apply to use the new values on the next loop.

### Japanese preset sketches

Files includes 71 romaji-named basic mora presets in `/presets/jp/` and 19
isolated consonant beginnings in `onsets/`. The latter are building blocks:
append their frames before a vowel in JavaScript. Keyboard sustains the last
frame, so release a standalone noise onset promptly. Try `/examples/jp-phrase.js`
and edit the three mora names. Names include shi, chi, tsu and fu. The labels
di and du correspond to ぢ and づ. Contracted syllables, gemination and word
pitch accents are outside this starter set.

F1–F3 for the five vowels use the nearest available MEA8000 steps to one
recorded speaker's values in Table 3 of [Kitamura et al. (2009)](https://doi.org/10.1250/ast.30.288).
F4 is fixed at 3500 Hz. Bandwidth, excitation, level, timing and consonant
transitions are original synthesis estimates. Nasals and voiced frication
are especially approximate. Listening-based identification is still unverified.

Setting → **Write preset edits only to /presets/ch1.json** is enabled by default.
Select any preset to audition it. The first edit (including a change of saved
pitch) switches the editor to the CH1 working copy. Auto apply, Save and Discard
operate on that copy. To tune a library file directly, clear the checkbox and
select that file. This browser preference also applies to imported cassettes.

Run `/examples/iroha.js` for a kana-by-kana recital of the Iroha poem.
Change `const lines = iroha` to `const lines = gojuon` and Apply for the
modern rows including final n. Adjust holdSeconds, gapSeconds and linePause
to change the recitation speed.

Run `/examples/jp-compare.js` to hear all 71 mora presets, starting with the
pa, ba, da, ga and za rows. The note and hold time are shared, and the log names
each sound. For pa/ba, pi/bi and the remaining vowel pairs, set `byVowel = true`
and `selectedRows = rows.slice(0, 2)`, then Apply.

English: open `/examples/en-vowels.js` to compare heed, hid, head and had. The source measurements and chip approximations are documented in Files at `/presets/en/README.md`.

### Timed speech from Code

Run `/examples/scheduled-vowel.js` to hear a single sustained vowel change level and formant without retriggering. Edit the times or amplitudes and press Apply.

- `speech.build(b => { ... })` records the same CH1 preset, frame and gate operations available in live Code. It starts with a copy of the current voice. Use `b.atSeconds(t)` or `b.atSample(n)` in chronological order. Sample offsets use the build option `referenceSampleRate` (default 48000).
- `await speech.compile(plan)` returns a list of timed voice actions for inspection. `await speech.schedule(plan, {name, repeatSeconds})` plays them on the audio clock. Omit `repeatSeconds` to play once. `await speech.clearSchedule(name)` cancels a pattern.
- During a held note, the next chip frame picks up new frame parameters. The shortest frame is 8 ms. Multiple edits before the next frame can therefore produce just one audible change. For a sustained single-frame preset, use `setFrame(CH1, 0, {amp: 8})` to change its amplitude code (0–15). The master and chip mixer gains are independent.
- `pitch` sets the initial pitch for a new note. For a glide within a voiced frame, edit its `delta`. F4 stays at 3500 Hz while its bandwidth is editable.
