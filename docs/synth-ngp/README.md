# Tetorica NGP T6W28 Synth

Project slug: `tetorica-ngp-t6w28-synth`.

Serve the repository's docs directory over localhost or HTTPS. AUTO rotates through three tone voices. Noise uses a separate clock. Hold a tone, select Noise and play a second key to hear both. L and R attenuation use codes 0 (loudest) through 15 (mute). Keyboard period uses the played note to set the noise shift clock; the noise's perceived pitch also depends on the shift pattern.

This initial digital model implements latched PSG port writes, shared tone and noise generators, and separate stereo attenuation. Clock and routing references: [MAME NGP driver](https://github.com/mamedev/mame/blob/master/src/mame/snk/ngp.cpp), [MAME T6W28](https://github.com/mamedev/mame/blob/master/src/devices/sound/t6w28.cpp), [Furnace T6W28](https://github.com/tildearrow/furnace/blob/master/doc/7-systems/t6w28.md). The browser renderer uses centered digital levels and integrates square waves over each output sample. Analog output and exact transition timing have not been measured on hardware.

The icon was generated with the built-in image generator using this prompt:

> Square app icon, original Tetorica pocket synthesizer. Close-up front product render of horizontal handheld with blue charcoal shell patterned with fine staggered black dots, round black thumbstick on left, two diagonal black round buttons on right, thick black bezel, muted gray monochrome LCD showing two crisp dark square waves. One tiny red square-wave mark centered directly below LCD. Small white Tetorica wordmark. No other logos. Fill frame, dark graphite background.

Final icon edit (built-in image generator):

> Edit this exact square app icon. On the monochrome LCD add large bold dark pixel lettering reading exactly T6W28, centered and easy to read at app-icon size. Fit one thin square-wave trace above and another below the lettering. Preserve the charcoal dotted case, dark background, joystick, two diagonal buttons, red square-wave emblem and Tetorica wordmark. Same square framing and material finish.

## Stereo DAC

Use 1 for left and 2 for right while holding a PSG key. The DAC panel selects the synthesized Kick or Rim and provides pointer controls. Each side has its own stream; triggering it again restarts only that side. The demo sends unsigned PCM at 8 kHz, holds each value until the next write, and returns to the midpoint at the end. The write rate and sample playback are software choices. The byte-level model follows the [MAME NGP driver](https://github.com/mamedev/mame/blob/master/src/mame/snk/ngp.cpp), which labels the physical DAC type unknown. Analog resolution and output gain are unverified.

The Mixer sets independent T6W28 and stereo DAC gains before Master. All three default to 100% and reach 480%. Mute preserves each source’s level and keeps its audio running. The two LCD traces follow the post-master signal.

## Live coding

Code opens the editable project entry point `/index.js`. Run plays its short melody on CH1. To play Pocket Groove, choose `/examples/pocket-groove.js` in Files and press Run. CH3 plays bass, CH4 supplies noise percussion, and the left DAC plays a kick. Switch to Keyboard and use A–K on AUTO for a two-channel melody, or press 1 and 2 for DAC hits. Keyboard shortcuts are suspended while typing in the editor.

Edit the bass notes or noise period and press Apply while the loop runs. Stop releases code-owned voices and restores AUTO to CH1–CH3. The synth keeps edited source in this browser. The original [Pocket Groove example](examples/pocket-groove.js) is also available as JavaScript.

## Play a T6W28 VGM

Choose a local VGM or VGZ, then press Play. Both PSG ports share the keyboard and Code sound chip. The worklet applies writes on the audio timeline and reports tone periods, noise clock and stereo attenuation to the panel up to 15 times per second. Pause silences the track and keeps the displayed settings for audition. Select a physical channel (e.g. CH2) to play it with the captured L/R levels. Attenuation 15 on both sides is silent. Resume continues from the paused position. Play restarts from the beginning, and Stop silences playback and returns the transport to zero. Repeat defaults to off. When enabled, playback starts with the intro and jumps at the end to the loop point stored in the VGM. Files without a valid loop point repeat from the beginning. Turn off **Setting → Use the VGM loop point when Repeat is on** for whole-track repeats. Switching Repeat off finishes the current pass. This player accepts the 3.072 MHz T6W28 header, PSG writes and standard waits.

## Capture a voice

Pausing or seeking captures all four voices into `/presets/ch1.json` through `ch3.json` and `noise.json`. With Auto apply enabled, tone period, noise mode, clock, variable period and attenuation edits save automatically to the channel file. Setting defaults to protecting named presets. Uncheck it to edit a preset selected in Files directly. **Save preset…** at the right of the voice selector keeps a named copy. Right-click a preset or script in Files to open, duplicate, rename or delete it. The built-in channel files and examples can be duplicated and keep their original names.

Click a saved tone to load it onto the selected tone channel (CH1 by default). Keyboard notes supply their own pitch. A noise preset selects Noise and restores its mode, clock, and independent divider. For a variable clock, leave **Use preset period** checked to hear the captured rate or uncheck it to pitch the noise with the keyboard.

In Code, use the path displayed in Files. For example, after saving CH2 from Stage Start:

```js
const psg = await useSoundChip("t6w28");
const voice = psg.readPreset("/presets/02-Stage-Start-CH2.json");
psg.setPreset(CH2, voice);
psg.keyOn(CH2); // Original period. Use noteOn(CH2, "C4") to supply a pitch.
await sleep(0.4);
psg.noteOff(CH2);
```

Open **Files** and choose [noise-clock.js](examples/noise-clock.js), then press **Run**. First the left CH3 tone stays steady while the right noise divider changes through 32, 64 and 128. Then the noise stays steady while CH3 changes. Use stereo headphones or speakers to follow each side. Opening an example selects its editor without starting it. Both examples keep their own edits in this browser.

Use `psg.setPeriod(CH3, 256)` to write a raw tone period (integer 0–1023) to CH1, CH2 or CH3. It changes pitch during a held tone and preserves the channel's left and right attenuation. Use `keyOn` to hear a silent channel. The independent variable noise clock uses `setNoise(type, period)`.

The T6W28 tab shows CH1–CH3 and Noise for keyboard, Code and VGM playback. Each row shows the raw period or fixed noise clock and the left/right attenuation (15 is silent). Changed cells briefly light up. Updates are sampled at up to 15 Hz, so very short writes between snapshots can be missed. Pausing a VGM holds the snapshot used for preset capture until the next performance write.

In Mixer, press a voice under **Mute voices** to silence its stereo output. Press it again to hear its current position. The four switches apply to keyboard, Code and VGM playback, independently of the T6W28 master mute and the DAC. Muted voices continue advancing and their register values remain available for inspection and preset capture.

The header menu’s **Export cassette** downloads all user scripts and edited examples and the working preset JSON files together in an editable ZIP. **Import cassette…** validates the NGP cassette and asks before replacing those files and reloading the synth. VGM playback, audio controls and the selected local track are session state.

Choose **Files → + JS** to create a root-level script such as `/my-song.js`. It opens in Code with a playable liveLoop. Run starts it, Apply updates it, and switching files keeps each draft. Reference a saved voice by its Files path using `psg.readPreset("/presets/your-voice.json")`. The cassette carries both the script and its saved voices.

Drag the VGM position slider and release to pause at that point. The synth reconstructs both register banks and their latches through the selected tick, ready for preset capture or audition. Resume continues from there. Seeking resets oscillator phase and noise shift history.

Files sits to the left of the instrument. Synth mode has separate instrument and keyboard/code tabs. In Code mode the editor fills the available height and Files scrolls independently. Expand folders to browse examples, presets, samples and imported tracks.

The header Files button hides or shows the entire sidebar. **Menu → Import VGM / VGZ…** opens the same picker as the transport. In Code mode the T6W28 and DAC tabs display the shared stereo output scope inside the selected tab.

Import multiple VGM/VGZ files together using **Menu → Import → VGM / VGZ…** or the transport picker. Select tracks in **Files → /vgm/**. Selecting a track stops playback and recalls that track’s Repeat setting. The track list and Repeat settings last for this session and are omitted from cassette ZIPs.

**Menu → New → New Cassette…** asks before clearing the NGP project and restoring the two factory JavaScript examples. Export first to keep your scripts and presets.

Keyboard uses the FM2612 Guitar/Bass fretboard, including fret position, string window and octave. Keys 1 and 2 trigger the left and right DAC. In the DAC tab, choose a sample and playback rate for each side. Import WAV / FLAC adds the original file to `/samples/`. Cassette export includes the original audio files and `/dac.json` with the two assignments and rates. Older cassettes start with Kick and Rim.

**Stereo and DAC examples.** Run `/examples/stereo-pan.js` and open T6W28 to follow a held note from left to centre to right. Run `/examples/dac-files.js` to hear the two original Tetorica percussion samples, `/presets/dac/kick.wav` and `/presets/dac/rim.flac`. To use your own recording, choose **Menu → Import → WAV / FLAC…**, replace a path in the example with its path under `/samples/`, and press Apply. Each DAC plays mono, so stereo imports are mixed down for playback. The cassette keeps the original encoded files alongside `dac.json`, which records each side’s path and playback rate.

Use `/examples/scheduled-echo.js` to hear a single held note bounce between the speakers. `psg.build(b => …)` records noteOn, noteOff, setPeriod and stereo attenuation, with `atSeconds` or `atSample` offsets. Set attenuation before noteOn for the initial level, or after it to move a held note. `await psg.compile(plan)` returns the timed port writes. `await psg.schedule(plan,{name,repeatSeconds})` plays them on the audio clock; omit repeatSeconds for one pass. Clear a named pattern with `await psg.clearSchedule(name)`.

Each DAC pad shows the full sample and its duration at the selected rate. Press **1** or **2** to follow the playhead. For a speed comparison, assign `kick.wav` to both sides and set Left to 8000 Hz and Right to 4000 Hz. The same waveform takes 0.280 s on the left and 0.560 s on the right. The waveform remains visible after playback.

In the DAC tab, the scope shows the left and right DAC output before the mixer. **Setting → Show DAC waveforms in the DAC tab** defaults to on. Turn it off to show the mixed output. The NGP VGM reader currently handles PSG writes only. Its tracks can show activity in the mixed scope while the dedicated DAC scope stays flat.

### Checking VGM repeat

Run `node --test docs/synth-ngp/vgm-loop.test.mjs` from the repository root. It generates a tiny VGM in memory and checks the exact command where playback resumes, including two writes that share a timestamp.

For a browser check with a local rip, import **Samurai Shodown! → 11 Image Screen 2.vgz**. With Repeat off it ends at 4.61 s. Turn Repeat on and press Play. It starts at zero, plays the intro once and returns to 0.90 s. Switch off **Use the VGM loop point** during playback: the next repeat starts at zero. Switch Repeat off to finish the current pass. **Rockman Battle & Fighters → 06 Stage Clear.vgz** has no loop point: with Repeat on it returns to zero after 3.26 s under either setting.

**Files → Auto apply** defaults to on for JavaScript and T6W28 voice preset edits. Switch it off to keep a working draft, marked with an asterisk in Files. Drafts survive reload. Save accepts the selected file; Save all accepts every draft. Discard restores the selected file to its saved contents. A restored voice updates the channel using it; a restored script appears in the editor and can be applied to a running performance with Apply. Turning Auto apply on also accepts pending edits. In Code, ⌘S or Ctrl+S saves the open script. Use Run or Apply to perform saved code. A cassette export includes the working text, which is accepted as saved when imported.

Switch **Waveform / Spectrum** above the scope to inspect either the stereo mix or the dedicated DAC signal selected in Setting. The static DAC sample previews remain visible in both modes.

Run `/examples/scheduled-noise.js` for CH3 tone on the left and gated Noise on the right. The first four beats change the noise divider, the next four change CH3’s period. Both direct Code and the timed builder support `setNoise(type, period)`, `keyOn(ch)` and `keyOff(ch)`.

The stereo Spectrum plots level in dB on a logarithmic frequency axis, using the same display as FM2612 Synth. Each side decays to the floor after note-off.

Pause a VGM, then run [play-captured-voice.js](examples/play-captured-voice.js) to hear CH1 at its captured period followed by four keyboard pitches. With Auto apply off, save the CH1 draft first. If both sides were silent at capture, the example raises the level for the phrase and then restores the preset.

**Noise clock** shows the shift-register clock in Hz. At the default 3.072 MHz chip clock, Variable period 32 and CLK / 1024 both give 3,000 Hz. This clock sets the noise sequence speed.

On the DAC tab, drag a side’s Rate slider while its WAV or FLAC is playing, or enter an exact rate in Hz. The stream continues from its current sample position. Doubling the write rate doubles playback speed and raises pitched sounds one octave. The controls set the synth’s sample feed rate for each DAC pad.

Run [dac-rate.js](examples/dac-rate.js), then open DAC. Both sides play the original 8 kHz [phrase.wav](presets/dac/phrase.wav). Left takes 3.2 seconds and Right initially takes 6.4 seconds. Sweep Right Rate during a note to compare pitch and duration. In Code, `dac.setRate("right", 4000)` sets the live rate for current and subsequent hits on that side, including explicitly named samples. Choosing another sample in that side’s selector restores its source rate.

The multiplier beside each DAC Rate compares playback Hz with the WAV or FLAC source rate. Click **1×** to resume the original speed from the current position. During Code playback the reference follows the sounding file, then returns to the pad’s assigned sample when playback ends.

Select CH1–CH3 or Noise and use **L**, **L+R**, or **R** beside attenuation to audition that voice during keyboard, Code or VGM playback. The register table shows effective attenuation (15 on the silenced side). The sliders, saved presets and VGM captures retain the underlying stereo levels. **L+R** restores both sides even if the levels changed during audition.

Run [pocket-title.js](examples/pocket-title.js) and select **AUTO** to play along in C major on CH1. The four-bar title tune puts the answering melody on CH2, bass on CH3 and hi-hat on Noise. In the last bar, select **Noise** to watch its clock rise from 1,000 to 6,000 Hz while CH3 holds G2. Select **AUTO** again to play the lead.

## Browser distribution

From the repository root, run `sh scripts/package_itch_ngp_t6w28_synth.sh VERSION` (omit VERSION for a dev build). The script creates `release/tetorica_ngp_t6w28_synth_VERSION_itch.zip`. The same editable ZIP works as an itch.io HTML upload and a source download. Extract it and run `python3 -m http.server 8000` there to try the packaged app locally.
