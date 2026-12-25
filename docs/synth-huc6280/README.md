# Tetorica HuC6280 Synth

[PC Engine 音源の参考資料・作者・実装の由来 / Sound references and credits](REFERENCES.md)

Product identifier: `tetorica-huc6280-synth`.

[Open the synthesizer](index.html) · [HuC6280 Playground](../playground/index.html?mode=huc6280) · [PC Engine CD-ROM² Playground](../playground/index.html?mode=pc-engine-cd)

Play the PC Engine's six-channel PSG, draw a wavetable and take the sound away
as a preset or JavaScript. The English-language browser UI follows Tetorica's
SPU / DMG Synths: output monitor, compact keyboard, two Pitch wheels, Octave,
and controls that leave the computer keys available for playing.
The CD-ROM² sources share the same clock and final output. MSM5205 has a basic
sample player, and CD-DA has a WAV / track-manifest transport. Both share their
authored sources with Code.

## Play and edit

1. Select **Enable audio**, then click a key or use the displayed computer keys.
2. Choose **Wave**, **Noise** or **DDA PCM**. Every key plays the selected source.
3. Draw a waveform, change the controls, then save a preset or copy JavaScript.

## PC Engine CD-ROM² tabs and Mixer

The source tabs above the monitor are **HuC6280 / MSM5205 / CD-DA / Mixer / Setting**.
HuC6280 keeps the existing waveform, Noise, LFO, DDA and keyboard editor.
MSM5205 loads and plays an authored ADPCM sample from Files. CD-DA loads WAV
tracks or track manifests, with Play / Pause / Resume / Stop and Seek.
Changing tabs alone neither opens audio nor stops a performance.

**Mixer** gives each of the three sources an independent volume and **Mute**.
Its initial levels are **HuC6280 40%**, with
Synth-specific **MSM5205 and CD-DA 30%** for a quieter starting balance. Reset
mixer restores those values; explicit user levels and shared library defaults
are preserved. The media 30% values are adjustable listening defaults, not a
measurement of the hardware's analogue mixing ratio. Unity (100%) is also a
valid reference level; a suitable balance depends on the loaded material.
This Synth applies an additional **HuC software output
×4** (+12.04 dB) to keyboard, Code, audition and the HuC component of VGM
playback. MSM5205 and
CD-DA follow their own faders. The HuC factor precedes the shared
Code FX, so effects receive a louder HuC signal. It does not change native
rendering or normalize individual instruments; loud patches, polyphony and
boosted faders can exceed full scale. The source gains sit before the final **Master**;
Waveform / Spectrum observe the completed mix after Master. The sources share
one AudioContext and one speaker connection. A mixer change does not stop the
chip or restart a track; already rendered VGM PCM keeps its prior mix until it
has passed through the output.

### Mixer calibration

Run `node scripts/measure_huc6280_synth_levels.mjs` from the repository with the three WASM builds present.
The [offline probe](../../scripts/measure_huc6280_synth_levels.mjs) renders the first 20,640 stereo frames
(430 ms at 48 kHz) with the factory instrument at volume 24. Both media paths use
the same 440 Hz sine at 0.5 amplitude, 44.1 kHz, 16-bit, without fades.
MSM5205 uses ADPCM at 8 kHz. The probe applies source gains, including HuC ×4,
and Master 70% in floating point with no effects. RMS covers both channels.
Peak is the maximum absolute sample, with full scale at 1.

| Input | RMS before | Peak before | RMS after | Peak after |
|---|---:|---:|---:|---:|
| C4 | .041285 | .060758 | .037532 | .055234 |
| C3/E3/G3/C4 | .082341 | .224044 | .074855 | .203677 |
| Six C4 voices | .247713 | .364547 | .225193 | .331406 |
| MSM5205 | .074118 | .108384 | .074118 | .108384 |
| CD-DA | .074194 | .104978 | .074194 | .104978 |
| Chord + both media | .169024 | .423280 | .165516 | .403948 |
| Six C4 at volume 31 + both media | .849013 | 1.443310 | .774256 | 1.331419 |

Matching chord RMS to the mean of the two media probes gives
44% × .074156 / .082341 ≈ 39.6%, rounded to 40%. The new single and chord RMS
fall between the [previous browser measurements](../synth-x-fm2151/mixer-calibration.md)
for CPS1/X and FM2612 using the same keys and approximate duration.
Different instruments and render paths limit that comparison. The 0–380% fader range
retains existing boost settings. Lower the faders when stacking loud sounds.
The stress case still exceeds full scale in 8,990 of 41,280 channel samples.

## Software test waveforms for MSM5205 and CD-DA

Both tabs include **Test waveform · Software PCM**. Choose Sine, Triangle,
Saw or Square, or draw one cycle on its canvas. Change Frequency, PCM level
and Length; the generator repeats that cycle into a standard stereo PCM16 /
44.1 kHz WAV. These are software test sources, not additional chip oscillators.

Frequency, PCM level, Length, shape, Smooth edges and drawing automatically apply the
latest draft at bounded intervals while you edit, including held-key playback.
One conversion runs at a time; intermediate pointer events are coalesced. The
source is softly faded, reloaded and restarted from the beginning if it was
playing. This is responsive software sample replacement, not phase-continuous
hardware oscillator modulation. Loading an idle source never starts playback:
use **Keyboard** or **Play**. No Load / Reload button or automatic/manual mode
selection is needed. On startup, both sources silently prepare the displayed
default Sine (440 Hz / 50% / 1 s) after Files restoration, ready for the first
key or Play. These defaults stay in memory and add no files to the project;
edits still save WAVs as described below. Newer source imports or Code work
take priority over pending default initialization.
**Smooth edges** fades the first and last 5 ms; disable it for continuous
periodic loops. Each editor retains its own cycle and parameters.

MSM5205 resamples / encodes the WAV at its selected hardware Rate and displays
the actual decoded ADPCM below. CD-DA plays PCM directly, with its existing
transport and seek. The generator does not change either source's Mixer gain.
Generated WAVs live under `samples/` and are portable in Cassette exports.
Files are saved at gesture end, shape selection or Smooth edges changes rather than
on every pointer movement. Repeated saves reuse an editor-owned file while it remains unchanged; edits to
that file or name conflicts cause a new path to be allocated. Existing Files
budgets still apply. New Cassette resets these test drafts and cancels pending
loads. A newer key, UI/Code transport, source replacement, Stop or disposal
supersedes an obsolete preview; it cannot restart an already released key.

The keyboard is also available in **MSM5205** and **CD-DA**. First choose a test
waveform or load a source. Any displayed or computer key then acts as a
monophonic **software trigger**: MSM plays the selected range with its current
Rate / Loop, and CD-DA restarts the selected track at its original 44.1 kHz.
Keys do not transpose these sources; Pitch is disabled in their tabs. Releasing
the latest owned key applies a short 8 ms software fade before stopping it.
This release belongs to that source's endpoint and leaves raw UI/Code Stop
immediate. An older key-up cannot stop a newer key, UI Play
or Code Play. Switching tabs, losing focus, Stop and New retire keyboard-owned
triggers. Loading a waveform itself remains silent.

## MSM5205 sample playback

Open the **MSM5205** tab, then:

1. Use **Add samples to Files…** or the Files import controls to add a WAV or
   packed ADPCM file to your project.
2. Choose **Sample in Files** and **Load as**: **WAV → ADPCM** converts supported
   PCM/float WAV data; **Packed ADPCM** uses the file bytes unchanged.
3. Press **Load selected sample**. Loading is silent; press **Play** to start.
   During playback the same button becomes **Replay**, which starts again from
   the selection start. **Stop** stops only this authored ADPCM source.

WAV conversion is software: channels are averaged to mono, resampled at the
selected Rate and encoded as four-bit ADPCM using the shared sample helper.
Packed ADPCM uses the **high nibble first** and must contain **1–65,536 bytes**.
The Files picker recognizes `.wav`, `.adpcm`, `.adp`, `.msm`, `.msm5205` and `.bin`.
Choose the format explicitly; an invalid WAV is not retried as packed data.
The memory meter shows the encoded usage against **64 KiB**, with sample count
and duration. An odd source count can occupy one extra packed padding nibble;
playback and the waveform use the original source count.

The waveform comes from the **actual shared offline WASM decoder**, summarized
into compact min/max intervals. Viewing it does not create an AudioContext or
an extra speaker connection. Drag to select samples [start, end). **Zoom selection** magnifies the range.
**Fit** resets the view and **Full range** resets the selection. **Overlay WAV**
compares the resampled mono encoder input (orange) with decoded ADPCM (blue).
**Play selection** starts a fresh decoder at the first selected nibble, so the
result can differ from the corresponding part of the continuous waveform.
**Trim** copies the selected codes into RAM without re-encoding or editing Files.
**Undo** restores the last trim until another sample replaces it.

Use **Save selection** without trimming to keep the selected codes in
`samples/<name>.adpcm`. Its companion `.adpcm.json` records Rate, Loop and
the exact number of samples. In Files, renaming, moving, duplicating or deleting
either member affects both. One Undo restores the pair. Update paths in
JavaScript yourself after a move. New selections include a CRC32 checksum
in the JSON so Synth and Code can detect mismatched audio. Export the Cassette to keep both. Click an `.adpcm` file in **Files** to open the MSM5205 tab and replace the
sample in RAM, including any unsaved trim. The matching JSON restores Rate,
Loop and the sample count. Press **Play** or use the keyboard to hear it.
Opening the JSON alone does not load audio.
**↓ ADPCM** downloads just the high-first codes. An odd length leaves a zero
in the last low nibble. With no settings file, both nibbles count and the
current Rate and Loop remain in effect. **↓ WAV** decodes one pass from the
selection start to mono PCM16 at the nearest integer Hz, before mixer gain.

During playback the cyan strip marks the active range, **↶** marks its loop
start, and the white line follows the next code. Orange boundaries mark the editor selection. The RAM bar always covers 64 KiB, even when the waveform
is zoomed. **RAM $0001 L · 3** means sample 3, the low nibble of byte 1.
Keyboard, Code and Play use the same monitor. It samples the renderer about
every 100 ms while visible, so short sounds may finish between updates.

**Rate** uses the hardware code **0–15**, with its effective frequency displayed:
`1,536,000 / (48 × (16 − Rate))` Hz, from 2,000 to 32,000 Hz. Buttons and horizontal
dragging adjust it without taking the computer keys away from playing.
**Rate changes speed and pitch immediately** during RAM playback from Play,
the keyboard or Code. It preserves the decoder position and loop range.
**Loop** applies immediately. Switch it off to finish at the current end.
Drag an orange boundary to adjust the playing range live. Drag elsewhere
and release to replace the selection. **Full range** restores the entire sample.
The cursor stays in place if possible, otherwise it jumps to the new start.
These Tetorica editing controls also affect active Code playback. A later
Code Play uses its own range. Raw register playback and VGM are independent.

The tab and `await useSoundChip("msm5205")` share **one physical authored source**.
UI Play does not start or stop Code. Code loops and the HuC6280 continue while
you replace a sample; replacement stops only the authored MSM5205. Cancelled,
failed or superseded preparation keeps the previous sample. Code may replace
or play this same source, and its state appears in the tab. **Code Stop stops
playback but keeps the loaded MSM5205 sample** for another UI Play or Code run.
Its Mixer / Master / Waveform / Spectrum route is the same shared output.

Original sample files persist in Files and Cassette projects. The currently
loaded ADPCM selection and playback defaults are **session state**, outside the
HuC6280 voice preset and project settings. MSM5205 has no dedicated preset
format, pitched keyboard instrument, full-sample editor or VGM sample extraction.
The software test-cycle editor and fixed-rate keyboard triggers are described above.
The MSM5205 inside a VGM has its **own reference decoder**: this tab does not
show that recorded source as a Live authored sample.

## CD-DA tracks and long session WAVs

The **CD-DA** tab plays **44,100 Hz, stereo, uncompressed PCM16 RIFF WAV**.
There is no compressed-audio decoding, resampling or game-disc access.

For portable assets, use **Add to Files…**, choose a WAV or track manifest in
**Source in Files or session**, then press **Load selected source**. The picker
separates **Project Files** and **Session WAVs**. Loading a source or choosing a
track prepares it silently; press **Play** to hear it. The button becomes
**Pause** while playing and **Resume** while paused. **Stop** rewinds and keeps
the selected source. The position bar shows elapsed / total time. Seeking a
ready track sets its next starting position without opening audio; seeking a
playing or paused track retains its transport state.

### CD-ROM² fade out

While a track or sample plays, choose **2.5 s** or **6 s** in CD-DA or MSM5205.
The meter shows the remaining gain before Mixer. At **Silent**, playback can
continue. **Cancel** immediately restores the level at the current position.
An immediate Stop clears the fade. VGM playback has its own audio path.

In Code, with both sources already playing, you can schedule both fades together.

```js
const cd = await useSoundChip("cdda");
const adpcm = await useSoundChip("msm5205");
await Promise.all([cd.fadeOut(2.5), adpcm.fadeOut(6)]);
console.log((await cd.getState()).fade);
```

The promises resolve when scheduled. Use `await cd.cancelFade()` or
`await adpcm.cancelFade()` to restore one source. The synth uses independent
linear ramps on the audio clock, so pausing a track alone does not freeze
its fade. Mixer and Master stay unchanged. See [BIOS notes](REFERENCES.md#cd_fade).

### CUE sheets and range playback

Choose a UTF-8 audio CUE sheet and its stereo WAVs together. In **Add to Files**,
pick the CUE in the source list and press **Load selected source**. In **Open
session WAVs / CUE**, the first CUE opens automatically. Session files match
by unique WAV basename in the same batch. Project paths are relative to the
CUE and case-sensitive. Use matching names in one folder for a flat import.
CUE counts toward the session file limit and has a 1 MiB maximum.

```text
FILE "stereo.wav" WAVE
  TRACK 01 AUDIO
    INDEX 01 00:00:00
  TRACK 02 AUDIO
    INDEX 01 00:10:00
```

Each track begins at INDEX 01. An optional INDEX 00 in the same WAV ends
the preceding track before the gap. A new FILE starts a new timeline.
Binary disc images, mixed-mode tracks and synthetic gap commands are unsupported.

Drag across the stereo waveform or enter **Start** and **End** in PCM frames
relative to the track. **Zoom selection** magnifies the region. **Play range**
uses the current boundaries and Loop checkbox on each press. Pause and Resume
keep the range. Stop rewinds the track. Seeking outside a range exits it.
The cursor shows the track-relative frame and CD sector. PSG, ADPCM and CD-DA
indicators follow the same activity setting and mute rules as the chip tabs.

**Send to MSM5205** replaces the sample at its current ADPCM rate within
64 KiB. **Send to Auto DDA** replaces the shared instrument's DDA with 5-bit
mono at 44.1 kHz. Choose a shorter interval if the conversion exceeds the
destination capacity or the 32 MiB transfer limit. Save separately to keep it.
The original WAV is unchanged.

In Code, `await cd.load("/album.cue")` uses Files. For example,
`await cd.play(2,{offset:0.25,end:1.75,loop:true})` loops 1.5 seconds
of track 2. Time values are in seconds, end exclusive. See
`/examples/cdrom2.js` for three-source playback with generated test signals.

Manifests use the existing format, for example `album.cdda.json`:

```json
{"tracks":[{"number":3,"file":"track03.wav","title":"Track three"},
           {"number":7,"file":"track07.wav","startFrame":44100,"endFrame":132300}]}
```

Track numbers are explicit, unique **1–99**; frame ranges are half-open at
44,100 frames per second. Relative WAV paths resolve from the manifest's folder.
Code resolves a relative source path from the executing Code file **at load
time**. Switching Code files later does not change that loaded album's paths.
Only the selected track's PCM is retained; selecting another track reads and
validates its candidate before replacing the current track. It does not cache
every WAV in an album or convert whole tracks into Float32 arrays.

**Files / Cassette retain their 16 MiB total limit.** For a longer song, use
**Open session WAVs / CUE…** to choose local WAV files. This retains File references
outside the Project, then loads the selected WAV without starting playback.
Unselected files are not read. The session limits are **99 files**, **512 MiB
of referenced files in total**, and **256 MiB of PCM per track**. The per-file
byte ceiling is **256 MiB plus a 1 MiB header allowance**. For files above
256 MiB, a bounded header-only preflight rejects excess PCM before reading the
complete file; those large files additionally allow at most 1 MiB of non-audio
headers and 256 RIFF chunks.

Session audio is **not saved, exported, backed up in local Project recovery or
restored on reload**. Keep the original WAVs and reopen them after restoring a
Project. Session paths use the CD-DA-only `/session-cdda/` namespace; they are
not ordinary Project Files. **Clear session WAVs** releases those references.
It also clears a loaded source that depends on a session file, while retaining
an independent Project-only source. Project files and other sound chips remain
available. The current CD-DA source, selected track and cursor are session state.

The UI and `await useSoundChip("cdda")` share **one authored track and cursor**.
UI transport operations do not stop Code, HuC6280, MSM5205 or VGM. A later Code
command can operate the same player; Apply retains it. **Code Stop keeps the
loaded CD-DA source and rewinds it**, so UI Play or a later Code run can reuse it.
For example, after loading a long session WAV in the tab, Code can simply call
`const cd = await useSoundChip("cdda"); await cd.play();` without importing it
into Files. Pending old Code operations cannot replace a newer UI source.
CD-DA uses the existing Mixer / Master / monitor route and remains separate
from a VGM recording. This player does not open CDs, ISO, BIOS or games,
and does not turn tracks into pitched keyboard instruments.

## Code and Files

Open **API Reference** beside Run to search by chip or method. Expand an entry
for its parameters and return type. **.d.ts** previews, copies or downloads the
declarations used for Monaco completion. **Copy for AI** includes those types
and examples, without your project files. **Console** shows the unread message
count when closed and opens automatically on execution errors.

Choose **Code**, then **Run** to play the same physical HuC6280 used by the
controls above. The starter `index.js` uses `await useSoundChip("huc6280")`,
`liveLoop`, musical scales and the chip object's methods. **Apply** updates code
while retaining `context`, named loops and `livePrepare` values. Run starts a
fresh performance. Switching back to **Keyboard** keeps Code running, so you can
play keys, edit controls or load another sound during the loop.

The starter and bundled melody examples use `beat()` for note lengths and rests,
so changing `setBpm()` changes the whole rhythm. The CD-DA example also repeats
on beats; tempo changes its restart interval while the track plays at 44.1 kHz.

Switching **Keyboard / Code** keeps the loop, context and chip session running.
Choosing the Code tab keeps performance focus on the tab, so keys can play
immediately; click the editor to type. Stop leaves the same view playable.
In Code view, typing in the editor edits text. Click a knob or the page background
to play keys without leaving Code; text fields, selectors and dialogs keep their
normal keyboard input. A later Code note can take over the same channel without
being cut by an older hand-key release. Code frequency changes also survive
returning the manual Pitch wheel to center.

### Setting and activity lights

The startup screen waits for the modules and project restore. Audio opens on
demand. A small notice appears after 120 ms during audio setup, Code preparation
or VGM loading and seeking. You can release keys or stop while it is visible.
Click **Output** to collapse the graph.

**Setting** is next to Mixer in both layouts. Show all defaults to Off. The other four switches default to On.
They persist in this browser's localStorage with the prefix
`tetorica-huc6280-synth-` and values `on` or `off`. They stay outside the Cassette.

| Switch | Key suffix | Effect |
| --- | --- | --- |
| Save Synth edits to Auto and CH1–CH6 presets only | `protect-presets` | Keep edits in the current Auto or channel preset and preserve the original file. |
| Show all channel states | `show-all` | View six channels together in the HuC6280 tab. |
| Show chip and channel activity | `activity` | Orange dots identify active outputs. Off stops extra Auto polling. |
| Auto update | `auto-update` | Follow live PSG registers. Off freezes the editor and suppresses register-based lights. |
| Live highlight | `live-highlight` | Briefly mark parameters that changed in the editor. |

A selected tab is an edit target. **Auto** itself never lights. CH1–CH6 use
the channel enable bit and nonzero level, before Master and after Mixer mute
switches. CH2 modulation alone does not light CH2. Paused auditions use the
trial voice. MSM5205 and CD-DA follow their media players. VGM MSM5205 uses
nonzero ADPCM output in the currently scheduled audio segment. These are
activity hints, not peak meters. Short pulses can fall between observations.

### Show all and Last VGM

Check **Show all** next to Auto update to compare CH1–CH6. Each card shows
the last gate, mode, period, volume and left/right balance. LFO labels identify
CH1 as carrier and CH2 as modulator. Rate, depth and Noise frequency are
register codes. Period is the tone register even in DDA and Noise modes.
Wave draws all 32 configured levels. DDA plots up to 32 recent DAC values
in write order. VGM keeps the final code per output frame. Neither the spacing
between writes nor the original sample can be recovered from this display.
A seek checkpoint does not include the display history.

After Stop or the end of a VGM, **Last VGM** stays on by default. Select
CH1–CH6 to edit and play the last recorded settings. **Show all** controls
only the overview. Turn off **Last VGM** to return to local channels.
Auto keeps your own instrument. Use **Save to presets** to keep a copy
before starting another performance.

The header **Code / Synth** buttons beside Files choose the workspace layout.
**Code** expands the same editor beside Files, with one tab row:
**Code / HuC6280 / MSM5205 / CD-DA / Mixer / Setting / Keyboard**. Switch among those views
without collapsing the workspace or restarting the performance. Run / Apply / Stop, the script path and execution state appear only on the Code tab.
The header keeps **Stop all sound** and **Master**
available, including its orange boost indication above 100%. **Synth** or the
restore button returns the existing controls to the normal layout. These are
view changes: they do not save working files, change the selected HuC channel,
reload a media source or start Code/VGM playback. Arrow keys and Home/End
navigate the expanded tab row; opening Code never creates a second editor.

The child tabs below **HuC6280** offer **Auto** and **CH1–CH6** in normal, Code and VGM modes.
Auto edits the common instrument and uses its automatic keyboard allocation
(round robin for an ordinary Wave sound);
a physical channel aligns the displayed settings, edits and keyboard with that CH.
Normal and Code modes allow editing. VGM channels remain individually editable
while playing or paused; Pause uses the heard-position settings for its separate
keyboard audition. The adjacent **?** holds detailed channel explanations and
register readouts, closed by default.
The **MSM5205** tab has one **CH1** source and **CD-DA** has one **Stereo** source;
their child tabs describe those single outputs. Mixer has no channel editor.
**Auto update** reads the configured wave and sent registers at up to 20 Hz;
turn it off to reduce readback. This is an observation of software writes, not
an oscillator-phase measurement.
**Live highlight** defaults On and briefly pulses changed, known hardware
controls in the selected physical channel: source, level, balance, Noise and
shared LFO settings, including the existing CH1/CH2 period controls. Its display
preference is remembered locally, separately from presets/Cassettes. Initial
observations, channel/run changes, Pause, hidden views and frozen Auto update
establish fresh baselines without replaying old differences. Closed cards and
unknown fields start quietly when shown. Rapid changes share one short CSS
pulse; reduced motion shortens it. Highlighting adds no audio reads, polling,
timers or PCM/wave comparisons. Auto's common authored sound is not a Live CH.
Physical-channel edits during Code or VGM and raw Code register
writes are session changes; they do not overwrite the common sound document.
**Stop** fades the software output briefly, cancels Code and restores the saved
common instrument with all notes released.

In normal mode a physical CH has independent settings and keyboard ownership.
Selecting CH or Auto alone does not copy or unify settings. Stop / blur releases
manual notes while retaining these channel settings. Shared Auto edits broadcast
only changed sound fields; explicit sound loads, source / routing / PCM changes
replace the normal channel setup. Selecting a physical CH restores its saved file if present.
**Save to presets** stores one selected sound, not the whole channel arrangement.
Starting and stopping Code restores the common
instrument. Selecting a physical CH before audio is enabled is passive; enable
audio or play a key before editing its actual settings.

`noteOn(channel, note)` / `noteOff(channel)` use this Synth's **Software
Envelope**; `keyOn(channel)` / `keyOff(channel)` operate the raw hardware gate.
Noise is available on CH5 / CH6 and does not follow note pitch. Hardware LFO
still has the fixed CH2 → CH1 route: Code must explicitly set CH2's period when
it should follow a melody. DDA uses the current shared PCM asset and software
sample feeding. Choose Auto to replace that asset; physical-channel controls
can adjust its playback settings. `liveFx` effects run in software after the Code mix.
Completion, type hints and source navigation distinguish these host tools from
the chip API.

Code also accepts `await useSoundChip("msm5205")` and
`await useSoundChip("cdda")`, using the existing Playground APIs on the Synth's
AudioContext. MSM5205 and CD-DA borrow their authored players above. **Apply**
keeps prepared sources. **Run** creates a fresh Code performance while retaining
the authored media. **Stop** fades the Code mix, cancels pending Code loads,
stops MSM5205 and rewinds CD-DA; both loaded sources remain available. Tab
changes do not create extra players. Types and source navigation cover all
three objects.

**Files → Examples** adds missing scripts under `examples/`, including
`huc6280.js`, `huc6280-timed.js`, `msm5205.js`, `msm5205-selection.js`, `cdda.js` and `cdrom2.js`. The existing **Add Code examples to
Files** buttons in the MSM5205 and CD-DA tabs use the same action. The HuC6280
example plays the current instrument. The selection example uses your saved
sample. The other media examples generate tones locally. Only missing paths are added. Existing user files,
the current file selection, Keyboard / Code mode and running Code remain intact.
Choose an example in Code, then Run; adding it never runs it automatically.

Add your audio files through Files and use their displayed project paths:

```js
const adpcm = await useSoundChip("msm5205");
await adpcm.loadSample("/audio/voice.wav", {rate: 12});
await adpcm.play({loop: true}); // rate 12 = 8 kHz

const cd = await useSoundChip("cdda");
await cd.load("/audio/track02.wav"); // 44.1 kHz stereo PCM16 WAV
await cd.play();
```

MSM5205 `loadSample()` encodes decoded PCM or supported WAV data into its bounded
64 KiB ADPCM memory. `loadMemory()` accepts packed four-bit OKI ADPCM, high nibble
first; `play({offset, length, rate, loop})` uses **nibble** offsets and lengths.
The helper rate is 0–15 (2,000–32,000 Hz). Use `stop()` / `reset()` or inspect
`getState()`; it does not provide a keyboard `noteOn()` API.
CD-DA uses loaded audio tracks rather than an inserted game disc: `load()` is
silent, and `play()` starts the selected track. `pause()`, `resume()`,
`seek(seconds)`, `stop()`, `getState()` and `list()` use the existing track API.
Track playback, file preparation, scheduling and FX are software functions.

**Files** holds `index.js`, presets, text and binary assets. When the **Code**
tab is visible, clicking a preset JSON opens the file itself for editing.
In other tabs, clicking it loads the sound into Auto and preserves Code
and VGM playback.

The HuC6280 **Preset** list copies a sound to the selected target. Auto writes
`/presets/auto.huc6280.json` and CH2 writes `/presets/ch2.huc6280.json`, for
example. The original file stays independent. Use Auto for a DDA sample and
Auto, CH5 or CH6 for Noise.

Right-click a file for duplicate, rename, delete and creation
actions. ＋ Instrument creates a named file for the common Auto instrument under `presets/`.

**Auto apply** is On by default: edits become saved files immediately, and valid
sound changes apply to the instrument. Turn it Off to keep a separate working
version. Files marks changed paths with **●**. **Save** or **Ctrl/Cmd+S** accepts
the selected file; **Save all** accepts every working change; **Discard** restores
the selected file from its saved version. **Undo files** restores the previous
file/project operation. Accepting a sound keeps Code loops, context, FX and
unrelated live register fields running.

**Setting → Save Synth edits to Auto and CH1–CH6 presets only** defaults to On.
Choosing a named preset loads it into Auto. The first control edit writes a copy
to `/presets/auto.huc6280.json`. Turn protection Off to edit the selected Auto
file directly. Physical Synth edits always target `/presets/ch1.huc6280.json`
through `ch6.huc6280.json`. These seven paths are working slots and can be
replaced. Files and Synth show the destination. Direct JSON edits always
target the open file. Physical edits during Code or VGM stay temporary.
DDA sample data is shared and CH1 controls the LFO pair.

Importing VGM from the menu selects the new track without playing it.
Adding a file in Files does not extract instruments.

Knobs, Main/LFO drawings and the Auto destination JSON edit the same working
document. A valid JSON edit refreshes the controls; an incomplete JSON remains
editable and keeps the last playable sound. Knob edits are blocked until that
document is valid, so they cannot erase unfinished text. Saving invalid JSON
saves its text without replacing the last playable instrument.

**Save never runs JavaScript.** Explicit **Run / Apply** uses saved entry code,
modules and project assets. In manual mode, save those files first, then use
Run / Apply. Source edits, sound selection and Save keep an existing performance
running. A manual rename or deletion also keeps its current accepted execution
path until the next Run / Apply.

Local recovery and Cassette ZIP preserve both versions, the saving mode and the
linked sound document. Ordinary files in the ZIP contain saved content; project
metadata carries working differences. Unchanged binary assets appear once.
Save accepts edits in memory; if browser storage fails, retain the project and
use **Export project** to keep both versions. Temporary session WAVs still need
to be reopened separately.
The **Save to presets** button beside Channel saves the selected Auto or physical
CH sound directly to `presets/`, without Capture, changing the channel view,
selecting the new JSON, switching Keyboard / Code or stopping playback. The new
file appears immediately in Files and the preset loader. Known Wave, Noise and
CH1 LFO-pair settings can be saved. An unknown Wave RAM or physical DDA snapshot
does not contain a complete PCM asset, so the button explains why it is unavailable.
Auto can save its complete authored DDA asset. Select the saved file or choose it
in the **Preset** list to load it later; saving alone does not apply it.
The menu imports
and exports files or a whole Cassette project. Local recovery and project import
restore editable data without running Code or opening audio. Cassette projects
are limited to **16 MiB expanded**, including settings and metadata; the existing
direct audio / preset imports retain their **32 MiB** input limit. A large sound
can therefore be played and saved separately even if it exceeds the project
limit. The standalone **Load preset…** action explicitly accepts an external
sound, including in manual saving mode, and detaches the previous linked JSON.
It never overwrites that document. If the sound cannot fit in Files, use
**Save preset** to export it separately; Auto apply can keep editing that
external sound in memory, while manual document edits require room in Files.

## Import a PC Engine HES

Open **Menu → Import → HES · PC Engine…** and choose a standalone `.hes`,
select it together with its `.m3u`, or open one ZIP (up to 16 MiB).
For multiple HES files, select the source first. M3U paths are relative to the
playlist. The song picker selects the header's start ID if listed, otherwise
the first listed song. Without a match, enter **Song ID** (0–255) manually,
starting from the header ID. Some IDs may be silent.

**Seconds** uses the listed play time including finite repeats, rounded up
and limited to 300 seconds. Missing or unlimited times default to 60 seconds.
You can override both ID and length (1–300 seconds). Choose **Import as VGM**.
Use **Cancel import** to stop the worker.

The Synth runs the driver once and stores a finite PSG trace under
`/vgm/<name>-hes-<ID>-<seconds>s.vgm`. Files also receives the extracted presets.
Press **Play** to start, then **Pause** and select a channel to audition it.
You can reopen the dialog and change IDs while the same file is selected.
The Cassette keeps the generated VGM. Keep the original HES separately.

The current importer accepts version 0 images up to 4 MiB. The worker has
a 30-second processing deadline, a 16 MiB trace limit and a Synth budget of
4 million VGM commands including waits and End. Shorten the capture if it
exceeds a limit. HES import omits CD-DA, CD ADPCM, M3U fades and loop
detection. See [implementation and credits](REFERENCES.md).

### Audition HES DDA

Choose **PCM → HES DDA capture** in the imported sounds and press C4 for
recorded speed. The 44,100 Hz timeline holds each five-bit value until the
next write, gate-off, DDA disable or capture end. This can include several
hits or end mid-sample. No original sample rate or loop is inferred.
Volume and balance changes split the capture into separate presets. Each
records the channel level and L/R pan. Global balance affects audibility but
is not applied to the preset. Use the VGM player for the complete performance.
Silent, constant or too-short fragments are skipped. Turn off **Wave / PCM:
keep loudest volume variant** to see identical captures at different levels.
If Files lacks
space, the VGM and regular presets take priority. Unsaved DDA captures remain
in the current sound list. Retry with fewer seconds to reduce their size.
Opening the resulting VGM separately uses the standard VGM rules below.

## Sounds from VGM

Open the hamburger **Menu → Import → VGM / VGZ…**.
Choose a PC Engine VGM or gzip-compressed VGZ, then choose a sound from the
**Wave** / **Noise** / **LFO** / **PCM** list. Analysis alone keeps the current instrument; only an
explicit sound choice loads it. Cancel, failed imports and closing the library
keep the current sound. Files and expanded VGZ data are limited to 64 MiB.
Import also saves the original file under `vgm/` and the extracted instruments
under `presets/<VGM name>/`. Saved Wave/PCM sounds always keep the loudest volume
variant when their other settings match. Existing files are retained; importing
the same name creates a numbered folder. Select a saved preset in Files to load it.
Adding a VGM through the general **Add files** action only archives its source;
use **Menu → Import → VGM / VGZ…** to extract and save its instruments.
The shared **Auto / CH1–CH6** child tabs and **Auto update** controls sit below
the sound-source tabs, and remain available when a song is not playing.
The collapsible **Sounds from VGM** card stays near the VGM transport.
Extraction explanations
and the volume-grouping explanation are behind **?**, closed by default, while
the sound choices and **keep loudest volume variant** option remain available.
Collapse the sound list while following the same channel settings and output display.

**Wave / PCM: keep loudest volume variant** optionally groups Wave or PCM entries whose data
and all other sound settings match, showing the highest channel-volume version.
It is on by default and can be toggled after loading; turning it off restores
every entry in the library list without changing the automatically saved presets.
Different pan, rate, Loop or other sound settings remain separate,
as do Noise / LFO sounds. The representative retains its own channel,
timestamp and preset; uses, origins and warnings are combined. Equal volumes
keep the first entry. Switching the option keeps the current instrument and
held notes. If a selected quieter entry becomes hidden, its selection marker
clears; choosing the loud representative is a separate action.

Wave imports retain the recorded 32 five-bit samples, channel level and stereo
balance. Noise imports retain the CH5 / CH6 clock and channel settings. LFO imports
capture CH1 and CH2 together: both waveforms and periods, rate, depth, Reset and
CH2's output state / level / stereo balance. Different note pitches share ordinary
Wave / Noise entries; LFO period changes remain distinct paired settings.
PCM imports reconstruct supported complete HuC6280 DAC streams and uniform
direct DAC intervals, retaining the five-bit data, playback rate, channel level
and stereo balance. Their list entries identify **DAC stream** or **Direct DAC**
and show the rate, duration and Loop state. **C4 plays the recorded
rate**; other keys change the software playback speed. Selecting a PCM entry opens
the existing DDA PCM preview and controls, and Save preset includes its PCM data.
The first implementation accepts uncompressed banks and fixed CH1–CH6 DAC
destinations, with step / base, explicit or previous lengths, bank-end lengths,
millisecond lengths, fast block starts, Reverse and Loop. A positive recorded
interval must include every sample write. An interrupted sequence, changing rate,
overlapping DAC writes, compressed bank or current-selected-channel destination
is omitted. The final held DAC value after the stream ends is not replayed;
the Synth uses its normal one-shot silence / release behavior. Extraction is
limited to 65,536 bank blocks, 100,000 starts, 4,096 assets and 16,777,216 total
prepared samples, in addition to the VGM file limits.

Direct DAC extraction requires a recorded DDA key-on transition and an explicit
key-off or DDA-disable boundary. The first DAC write must be at the key-on
timestamp. At least three timestamped DAC values must have
the same positive write interval, and the final value must be held for one more
such interval before the boundary. Writes at the same timestamp use the final
value; a terminal write with no audible duration at key-off is excluded. Rate is
derived from the VGM 44,100-tick timebase without rounding fractional rates such
as **5,512.5 Hz**. A changing interval, audible mix change, unknown state or
overlapping DAC stream is omitted with an explanation. Direct imports are
one-shots: Loop and the original musical note are not inferred.
The list shows the original channel, first
time and occurrences, with 24 entries per page. Imported sounds turn **Software
Envelope off**, so audition starts from the recorded hardware settings. You can
turn it on afterward, edit the wave on the existing canvas, save a preset or copy
JavaScript. Editing clears the library's selected-sound marker.

Only fully known Wave RAM is used. The importer follows the write pointer and
its DDA reset; a write at an unknown playback position cannot be reconstructed
as an ordinary waveform. Such data is omitted with an explanation. Initial
settings and explicitly disclosed reset assumptions are used; the song's notes,
driver envelopes, vibrato and later automation are not replayed. Global balance
and nonstandard clocks may require approximation, reported in the library.

**Irregular or incomplete direct DAC intervals, unsupported DAC streams and
unknown settings are omitted with an explanation.** PCM extraction requires known source data, stream settings
and channel state; it does not infer an entire sample from an interrupted or
unexplained stream. Song notes and later register automation are not replayed.
LFO requires
both written period registers and both complete waveforms, plus the rate and
control settings. Unknown data is not replaced with a built-in wave. Song-time
oscillator phases and elapsed LFO counters are not reconstructed.

## VGM reference playback

Import with **Menu → Import → VGM / VGZ…**, or add a VGM through **Project files…**.
The original file is saved under `vgm/` in Files with a unique name. The **VGM**
selector above Waveform / Spectrum lists these files. Select a song, then press
**Play**. The same button becomes **Pause**, then **Resume**. **Stop** returns to
the beginning while retaining the selected song and your edited instrument.
Opening, selecting or restoring a project never starts playback automatically.

VGM **1.61–1.72** HuC6280 playback is retained. VGM **1.72** may also contain a
single **MSM5205** clock/flags and packed `0x32` ADPCM writes; both sources play
together, and MSM5205-only files are accepted. Such a file has no recorded
HuC6280 channel settings. Dual chips, MSM6585 variants, reserved flags and
unsupported declared chips fail with an explanation rather than disappearing
from the mix. The MSM5205 input clock is bounded to 20 MHz for this renderer.
CD-DA is a separate audio-track source, **not audio recovered from a VGM**.
The MSM5205 fields and command match the shared parser and
[libvgm's VGM player](https://github.com/ValleyBell/libvgm/blob/master/player/vgmplayer.cpp)
and [vgmtools command handling](https://github.com/vgmrips/vgmtools/blob/master/vgm_cnt.c).

The position bar previews a destination while dragging; release to seek. Arrow
keys and Home / End also work. Seeking while playing continues playback from
the destination; from Pause it stays paused. From Stop or the end of a song it
prepares the destination paused. Reaching the end while playing finishes the
song. **Cancel seek** or Escape cancels reconstruction, and Escape also cancels
an unfinished drag.

Seek rebuilds a separate reference chip from the validated song in short,
cooperative slices, without connecting the preparation audio to the output.
The current run and its unheard PCM are retained until the destination is ready.
Success replaces only that reference run and publishes all six channels at the
exact destination even with Auto update Off. The selected CH, channel mute
and your edited instrument are kept. Cancellation or failure restores the
previous position and Play / Pause state. Stop, Code Run, a replacement song or
project discards stale work. The displayed progress is preparation time within
the song, rather than a percentage of a download.

**Cache VGM seek data** starts On in **Setting**. Playback and Seek collect exact
checkpoints roughly every five seconds, plus requested destinations, within a
64-point / 8 MiB payload budget. Repeated moves start at the nearest earlier
point. The cache includes native oscillator / LFO / Noise / DDA and resampler
state, the parser's stream banks and waits, queued PCM and the known/unknown
Live timeline; it does not approximate a sound from its register values.
These exact checkpoints apply to HuC6280-only files. With MSM5205 present,
there is no complete paired HuC6280/ADPCM snapshot yet, so the UI explains that
Seek reconstructs from the beginning. It does not save only the PSG and lose
the decoder/FIFO state. Pause and Resume retain the same live mixed engine.

Stop and Code Run keep points for the accepted song. A different song or channel
output setting clears them. Changes to HuC6280/MSM5205 source mixer gains also
clear points; changing the separate CD-DA mixer leaves VGM points intact.
**Clear seek cache** is in the playback **?** help.
Switching Cache Off releases the points; neither operation changes the position,
your instrument or paused audition. New points accumulate while Cache is On.
Manual song edits keep existing clean points, but stop collecting new points
from that edited run. Seek always restores the original file's settings;
cancelling Seek retains the previous edited run and its unheard PCM.
The first move to an uncached region can still take several seconds. Unsupported
state backends or oversized checkpoints use ordinary reconstruction instead.

Reference playback renders the recorded HuC6280 writes with the existing chip
core, including timed Wave, Noise, hardware LFO and supported direct / streamed
DAC writes, plus declared MSM5205 ADPCM. It plays **once**, through the existing Master volume and output
monitor. VGM loop points do not automatically repeat. The reference chip is
independent of the authored instrument; Pause retains unheard PCM and its exact
offset so Resume continues at the heard song position.

Open the **Mixer** tab for **HuC6280 output: CH1–CH6 Mute**, alongside the
three source-level controls. The same session switches apply to Keyboard, Code,
VGM and paused CH audition, independently of the Channel view selector. They are
available before loading a song or enabling audio; all six start unmuted. Pressing Mute does not
stop its oscillator, change its recorded Gate/volume/Wave/Noise/DDA settings,
or disable CH2's hardware LFO modulation of CH1. Live and Capture continue to
show the recorded sound. A paused trial follows its original song CH even when
its private instrument uses a different physical channel. These switches leave
MSM5205 and CD-DA output to their separate source controls.

Changes apply to newly generated PCM after already buffered audio has played;
Pause retains that same buffered tail for Resume. Mute never restarts the
song or changes its position. Flags remain selected across Pause / Resume,
Stop / Play, Code Run / Apply / Stop, sound selection, New Cassette and project
changes in this session. Recreated audio engines adopt the same mask. These are
not instrument preset fields and are not saved in a Cassette or across reloads.
The buttons wait for audio acknowledgement; a rejected change keeps the previous
accepted selection. Source **Reset** restores source levels, not the CH switches.

Code and reference playback run one at a time. Play / Resume stops Code and
releases manual keys; Run stops the reference song. **Stop all sound** stops
both. Select **Auto** to play or adjust your own instrument while the song
continues. Loading another sound chooses Auto and keeps the current Play/Pause
position, including when a physical song CH was selected. Capture deliberately
keeps the song paused.

Select **CH1–CH6** to see the VGM's Wave, Noise, LFO, level, stereo balance,
period and Gate in the same instrument UI. While playing, change hardware
controls or play keys to write into that same reference channel. Later VGM
writes take over their corresponding parameters or gate; old hand releases and
Pitch resets do not undo a newer song gate or frequency. Existing generated PCM
is retained, so changes become audible after a short lookahead delay. Display
follows the **heard position**, rather than prefetched audio. Unknown Wave RAM stays
blank; missing register fields show an unknown marker. DDA shows the last
recorded five-bit DAC code, without assuming a continuous sample or root note.
These observations and manual song edits never replace your authored instrument
or modify the VGM file. Software Envelope and PCM asset controls belong to Auto,
not the recorded chip. DDA level and balance remain editable, but its changing
DAC code is not a keyboard-playable PCM asset. CH2 stays the LFO modulator;
choose CH1 for carrier keys, leaving the recorded CH2 period in place.

**Auto update** defaults to On and publishes at up to 20 Hz. Off retains a full-chip
snapshot, so changing CH views uses the same observation time. On catches up to
the heard position. Pause publishes one exact consumed-position snapshot even
when automatic updates are Off; Resume continues playback. A deliberate manual
edit also gets one update when its audio boundary is heard, while Auto stays Off.

While paused, select a recorded **CH1–CH6** to edit that channel and play the
keyboard to audition its configured sound. Only the fields you edit are projected
onto the exact heard-position snapshot; unrelated prefetched settings do not
replace that view. Edits persist when you switch between CH views. The song
position remains paused. Resume retains the already buffered PCM before the
updated settings become audible, and later VGM writes can replace those fields.
Seek rebuilds the original song settings rather than carrying manual changes
to the destination. Wave uses ordinary keyboard pitch. Noise retriggers the
recorded hardware clock and does not transpose. An active hardware LFO is
auditioned from **CH1** as the full recorded CH1 / CH2 pair: C4 reproduces the
carrier period, other notes transpose CH1 and CH2 keeps its recorded period.
Choose CH1 rather than its reserved CH2 modulator.

Audition uses one temporary, monophonic instrument in a dedicated Worklet on
the **same AudioContext and Master bus**. The newest key owns it. Its private
gain fades before retrigger, release and cleanup. It does not borrow the Code
chip or modify the edited instrument, normal per-channel settings, reference
position, native song state or unheard PCM. Changing views, Resume, Stop,
starting Code or replacing a project retires that trial instrument. No second
speaker connection is added.

Choose **Copy to Auto** to copy the configured Wave, Noise or CH1 LFO pair
into the editable common instrument. The song stays paused at the same position
and the view returns to **Auto**. Adjust it, then choose **Files → ＋ Instrument**
to keep a preset. Alternatively, **Save to presets** saves the selected CH directly,
without Capture or changing the view, song state or current Code file. Capture
itself does not create a file or resume the song.
Captured presets start with **Software Envelope Off**, keeping the recorded
hardware configuration separate from the song driver's later volume changes.
The recorded global left/right balance is folded into the preset's channel
volume and balance; both LFO outputs are handled separately. Exact attenuation
is preferred, with any quieter quantization disclosed. Neither output is made
louder, and the application's Master setting is unchanged.

Only known settings can be captured or auditioned. Incomplete Wave RAM, unknown
required registers and the active CH2-only LFO view explain what is missing.
A DDA snapshot contains one changing DAC value, not a complete PCM sample, so
it cannot be captured or auditioned as a sample. Use static PCM extraction when
a complete supported interval exists. The keyboard can retrigger a released Wave or Noise
when the recorded level is audible. A muted configuration can still be
captured. Oscillator
phase and elapsed automation are not captured. Manual hardware edits are
temporary session changes; the original VGM file is kept intact.

The player accepts VGM **1.61–1.72** and requires one HuC6280 at the normal
**3,579,545 Hz** PC Engine clock. Other chips,
dual / variant chips, unsupported stream forms and malformed timelines are
rejected before the player acquires audio. An invalid song keeps the accepted
song and edited instrument. Song loading accepts up to **64 MiB** compressed or
expanded, but Files / Cassette still has its **16 MiB total expanded project**
limit. If a source cannot be copied into Files, sound extraction can still
finish and reports the copy failure separately. A valid file without a complete
static instrument can still be kept for reference playback.
Supported DAC streams use uncompressed banks; stop a stream before changing
its bank / stride setup. Preparation is bounded to one hour, four million
commands, 192,000 Hz per stream and 384,000 Hz across active streams. Extra
headers, compressed / ROM banks and excessive command bursts are rejected
with an explanation.

Opening the page or editing a sound does not start an audio device. Playing a
key can also initialize audio. One HuC6280 PSG renderer supplies these channels:

| Source | Keyboard voices | Hardware controls |
| --- | --- | --- |
| Wave, LFO off | Six, CH1–CH6 | 32 five-bit samples, volume and left / right balance |
| Wave, LFO on | One CH1 / CH2 pair | CH2's waveform modulates CH1; optional CH2 output has its own level / balance |
| Noise | Two, CH5 / CH6 | Per-channel noise-clock code, volume and left / right balance |
| DDA PCM | Six, CH1–CH6 | Five-bit direct DAC; samples are supplied by software |

Allocation uses available channels in round-robin order and replaces an old
voice when the pool is full. Releasing a replaced key cannot stop its new owner.
The common keyboard instrument applies its Noise settings to both noise channels;
Code and physical-channel edits can set them independently.
Changing source or the LFO routing can stop held notes; play a new note after
those changes. Editing only the Main or LFO wave keeps the held keys and the
software envelope's progress. There is no separate Apply button.

**Noise does not follow the keyboard note or Pitch wheel.** Its 0–31 clock code
sets the noise texture; it is not a frequency in Hz. Noise controls can change
while notes are held. LFO is inactive while Noise is selected.

## One waveform editor

Choose **Main** or **LFO** as the edit target on the same canvas. **Sine**,
**Triangle**, **Saw** and **Square** prepare a waveform, or draw all 32 samples
yourself. Each sample is an integer from 0 to 31, matching the PSG's five-bit
Wave RAM. **Drawing** controls when the editor sends the wave to the instrument.

| Mode | Drawing | Shape buttons |
|---|---|---|
| Pointer release (default) | Release the mouse or lift the pen or finger. The keyboard key can stay down. | Apply immediately |
| Immediate | Send the first point, update at most every 50 ms during the stroke, then send any remaining changes on release. | Apply immediately |
| Manual | Combine strokes, then press **Apply** or **Revert**. | Prepare a draft |

In Manual mode, finish the draft before changing modes. Changing the target,
channel, source or chip, loading another instrument, or replacing its wave
clears the pending drawing. Canceling a stroke drops only its uncommitted
points. Earlier Manual strokes and already sent Immediate updates survive.
A pending drawing lives only on the canvas. With Files **Auto apply** off,
use **Save** after applying the wave to hear and save the working instrument.

Wave edits keep sounding notes, their pitch and envelope timing. Releasing
the key still releases the same voice.
The hardware wave-upload path resets the wave index / oscillator phase, so
this preserves the performance rather than the exact pre-edit phase.

Numbers use **− / value / +** controls with drag and keyboard adjustment.
Source and other discrete choices use buttons. Clicking sound controls leaves
the performance keys available; text fields retain normal text editing.
Sections can be collapsed while watching the output display.

## DDA PCM audio

Choose **DDA PCM**, then **Load audio…**. WAV is portable; other audio formats
depend on the browser's decoder. Loading uses an offline decoder and does not
open a speaker device. The source is mixed to mono, resampled at the selected
conversion rate and quantized to integers **0–31**, with **16 as silence**.
No automatic normalization is applied. Conversion rate is a preparation setting;
audio conversion choices remain **8,000–44,100 Hz**. The separate live DAC rate
changes how quickly the prepared data is read and supports finite rates
**1–192,000 Hz**, including fractional rates derived from direct DAC timing.
Rates above the
audio output rate skip intermediate DAC codes rather than increasing the host's
output sample rate.

In **Auto**, choose **Range** and drag the nearest boundary on the PCM
waveform. Fine-tune **Start** and **End** in samples with the steppers.
Use **+ / −** to zoom, **‹ / ›** to move along the waveform and **Fit** to
see all samples. **Zoom selection** frames the selected range. The readout
shows the first and last visible sample indices and the total sample count.
Zooming leaves playback and selection unchanged. With **Auto update** on,
numbered lines show the keyboard voices currently inside the view.

**Preview selection** plays Start through End − 1 at the root key on one
of the six DDA channels. **Loop preview** repeats that range. Move either
edge during playback. If the playhead falls outside the new range it jumps
to Start. **Stop preview** releases only the preview channel. Preview skips
keyboard ADSR and tremolo and leaves the preset PCM and Loop setting intact.
Save any pending PCM replacement first when Files Auto apply is off.

In **Auto → DDA**, choose a WAV under `samples/` (including subfolders) and
press **Load WAV**. Selecting a path alone keeps the current sound. The editor
copies the samples into the preset, mixes stereo to mono and preserves the WAV
rate at the root note. Speed resets to 100% for rates up to 192,000 Hz. Higher
rates use 200% or 400% with a lower DAC rate. **Load audio…** still uses the
external file picker and the selected conversion rate.

**Save WAV** adds the selection to `samples/` without trimming the preset.
Existing names get a numbered suffix. In **MSM5205**, select that WAV and
load it to convert it to ADPCM within the 64 KiB limit. **Download WAV** saves
the same audio outside the project, including when the Cassette would exceed
16 MiB. Both export Start through End − 1 once as mono PCM16. The sample rate
is DAC rate × Speed, rounded to whole Hz (minimum 1). Pan, volume, envelopes,
pitch bend and loop settings are excluded.

**Full range** resets the selection. **Trim** keeps Start through End − 1
and replaces the PCM in the current preset. Playback and Loop then use this
clip. **Draw** changes five-bit values across the displayed waveform on
pointer release. **Undo** restores the last trim or stroke while editing
the same PCM. Applying a PCM replacement stops held notes. Play again to
audition the edit. With Files Auto apply off, save the edit first.
The imported reference VGM is unchanged.

**Root note** plays the sample at its prepared rate. Keyboard notes, the Pitch
wheels and **Speed** change the software reading speed. **Loop** repeats the
whole sample. Rate / Root / Speed / Loop edits keep held voices and their current
positions. Enabling Loop after a one-shot has finished applies to the next note.
One-shot completion silences the DAC but retains held-key ownership until release.
Stop, release, voice stealing and changing source silence the affected DACs.

The **five-bit DAC is a HuC6280 hardware feature**. Sample feeding, resampling,
pitch control, looping and Envelope scheduling are **software features**. There
is no separate sample RAM bank or automatic PCM playback unit in this UI's model.
Writes are scheduled at output-frame boundaries, at most one DAC update per
channel per output frame. High playback rates skip intermediate source samples.
Software Envelope also eases non-looping sample endings; turning it off exposes
the raw gate. Loop-boundary discontinuities are retained.

The software limits are **32 MiB per input file**, **30 minutes decoded audio**,
and **16,777,216 prepared DAC samples**. A high conversion rate reaches the sample
limit sooner. Failures, cancelled imports and late results keep the current PCM.
PCM is stored in preset JSON as compact base64, one five-bit value per byte.
Large data is sent to the audio processor only when changed; ordinary notes and
parameter edits reuse the accepted asset, and replies carry metadata only.

**Copy DDA preset JS** exports the portable data and a synchronous Instrument
usage example. It is not a single-register Playground audition: continuous DDA
audio requires timed software writes, supplied here by the AudioWorklet host.

## Hardware LFO and software Envelope

Hardware LFO uses the PSG's fixed **CH2 → CH1** path. It is not arbitrary FM
routing. Enabling it selects a single carrier on CH1, with the LFO waveform
on CH2. Frequency is the 0–255 register code and Depth selects one of the hardware
modulation ranges. Reset holds the hardware reset bit. **CH2 output** preserves
an audible modulator's own level and stereo balance; it is off by default.
CH1 and CH2 share one keyboard owner and stop together.

Two period modes are available:

- **Follow keyboard** keeps the previous behavior: CH1 plays the keyboard note,
  and CH2's period follows it. Old version-1 presets use this mode.
- **Recorded periods** keeps independent periods. **C4 plays the recorded CH1
  period**, other keys / Pitch transpose CH1 relative to that reference, and
  CH2 keeps its recorded period. This mode is selected for imported LFO sounds.

Periods are shown as 1–4096, with 4096 encoded as zero in the chip registers.
Extreme transpositions reach the hardware period endpoints. You can edit the
periods, rate, depth and CH2 mix while a note is held; changing mode or routing
stops held notes. Main and LFO waves still share the same drawing canvas.

**Software Envelope** is a host feature. The HuC6280 PSG does not have SPU-style
hardware ADSR or reverb. Attack, Decay, Sustain and Release schedule channel
volume writes in software. Turn it off to compare the sustained raw PSG voice.
The default short attack / release makes the instrument easier to play.

The main waveform, volume, balance, noise generator and LFO are chip features.
Drawing, envelope scheduling, keyboard allocation, preset files and Pitch wheels
are software authoring / performance tools.

## Output and keyboard

**Keyboard Tremolo** applies to hand-played HuC6280 notes, including keys
played alongside Code. It leaves program notes, VGM channels, MSM5205 and
CD-DA alone. These session controls are independent of the CH2 hardware LFO.

- **Normal** holds the key. **Key On** repeats the gate-on write without an
  intervening off. The software envelope and DDA cursor restart on repeats.
  A sustained Wave with no envelope may sound unchanged.
- **Key On/Off** closes the gate between triggers. On defaults to 125 ms
  (20–2000 ms), Off to 10 ms (0–2000 ms). At zero the two writes share a frame.
  Drag a number or focus it and press the arrow keys. Changing the interval
  restarts the countdown for the current phase.

### Auto edits while holding a key

With Auto apply enabled, these observations apply to the normal Auto instrument.
In manual mode Save accepts the changes. Loading another instrument stops notes.

| Source | While held | Requires a new trigger |
|---|---|---|
| Wave | Volume, pan and a waveform-only edit retain the note. Wave RAM upload resets oscillator position. | Changing source stops the voice. |
| Noise | Frequency and level update on CH5/CH6. | Switching between Wave and Noise stops the voice. |
| Hardware LFO | Frequency, depth, reset and carrier/modulator wave edits update the pair. | Changing LFO enable, mode or CH2 output enable stops the pair. |
| DDA | Speed, sample rate and root note update the read step. Loop affects the next end boundary. | Replacing PCM stops playback. A completed one-shot needs a new trigger. |


**Waveform** and **Spectrum** monitor the final signal after Master through a
passive analyser branch. The monitor does not add a second speaker connection.
Master ranges from **0 to 380%**, with an orange bar above 100%.

Both **Pitch** wheels bend Wave notes by up to two semitones, stay synchronized
and return to center on release. Noise disables them. **Octave − / +** and the
shared Guitar / Bass / Ukulele layouts change the visible playing range.
Hiding the page or leaving its window releases manual keys while Code continues.
Changing Octave or channel also clears manual release tails and centers Pitch
during Code, while the Code voices and loops continue.
**Stop all sound** releases held notes and stops Code.
If the audio engine fails, use **Enable audio** to reconnect.

## Presets and JavaScript

Save / Load uses the portable `tetorica-huc6280-voice` preset, version 3. Version-1
files migrate to Follow keyboard, Reset off and muted CH2, keeping their previous
behavior. Version-2 files retain their paired LFO settings and gain an empty
DDA configuration. The preset
contains the name, selected source, main and LFO waveforms, chip volume / balance,
noise clock, hardware LFO, embedded DDA PCM and Software Envelope. Preset JSON
is limited to 32 MiB. Invalid presets are rejected
before the current sound changes. Master, keyboard layout, octave and temporary
Pitch position are performance controls outside the preset.

**Copy JavaScript** produces a single-voice chip setup for the initialized
`pce` API in Playground's **HuC6280** mode. The snippet demonstrates hardware
parameters; keyboard allocation, software envelope scheduling and Master belong
to the host and are not reproduced by that chip-only audition. The generated
code stays visible for manual copying when the clipboard is unavailable.

Irregular or incomplete direct-write PCM extraction, unsupported DAC stream
forms and full PC Engine emulation are not included. MSM5205 has a basic sample
player and Code API; CD-DA has a shared UI / Code track player. Full imported
sample editing, an MSM5205 pitched keyboard instrument / preset format, compressed CD-DA input and
actual CD-ROM access are not included.

## API, sources and licenses

- [npm API catalog](../../packages/fm2612/README.md#api-entry-points): musical helpers and low-level APIs.
- [Huc6280Synth](../../tetorica_src/runtime/huc6280synth.js) and [Huc6280AudioEngine](../../tetorica_src/runtime/huc6280audioengine.js): authoring and synchronous register / PCM access.
- [Preset format](preset.js), [instrument and allocator](instrument.js), [AudioWorklet](processor.js), [browser audio lifecycle](audio.js) and [editor](editor.js).
- [Code host and starter](code_host.js), [shared-chip client / software FX](code_audio.js), [Live channel view](code_live.js), [types](code_declarations.js), [project format](code_project.js), [Files](code_files.js), [selected-channel preset preparation](selected_preset.js) and [explicit Code examples](cdrom2_examples.js).
- [VGM / VGZ extraction](vgm_import.js), [DAC stream PCM extraction](vgm_dac.js), [direct DAC PCM extraction](vgm_direct_pcm.js) and [sound library](vgm_library.js): passive analysis and explicit sound selection.
- [Reference source validation](song_source.js), [playback and Pause timing](song_preview.js), [Files song controls](song_controls.js), [strict configured-voice capture](song_voice.js) and [isolated paused audition](song_audition.js).
- [HuC6280 / MSM5205 reference mix](song_engine.js), [Code media sources](cdrom2_audio.js), [MSM5205 decoder](../js/msm5205audioengine.js) and [CD-DA source](../js/cdda_player.js).
- [MSM5205 sample preparation and decoded waveform](msm5205_asset.js), [shared UI / Code source](msm5205_source.js), [sample controls](msm5205_controls.js) and [shared offline WASM renderer](../js/msm5205_pcm.js).
- [CD-DA controls](cdda_controls.js), [shared UI / Code source](cdda_source.js), [temporary session references](cdda_session_files.js) and [Project / session routing](cdda_inputs.js): app-local ownership and long-track inputs without changing Files / Cassette storage.
- [Five-bit PCM preparation](dda_pcm.js) and [offline audio import](audio_import.js): software conversion used by the DDA source.
- [Native core and adaptation notes](../../third_party/tetorica-soundchip-native/vendor/mame-huc6280/README.md): MAME-derived HuC6280 by Charles MacDonald, [BSD-3-Clause license](../../third_party/tetorica-soundchip-native/vendor/mame-huc6280/LICENSE).
- [Project license](../../LICENSE) and [complete attribution](../attribution.md).

The shared WASM is unchanged. The core retains MAME's imperfect / unverified
noise and LFO behavior; this UI does not claim complete hardware or analog
output fidelity. Reuse the modules you need and retain their source notices.

## Build and verify

From the repository root:

```sh
npm run test:huc6280-synth
npm run test:huc6280-synth:browser
npm run test:huc6280-synth:code-browser
npm run test:huc6280-synth:cdrom2-browser
npm run test:huc6280-synth:msm5205-browser
npm run test:huc6280-synth:cdda-browser
npm run test:huc6280-synth:manual-browser
npm run test:huc6280-synth:vgm-manual-browser
npm run test:huc6280-synth:song-browser
npm run test:huc6280-synth:live-browser
npm run test:huc6280-synth:capture-browser
npm run test:huc6280-synth:mixer-browser
npm run test:huc6280-synth:seek-browser
npm run test:huc6280-synth:cache-browser
sh scripts/package_itch_huc6280_synth.sh 0.0.1
```

The package command creates `release/tetorica_huc6280_synth_0.0.1_itch.zip`.
Use a new version argument for another archive; existing archives are preserved.
The ZIP has a root `index.html`, original editable JavaScript / CSS modules,
the original WASM pair, authenticated native sources, rebuild recipes, browser
source inputs and licenses. It can be served independently of this checkout.

Edit `synth-huc6280/` for the UI and instrument, `js/` for reusable helpers, or
`synth/synth_keyboard.js` for the shared keyboard, then reload. No JavaScript
build is needed. Authored files retain comments, identifiers and relative
imports without bundling or minification. Compiler-generated artifacts remain
unchanged under `generated/`, with corresponding C/C++ under `sources/`.

## 日本語での概要

Code の **API Reference** では音源名・メソッド名で検索して引数と戻り値を確認できます。**.d.ts** から Monaco と同じ型定義をコピー・保存できます。**Copy for AI** は説明、使用例、型定義だけをコピーします。**Console** は閉じている間に未読件数を表示し、実行エラー時に開きます。

**波形描画の反映タイミング** は Main と LFO CH2 で共通です。

- **Pointer release**（初期値）はマウスやペンを離した時点で反映します。鍵盤は押したままで構いません。
- **Immediate** は最初の点と描画中の変更を反映します。途中の更新は50ms以上空け、離した位置までの差分を最後に反映します。途中で中断しても反映済みの部分は残ります。
- **Manual** は何度か描き足してから **Apply** で音色に反映します。**Revert** は下描きを破棄します。波形ボタンも下描きになります。

下描きは画面内だけに保持され、描画対象や CH、音源の切り替え、音色の再読込、外部からの波形変更で消えます。
Files の Auto apply が Off なら、波形の反映後に Files の Save で保存して音に反映します。

Keyboard の Tremolo は HuC6280 の手弾き専用です。初期値は Normal。
Key On は Off を挟まず再発音します。ソフトウェアエンベロープと DDA の読み出し位置は先頭に戻ります。
一定音量の Wave では違いが聞こえない場合があります。Key On/Off は発音時間（初期 125ms）と休止時間（初期 10ms）を分けて指定できます。
休止 0ms は同じフレームで Off → On の順に書き込みます。CH2 を使うハードウェア LFO とは独立した操作で、プリセットには保存しません。
発音中に変更できる値は [Auto の反映一覧](#auto-edits-while-holding-a-key) を参照してください。

PC EngineのHuC6280を、SPU Synthと同じ流れで試せるシンセです。
音源と設定のタブは HuC6280／MSM5205／CD-DA／Mixer／Setting の順です。
MSM5205はFilesのWAV／packed ADPCMを読み込み、実際の復号波形・64KiB使用量・サンプル数・時間を表示してPlay／Stopできます。
Add samples to Files…で素材を追加し、Sample in FilesとLoad asを選んでLoad selected sampleを押します。読込だけでは音を出しません。
WAVは選択Rateでmonoへ変換してADPCMへ符号化し、packed ADPCMはhigh nibble firstで元のbytesを保持します。
波形は共有WASMの実復号結果で、表示のためのAudioContextやspeaker接続は追加しません。
ドラッグで開始以上・終了未満を選択し、Zoom selection で拡大します。Fit は表示を、Full range は選択を全体に戻します。
Overlay WAV は変換直前のモノラル波形（橙）と ADPCM 復号結果（青）を重ねます。
Play selection では範囲の先頭で復号を開始するため、全体を通して復号した波形とは異なる場合があります。
Trim は選択した4ビット符号だけを RAM に残します。Files の原本は変更しません。別の素材を読み込むまでは直前の Trim を Undo できます。
Trim 前でも **Save selection** で選択範囲を `samples/名前.adpcm` に保存できます。
同名の `.adpcm.json` に Rate・Loop・有効サンプル数を記録します。
Files ではどちらを選んでも移動・名前変更・複製・削除が両方に適用され、Undo も1回で戻せます。
Code に直接書いたパスは移動後に更新してください。新規保存時は JSON に CRC32 も記録し、
Synth と Code で読み込むときに音声の取り違えを検出します。
Files で `.adpcm` をクリックすると MSM5205 タブが開き、RAM の波形を置き換えます。
未保存の Trim を残すには先に **Save selection** を押してください。
同名の設定 JSON があれば Rate・Loop・有効サンプル数も復元します。試奏には **Play** または鍵盤を使います。
設定 JSON だけを開いても波形は変わりません。
**↓ ADPCM** は符号だけを保存します。奇数長では末尾の下位4ビットを 0 で埋めます。
設定ファイルなしで読み込むとこの4ビットも再生対象になり、Rate・Loop は現在の値を使います。
**↓ WAV** は範囲の先頭から1回分を復号し、Mixer 適用前のモノラル PCM16 で保存します。周波数は整数 Hz に丸めます。

水色の帯が発音中の範囲、↶ がループの戻り先、白線が次に読む位置です。橙の境界は編集画面で選択した範囲です。
波形を拡大しても RAM バーは 64 KiB 全体を表示します。例として **RAM $0001 L · 3** は
先頭を 0 としたサンプル 3、バイト番地 1 の下位 4 ビットを指します。H は上位、L は下位です。
Play・鍵盤・Code 共通で表示中は約 100 ms ごとに取得するため、短音は更新の間に終わる場合があります。

Rate は 0〜15 と実効 Hz を表示します。Play・鍵盤・Code で RAM の音声を再生中に
Rate を変えると、位置とループ範囲を保ったまま速度と音程が変わります。
Loop をオフにすると今の範囲の末尾で停止します。橙の境界をドラッグするとその場で範囲が変わります。
別の場所から新しい範囲を描くと、指やマウスを離したときに反映します。Full range で全体に戻ります。
再生位置が新しい範囲から外れたときだけ、範囲の先頭へ移ります。
鍵盤と Play は選択範囲を使います。Code の再生中にも変更できますが、次の Code 再生はその命令の範囲を使います。
これらは Tetorica の編集機能で、直接レジスター操作と VGM 再生には影響しません。
Codeと画面は同じ編集用MSM5205を共有し、UIのPlayやサンプル変更でCode／HuC6280を止めません。
Code Stop後もMSM5205素材を保持します。CD-DAも画面とCodeで同じsource／track／cursorを共有し、Code Stop後は音声を保って先頭へ戻します。
元ファイルはFiles／Cassetteへ保存し、現在のADPCM選択・再生設定はsession限定です。
VGMのMSM5205は別の参照decoderで、この画面へのLive表示ではありません。
CD-DAタブはFilesのWAV／CUE／track manifestをLoadし、Track選択とPlay／Pause／Resume／Stop／時間表示／Seekを使えます。
source読込とtrack選択だけでは再生せず、Ready中のSeekも音源を開きません。UI操作でCodeや他の音源は止めません。
WAVは44.1kHz stereo PCM16のみ。manifestのWAV相対パスはmanifest基準、Codeのsource相対パスは読込時の実行ファイル基準で固定します。
CD-DA と MSM5205 の再生中に **2.5 s** または **6 s** を押すと、その音源だけフェードアウトします。メーターは Mixer に入る前の残りの音量です。Silent でも再生は続き、**Cancel** で現在位置から元の音量に戻ります。即時 Stop でも解除されます。Mixer と Master の設定は維持します。VGM 再生は対象外です。

Code では各音源の `await cd.fadeOut(2.5)`、`await adpcm.fadeOut(6)` で開始します。await は予約時に完了します。`(await cd.getState()).fade` で状態とゲインを取得し、`await cd.cancelFade()` で解除できます。音源ごとにオーディオ時計で直線的に音量を下げるため、曲を Pause してもフェードは進みます。[BIOS 資料と再現範囲](REFERENCES.md#cd_fade)

UTF-8 の CUE と参照する WAV を一緒に選びます。Files では同じ階層でファイル名の大文字・小文字を合わせ、CUE を選んで Load します。Session では同時に選んだ WAV の名前で照合し、最初の CUE が開きます。CUE は最大 1 MiB でファイル数に含みます。FILE WAVE と TRACK AUDIO に対応し、INDEX 01 を曲頭、同じ WAV 内の INDEX 00 を前曲の終点として扱います。混在ディスクや BIN は対象外です。

波形のドラッグまたは Start／End で範囲を指定します。単位は曲頭からの PCM フレームで End は含みません。Zoom selection で拡大、Play range を押した時点の範囲と Loop 設定で試聴します。範囲外にシークすると区間再生を解除します。現在のフレームと曲頭からのセクター数、各音源タブと連動する発音ランプを表示します。

Send to MSM5205 は現在のレートで ADPCM に変換して RAM を置き換え、Send to Auto DDA は 44.1 kHz の 5 ビットモノラルとして Auto の DDA を置き換えます。転送用 WAV は最大 32 MiB、MSM5205 は変換後 64 KiB までです。元の WAV は保持されます。3音源を Code から同時に鳴らす例は `/examples/cdrom2.js` にあります。

長い音声はOpen session WAVs / CUE…でFile参照を保持し、選択したtrackだけを読み込みます。Files／Cassetteの合計16MiB制限は変えません。
sessionは最大99ファイル・参照合計512MiB、1trackのPCMは256MiB。1WAV全体の上限は256MiB＋header余裕1MiBです。
256MiBを超えるFileは本文を読む前にheaderだけで容量を確認し、その大きいFileの非音声headerを1MiB・header walkを256chunkまでに制限します。
session音声はProject保存・export・local recovery・再読込に含まれません。元WAVを保管して、必要時に再度開いてください。
Clear session WAVsはsession依存のsourceを消し、独立したProject source・Projectファイル・他音源は保ちます。
`useSoundChip()`の引数に`"huc6280"`／`"msm5205"`／`"cdda"`を指定して選択し、同じAudioContext・Master・FXを共有します。
Mixerの初期値はHuC6280が40%、MSM5205／CD-DAはこのSynth専用の30%。
HuC6280のソフト出力4倍とMaster初期値70%は維持し、各フェーダーは0–380%です。
[測定表](#mixer-calibration)は48 kHzで冒頭430 msの左右を集計した値です。
初期音色の4音と、同じ試験波を通したMSM5205・CD-DAの平均RMSが近づくように44%から40%に変更しました。
音量31で6CHを同音にして両メディアを重ねるとピークが1.331に達します。音割れする場合は各音源の音量を下げてください。
30%は聴き比べ用の初期バランスで、実機のアナログ混合比を測定した値ではありません。100%も基準値として有効です。
テスト波形は操作中も短い間隔で自動更新し、再生中はフェード付きで再読込します。Load／Reloadボタンは不要です。
Files保存は操作終了時にまとめます。MSM5205／CD-DAの鍵盤離鍵は8msのソフトフェードです。
VGM1.72のMSM5205 clock／flags／0x32命令を含む曲をHuC6280と一緒に再生でき、MSM単独も受け付けます。
MSMを含むVGMは完全なペア状態がないためSeekを先頭から再構築し、Pause／Resumeは同じ再生状態を保ちます。
CD-DAはVGMには含まれず、Filesやsessionから読み込んだ音声トラックとして再生します。
MSM5205の読み込んだサンプル全体の波形お絵描き・鍵盤音程・専用preset、圧縮音声の変換、ディスク／ISO／BIOS／ゲーム実行は今回の範囲外です。
Waveは6声、Noiseは実機のCH5／CH6を使う2声。波形は32点・5bitで、
Main／LFOを切り替えて1つのcanvasで描きます。
Hardware LFOはCH2→CH1の専用配線で、有効時はCH1の単音へ切り替わります。
Software Envelopeはソフト側の音量制御で、実機のADSRではありません。
プリセット保存・読込とPlayground向けJavaScript出力に対応します。
Keyboard／Codeを切り替え、同じHuC6280を`useSoundChip("huc6280")`で操作できます。
Code実行中も鍵盤・つまみ・波形編集・音色の読込を使えます。
Keyboard／Codeを切り替えてもloop・context・接続は維持します。Code表示中も、
つまみや背景へFocusを移すと鍵盤演奏ができます。編集欄・文字入力・select・dialog内は演奏しません。
Files横のCode／Synthは画面配置の切り替えです。Codeで同じエディターをFiles横へ拡大し、
Code／HuC6280／MSM5205／CD-DA／Mixer／Setting／Keyboardを拡大状態のまま切り替えられます。
Run／Apply／StopとヘッダーのMasterは各表示から操作でき、100%超のオレンジ表示も維持します。
Synthまたは復元ボタンで通常配置へ戻します。表示変更だけでは演奏・選択CH・素材・未保存ファイルを変更しません。
古い手動離鍵やPitch解除で新しいCodeの発音・周波数を巻き戻さず、Octave／CH変更は手動Releaseも解放します。
CH1–CH6の表示・編集と自動更新、Files・Cassetteの保存／読込、型補完・実装への移動に対応します。
FilesのAuto applyは初期Onで、編集を保存し、有効な音色変更を反映します。Offではworkingとsavedを分け、未保存のパスへ●を表示します。
Save／Ctrl・Cmd+Sは選択ファイル、Save allは全変更を保存し、Discardは選択ファイルをsavedへ戻します。Undo filesでファイル／Project操作を戻せます。
Setting の「Save Synth edits to Auto and CH1–CH6 presets only」は初期 On です。
名前付き音色を選ぶと Auto に読み込み、つまみや波形の初回編集で `/presets/auto.huc6280.json` にコピーします。
Off では選択中の Auto の元ファイルに書き込みます。通常の物理 CH は常に `/presets/ch1.huc6280.json`〜`ch6.huc6280.json` を使い、CH を選び直すと保存した設定を復元します。
この7ファイルは上書きされる作業用です。Files と Synth に編集先を表示します。JSON を直接編集するときは開いたファイルが対象です。
DDA 素材は共通で、LFO は CH1 から復元します。Menu の VGM 取り込みで再生対象を切り替えます。自動再生はしません。
書きかけのJSONは消さず、最後の有効な音を保持し、つまみで上書きしません。
手動保存時の音色はSaveで反映し、Codeのloop・context・FX・無関係なレジスタ値を維持します。Code・VGM 中の物理 CH 編集はセッション限定です。
SaveだけではJavaScriptを実行しません。明示的なRun／ApplyはsavedのCode・module・素材を使います。
両状態・保存mode・選択音色をlocal recovery／Cassetteへ残し、ZIP内の通常ファイルはsaved、差分はmetadataへ収めます。変更していないbinaryは重複しません。
ブラウザー保存に失敗してもメモリ内の両状態は保ちます。Export projectで退避してください。session WAVは引き続き保存対象外です。
音色の選択はAutoへ切り替わり、CodeやVGMのPlay／Pause位置を保ちます。KeyboardからCodeへ無理に切り替えません。
HuC6280タブの下の子タブでAuto／CH1–CH6を選びます。Autoは共通音色と自動割当、各CHは表示・編集・鍵盤の対象を揃えます。
Live highlightは初期Onで、表示中の既知のhardware値の変更を短く光らせます。設定は音色と分けてブラウザーへ記憶します。
対象はSource・音量・左右balance・Noise・共有LFOと既存のCH1／CH2周期欄です。追加の音声読取・poll・timer・波形比較はしません。
初回・CH切替・Pause・非表示・Auto update停止時は比較を取り直し、古い差分を再生しません。閉じた欄やUnknownの初回表示も光りません。
MSM5205は単一のCH1、CD-DAはStereoの音源を表示し、MixerにはCH編集タブを出しません。
Files の Examples ボタンで不足しているサンプルコードを追加できます。
MSM5205 で **Save selection** → **Load selected sample** を押してから、
Code で `examples/msm5205-selection.js` を開いて Run すると、表示中のファイルを読み直して再生します。

```js
const adpcm = await useSoundChip("msm5205");
await adpcm.loadMemory("/samples/kick.adpcm");
await adpcm.play();
```

パスは保存したファイル名に合わせます。相対パスは実行中の JS ファイルが起点です。
Code は保存済みの .adpcm と .adpcm.json を使うため、Auto apply がオフなら変更を先に保存してください。
`loadMemory(path, {rate: 12, loop: false})` は保存された設定より指定値を優先し、
`play({loop: false})` は今回の再生だけに適用します。奇数長は `packedFrames` で有効な4ビット符号数を指定できます。
既存ファイルを上書きせず、不足分だけ追加し、選択・Keyboard／Code・実行中のCodeは変えません。
例を追加しただけでは実行せず、Codeでファイルを選んでRunします。
Runは新規実行、Applyはcontext等を保持、Stopは短くフェードして編集用設定へ戻します。
CodeのnoteOn／noteOffはSoftware Envelope、keyOn／keyOffは実機のゲート操作です。
liveFxやDDAのデータ供給もソフト側の機能です。復元したCodeを勝手に実行することはありません。
**Menu → Import → HES · PC Engine…** で `.hes` 単体、`.hes` と `.m3u` の同時選択、または ZIP 1個（16 MiB まで）に対応しています。
HES が複数ある場合はファイルを選び、曲名から取り込む曲を選びます。M3U からの相対パスで照合し、開始番号に一致する曲、なければリストの先頭を選びます。
対応するリストがない場合は開始番号が初期値です。Song ID（0〜255）は手入力でも変更できます。未使用の番号は無音になる場合があります。
Seconds は有限の繰り返しを含む演奏時間を秒単位で切り上げ、最長300秒とします。時間不明・無限ループは60秒です。
Seconds（1〜300秒）を指定して **Import as VGM** を押すと、
PSG の書き込みを VGM として `/vgm/` に保存し、抽出した音色を presets に追加します。
Play で開始し、Pause 後に CH を選んで試奏できます。別の番号を試すときは同じメニューを開き直します。
元の HES は別途保管してください。変換中は Cancel import で中断できます。

HES はバージョン0、4 MiB まで。処理時間30秒、記録量16 MiB、VGM 400万命令（待機・終了を含む）のいずれかを超える場合は秒数を短くしてください。
HES の取り込み後、**PCM** 一覧で **HES DDA capture** を選び、C4 を押すと記録時の速さで試奏できます。
最初に確認できた5ビット値から DDA の停止または取り込み終了まで、次の書き込みを待つ間は直前の値を保持します。
44,100 Hz は VGM の時間単位です。元のサンプル周波数やループ位置は推定しません。
複数の音が連続している場合や末尾が途中で切れている場合があります。
音量やパンが変わると区間を分け、その時点のチャンネル音量と左右のパンを各プリセットに保存します。
全体のバランスは無音判定に使い、プリセットには適用しません。変化を通して聴くには VGM を再生してください。
無音・一定値・短すぎる区間は除外します。同じ波形の音量違いを見るには **Wave / PCM: keep loudest volume variant** をオフにしてください。
Files の空きが足りない場合は VGM と通常のプリセットを優先し、保存できなかった DDA は一覧でのみ試奏できます。
短い秒数で再度取り込むと保存に必要な容量を減らせます。
CD-DA、CD ADPCM、M3U のフェード、ループ検出は未対応です。

VGM／VGZ はハンバーガーメニューの Import → VGM / VGZ… から読み込みます。
読み込んだ元VGMはvgm/へ、抽出した音色はpresets/のVGM名フォルダーへ自動保存します。
同名ファイルは上書きせず、音量だけが異なるWave／PCMは最大音量のものを残します。
keep loudestは初期Onです。Offにすると一覧の全音量バリエーションを表示しますが、保存済み音色は変えません。
一般のAdd filesはVGMの元ファイルだけを保存するので、音色の抽出・保存はMenuのVGM Importを使います。
Setting の5項目はブラウザーごとに保存します。音色の保存先を限定する設定、発音表示、Auto update、Live highlight は初期 On。
**Show all** は初期 Off。Setting と HuC6280 タブで切り替えられます。
Wave は32個の設定値、DDA は直近最大32個の DAC 書き込み値を表示します。横軸は書き込み順です。
Pause 中は、キーオフ済みでも音量と波形が残っている CH を鍵盤で鳴らせます。
Stop／自然終了後は **Last VGM** が自動でオンになり、CH1〜6 で最後の設定を編集・試奏できます。
**Show all** は一覧表示だけを切り替えます。**Last VGM** をオフにすると元の CH に戻ります。
Auto の音色は維持されます。残したい音は再生を始める前に **Save to presets** で保存してください。

Auto／CH1–CH6とAuto update／Captureは、音源タブ直下で通常時・Code・VGMに共通です。
Channelの詳細説明・レジスタ表示とSounds from VGMの長い説明は、初期状態で閉じた?へまとめています。
VGM再生中は選択CHのhardware設定・鍵盤を同じ参照音源へ送れます。後のVGM命令が優先され、
先読み済みPCMの後から音と表示へ反映します。Auto update Offでも手動変更は聞こえた時点で一度表示します。
Autoを選ぶと自分の音色を曲と重ねて演奏・編集できます。DDAは音量／balanceを編集でき、
瞬間DAC値からPCMを推測しないため鍵盤試奏はできません。Software Envelope／PCM資産はAuto専用です。
手動変更したrunから原曲用cacheは収集せず、Seekは原曲状態へ戻り、取消は元の編集済みrunを保ちます。
その下に折りたたみ式の音色一覧、Waveform／Spectrumが続きます。
VGM／VGZからWave／Noise、CH1・CH2を組にしたLFO音色、対応する完全なDAC streamや一定間隔の直接DAC write区間のPCMを抽出できます。
Recorded periodsではC4が記録時のCH1周期、他の鍵盤はCH1だけを移調し、CH2は固定です。
両周期・速度・深さ・Reset・CH2の出力を保持します。
DDA PCMではWAV等をモノラル5bitへ変換し、6声で試奏、Root／Loop／Speedを変更できます。

Auto の **Range** で波形の左右端をドラッグし、− / ＋ で1サンプルずつ微調整できます。
**＋ / −** で拡大・縮小、**‹ / ›** で左右に移動、**Fit** で全体を表示します。
**Zoom selection** は選択範囲を画面いっぱいに表示します。数字は表示中の先頭と末尾の
サンプル番号（0始まり）と全サンプル数です。表示を変えても選択範囲や再生は変わりません。
**Auto update** がオンのとき、鍵盤で試奏中の再生位置が表示範囲に入ると、CH 番号付きの線が動きます。

**Preview selection** は DDA の6声のうち1声を使い、Start 以上 End 未満をルート音で試奏します。
**Loop preview** をオンにするとその区間を繰り返します。再生中に境界を動かすと、
再生位置が新しい範囲から外れた場合だけ Start に戻ります。**Stop preview** で試奏だけを止めます。
試奏では鍵盤の ADSR とトレモロを使いません。プリセットの PCM と Loop 設定は変わりません。
Files の Auto apply がオフで PCM を差し替えた場合は先に保存してください。

**Auto → DDA** で `samples/` 配下（サブフォルダーを含む）の WAV を選び、**Load WAV** を
押すとプリセットにコピーします。選択しただけでは音は変わりません。ステレオはモノラルに
まとめ、ルート音で元の再生レートを保ちます。192,000 Hz 以下では Speed は 100% に戻り、
それを超える場合は DAC rate と 200% または 400% の Speed を組み合わせます。
外部ファイルには従来どおり **Load audio…** と変換レートの設定を使えます。

**Save WAV** で選択範囲だけを `samples/` に追加できます。同名ファイルがあれば連番を付けます。
**MSM5205** でその WAV を選んで読み込むと、64 KiB の範囲内で ADPCM に変換できます。
**Download WAV** は同じ音声を直接保存します。Cassette の容量上限（16 MiB）を超える場合にも使えます。
どちらも Start 以上 End 未満を1回分、モノラル16bit PCM で書き出します。
サンプルレートは DAC rate × Speed を整数 Hz に四捨五入した値（最低 1 Hz）です。
パン、音量、エンベロープ、ピッチベンド、ループ設定は含みません。

**Full range** は選択を全体に戻します。**Trim** は Start 以上 End 未満の区間を切り出し、
現在のプリセットの PCM を置き換えます。再生とループには切り出した部分を使います。
**Draw** は表示中の波形全体を対象に、指やマウスを離すと5ビットの値を反映します。
同じ PCM の編集中は **Undo** で直前の切り出しまたは描画を取り消せます。
PCM を置き換えると発音中の音は止まります。Auto apply がオフなら Files で保存してから、
鍵盤を押し直して試奏してください。元の VGM は変わりません。
DACは実機機能、データ供給・移調・Loop・Envelopeはソフト側の制御です。
PCM本体はプリセットv3へ保存し、v1／v2も読み込めます。
PCM一覧に由来・rate・時間・Loopを表示し、C4で記録時の速度、他の鍵盤で移調して試奏できます。
直接DACは既知のkey-on／key-offまたはDDA解除に囲まれた一定間隔の区間のみを採用します。最初のDAC writeはkey-onと同時刻が必要で、Loopや元の音階は推測しません。
音声変換は8,000–44,100Hz、live DAC rateは直接DAC由来の小数rateも扱える1–192,000Hzです。
間隔が変わる／終端が不明な直接DAC区間、未対応stream、不明な設定は理由付きで省略します。
VGM／VGZの元ファイルはFilesの`vgm/`へ保持し、モニター上の曲一覧からPlay／Pause／Resume／Stopできます。
位置バーはドラッグ中に候補を表示し、離すとSeekします。矢印／Home／Endにも対応します。
再生中は移動後も再生、Pause中はPauseを保持。Stop／終了後からは移動先をPauseで準備します。
再生中に末尾へ移動した場合は終了します。Escape／Cancel seekで取消できます。
元の曲・未消費PCMは成功まで保持し、別の音源を無音で目的位置まで短い単位で再構築します。
失敗・取消では元の位置・再生状態へ戻り、Stop／Code Run／曲やprojectの切替で古い結果を破棄します。
移動後はAuto update Offでも目的位置の6CH設定を一度表示し、CH選択・ミュート・編集中の音色は保持します。
位置バー横のCacheは初期On。約5秒おきと指定した位置の状態を、最大64点／8MiBのpayload範囲で保持します。
同じ付近へ戻る時は近い途中状態から再構築し、LFO・Noise・DDA・resampler・stream待機・未消費PCM・Liveの既知／不明状態も復元します。
Stop／Code Runでは保持し、曲やCH別出力が変わると破棄します。Cache Offや再生欄の? → Clear seek cacheで解放できます。
位置・編集用音色・Pause試奏は変えません。初めて移動する未cache区間は数秒かかることがあり、非対応backendや容量超過の点は通常の再構築で扱います。
模範演奏は1回再生で、現在のMasterと出力モニターを使い、編集中の音色を保ちます。
MixerのHuC6280 outputにCH1–CH6 Muteをまとめています。Keyboard／Code／VGM／Pause試奏で共通のソフト側出力スイッチです。
曲の読み込みやAudio有効化の前から操作でき、初期値は全CHミュート解除。表示・編集対象のCH選択や鍵盤の割り当ては変更しません。
Pause試奏は内部で別のCHへ割り当てても元の曲のCHに従います。MSM5205／CD-DAはそれぞれの音源別Mixerで調整します。
発振器・Noise・DDA・CH2→CH1のLFOと記録設定は保ち、出力だけを変更します。
生成済みPCMを保持し、その先の音から反映します。Pause中の変更も未再生の短いbufferの後から反映されます。
Pause／Resume、Stop／Play、Code Run／Apply／Stop、音色・曲・Project切替、New Cassetteと音声エンジン再作成でも選択を保持します。
セッション内だけの状態で、音色presetやCassetteには保存せず、ページ再読み込みでは全CHミュート解除へ戻ります。
ボタンは音声側の適用完了を待ち、失敗した変更は直前の選択に戻します。SourceのResetはCH別出力を変更しません。
Codeと曲再生は排他的で、RunとPlayが互いの演奏を停止します。Pauseは未再生PCMとoffsetを保持します。
CH1–CH6を選ぶと、聞こえた位置の設定を同じ音色UIへ表示し、再生中もPause中も個別に編集できます。
未記録Wave RAMは空欄、DDAは最後に書かれたDAC値を表示し、元のPCM音色や音階を推測しません。
自動更新は初期On・最大20Hz。OffはCHを切り替えても同じ観測時刻を保ち、Onで追従します。
Pause時は自動更新Offでも、実際に止まった位置を一度表示します。
通常時もCHごとに表示・設定・鍵盤を揃え、CHやAutoの選択だけで値を統一しません。
通常の6CH構成は一時的な状態です。Save to presetsは選択した1音色を保存し、6CH全体の割当は含めません。Code開始・終了では共通音色へ戻します。
Pause中にCHを選んで鍵盤を弾くと、その時点のWave／Noiseを試奏できます。
Pause中の編集は聞こえた位置のsnapshotへ変更した項目だけを投影し、先読み済みの無関係な値で表示を置き換えません。
CHを切り替えても編集を保ち、Resumeは未再生PCMを先に再生してから変更後の設定を反映します。
後のVGM命令はその項目を上書きでき、Seekは原曲状態を再構築します。
LFO有効時はCH1でCH1・CH2の組を試奏し、C4で記録時のCH1周期、CH2は固定です。
試奏は専用Workletとフェード用Gainを使い、同じAudioContext・Masterへ接続します。
曲の停止位置・未再生PCM・編集中の共通音色・通常CH設定は変更しません。
Copy to Autoは曲をPauseのまま設定だけを共通音色へ取り込み、Auto表示へ戻します。
Filesの＋ Instrumentは名前を指定して共通Auto音色を`presets/`へ保存します。Captureだけではファイルを作りません。
Channel横のSave to presetsは選択中のAuto／CHを直接`presets/`へ保存し、Capture・表示CH変更・Codeファイル選択・モード切替・再生停止は行いません。
保存したJSONはFilesとPreset一覧へすぐ追加され、後で選択して読み込めます。保存だけで音色は適用しません。
既知のWave／Noise／CH1 LFOペアを保存でき、未知のWave RAMや物理CHの一時的なDDA値は完全なPCM音色として保存できない理由を表示します。
AutoのDDAにはPCM資産があるため、その全データを保存できます。
曲の全体左右音量はプリセットの音量・左右balanceへ反映し、必要な量子化は音が大きくならない側へ丸めて説明します。
LFOはCH1とCH2の両出力を扱い、アプリのMaster値は変更しません。
未記録Wave RAMや必須設定が不明な音、DDAの単一DAC値は試奏・Captureできません。
既知のミュート／Gate Off音色はCaptureできますが試奏は無効です。手動編集は一時的な状態で、元のVGMファイルは保ちます。
他チップの音を黙って省略せず、単一HuC6280とVGM 1.72の単一MSM5205以外や未対応データは理由付きで拒否します。
MSM5205を含む曲のSeekは、両音源をまとめた状態保存形式がないため先頭から再構築します。
CD-DAはVGMに含まれず、Codeから別の音声トラックを読み込んで利用します。実CD-ROMの読込・ゲーム実行は対象外です。

## Sample-timed register operations in Synth Code

New Cassettes include `examples/huc6280-timed.js` in Files. Existing restored
projects are preserved. `build()` records hardware operations
once; `schedule()` executes them in the AudioWorklet at sample boundaries.
`atSeconds()` and `atSample()` are absolute offsets from the pattern's start;
sample offsets default to a 44100 Hz reference, independent of the output device.
A named pattern is replaced atomically by Apply. Stop cancels reservations;
removing/replacing a liveLoop retires its reservations and owned hardware gates.
This timing is separate from `beat()`/BPM and is software control of the chip.

```javascript
const pce = await useSoundChip("huc6280");
const operations = pce.build(b => {
  b.atSample(0).setNote(CH1, "E3").keyOn(CH1);
  b.atSeconds(0.1).keyOff(CH1);
});
const snapshot = await pce.captureState();
console.table(await pce.compile(operations, { initialState: snapshot }));
await pce.schedule(operations, { name: "pulse", repeatSeconds: 0.2 });
// await pce.clearSchedule("pulse");
```

Immediate `noteOn()`/`noteOff()` retain the Synth's Software Envelope and DDA
sample feeder. Register reservations use explicit `setNote()` and `keyOn()` /
`keyOff()` instead: recorded noteOn/off aliases reject with an explanation.
`noteOn()` resolves to `{channel, stolenId}`. `keyOff()` and `noteOff()` resolve
to `false` when a keyboard note owns the channel. `allNotesOff()` releases current
Code-owned notes while future reservations stay active. `clearSchedule(name)`
cancels the reservation and releases any gate it still owns. A staged reservation
receipt includes `sampleRate`; `startFrame` is available after it is committed.
Parameter edits retain an existing envelope; explicit hardware gates supersede
it. A stale reserved release cannot cut a newer keyboard/immediate note.
Bulk Wave RAM transfers and PCM feeding remain outside register reservations;
R6 is accepted only when the virtual applied state enables DDA.

For CD audio, `cdda.list()` returns the current local track list synchronously.
`msm5205.loadMemory(source, {rate, loop, packedFrames, signal, name, path})` accepts encoded ADPCM
bytes or a file path. In the MSM5205 tab use **Save selection**, then **Load
selected sample**. Run `examples/msm5205-selection.js` to reload and play it.
An .adpcm path loads the saved .adpcm.json alongside the data. Relative paths
start at the running JS file. With Auto apply off, save edits before Run.
Explicit load options override the stored rate, loop and valid nibble count.
For one trigger only, use `play({rate:12, loop:false})`. Without a companion,
raw bytes use both nibbles unless `packedFrames` omits the final padding nibble.

`compile()` defaults to an acknowledged Worklet snapshot. `initialState: "reset"`
and a previously captured snapshot need no state RPC and never alter live sound.
Snapshots contain detached sent-register/control state, not native playback
phase or transport state. `initialState: "client"` explicitly rejects because
this Synth has no complete local register mirror. Playground Main/Worker also expose the register APIs; their hardware noteOn/off
are raw gates, unlike the Synth software-envelope wrapper. npm exposure and
Native timed execution remain pending; Native offline build/compile is available.
