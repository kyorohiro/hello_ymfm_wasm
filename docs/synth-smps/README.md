# Tetorica MD Sound Driver Synth — SMPS Edition

Experimental SMPS sequencer for **Sonic 1 retail** (68000), **Sonic 2 final**, **Sonic 3 retail** and **Sonic & Knuckles retail** (Z80).
Serve the repository's docs/ directory over HTTP and open /synth-smps/.

## Sonic 3 and Sonic & Knuckles · song editing

For **Sonic 3 & Knuckles**, choose **☰ → New project → Sonic 3 & Knuckles · Lock-on…**.
Select both retail folders described below, then **Open combined project**.
Files marks the 50 editable sequences with S3 or SK. Requests $18 and $2E
share one entry. DAC paths identify the cartridge supplying each sample.
Saving a Project ZIP keeps the accepted original assets from both folders,
including unused songs, along with your edits. Keep that archive private.
See [lock-on tests and limitations](SOURCES.md#sonic-3--knuckles-lock-on).

For **Sonic & Knuckles**, choose **☰ → New project → Sonic 3 / Sonic & Knuckles · Open SMPS folder…**.
Select your local `Z80/Sonic & Knuckles` folder with `Z80Drv_Final.bin`, the
numbered .s3k files, InsSet.17D8.bin, Modulat.lst, DAC.ini and DAC/.
The standalone game opens directly as an editable collection. Nested
prototypes are ignored. Use the track and sound editors below, then save
the Project ZIP to keep the collection together. Use **SFX → Play 1UP** during playback.
For experimental effect previews, supply your own **Sonic 3** ROM in
SFX. This pairs the Knuckles driver with the Sonic 3 bank. The 172
available requests exclude $DC, which selects music in this driver.
Choose **33 Staff Roll** from Files to play that song. The standalone
Knuckles SFX bank remains unverified. See the [driver comparison](SOURCES.md#sonic--knuckles-retail).

For **Sonic 3**, choose **☰ → New project → Sonic 3 / Sonic & Knuckles · Open SMPS folder…** and select
the retail folder containing the numbered .s3k files, Z80Drv.bin,
InsSet.17D8.bin, Modulat.lst, DAC.ini and DAC/. Save any edits first.
Opening the folder replaces the imported collection.

Choose a song in Files → sequences/ and select a track to follow its
next instruction. Play, pause or step a silent frame in Monitor.
Sound Chip shows writes during audio playback. Expand tables/ and DAC/
to inspect instrument data, modulation, rates and sample bytes.

In **Sequence → Source**, choose FM1 and change the pitch on a NOTE
line. Keep its address and duration, then choose **Apply → Play**.
The track picker also lists PSG and DAC entries. Change VOICE to pick
another FM instrument or DRUM to pick a DAC request. Numbers prefixed
with $ are hexadecimal. Shared lines affect all tracks listed after
the semicolon. Comments are regenerated from the byte layout.

For ordinary edits keep addresses, row order and instruction sizes fixed.
To insert an instruction, add a line such as `+ REST 2` above an addressed
row. To delete a row, prefix its address with `- `. To replace a row with
a different size, insert the replacement above it and mark the old row
for deletion in the same edit. Branches to that address enter the first
inserted instruction. Keep track starts, branch destinations and terminators
or supply replacements. Addresses are regenerated after assembly.

Space comes from deleted rows and unreachable END bytes. When space runs
out, shorten another passage in the same region. Opaque gaps, overlapping
songs and FM tables limit relocation. Total file size stays fixed.

Switching tracks
or opening Header or Hex assembles the draft without starting playback.
If a line fails, correct it or choose Discard. RAW MODE requires Hex.

**Header** edits tempo, divider, track transpose, attenuation and PSG
envelope number. **Hex** edits the same draft, including the sequence
commands. Keep the length, FM table pointer, track counts and start
addresses fixed in Hex. **Apply** checks the first 300 updates (or until a
restore request), stops playback and resets to frame zero. Play uses
the last applied version. Later commands can still fail.

Drafts survive song switches in memory. **Discard** returns to the
last applied version. **Restore original** puts the imported bytes in
the draft for review before Apply. Use **☰ → Export S3K** to save
each applied song before closing. Keep its original name in a copy of
the retail folder so the ID and load address remain available.

**☰ → Save Project ZIP** saves all imported Sonic 3 songs together.
Use **☰ → Open .sm2 / ZIP / driver…** to reopen the selected song and
recover even unfinished Source and Hex drafts. Discard still returns to
the last applied version and Restore original still uses the imported file.
The ZIP includes the original sequences, driver and sound assets. Keep
it private unless you have permission to redistribute its contents.

This preview starts DAC samples at the requesting frame and omits
interrupt delays. A restore request ends standalone playback. The main
Code and Keyboard tabs are unavailable for Sonic 3.

To interrupt music, import the Sonic 3 folder including 1-Up ($AA).
Start another song, then choose **SFX → Play 1UP**. No extra ROM is needed
for this button. The monitor follows the jingle while the sequence cursor
stays on the suspended song. After the restore request the song continues
with a 128-frame fade-in. The button becomes available again after the fade.

**SFX** lists the sound requests in a separately supplied retail Sonic 3
ROM (unheadered 2 MiB image or single-file ZIP). The music folder alone
does not include the SFX bank. Each row groups the channels started together.
Only the effect bank stays in memory with this collection. It is omitted
from saved projects. Choose **Play $xx** to audition an entry alone or
start music first to hear it take over the corresponding channels.
**Stop preview** ends a solo audition. Stop the music to end both.
During **1-Up**, both drivers [discard SFX requests](SOURCES.md#sonic-3-special-host-states).
The original jingle returns to the song after 196 updates in Sonic 3
and [220 in Sonic & Knuckles](SOURCES.md#knuckles-1up). Editing the
jingle can change the return time.
Starting 1UP clears active effects. A request on the restore frame
starts on the next update. You can trigger effects throughout the fade.
Stop music to audition an effect alone.

Trigger another effect to replace the channels it uses while the others
keep playing. Within a session, repeated $33 alternates FM4 and FM5
(starting on FM4 in solo preview and FM5 over music). Repeating an active $BC–$DF requests continuation at
the next CONTINUE command. The browser queues up to eight requests and
loads up to three in order per frame. A later request can replace an
earlier one on the same channel before it sounds. Other channels continue.
When an effect ends, FM playback restores the current music voice,
including changes made during the effect. [Host checks](SOURCES.md#sonic-3-host-requests). [Overlap checks](SOURCES.md#sonic-3-overlapping-effects).
See [header inspection](SOURCES.md#sonic-3-sfx-requests) and
[playback limits](SOURCES.md#sonic-3-effect-playback).
See [verification and limits](SOURCES.md#sonic-3-browser-preview).

### Sonic 3 · Sounds

Open **Sequence → Sounds** or select a VOICE, PSG_ENV, MOD_ENV, MOD_ENV_PAIR or DRUM line in
applied Source and click **Open sound at cursor**. You can also open the
banks from Files → tables/ or a sample from DAC/. Expand Hex for raw bytes.

- **Song FM** edits the current song's 25-byte voices. Apply commits the
  whole song draft, including other pending sequence changes. Export S3K
  includes these edits. Discard and Restore original also act on the whole song.
- **Shared FM** and **Shared PSG** affect every song using that entry.
  Apply shared, Discard and Restore shared sound act on one entry.
  Use **Save Project ZIP** to keep these changes and pending drafts.
- Hold A W S E D F T G Y H U J K to audition FM or PSG before applying.
  The isolated voice has zero track attenuation. The FM checkboxes select
  which operators follow track attenuation during song playback.
  PSG editing keeps the original number of steps and control bytes.
- **Shared modulation** opens from Files → tables/ → Modulat.lst.
  Edit individual signed pitch offsets (−123 to 127), then Apply shared
  and play a track using that ID. The graph shows the editable steps up
  to the first control byte. ID $01 shares all its steps with $02 from
  step 2 onward. Apply, Discard and Restore act on all eight IDs together.
  Keep changes with Save Project ZIP.
- **DAC** selects a drum request. Choose a sample from the imported bank
  or load 1–65,535 bytes of raw Sonic 3 DPCM (.bin or .dpcm). WAV and
  uncompressed PCM are unsupported. Adjust Slow → Fast or enter the
  DAC.ini Rate byte as decimal. 1 is fastest and 0 is slowest.
  **Play sample** auditions the draft. **Apply shared** changes this drum
  ID in every song without changing other IDs using the same sample.
  Save Project ZIP to keep replacements. Export S3K saves song data only.

See [sound editing checks and limits](SOURCES.md#sonic-3-sound-editing).

## Sonic 1 · import and edit songs

Choose **☰ → Import → Sonic 1 · Folder (FM, PSG, DAC)…**. Select the
retail directory containing the .smp files directly, not its parent.
PSG.lst enables PSG. DAC/DAC_81.bin through DAC_83.bin enable drums.
The matching local Z80Drv.bin can also supply those three samples.
Nested prototype songs are ignored. No game files are bundled.

**New project → Sonic 1** opens the same folder picker. All top-level SMP
files open together as one Project. The first song opens in Sequence.
Use the Song list or Files to switch songs.
Each song has its own sequence and FM voices under `songs/<SMP name>/`.
All songs share `tables/psg/`, and songs with DAC share `tables/dac/` and
`samples/`. Applying an envelope or drum change affects those songs too.
Choose **Sonic 1 · Open .smp files…** for a single song or a selection without shared bank files.
Use Source to insert instructions, Header to change tempo and transpose,
or select a voice, envelope or drum in Files and choose **Apply & play**.
**Save Project ZIP** keeps edits, drafts and loaded banks together. Reopen
with **Open .sm2 / ZIP / driver…**. **Export SMP** contains the applied
sequence and FM voices only. Use the original banks for unmodified
PSG and DAC data.
Playback uses nominal 60 Hz timing. The five out-of-table PSG indices used by the
tested retail songs use dividers derived from the 68000 layout. Other
unrecognized indices are muted and counted. See [playback notes](SOURCES.md#sonic-1-psg-and-dac).

## First sound

1. Press **Play**. The initial project plays one synthetic FM tone.
2. In **Sequence → Edit**, change `NOTE C3, 96` to `NOTE E3, 48`.
   Press **Apply & play** to hear the change without leaving the editor.
3. In **Sounds**, choose `VOICE $00 → fm/00.hex` and press **Edit sound**.
   Apply the voice changes, then press **← Source** to return to the notes.
4. Use **Save Project ZIP** to keep the project and its drafts.
   Opening a regular SM2 collection replaces imported and new projects.

The **☰** menu at the top left groups **New**, **Import** and **Export**.
Choose **New project…** or **＋** beside Project.

- **Sonic 2 · Open SMPS folder…** opens your local `Sonic The Hedgehog 2`
  folder with extracted `.sm2` songs. Select a song in **Song** and inspect
  its commands in **Sequence** and FM voices in **Files**. Include
  `Z80Drv_0925_Final.bin` for PSG envelopes, the seven `DAC/DAC_8x.bin`
  files with that driver for drums, and `SFX_Final/*.sfx` for **SFX**.
  Opening a song folder replaces the imported collection and SFX bank.
  Save edits first. No game files are bundled.
- **Template** adds a new song using one of the three starting points below.

### Game folder

Open a local folder to parse the songs together. Expand **songs/** and choose
a sequence or FM voice to switch songs. Folder names retain the SM2 filename
without the extension, including its ID and title. Repeated names get a suffix
such as ` (2)`. The folder layout is Tetorica's view of the driver data.

```text
songs/
  2-01 Emerald Hill Zone/
    sequence.hex
    fm/00.hex
  2-17 Act Clear/
    sequence.hex
    fm/00.hex
tables/
  psg/01.hex
  dac/81.hex
samples/81.pcm
sfx/
index.js
```

Each song owns its sequence and FM voices. The same VOICE number can mean
different sounds in two songs. Edits to PSG envelopes and DAC assignments
are shared, including drafts. Apply to hear changes on subsequent playback.
Select a sample to open its first assigned drum. If FM6 occupies the DAC
slot, opening a drum switches to a song with DAC support. SFX, documents
and index.js are shared. The game ZIP retains all songs and the active
selection. Export SM2 writes only the active sequence and its FM bank.
See [PSG and DAC observations](SOURCES.md#psg-observations--0925-final).

Import SFX files opens the SFX view.

Right-click a Files entry or focus it and press **Shift+F10**. Choose Open,
Copy path or Download. Download saves the current text including draft edits.
For sequence.hex in Source or track view this is a .seq text file.
Sound files also offer navigation to the first reference. FM voices can be
duplicated into the next slot. Only the last extra voice can be removed,
and the editor checks for sequence references first. Numbered slots have
fixed paths. Right-click empty space in Files for project actions.

Use **+ Folder** or **+ File** to create project documents. Right-click a
folder to create a child, or duplicate, move, rename or delete the whole
subtree. **Copy** keeps a text snapshot in the app. Right-click the destination
folder and choose **Paste…**. For example, save a copy of `tables/fm/00.hex` under
`ideas/`, edit it there, then copy it and use **Paste into tables/fm/01.hex as draft…**
on an existing voice. Check the draft and **Apply** to change the sound.
User documents are stored under `workspace/` in Project ZIP. They do not
allocate driver IDs or run as JavaScript. Only `index.js` runs in Code.

- **Lanterns · Demo** plays four original bars. Follow FM1 as it changes
  from glass pluck ($00) to reed ($02) over FM2 bass ($01), PSG1 and DAC.
- **Empty sequence** starts silent with the same sounds. In Source, add
  `NOTE C4, 12` after `VOICE $00` in FM1 and `DRUM $81, 12` before
  `END` in DAC. Press **Apply & play** to hear both together.
- **Single FM tone** recreates the startup example.

Lanterns and Empty include 13 PSG envelopes and three synthesized samples
($81 kick, $82 snare, $83 closed hat). They need no external files.
Use **Save Project ZIP** to keep these banks with the sequence.

**Open .sm2 / ZIP / driver…** opens a song in the same workspace.
The **Open Sonic 2 / SM2 folder…** menu item opens the same folder picker.
Switch songs with the selector at the top. **Play** uses the last applied
data. **Stop** rewinds. You can switch tabs while listening.

| View | What to try |
| --- | --- |
| Sequence → Edit | Write events in Source or edit the selected instrument. |
| Sequence → Disassembly | Follow a single track with Step instruction, independent of playback. |
| SFX | Play a single effect or trigger it over music. |
| Sound Chip | Inspect FM and PSG channels, the recent DAC waveform and 24 non-sample writes per source. |
| Monitor | Follow all tracks or run a silent trace. |
| Code | Run index.js and update live loops with Apply. |
| Keyboard | Play applied FM voices, PSG envelopes and DAC drums from the current project. |
| Mixer | Adjust YM2612 including DAC and Sega PSG before Master. |
| Setting | Override the Z80 address if automatic detection fails. |
| Reference | Find the source command for an opcode and its encoded length. |

The bundled synthetic probe demonstrates MOD → CALL → NOTE → RETURN → LOOP
twice, then END. It contains no game data. This probe has no FM bank and is silent.

## Follow playback in the editor

In **Sequence → Edit → Source**, choose a track above the editor. The
green line shows its most recent instruction, with the line number and
Z80 address. Turn on **Follow** to scroll when the line moves out of view.
It starts off so you can edit elsewhere without moving the viewport.
Single-track listings follow their own channel. Pause keeps the marker,
and Stop clears it.

Several commands can run in one tick. The marker stays on the last one,
usually the event that waits for a duration. Use **Disassembly → Step instruction**
to inspect each command separately. This steps an independent cursor.

Place the caret on a command for an operand hint. **Reference** lists
the commands and their effects. A changed draft suspends highlighting
until Apply or Discard draft. When Apply reports a line number, the
editor selects that line in red. Other errors appear in the status area.

## Complete a Source command

In **Sequence → Edit → Source**, press **Ctrl+Space** or click **Complete…**.
Use ↑ and ↓ to choose, Enter or Tab to insert, and Esc to cancel.
Type a prefix such as `VOI` to filter commands. After `VOICE `, `PSG_ENV `
or `DRUM `, the list shows available IDs alongside their project paths.
Select an existing ID before opening the list to see all replacements.
The duration and any trailing comment stay in place.

`NOTE` offers pitches before transposition. `CALL`, `JUMP` and the third
operand of `LOOP` offer labels in the current draft, including forward
references. Apply checks the assembled sequence.

## Find a sound in the sequence

In Source or a track listing, **Sounds** lists explicit `VOICE`, `PSG_ENV`
and `DRUM` commands in draft line order. Click a command in the editor or
choose it from the list. **Go to line** selects that line. **Edit sound**
opens its project file, even with Files hidden. The back button restores
the sequence draft, selection and scroll position.

From an FM voice, PSG envelope or DAC drum, choose a line in **References**
and press **Go to reference** to select its command. PSG references also
include initial assignments in **Header**. These links follow drum events,
so two drums mapped to the same sample have separate reference lists.

The search uses Source, including unapplied text. While editing a single
track with unsaved changes, only that track is searched. Apply or discard
Header or Hex changes before searching Source. Header links can still
follow a valid draft. The back button keeps its original return position.

A missing file disables **Edit sound**. `PSG_ENV $00` turns off the envelope.
The list does not infer a sound for each NOTE. A shared routine may use
different voices depending on its caller, and a PSG track can start with
an envelope from Header.

## Play SMPS instruments from JavaScript

Open **New project… → Template → Lanterns**, then **Files → index.js** or **Code**.
Monaco loads on first use. Type `smps.fm.` to see methods or hover over a
method for its signature. Inside the quotes in `setInstrument` or
`smps.dac.play`, press Ctrl+Space for files in that bank. **API Reference**
opens **Reference → JavaScript** with examples and the same
[smps.d.ts](smps.d.ts) declarations for copying or downloading.
If Monaco cannot load, the plain text editor still supports Run and Apply.

Press **Run** (Cmd/Ctrl+Enter) to start the included FM loop. Edit it and press **Apply**
(Cmd/Ctrl+Shift+Enter) to update live loops. Tab changes keep Code playing. **Stop** ends Code,
as does starting sequence playback, applying sequence or sound edits,
or loading another project. To hear changes to a project instrument,
apply it in Sequence and run Code again.

**Save Project ZIP** includes the editor text as `index.js`, even before
Run. Opening a ZIP only loads the text. Review imported JavaScript before
running it. Export SM2 contains no JavaScript.

```js
const smps = await useSoundChip("smps");
setBpm(120);
smps.fm.setInstrument(CH1, "fm/00.hex", {
  attenuation: 4, mod: { delay: 8, speed: 2, delta: 1, steps: 6 }
});
smps.psg.setInstrument(PSG1, "psg/01.hex", { attenuation: 7 });
liveLoop("lead", async () => {
  smps.fm.noteOn(CH1, choose(scale("E3", "minorPentatonic", 2)));
  smps.psg.noteOn(PSG1, "E1");
  smps.dac.play("dac/81.hex");
  await beat(0.75);
  smps.fm.noteOff(CH1);
  smps.psg.noteOff(PSG1);
  await beat(0.25);
});
```

- `fm` uses CH1–CH5 with a DAC bank, otherwise CH1–CH6. `psg` uses
  PSG1–PSG3. Each section numbers channels from zero. Set an instrument
  per channel by file path or hexadecimal ID, for example `0x01`.
  PSG ID zero uses constant attenuation. Available banks depend on the project.
- `setInstrument` replaces settings for the next note. FM attenuation is
  0–127 (default 0), PSG is 0–15 (default 7). Optional MOD uses driver
  bytes for delay, speed and steps (0–255), with signed delta (−128–127).
- `noteOn` takes written SMPS pitches like the Keyboard. Numeric notes
  use 60 for written C4. The audible PSG pitch depends on the period table.
  `noteOff` releases that channel. A new DAC hit replaces the previous hit.
- The Tetorica beat clock schedules note requests. FM modulation and PSG
  envelopes advance on the 60 Hz driver clock. Code has a separate chip
  instance from Sequence and uses the same Mixer and Master controls.
  Open Sound Chip during a live loop to inspect Code writes alongside Keyboard.

## Play project sounds

Choose **New project… → Template → Lanterns** and open **Keyboard**. Select an
applied file and use **Edit sound** to open it in Sequence. Apply edits
before returning. Banks missing from the project are disabled.

- **FM** and **PSG** use one independent track each, one at a time.
  Play the fretboard with a pointer or the four keyboard rows starting
  with 1, Q, A and Z. Each row is a string. Move right one semitone per key.
  Guitar starts on strings 6–3 (Z, A, Q, 1 from low to high). Choose
  Open, 5th or 12th fret, change string range or switch to Bass or Ukulele.
  FM starts at octave offset 0 and PSG at −1. Unavailable notes are dimmed.
  The latest key wins. The octave buttons shift the written SMPS notes.
  The template PSG table starts at concert C3 for written C0. Imported
  banks use their own period tables.
- Set attenuation (0 is loudest) and switch **MOD** on for pitch movement.
  Delay and speed count driver updates at 60 Hz. Delta changes the FM
  pitch word or PSG period per step. Steps sets the length of each sweep,
  starting with a half sweep. These controls affect the next note only
  and do not change the sequence. PSG envelopes advance while held.
- **DAC** maps each pad to one DRUM event. Release lets the sample finish.
  Another hit replaces it. **Play drum** auditions the selected mapping.

Switch between Keyboard and Sound Chip while holding a computer key.
The same keyboard shortcuts work in both tabs. **Silence**, Escape,
leaving these tabs or losing window focus closes the preview. Mixer and
Master affect the preview. It uses independent channels.

### Sound Chip

Sequence follows audible playback and counts DAC writes per frame.
The FM2612 Synth register decoders and channel views display six YM2612
channels with operator envelope guides and four Sega PSG channels. These
are programmed parameters, not measured output levels. The waveform plots
the last 512 DAC bytes in write order, centered on 128. Gaps between writes
are not time-scaled. Pause freezes the Sequence display.
Code and Keyboard each show their own rendered blocks (about 60 per
second), which can lead audible output by a few tens of milliseconds.
Frame zero includes setup. Each live view reports FM key gates, the
latest PSG attenuation (15 is silent) and cumulative YM2612 $2A writes,
including the initial neutral DAC byte. Key-off can leave a release tail.
Stopping a source clears its live history. The main Stop clears all three.

## Try an FM voice before Apply

Open an FM file in **Parameters**. Hold a key on **Try draft** with the
mouse or touch, or use A W S E D F T G Y H U J K for C through the next C.
The − and + buttons shift the starting octave (C0 through C6).
Change parameters while holding a key to update the registers without
restarting the envelope. Release and play again to hear a new attack.

This is one isolated YM2612 channel with the FM mixer and Master gains.
It uses the sequence driver's pitch and voice writes without track effects.
The latest key takes priority. Release tails are limited to two seconds.
Leaving the editor stops the preview. **Apply** updates the project voice.

## Sonic 1 · interrupt music with 1UP

Import the Sonic 1 folder with `PSG.lst`, `08 1-Up.smp` and the other
songs. Select another song, start **Play**, then choose **SFX → Play 1UP**.
This uses the project's current cue, including edits. Keep a reachable
`RESTORE` in the cue so the saved tracks can resume and fade in.
The button stays disabled during the jingle. You can try another 1UP
after the music returns. No effect ROM import is needed for this test.

## Sonic 1 · try a regular sound effect

Open a Sonic 1 Project, choose **SFX → Add FM3 test sound**, then **Play SFX**.
The button appears when the project has no effects. Start music and use
**Trigger over BGM** to hear the test sound take FM3 temporarily.
**Step** follows a command without playing audio.

To load the retail effects, open the Sonic 1 folder first, then choose
**SFX → SFX from ROM…**. Select your own Japanese image (512 KiB, CRC32
`AFE05EEE`) or a ZIP containing that one image. The file limit is 1 MiB.
Confirm replacement if you already have effects. Choose **Files → sfx/**
to inspect any of the 49 entries. **Play SFX** previews one effect alone.
During **Trigger over BGM**, the six channel indicators show which effect
owns each slot, BGM for a music track, or a dash for an unassigned slot.
Ownership can persist through rests.

The browser reads the image locally. Project ZIP contains the extracted
effect data, including FM voices, but never the full cartridge image.
Keep projects with game assets private.

**Open .sfx files…** replaces the project's effect list with your standalone
68000 effects. Each file needs its own header, tracks and any FM voices it uses.
PSG effects need the folder's PSG.lst. The retail SMP folder tested here
contains no separate effects. They cannot be inferred from the songs.
Files under `sfx/` are shared across the collection and saved in Project ZIP.
Use filenames `A0.sfx` through `CF.sfx` to select the corresponding retail
priority when triggering over BGM. Lower priorities can be skipped even on
free channels. `B5.sfx` alternates with `CE.sfx` if both are loaded.
Repeated `A7.sfx` requests are blocked until CLEAR PUSH ($ED).
Use `D0.sfx` for the special FM4 effect. Regular FM4 effects take precedence
while its timer continues. Other names bypass ID-based filtering.
See [format and limitations](SOURCES.md#sonic-1-regular-effects).

## Inspect sound effects · Sonic 2

Opening the game folder loads `SFX_Final` automatically. To load effects
separately, choose **SFX → Open .sfx files…** and select the files together.
Expand **Files → sfx/** and choose a file to inspect its tracks.
Press **Play SFX** to hear the selected effect independently, even with the song
stopped or paused. **Stop SFX** ends the preview. PSG effects need the project's
PSG period and envelope tables.
A single-song Project ZIP includes the selected project's entire SFX bank
because several effects can share code. The driver binary is not saved. **In BGM** compares hardware slots with the selected song
header. It does not indicate whether a note is sounding. **Source** names
the file containing the entry point. A different name indicates shared code.
Use **Step** on a row to follow that channel silently, or **Reset tracks**
to return to all entry points.

Load a local music project with its FM voices and `Z80Drv_0925_Final.bin`
for PSG. To hear the interaction with music, press **Play**, then **Trigger over BGM**.
Watch the active slots while the effect borrows channels from the song.
The song advances behind the effect. On return, listen for the next music
note. With the local final driver loaded, a lower-priority request
can be skipped even if its channel is free. Equal priority can retrigger.
Fast clicks fill the first free request slot (0–2). The driver checks one
request per interrupt, starting at the lowest occupied slot. A skipped
request still consumes that turn. A fourth click while all slots are full
reports an error and preserves the pending requests.
Select files with their original hexadecimal IDs for special repeat rules.
With the final driver and original numbered SM2 filenames, command $98
is the 1UP jingle. Load it together with a BGM in the same folder import.
In **SFX**, press **Play**, then press **Play 1UP**. The player suspends
the BGM, plays the jingle and resumes the saved tracks with a two-second
fade-in. Press **Play 1UP** again to restart the jingle. During the jingle,
the original BGM position stays frozen. During fade-in, a new request saves
the resumed position. Ordinary SFX remain disabled until the fade ends.
Opening the jingle by itself stops at RESTORE because there is no saved song.

Without the driver priority table, FM effects can still replace occupied slots
without priority filtering. Game ZIPs keep imported priority and overflow data. Single-song ZIPs omit them.

The base is estimated for final rips. A filename ending in `.HHHH.sfx`
supplies a hexadecimal Z80 address instead. Keep files from different
revisions separate. See [SFX checks](SOURCES.md#sound-effects--sonic-2-final).

## Edit a project

Open a song or select **New project… → Single FM tone** for a single
synthetic FM tone. Select a file, edit Source, parameters or Hex
and use **Apply** for inspection or **Apply & play** to restart playback.
A star marks a draft. Apply affects only the selected file. Discard draft
returns to its last applied text. Comments following a semicolon are ignored.

Single-song projects use the following Files and ZIP paths. Existing ZIPs with root-level sequence files
also open. Older personal folders called tables or sequences get an old- prefix
on import to keep them separate. Scripts can still use short paths like `fm/00.hex`.

- `sequences/sequence.hex` contains the header and shared track data. Row comments give
  Z80 addresses. Preserve the byte count, voice pointer and track counts.
  Absolute jumps and calls are not relocated. The editor checks header and
  track starts. Invalid instructions may still fail during execution.
- `tables/fm/00.hex` and subsequent hexadecimal IDs map to 25-byte VOICE records.
  Splitting requires a bank after all track starts aligned to 25-byte records
  through EOF. Otherwise the complete SM2 stays in the sequence file.
- `tables/psg/01.hex` and up hold attenuation deltas from the template or optional driver.
  The final hold marker is implicit.
- `tables/dac/81.hex` and up map a drum to a loaded sample ID and delay byte.
  These files require the DAC bank and are omitted for FM6 playback.

Each song and base address has its own in-memory edits. Switching songs
preserves drafts. Opening a regular SM2 collection or closing the page discards them.
**Export SM2** writes applied sequence and FM bytes with the base in the
filename. Original files on disk are untouched.

### Edit an FM voice

Choose `tables/fm/00.hex` or another voice under **Files**. **Parameters** and
**Hex** share one draft. Drag numbers sideways or click − / +. The view
shows OP1 through OP4 in logical order. The 25-byte record stores OP1,
OP3, OP2, OP4. Editing a field preserves other bits and Hex comments.
Malformed drafts open in Hex so you can correct them or discard changes.

Select an operator above the graph. Drag a point sideways to change rate,
or vertically on attack and decay for TL and SL. Focus a point and use
the arrow keys for fine edits. The curves show relative settings, not
measured chip output. **Apply & play** restarts the sequence. You will hear
a change when a track uses this VOICE number.

### Edit a PSG envelope

Open your own `Z80Drv_0925_Final.bin` alone or with SM2 music. Select
**Files → tables/psg/01.hex → Envelope**. Use `PSG_ENV $01` before a note on
a PSG track to hear this envelope. **Apply & play** restarts the sequence.
Every track using the same ID shares the change. Save a **Project ZIP**
to keep edited envelopes. An SM2 export only carries references to them.

- Hold a **Try draft** key to hear the edited envelope before Apply. Use
  the same A–K layout as FM or press the on-screen keys. The preview uses
  PSG1 on a separate Sega PSG with the project period table, PSG mixer gain
  and Master. Unavailable pitches are disabled. No driver data is bundled.
- Each press starts at step 1. The preview runs at 60 updates per second,
  holds the last attenuation until release and uses **Preview base**.
  Editing the current step changes the held sound. Press again to hear
  changes to earlier steps. An empty draft is silent.
- Click a step to select it, then drag vertically or type the raw decimal
  **Delta**. **Insert after** copies the selected step (zero if empty).
  Use the step number to move through long envelopes in pages of 128.
- The graph shows attenuation from 0 (loudest) to 15 (silent). **Preview
  base** simulates a constant track attenuation. It does not change the song.
  The driver adds the delta to the base, wraps at 256 and caps the result
  at 15. Dragging writes the difference modulo 256. Use Hex or Delta to
  distinguish raw values that produce the same displayed level.
- The first step starts at the trigger. Time assumes uninterrupted playback
  at 60 driver updates per second. Holds, gate cuts and retriggers affect
  which steps actually play. The implicit $80 terminator ends level writes
  and leaves the previous attenuation in place. An empty list writes nothing.

### Map and audition a DAC drum

Start with Lanterns or Empty. For imported music, open your own final driver with all seven files `DAC_81.bin` through
`DAC_87.bin`. Include SM2 files to edit their mappings, or omit the
music to start a new project. A song using FM6 has no DAC editor.

Choose **Files → tables/dac/81.hex → Sample**. The file number identifies
the `DRUM $81` event. **Sample ID** selects one of the available
sounds. The 17 drum events can reuse sounds with different speeds.
The waveform shows unsigned 8-bit PCM. Changing Delay changes duration
and pitch together and leaves the decoded sample intact.

**Play sample** plays the assigned draft from the beginning through
YM2612 at the current mixer and master levels. Use **Compare** or press
**1–3** (up to **7** for imported banks) to audition samples at the draft delay without changing
the assignment. Click the displayed waveform to start at that position.
The playhead and sample counter follow playback. **Stop** or **Esc**
returns the display to the assigned sample.

Drag Delay during playback to change the speed of upcoming
audio. Lower values are faster. The rate and duration are nominal
because the solo preview skips music interrupts. **Hex** shares the
same draft, with the sample ID first and the delay byte second.

Use **Apply** to update the mapping for that drum in this song.
To hear it in a new project, insert `DRUM $81, 96` before the DAC
track's END and choose **Apply & play**. Save **Project ZIP** to keep
mappings and samples. SM2 stores the drum events only.

### Edit initial track settings

Open **Files → sequences/sequence.hex → Header**. Try setting FM1 Transpose to
−12, then **Apply & play** to hear the same notes one octave lower.
Drag a value sideways, use − / + or click the number to type it.

- Tempo is an 8-bit increment. At 60 updates per second, 128 averages
  30 ticks per second and 0 prevents the sequence from advancing.
  Divider multiplies explicit durations. The driver keeps the low byte.
- Attenuation is the initial raw volume offset. Start at 0 and increase
  gradually to quiet the sound. Large values can wrap in driver arithmetic.
- PSG Envelope chooses Off or a shared entry in the loaded PSG table.
  A later PSG_ENV instruction overrides the initial choice.
- The displayed addresses are track entry points. Edit DAC mappings in
  the individual drum files.

Header and Hex share a draft. Apply or discard before switching to Source.
Changes to initial values preserve Source labels and comments. A saved
unapplied header draft reopens in Hex.

### Add or remove tracks and FM voices

In **Source**, select **+ FM2** or **+ PSG1** to append the next channel.
The new track starts silent. Insert events before its `END` and press
**Apply & play**. FM tracks start with `VOICE $00` when a local bank exists.
Adding a track immediately rebuilds header entries, branch addresses and
the FM bank pointer. Save a ZIP first if you need the old layout or Hex comments.
Apply or discard the sequence draft before changing the layout.

**Remove FM…** and **Remove PSG…** each target the last channel of that
type so other hardware channel numbers stay fixed. Confirming applies
the change immediately. DAC stays in place and at least one track must
remain. Save a Project ZIP first if you want to undo a removal.

The editor removes only instructions reachable exclusively from that
track. Shared entries get a fresh label such as `SHARED_FM2` so that
adding FM2 again cannot redirect existing calls. Unrelated DATA and
instrument files stay in the project. Shared tempo and other global
commands in the removed track can still affect how the result sounds.

- Up to three PSG channels are available. Open your own
  `Z80Drv_0925_Final.bin` alone to start a new project with the PSG period
  table and envelopes. Without that table PSG tracks can be edited but are silent.
- FM6 replaces DAC. The editor blocks FM6 when a DAC bank is loaded.
- Select `tables/fm/00.hex` or another applied FM voice, then **Duplicate**.
  Edit the new file and apply it. Use the displayed ID in Source, for example
  `VOICE $01`. Only the last extra voice can be removed. A reachable FM
  instruction referencing it blocks removal. IDs of other voices stay fixed.

### Add or remove instructions

New projects and SM2 imports open in **Source**. If disassembly fails,
the editor falls back to Hex and reports the error. This view assembles all tracks in
one address space. Each header entry needs its own label (such as
`DAC:`, `FM1:` or `PSG1:`). Use the add buttons to create header entries. Typing a label alone does not add a track.

Use one instruction per line. Put a label before the instruction or on
its own line. Names are case insensitive and accept letters, digits and
underscores, with no leading digit. For example, try a silent loop in
place of a track body while retaining its entry label.

```text
repeat:
    REST 12
    LOOP 0, 2, repeat
    END
```

Use labels for `JUMP`, `CALL` and the last operand of `LOOP`. **Apply**
resolves forward and backward references and rewrites the track pointers
and local FM bank pointer. Shared code occurs once. A label such as
`L1234` is a symbolic name even when its address changes. Use the
individual track views to see the new addresses.

Unreached bytes are preserved as `DATA`. The assembler cannot relocate
unknown pointers inside opaque data. Execution into DATA, overlapping
instruction layouts, missing targets, ambiguous durations and overflowing
addresses are rejected. The assembler does not prove stack or loop safety.

Project ZIP keeps applied Source labels and comments in `sequence.seq`.
Changing sequence bytes in Hex or an individual track regenerates Source
and drops custom source names and comments. Applying changed Source
regenerates Hex comments. Save the ZIP before switching editing styles.

### Edit instructions by track

Select `sequence.hex` and choose FM1, DAC or another track above the editor.
Hex returns to the byte view. Apply or discard the active sequence draft
before switching views. Project ZIP also preserves an unfinished track draft.

Each row starts with a fixed Z80 address. The listing follows both edges
of loops and calls, then sorts reachable instructions by address. Use
Disassembly to step in execution order. A shared address edits the same
bytes for every track named in its comment. The listing is regenerated
after Apply, so custom comments in this view only survive in drafts.
Existing Hex comments are preserved.

- Operands are decimal or prefixed with `$` for hexadecimal. Names follow
  Disassembly with spaces replaced by underscores, such as `FM_VOL`.
- In Source and track listings, write FM and PSG notes as `NOTE C4, 12`.
  `C#4` and `Db4` encode the same byte. Generated text uses sharps.
  The names run from C0 ($81) through C4 ($B1) to A#7 ($DF) before
  transposition. The actual pitch depends on the track and chip.
  `NOTE $B1, 12` and `NOTE 177, 12` still work.
- DAC uses numeric `DRUM` codes ($81–$DF). Both events take an optional duration.
  `REST` takes just the optional duration. Omit duration to reuse the saved
  length. `DURATION` takes one byte in the range 0–127 and reuses the event.
- `CALL` and `JUMP` take a Z80 address. `LOOP` takes slot, count and address.
  The editor writes addresses low byte first. Other operands are raw bytes.

Keep the address order and encoded size of each row. Apply rejects new
instruction boundaries, including a duration accidentally absorbed by the
preceding note. These checks do not guarantee valid musical control flow.
Tracks with undecodable branches can still be examined in Hex.

### Save and reopen one project

Choose **Save Project ZIP** to keep the project’s songs, PSG, DAC, index.js
and unfinished edits. **Export SM2** saves the applied sequence and FM
bank only. Opening a regular SM2 collection asks before replacing edited
projects, including projects where only index.js changed. Cancel to keep
all projects and save the ones you need before continuing.
Use **Open .sm2 / ZIP / driver…** with just that archive to append a separate project
and return to its selected file. The last applied version plays even if a
draft contains a syntax error. Alternate base experiments are separate projects.

The archive uses a Tetorica format. The root `smps-project.json` records
the profile, Z80 base, selected path, FM voice count and optional PSG period
table, initial TL values and sample IDs. Applied hex files use the Files
paths above. The matching `drafts/` paths hold unapplied text. The
`samples/` directory holds the decoded unsigned 8-bit PCM pool, including
samples no longer assigned to drums. No driver executable is required.
Keep these archives private when they include third-party music or samples.
The archive size limit is 16 MiB.

The local check in `scripts/check_smps_local.mjs` reapplies every file and track listing,
saves and reopens a ZIP, and compares SM2 bytes, both banks and initial TL
after removing an inserted padding byte. With that byte present before
the first track, all entries, branch destinations and local banks move
by one. The original and relocated stereo PCM matched byte for byte over
173,258 frames (up to 7,200 frames per song, 31 entries, 277 tracks).
Both renders use the same player. This tests relocation independently
of the Z80 comparison. See [source notes](SOURCES.md)
for the profile and observations behind the file layout.

## Inspect a track

1. Open one or more local uncompressed .sm2 files, or a ZIP with those files.
   A ZIP can contain folders. Optional driver and DAC files are also read. Select up to 512 files
   and 16 MiB of input. The shared ZIP reader also limits expanded size per ZIP.
   No game data is uploaded or persisted.
2. Check Base. A name ending in .ABCD.sm2 supplies hexadecimal address ABCD.
   Without it the inspector assumes the lowest track address immediately follows
   the header. **Padding or shared data can invalidate this assumption.** Check the
   base against the original map and enter it manually before trusting a trace.
   Clear the field and reload to restore automatic detection. An extension alone
   cannot identify a driver variant.
3. Select a track and step. PC is the Z80 address of the next instruction.
   Up to six previous steps appear above it. Rows below are a linear preview.
   Reset or change tracks to start at the selected entry point.

## Format and scope

All pointers are absolute, little endian. The header contains a two-byte voice
pointer, DAC+FM count, PSG count, divider and tempo. Four-byte records contain
a track pointer, signed transpose and volume, starting with DAC then FM1–6.
PSG1–3 append a skipped byte and an envelope index.
Voice pointers are displayed without assuming a local instrument bank.

00–7F reuses the event with a new duration. 80 is rest. 81–DF selects a note
or drum. A following byte below 80 supplies the duration, otherwise it is reused.
See [driver.js](driver.js) for all 26 command names and total sizes E0–F9.
In the retail profile ED consumes an unused operand, EE consumes none. F0
displays wait, speed, signed change and step parameter. F9 labels a fixed FM
register operation, not a general track stop.

Disassembly steps through control flow independently of the monitor. F6 jumps, F7 repeats by slot (zero wraps to
256), F8 calls and E3 returns. F2 ends the track. E4 halts inspection because
it needs prior song state. FA–FF are unresolved. The 32-call guard and
bounds checks are analyzer safeguards.

## Track monitor

Open folder accepts the Sonic 2 retail folder or the full smps-rips tree.
The folder picker filters out prototype Music_* and Compressed_Data before
applying input size limits. Select Monitor → Run trace or Step frame.
These silent controls start all tracks together. Switching views preserves the trace or playback. The separate instruction cursor does not seek the clock.

One frame is one nominal 60 Hz music update. Tempo initializes the accumulator
and is added before every frame. Carry advances duration counters. E5 changes
one divider, EB all dividers, EA changes tempo without resetting the accumulator.
Explicit duration × divider wraps to eight bits. Implicit duration reuses the
scaled result. DAC precedes FM then PSG. Wait is the remaining tick count.

## FM, PSG and DAC audition

Load an SM2 with a local voice table. Play starts at
frame zero. For **FM + PSG**, open the folder containing both the music
and Z80Drv_0925_Final.bin, select them together, or include both in a ZIP.
For **FM + PSG + DAC**, include the retail DAC/ folder with DAC_81.bin
through DAC_87.bin. The seven files can also be selected alongside the driver
and SM2 files. Prototype Music_* folders are skipped during folder and ZIP import.
The driver is read as data only. A missing bank leaves FM available.
Pause freezes the audio clock and Resume continues the queue.
Stop returns to frame zero. Voice and Key indicate the driver's
instrument index and key latch during playback, not measured output amplitude.
The separate silent trace skips FM writes so it can inspect incomplete banks.

The FM path models 25-byte voices, carrier attenuation, pan, transpose,
detune, hold, note fill and software modulation. Frame lengths use rounded
cumulative YM2612 sample counts. The UI follows the AudioContext timeline.
PSG uses the same frame boundaries and sample rate as FM. The monitor shows
the envelope number under Voice and the last attenuation under PSG Att.
(0 loudest, 15 silent). Noise uses tone 3 for period writes. Key shows a
driver event, which can remain on through attenuation 15.

The DAC row shows the last drum number in hexadecimal and whether the sample
is still streaming. The 17 drum numbers share seven DPCM samples. A duration
without a new ID retriggers the previous drum and a rest lets it finish.
A song with six FM tracks uses FM6 instead of DAC. Playback ends at clock
termination even if a sample tail remains. DAC timing uses the observed uninterrupted interval
of 144 + 13 × (delay − 1) Z80 cycles per output byte. The browser estimates
how long the Z80 spends updating the tracks before starting or continuing
a sample. It holds the previous DAC output during that interval.
PAL correction, previous-song restoration,
SFX arbitration and cycle-level register delays remain outside this pass.

## Checks

From the repository root, set S2 to the local Sonic 2 final music directory.

    node --test docs/synth-smps/*.test.mjs
    node scripts/check_smps_local.mjs "$S2"
    node scripts/check_smps_browser.mjs "$S2"

Omit the browser argument for synthetic-only checks. The optional retail
browser test expects 31 files. All input stays local.

2026-12-28 · 67 synthetic tests. Chromium and WebKit completed synthetic
checks and selected all 31 retail files from the folder, stepping one frame each.
The local audit followed 277 tracks until END (92), RESTORE (1) or repeated
PC, call stack and nonzero loop counters (184). It checked 3,347 branch
operands including repeat visits, 21 distinct command flags, 25-byte voice
table alignment at EOF and FM voice indices. These are corpus checks, not
general file constraints. Five different bases were observed. The local Z80 check below verifies each load address. A separate clock run stopped
at 7,200 frames per file or earlier on termination (173,258 total, no errors).
The FM run rendered stereo in memory for those same intervals, with 382,342
register writes and peak absolute sample 0.32306. Each file exceeded 0.001.
Browser transport checks used a synthetic single tone, including pause,
resume, reset and song change. No audio or game files are saved.

With the local final driver, the same run produced 217,453 PSG writes.
26 files generated PSG audio. Four only muted the channels and one had no
PSG tracks. The FM + PSG peak was 0.60654 at unity gain before the UI volume.
Each rendered length matched the frame count × 53,267 / 60 rounded to samples.
Chromium and WebKit also started combined playback from the folder.
The retail DAC pass covered 173,258 frames. 30 files streamed drums,
with 25,731,780 writes to $2A including initialization. The remaining file
used FM6 without DAC writes. Peak absolute output was 0.73603. A synthetic
DAC-only test confirmed a varying signal on both YM2612 outputs.

## Optional local Z80 comparison

Set S2 to the retail folder containing the 31 SM2 files, DAC/ samples and the final driver.
Set ROM to a ZIP containing a single matching 1 MiB cartridge image.
Place the [pinned z80.h](SOURCES.md#local-z80-comparison) in a temporary
directory D. From the repository root run

    cc -O2 -I"$D" scripts/smps_z80_reference.c -o "$D/ref"
    node scripts/check_smps_reference.mjs "$S2" "$ROM" "$D/ref" 7200

This developer test needs unzip. It passes local inputs and traces through
pipes and reports counts. The browser does not need a ROM or a CPU emulator.
The helper checks the base and the entire supplied SM2 byte range against
banked ROM (4 entries) or decompressed Z80 RAM (27 entries).

2026-12-28 · All 31 comparisons passed up to 7,200 accepted interrupts per
entry or earlier termination, including the RESTORE boundary. The test
compares 38,608 FM key-on snapshots (channel, pitch, four effective TLs and
B4) and, after the first initialization interrupt, 249,230 FM pitch writes,
8,276 TL writes, 91,838 key writes and 217,140 PSG bytes. These category counts overlap
the [combined trace](SOURCES.md#combined-bus-order). Across FM and PSG,
all 599,795 non-sample writes matched in order, including the accepted IRQ,
port, register and value. IRQ 1 accounts for 10,292 writes and subsequent
updates for 589,503. No alignment to the first note is applied.

Recompile the helper for the nine-byte trace format. Device 3 marks an
accepted IRQ and device 4 a drum lookup. The last four bytes are a cycle
counter. The same run checked $2B mode changes and 11,671 drum IDs
and trigger IRQs. All 25,720,016 observed $2A sample bytes matched the
corresponding decoded sample prefixes (7,127 full hits, 4,544 partial hits).
A retrigger or the observation window can truncate a hit. This check does
not assert equal hit lengths in the browser.

All 25,605,641 consecutive intervals within a hit and IRQ matched the
cycle formula above. Across IRQs, 102,704 intervals took an extra
2,064–27,922 cycles. From IRQ acceptance to first byte the observed range
was 3,760–435,558 cycles, including song loading. The render total above
includes 30 initialization writes.

The [IRQ estimate](SOURCES.md#estimating-dac-stalls) was checked on 15
entries excluded from fitting. Mean absolute error against the Z80 harness

| Measurement | Count | Without stalls | With estimate |
| --- | ---: | ---: | ---: |
| Onset after IRQ 1 | 5,252 | 3.240 ms | 0.149 ms |
| Interrupted interval excess | 48,446 | 1.390 ms | 0.091 ms |
| Bytes per hit | 5,261 | 58.42 | 3.47 |

Timing errors compare estimated CPU cycles before output quantization.
Hit lengths use the actual DAC scheduler at 53,267 Hz. No ROM loading
delay is simulated. This is an approximation for the final driver.

The shared FM6/DAC control trace includes 1,037 writes across 31 entries,
including initialization. The checker compares FM6 key, operator, pitch,
algorithm and pan writes together with DAC mode in order. Rebuild the C
helper before rerunning. At 211 updates or more it also performs 30
[previous-song checks](SOURCES.md#shared-fm6-and-dac-output) for RESTORE.
For interrupted music see the [resume tests](SOURCES.md#resuming-music-after-1up).
The combined trace excludes $2A sample writes. Their exact interleaving,
cycle timing and audio equivalence remain unverified.

[Research and attribution](SOURCES.md) · [Next steps](TODO.md) · [BSD-3-Clause](LICENSE)
