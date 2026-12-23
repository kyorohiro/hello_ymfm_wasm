# CPS1 Sound Driver / Sequencer V2

Start with the [preview checklist](TODO.md#preview-completion-criteria), [opcode coverage](TODO.md#interpreter-coverage) and [driver comparisons](TODO.md#driver-evidence).

Choose a score under **Files → sequences/** or use **+** beside the sequence file. Right-click a file to duplicate, rename or delete it. Drop a UTF-8 .seq file into Files to import it. **Auto apply** follows the Files setting. With it off, use Cmd/Ctrl+S to save the current score or **Discard** to restore the saved text. Cassette export includes current source text, comments and the active sequence path. For text scores the driver version and audition controls are session settings.

### Choose the sound driver

Choose **V2**, **V3.5**, **V4.25**, **V5** or **V5.02** above the sequence file. Each tab uses its own driver rules and opcode reference. Switching stops playback and keeps the same text. It does not convert the score. Imported binaries stay locked to the version selected at import.

| Driver | How OKI selects a sample |
| --- | --- |
| V2, V3.5 | The number after `INSTR` is the sample ID. |
| V4.25 | The OKI instrument table maps the `INSTR` number to a sample ID. |
| V5, V5.02 | The note and octave determine the sample ID. |

All versions use the selected OKI sample bank for the actual ADPCM data.

### Sequencer tabs

- **Code** — choose a sequence, edit it, play it or step through it. Open Track, Register or Events here to follow execution.
- **FM Table** — assign a preset path to each INSTR. Switching between all five drivers keeps the selected JSON table and its numbers.
- **ADPCM Table** — choose a sample ROM and see which OKI commands trigger each waveform. Configure driver slots, audition voices and effects here.

Switching tabs preserves the playback position. Changing a table, sample bank or driver slot mode resets playback.

### Generate an FM table from presets

In **FM Table**, open **Generate from folder…** and choose **Generate FM table**. The default folder is `/presets/` with **Include subfolders** enabled. Choose a child folder to limit the search, or clear the checkbox for that folder's immediate files only.

The generated `/fm-tables/presets.json` assigns INSTR numbers from 0 in numeric-aware path order. Each FM JSON file contributes one entry. Each OPM file contributes one entry per voice in file order, with a zero-based index. The cassette stores these references. For example:

```json
{
  "driver": "shared",
  "instruments": {
    "0": "/presets/ch1.fm.json",
    "1": {"path": "/presets/brass/voices.opm", "index": 0}
  }
}
```

Change an INSTR dropdown to replace its assignment. **Add missing presets** appends new paths or OPM indices without renumbering earlier entries. **Generate FM table** always creates a separate file. The maximum is 128 entries. If a preset is missing, reassign that row before playing. Stop and restart playback to pick up edits to the linked voices. OPM entries load their shared LFO settings. V4.25 controls pan through the track.

### How the shared map plays

The sequencer resolves preset paths when preparing playback. Older V4.25 JSON maps work in all five drivers at their existing paths. Raw binary tables remain tied to their original revision. Switching away from a raw table selects an available table for the new revision. ADPCM selection is independent.

| Driver | Bytes per INSTR | How the driver uses the preset |
| --- | ---: | --- |
| V2 | 32 | YM2151 TL after MUL. Track controls routing. The LFO enable flag is independent of rate. |
| V3.5 | 40 | Transpose and operator corrections. Enable V3.5 falling scale to reverse the key scaling curve. |
| V4.25 | 40 | Transpose and operator corrections with V4.25 key scaling and bias. |
| V5, V5.02 | 32 | YM2151 TL at the end. Preset pan initializes routing. V5.x fixed TL excludes the operator from volume adjustment. LFO rate 0 disables loading and reset. |

The same preset can produce different levels across drivers. The 32-byte layouts omit per-instrument transpose and the four TL correction fields. The V2 loader ignores Reset on key.

### Edit FM presets

**FM Table** assigns a preset path to each INSTR. The example tables are `sine-pair.json`, `vibrato.json` and `tremolo.json`. Choose a file in **Files → presets → sequence** to edit its sound in **YM2151 → Voice**. Open **CPS1 FM driver** to edit the transpose, LFO settings and operator level corrections.

Check **Edit target** before editing. With **Setting → Save FM edits to CH1–CH8 presets only** enabled, edits go to the active channel. Disable this option to edit the named preset directly, or assign the edited channel file to an INSTR.

**Import .bin…** expands each active V4.25 instrument into a preset and retains the original binary. Changing an assignment on a binary creates a JSON mapping. Other revisions retain their own binary formats.

New FM presets include two optional objects alongside the usual YM2151 fields.

- `lfo` holds waveform, frequency, pmDepth and amDepth. Loading a preset changes the shared Synth LFO only when `cps1.loadLfo` is true.
- `cps1` holds transpose, loadLfo, resetOnKey and four operators in logical order. Each operator has tlBase, keyScale, tlOffset and biasWeight. The driver applies these during sequence playback. Synth uses the separate YM2151 TL value, calculated on conversion with volume, master and bias at 127 and key at 0. Editing Synth TL moves the stored base by the same amount within 0–255.

Older presets still load. When copying them into V4.25, transpose and level corrections default to zero and both LFO flags default to false. The converter fits TL at the reference settings. Carrier TL below 19 cannot be matched at those settings. Unknown bits stay with the destination table.

- **Load LFO** enables the shared hardware LFO writes and the channel sensitivities. **Reset on key** controls a separate write on non-legato attacks.
- **Key** enables an operator at key-on. Parameter rows follow OP1 through OP4 even though the byte order is OP1, OP3, OP2, OP4.
- **TL base**, **Key scale**, **TL offset** and **Bias weight** are inputs to the driver's NOTE calculation. Carrier levels also depend on volume. The final TL appears in Register.
- The 40-byte reader treats a record with bytes 0, 1, 4 and 5 all zero as the end of the table. The sequencer reports the INSTR number and path if a preset would produce this marker.

### Find an ADPCM sample

Open **ADPCM Table** and choose **Sample ROM**. Each row shows a sample ID, its name when available and the waveform decoded from that ROM.

- **V2 and V3.5** — write the displayed `INSTR` and trigger it with a `NOTE`. ID 0 is outside the supported range.
- **V4.25** — choose an ID beside an `INSTR`, or use **+ INSTR** to assign an unused sample to the next number. For example, change INSTR 1 from ID 11 to ID 2 in `/banks/duet.rom` and play bass-and-drums.seq. The kick changes to a closed hat. Empty entries indicate missing data in the selected ROM. Edits affect the sequence and reuse the original ROM. The default mapping is `/adpcm-tables/duet.json`. Duplicate it in Files to keep a separate version, or choose **None** and use **+ INSTR** to start a new table. **Import .bin…** creates a JSON table and **Export .bin** writes the binary records, retaining extra flags and padding.
- **V5 and V5.02** — each example assumes the octave toggle starts off. For IDs 96–127, switch it on once. Toggle it off again before using the lower range. The second NOTE operand is a duration code.

Cassette export saves the selected ROM and mapping paths along with the files. Open **Audition & channel priority** for driver slots, audition voice, attenuation and effect tests.

### Inspect a sequence binary

Choose **☰ → Import → CPS1 Sequence Binary…**. Select the driver revision and enter the Z80 address of byte zero (Base) and the address of the 25-byte song header (Header). Both fields use hex. For a header six bytes into a window starting at `$5000`, use `$5006`. The window must fit in the 16-bit address space. Use the menu for this operation. Dropping a raw .bin into Files still targets the sample bank importer.

To try it without a game ROM, run this from the repository root to create a new file from the original duet. Select 4.25 and use `$4000` for both addresses.

```sh
node --input-type=module <<'JS'
import {readFileSync, writeFileSync} from 'node:fs';
import {assembleSong} from './docs/synth-cps1/sequencer/assembler.js';
const source = readFileSync('docs/synth-cps1/sequencer/duet.seq', 'utf8');
writeFileSync('duet.bin', assembleSong(source, {version:'4.25', base:0x4000}), {flag:'wx'});
JS
```

The file opens read-only under **Files → sequences/**. Import never starts playback. Cassette export includes the original bytes, revision and addresses. To try another mapping, import the file again. Select instrument and sample banks separately. A VGM register log cannot supply a sequence header.

In **Disassembly** or **Hex**, choose **Follow** to select a track. Before playback the marker indicates its entry. Follow FM1 in the duet and step through INSTR at `$4019`, GATE at `$401B` and NOTE at `$401D`. While waiting, the highlight stays on NOTE and **Next** shows `$401E`, the PC in the track monitor. Pause to inspect the last instruction of a tick or use Step instruction for individual changes. Binary event and register links jump to the responsible instruction.

For mapped 2.00 and 4.25 binaries above $7FFF, **$F004** beside the PC shows the projected Z80 program bank for the highlighted bytes. Hover over it to see each address in the $8000–$BFFF window. For example, 4.25 INSTR at $BFFF reads the operand at bank 1, $8000. The [1941 probe](VERIFICATION.md#z80-program-bank-boundary) observed a return to bank 0 after one upper-bank byte. Playback and Hex follow these [banked reads](VERIFICATION.md#banked-branches). A 1941 GOTO at $BFFF needs bytes at $BFFF, $C000 and $8001. Include the lower window in the imported image. On an untaken LOOP or LOOP_BREAK, Hex highlights just the two fetched bytes. The listing retains the encoded destination and export preserves the original file. This indicator does not change the ADPCM sample bank.

Disassembly follows reachable branches and labels shared entries. Hex includes padding and unused bytes. Invalid headers are rejected. Reachable unknown or truncated instructions, overlaps and invalid destinations restrict the binary to inspection. The importer assumes a single supplied address window and does not scan a game ROM or emulate bank switching.

### Export a sequence and register trace

Select a score, then open **☰ → Export**.

- **Sequence Binary…** assembles the current text including unsaved edits at `$4000`. For binary input it saves the entire original address window, including any unused bytes.
- **Sequence + Register Trace…** creates a ZIP containing `sequence.bin`, `trace.json` and `config.json`. Select 1–4096 ticks starting at tick 0. The default is 256. An earlier END shortens the window. Use a smaller window if the preview reaches 100,000 instructions or 50,000 writes.

Export runs a separate preview with the current driver, mapping, tables, sample bank, OKI voice and attenuation. It leaves playback and the PC unchanged. Timing uses the selected driver clock (see `trace.timerHz`), initial tempo 32 and timestamps in 44,100 Hz units. Each write includes its tick, slot, instruction PC and mnemonic. The trace omits manual stop commands, pauses and browser scheduling delays. An empty write window, interpreter fault or suspended tempo before the requested end produces an error.

For 5.00 and 5.02 with **Driver slots**, the OKI select and start bytes
are [26 clocks apart](VERIFICATION.md#oki-command-spacing-and-delayed-scans-in-500-and-502).
At 44.1 kHz they can appear on the same sample or on adjacent samples.
The preview uses regular polls even when a busy Z80 would skip some.

To reproduce the duet, select `duet.seq`, driver 4.25 and the default banks. Export the ZIP, extract it to `/tmp/duet` and run from the repository root.

```sh
node scripts/compare_cps1_sequence.mjs /tmp/duet/trace.json /tmp/duet/config.json
```

The config records SHA-256 fingerprints. For custom inputs add local file paths under `fmInstrumentTable`, `okiInstrumentTable` or `sampleBank` relative to config.json. For the OKI instrument table use the same loaded slice (up to 512 bytes). A null OKI table disables it. The ZIP excludes separate bank files. It includes the complete sequence image and the values written to the chips, so keep private inputs and their exports local.

### JavaScript in Code

`cps1.sequence.build()` assembles score bytes. `create()` and `load()` return a `Cps1Sequencer` that holds playback state and the register trace. The examples assign it to a local variable named `seq`. Existing scripts can keep their own variable names.

Open [examples/sequence.js](../examples/sequence.js) and press Run. The example loads the current Files text, including unsaved edits. Look in the browser console for the state and trace.

```js
const seq = await cps1.sequence.load('/sequences/duet.seq');
await seq.play();
await sleep(0.45);
seq.pause();
console.log(seq.getState().tracks.FM1);
await seq.step();
console.table(seq.getTrace());
seq.resume();
```

Build an original song image with the same assembler used by the Sequencer editor. Each key selects a track slot. Each array is one instruction or label.

```js
const bytes = cps1.sequence.build({
  FM1: [['INSTR', 0], ['riff:'], ['NOTE', 13, 1], ['LOOP', 0, 1, 'riff'], ['END']],
  OKI1: [['REST', 1], ['INSTR', 1], ['NOTE', 12, 1], ['END']]
});
const seq = await cps1.sequence.load(bytes);
await seq.play();
```

- `build` also accepts a complete score string. `create(sourceOrBytes, options)` returns a player synchronously. `load(pathOrBytes, options)` resolves Files paths asynchronously. Supply a mapped song image as a Uint8Array with the same version and base used for assembly. Defaults are version `'4.25'`, base 0x4000 and headerAddress equal to base.
- Use raw FM records for the selected revision (2.00 through 5.02) in `fmInstrumentTable`. The `okiInstrumentTable` option uses V4.25 records. `sampleBank` accepts a sample ROM as a Uint8Array or, with load, a Files bank path. The defaults are the original duet banks, OKI voice 1 and attenuation 1. Use `voice` (1–4) and `attenuation` (0–15) to change audition routing. These settings are independent of the Sequencer panel.
- During normal Sequencer and Code playback, [END lets active MSM6295 samples finish](VERIFICATION.md#adpcm-track-end-and-one-shot-tails). A sequencer can report `ended` while the last sample is still audible. In 2.00, 3.50 and 4.25 driver mode, [looping effects continue after END](VERIFICATION.md#looping-effects-after-music-end). Use Stop effects or `seq.stopEffects()` to silence them. Stop, reset or starting another song on the same player cuts the tail. Manual stepping still silences the audition at the end.
- Await `play()` to start. Playback continues after the script returns. One Code sequencer can be active at a time. `pause()` freezes both chip renderers. `await seq.step()` advances one logical tick across all tracks while paused or idle. The paused renderers remain frozen until `resume()`. Step returns null at end. `stop()` silences the player and preserves inspection data until the next start. `reset()` also clears the trace and rewinds. The Code Stop button ends the worker.
- `getState()` snapshots the score and transport. `getTrace()` returns up to 1024 recent groups of FM writes and OKI commands with their tick, nominal elapsed milliseconds (`timeMs`), slot, PC and mnemonic. Pause and manual step time do not contribute to `timeMs`. It excludes transport cleanup. This is a trace of the preview engine. Timing uses the same approximate audition clock as the panel. Original driver IRQ timing remains open.

### Magic Sword 3.50 operator levels

Choose driver 3.50 and `/fm-tables/sine-pair.json`. For this exercise, edit
`/presets/sequence/sine-pair/0.fm.json` directly and set OP1 Bias weight to 7.
Step through the
two attacks and compare register $60. The same pitch and patch give
TL 35 then 8. Lower TL means louder output.

```text
TRACK FM1
INSTR 0
OCTAVE 3
TL_BIAS 0
NOTE 13, 3
TL_BIAS 127
NOTE 13, 3
END
```

For 3.50 only, add `PRIORITY 1` above the first TRACK to try the effect
path. The same example now gives TL 31 then 4. The directive sets the
song header byte. Zero (default) selects music and 1–127 select effects.
A MASTER_VOL command affects subsequent carrier levels across the tracks
of this score. See [the measured offsets](VERIFICATION.md#magic-sword-350-master-volume).
The preview runs one score at a time.

Restore OP1 Bias weight to 0 afterwards. The edit is shared with V4.25. See the
[Z80 comparison](VERIFICATION.md#magic-sword-350-attack-levels).

### SF2CE 4.25 operator levels

On an FM track, compare `TL_BIAS 0` and `TL_BIAS 127` before two identical
notes. Use a 4.25 patch with nonzero operator weights. A zero weight
leaves that operator unchanged. The default is 127. The command changes
the next NOTE calculation and persists until overwritten. Inspect
`tracks.FM1.tlBias` and the NOTE writes to $60/$68/$70/$78. OKI consumes
the byte without applying an FM bias. See [measurements](VERIFICATION.md#sf2ce-operator-level-bias).

### Play software vibrato in 5.00 and 5.02

Select either driver and step through this original example in Tracks.

```text
TRACK FM1
INSTR 0
OCTAVE 3
VIB_DEPTH 54
VIB_RATE 12
VIB_FLAGS 1
SKIP_1C $17
NOTE 13, 1
NOTE 13, 1
REST 1
END
```

The monitor shows the depth index, phase increment and flag latch.
The first $17 is skipped data. Step by tick to see Vibrato rows with KC and
KF writes between attacks. Try VIB_FLAGS 0 to keep the phase on retrigger.
Tracks shows the command latch, not the running quadrant.
In 3.50, TL_BIAS stores the operand and $1B–$1F are outside the table.
See [driver checks](VERIFICATION.md#upper-control-tables-in-350-500-and-502).

### OKI music in 5.00 and 5.02

Choose **5.00** or **5.02**, enable **Driver slots** and keep the
`/banks/duet.rom` sample bank. Try the kick (phrase 11) on two slots.

```text
TRACK OKI1
  TEMPO 256
  VOL 8
  NOTE 12, 1
  NOTE 12, 1
  END
TRACK OKI2
  VOL 7
  NOTE 12, 1
  END
```

In Code pass `{version:'5.02', okiMode:'driver'}`. Use VOL 0–8.
Zero still triggers a sample. Larger values can select additional slots.
**Queued** and `getTrace()` show start requests. Export the register
trace to inspect the actual command order in offline chip replay,
including stops before retriggers. The preview polls every 2 ms.
See [MAME comparison and timing limits](VERIFICATION.md#oki-music-slots-in-500-and-502).

### Trigger an effect over 5.x music

Enable **Driver slots** in 5.00 or 5.02. Play or step the example above,
choose **Effect voice** 1 and **Effect sample** #1, set priority 6,
check **Loop** and press **Trigger**. Try #2 at priority 5, then 6.
The owner readout stays on #1 at 5 and switches to #2 at 6.
**Stop effects** releases the effect slots. BGM can reclaim each slot
on the next NOTE. Missed notes are discarded.

```js
const seq = cps1.sequence.create({
  OKI1: [['VOL', 8], ['NOTE', 12, 1], ['END']]
}, {version: '5.02', okiMode: 'driver'});
await seq.step();
seq.effect(1, 1, {priority: 6, loop: true, attenuation: 2});
await sleep(0.5);
console.log(seq.getState().effects5);
seq.stopEffects(1);
```

In 5.x, true from `effect()` means the request was queued. The audio
worklet decides ownership. Read `effects5` after the asynchronous reply
for the owners and their requested settings. Pause freezes audio and
polling. The preview stops direct effects at song END and lets BGM
samples finish. Explicit Stop cuts all voices. These transport choices
are separate from [measured priority behavior](VERIFICATION.md#direct-oki-effect-priority-in-500-and-502).
Code trace records requests even if a higher priority effect wins.
Offline export replays the score without interactive triggers.

### Play an FM or OKI effect sequence over BGM

In **5.00** or **5.02**, turn on **Driver slots** and start a song.
Under **Effect sequence**, select [mixed-hit.seq](mixed-hit.seq), [fm-hit.seq](fm-hit.seq) or
[oki-hit.seq](oki-hit.seq) and press **Trigger sequence**. New cassettes
include both examples. In an existing cassette, create a sequence from
either example. Both chips can appear in one score. The sequence specifies
voice, volume and rhythm. Use the adjacent priority field (1–127).
**Stop effects** releases the slots. A rest keeps the slot reserved.

Code can trigger a sequence on a running 5.x driver song.

```js
seq.triggerSequence({
  OKI1: [['TEMPO', 64], ['VOL', 8], ['NOTE', 2, 2],
         ['REST', 1], ['VOL', 6], ['NOTE', 3, 2], ['END']]
}, 6);
```

The first argument also accepts sequence text or a complete Uint8Array
song image. Priority defaults to the nonzero header value or 1.
Read `seq.getState().effects5` for owners and their latest instruction
PC. The four effect tracks share a tempo separate from music. Higher
or equal priority can replace individual tracks. Music keeps advancing
and can take the slot on the same update as effect END.

For OKI1–4 use populated phrases and VOL 0–8. See the
[OKI comparison](VERIFICATION.md#paired-oki-music-and-effect-sequences-in-500-and-502).

For FM1–8 use the song's FM table. Select INSTR before NOTE and use
VOL 0–127. Try this with the example table and bass-and-drums.seq.

```js
seq.triggerSequence({
  FM1: [['TEMPO', 48], ['INSTR', 1], ['VOL', 100], ['GATE', 192],
        ['OCTAVE', 4], ['NOTE', 13, 2], ['NOTE', 8, 2], ['END']]
}, 6);
```

Inspect `seq.getState().fmEffects5` for active channels, priorities
and PCs. BGM changes to the borrowed channel's instrument are remembered.
END restores the latest instrument. The next BGM attack supplies levels
and Key On. Use `seq.stopEffects()` to release both kinds of effects.
A numbered stop targets an OKI slot only.

Use finite sequences of at most 4096 expanded instructions per trigger.
Shared LFO patches, global transpose, slides
and vibrato in FM effects are unsupported. In mixed-hit.seq, FM1 sets TEMPO 48
and OKI1 doubles the tempo on its second note. Both follow the same
effect tempo in FM1–8 then OKI1–4 order. Use an explicit initial TEMPO.
If FM1 has priority 7 and OKI1 has priority 6, triggering another
FM1 + OKI1 effect at priority 6 restarts only OKI1. Its TEMPO changes
also affect the continuing FM1. Commands on the rejected FM1 track do
not run. See [overlapping sequences](VERIFICATION.md#overlapping-priority-sequences-in-500-and-502).
A direct OKI effect (`seq.effect` or **Trigger**) at equal or higher
priority replaces that voice's sequence. Its pending TEMPO commands
are discarded. The FM track continues. A lower priority direct request
leaves the sequence running. See [direct interruption](VERIFICATION.md#direct-oki-interruption-of-a-mixed-sequence).
The audio processors run separately, so the preview does not guarantee
sample alignment. See the [mixed probe](VERIFICATION.md#mixed-priority-effects-in-500-and-502). See the [FM comparison](VERIFICATION.md#paired-fm-music-and-effect-sequences-in-500-and-502)
for timing limits.

### 1941 2.00 driver slots

In 2.00, step through `SKIP_BYTE $17` followed by `END`. The PC advances
two bytes before the track ends. The first $17 is data. This profile
rejects `MASTER_VOL` and stops at raw $1A–$1F. See the
[1941 dispatch measurements](VERIFICATION.md#1941-opcode-table-boundary).

Select **2.00**, enable **Driver slots** and step through the duet.
At tick 3 OKI1 sends Stop $08. The next driver update sends $81 $10.
The trace labels this **OKI start** and links back to the NOTE. In Code use
`{version:'2.00', okiMode:'driver'}` with create or load. Step can cross
multiple driver updates. Check `timeMs` to see the timing within the step.

For ordinary single-voice attacks use **VOL 0–8**, where 8 is loudest.
Higher operands can select additional voices. For example VOL 9 produces
trigger $FF. The trace displays the requested voice mask and attenuation.
See [the 1941 comparison](VERIFICATION.md#1941-oki-volume-and-start-delay).
This mode uses INSTR as the phrase number. Manual voice and attenuation
controls remain available with Driver slots off. To try [1941 effects](VERIFICATION.md#1941-interactive-effects),
enable **Driver slots** with **2.00** selected and press **Step tick** or
**Play**. Choose an effect voice, sample, priority and attenuation. Enable
**Loop** and press **Trigger**. Trigger a higher-priority one-shot on the
same voice to hear the loop restart when the one-shot finishes. **Stop
effects** releases the owned voices. **Stop selected voice** is a Tetorica
audition control. Fade remains specific to 4.25.

The Code example below also works with `version:'2.00'`. Priority 0 can
trigger a sample on a free slot but cannot reserve it against music or
keep it looping. An accepted effect cancels a pending music start on that
voice. Inspect `seq.getState().oki.effectMask` for ownership and
`seq.getTrace()` for the actual command bytes. The 4.25 retry described
below does not run on 2.00.

In 2.00, Sequencer and Code use the audio clock for repeated starts and for
[resuming the saved loop](VERIFICATION.md#1941-browser-effect-handoff) after
a higher-priority one-shot. Try a priority 2 loop followed by a priority 5
one-shot on the same voice. The loop starts again from its beginning. You
can also request a priority 3 loop while the one-shot plays. It replaces the
saved priority 2 loop without cutting off the one-shot. The owner display
and Code state follow the next audio report.

### Magic Sword 3.50 driver slots

Choose **3.50**, **Driver slots** and the example sample bank. Use **Step tick**
to send the combined stop and repeated starts. Step instruction sends only
the slots reached in that step. Code uses `{version:'3.50',okiMode:'driver'}`.

```text
TRACK OKI3
INSTR 1
VOL 8
NOTE 1, 1
VOL 0
NOTE 1, 1
END
```

The first attack sends $20 then $81 $41 twice. The music master adds one
attenuation step. The second attack would reach 9 so it sends nothing,
leaving any remaining tail alone. Add `PRIORITY 1` before TRACK and both
notes start, with attenuation 0 and 8. Turn Driver slots off to audition
through the manual voice and attenuation controls instead.

To try a direct effect over BGM, enable Driver slots, press Step tick,
select Effect voice 3 and sample 1, then check Loop and press Trigger.
Try a higher Priority with Loop unchecked. The saved loop returns after
the one-shot. Stop effects releases the slot. The next music NOTE can
then claim it. Code exposes the same controls via `seq.effect(3,1,
{priority:4,loop:true})` and `seq.stopEffects(3)`. This priority belongs
to one OKI slot, independently of the song header. Fades remain unavailable.
See [direct effect ownership](VERIFICATION.md#magic-sword-350-direct-effects).
See the [3.50 OKI measurements](VERIFICATION.md#magic-sword-350-oki-starts).

### SF2CE 4.25 driver slots

Select **4.25**, enable **Driver slots** and press **Step tick** on the duet.
Choose effect voice 1, sample 11, priority 1 and **Loop**, then press **Trigger**.
Step through tick 3. The effect owns V1, so the music skips its OKI1 note.
**Stop effects** frees all effect slots. A missed note stays silent until the
next eligible attack. **Stop selected voice** also works on a music slot.
Changing modes resets playback. Manual routing remains the default.

A [tied NOTE blocked by an effect](VERIFICATION.md#oki-tie-during-effect-ownership) still arms the next tie. For example, if the effect blocks a tied note at tick 9 and ends before tick 12, the music can stay silent until tick 15. In Code, `seq.getTrace()` distinguishes `NOTE skipped · effect` at 9 from `NOTE skipped · tie` at 12. Neither sends an OKI command. A tie does not restart the old sample.

In Code, the same experiment uses the built-in kit and one physical voice.

```js
const seq = cps1.sequence.create({
  OKI1: [['REST', 1], ['INSTR', 1], ['NOTE', 12, 1], ['NOTE', 12, 1], ['END']]
}, {version:'4.25', okiMode:'driver'});
await seq.step();
seq.effect(1, 11, {priority:1, loop:true});
for (let i = 0; i < 3; i++) await seq.step();
console.log(seq.getState().oki, seq.getTrace());
seq.stopEffects();
await seq.play();
```

- OKI1–4 use V1–4 respectively. **Effect attenuation** applies to manual
  effect triggers. BGM uses the score's [VOL and MASTER_VOL](VERIFICATION.md#sf2ce-oki-volume).
  With no MASTER_VOL, try `VOL 8` (loudest), `VOL 4` and `VOL 0`
  (quietest accepted attack) before successive notes. A larger operand can
  skip a note without cutting off the previous sample. Inspect
  `okiAttenuation` on the NOTE returned by step (null means skipped by level).
- Call `effect(voice, phrase, {priority, loop, attenuation})` on an active sequencer.
  Defaults are priority 1, one shot, and the sequencer's attenuation. A true result
  means the start was sent. A lower-priority loop may be saved for later.
  A higher-priority one-shot can interrupt a loop. Priority zero never repeats.
- `stopEffects()` uses the ownership mask. `stopEffects(voice)` targets one
  physical slot and retains priority on V3/V4. Transport Stop resets all slots.
  After music END in 4.25, if the first restart pair has already reached
  the chip, Stop effects and `stopEffects()` let the [pending retry](VERIFICATION.md#sf2ce-stop-inside-the-retry-window)
  finish before stopping the group. Other voices found idle in the
  [same scan](VERIFICATION.md#sf2ce-group-stop-during-simultaneous-returns)
  also complete their starts and retries. The worklet estimates the
  [stop time from the next poll](VERIFICATION.md#sf2ce-group-stop-delay-by-slot).
  Individual stops remain immediate.
- `getState().oki` exposes busyMask, effectMask and four slots with active
  and saved effects. Bit 0 is V1. In Sequencer and Code the worklet restarts
  saved loops on the audio clock and reports the restored owner. For 4.25
  it skips the first scan after a start and sends the retry about 0.20 ms
  after each automatic restart. See [SF2CE loop timing](VERIFICATION.md#sf2ce-browser-loop-timing).
  `savedBusyMask` holds the BGM stop decision snapshot for the current score
  tick, even across Step instruction calls. A second select/trigger pair appears
  as **OKI retry** after the odd FM slot. It uses the same source PC and
  consumes no additional score instruction. The chip ignores busy starts.
  Both requests retain their score timestamp in the trace. The audio worklet
  [delays the retry](VERIFICATION.md#sf2ce-initial-and-music-retry-timing)
  and the next voice according to intervening FM writes and
  [skipped OKI slots](VERIFICATION.md#sf2ce-skipped-oki-slots), including
  [REST, Tie and effect ownership](VERIFICATION.md#sf2ce-active-oki-tracks). A busy
  BGM voice receives [Stop before restart](VERIFICATION.md#sf2ce-stop-before-bgm-restart).
  [Timer service](VERIFICATION.md#sf2ce-mixed-commands-and-timer-phase) is estimated within each batch, including
  [startup load](VERIFICATION.md#sf2ce-startup-phase) for dense FM setups and
  [polling between regular attacks](VERIFICATION.md#sf2ce-polling-between-attacks) at [fixed tempos from 96 to 256](VERIFICATION.md#sf2ce-polling-at-different-tempos)
  and on [mid-song TEMPO writes before NOTE](VERIFICATION.md#sf2ce-tempo-writes-before-note).
  [Per-channel GATE settings](VERIFICATION.md#sf2ce-gate-work-between-oki-writes) affect the spacing of OKI writes. The estimate also covers
  [variable note durations and mid-song GATE writes](VERIFICATION.md#sf2ce-variable-note-durations) when tracks attack together.
  [Alternate duration tables](VERIFICATION.md#sf2ce-alternate-duration-tables) include triplets and one-shot dotted notes.
  In SF2CE, NEXT_TABLE selectors 1 and 7 resume the track on the next
  [driver update](VERIFICATION.md#sf2ce-zero-waits), even within the same tick.
  [Independent rhythms](VERIFICATION.md#sf2ce-independent-fm-and-oki-rhythms) also account for a held FM note or a release between the OKI start and retry.
  [Four independent OKI tracks](VERIFICATION.md#sf2ce-four-independent-oki-tracks) include waiting FM slots between voices even when they send no register writes.
  [Busy restart tests](VERIFICATION.md#sf2ce-independent-busy-restarts) compare per-voice Stop masks for long and mixed-length samples.
  [One-shot effects](VERIFICATION.md#sf2ce-one-shot-effects-over-independent-tracks) suppress notes on their own voice. BGM resumes on the next scheduled note after release.
  [Interrupted loops](VERIFICATION.md#sf2ce-interrupted-loops-over-independent-tracks) restart the saved phrase from the beginning when a higher-priority one-shot ends.
  [Competing loops](VERIFICATION.md#sf2ce-competing-loops-during-interruption) can replace the saved phrase without interrupting the active one-shot.
  [Simultaneous returns](VERIFICATION.md#sf2ce-simultaneous-loop-returns) resume in voice order with 468 extra clocks per earlier start in the scan.
  A short sample can finish and play
  again during that interval.
  Trace entries for effects use the latest score time and a null PC.
- Export and CLI replay use the selected routing and sample lengths at 1 MHz
  divided by 132. The exported score trace excludes interactive effects.
  See [verification limits](VERIFICATION.md#driver-slots-in-the-preview).

### BGM tempo adjustment in 5.00 and 5.02

In Code, use the host command $FA on a sequencer created with
`okiMode: 'driver'`. The argument is an unsigned byte, independent of
the track's TEMPO operand. For example, 13 adds 44 units per update.

```js
const seq = cps1.sequence.create(`TRACK FM1
TEMPO 100
INSTR 0
VOL 100
NOTE 13, 4
REST 3
END`, {version:'5.02', okiMode:'driver'});
seq.setTempoAdjust(13);
await seq.play();
```

Read `seq.getState().musicTempo5` for `raw`, `adjust`, `offset` and
`effective`. Once TEMPO 100 executes, these are 100, 13, 44 and 144.
Later TEMPO commands preserve the offset. Call `seq.setTempoAdjust(0)`
to clear it. Reset also clears it. During Code playback the next music
pass uses the new adjustment for both chips. Even at TEMPO 0, a positive
offset can advance the countdown without resetting the song. Clearing
the offset then holds the countdown again. Previously queued audio keeps
its original timing. Manual stepping and offline export retain their
existing tick scheduling. [Measurements](VERIFICATION.md#music-tempo-adjustment-fa).

### BGM fades in 5.00 and 5.02

Select **Driver slots** and play or step a sequence with repeated notes.
Set speed to 255, click **Fade out**, then **Fade in** to reverse.
The gain readout applies to subsequent attacks. Held notes and direct
effects keep their current level. A full sweep takes about 2.06 seconds
at the preview clock. At speed 0, Fade in holds the gain and Fade out
sets it to zero on the next update.

In Code, call `seq.fade(0xf9, 255)` for fade-out or
`seq.fade(0xf8, 128)` for fade-in after playback has started.
Read `seq.getState().fade.gain` for the multiplier in units of 1/256.
These are host commands. The sequence editor uses the track command
table. See [Z80 measurements](VERIFICATION.md#host-fades-in-500-and-502).

### SF2CE 4.25 playback fades in Sequencer

Select **4.25** and enable **Driver slots**. Press **Step tick** or **Play**
to initialize the chips. Set **Fade speed** (1–255) and press **Fade out**
($F9) or **Fade in** ($F8). The slider sets the next command's speed.
The readout shows the latched direction and speed, then the FM and OKI
attenuation applied to new notes. Larger attenuation means quieter notes.

Reverse direction to change a running fade, or use **Clear fade** to
clear the latch and attenuation before repeating the same direction.
A new fade-in from idle silences and restores FM and stops OKI music
while preserving effect slots. Open **Register** to inspect both batches.
Pause holds driver time. Stop resets the latch. These controls use the
same driver model as Code and do not add instructions to the sequence.

### SF2CE 4.25 playback fades in Code

Start or step a 4.25 song in Driver slots mode before calling `seq.fade`.
Use $F9 to fade out and $F8 to fade in. Speed 1–255 advances the driver
phase by that amount per update. Zero clears the fade. Larger values
advance faster. The following example reverses direction during playback.

```js
const seq = cps1.sequence.create({
  FM1: [['TEMPO',256],['INSTR',0],['riff:'],['NOTE',13,1],['NOTE',17,1],['GOTO','riff']]
}, {version:'4.25', okiMode:'driver'});
await seq.play();
seq.fade(0xf9, 255);
await sleep(1);
seq.fade(0xf8, 128);
console.log(seq.getState().fade);
await sleep(2);
seq.stop();
```

A repeated direction keeps the previous speed. A reversal changes speed
and preserves the current level until the next update. A fresh $F8 also
silences FM channels, restores loaded patches and stops OKI music slots.
Looping effects retain their slots. The attenuation changes subsequent
notes. Neither the browser Master slider nor the score bytes change.
The API accepts commands at the last processed driver boundary. During a
pause a command can change the state, but time advances only when stepping
or playing. See [direction and effect tests](VERIFICATION.md#sf2ce-fade-direction-and-effects).

### SF2CE 4.25 fade state

Use `cps1.sequence.fadeState425(command, speed, updates)` in Code to
inspect a fresh $F8 fade-in or $F9 fade-out from idle. Speed is a byte.
Count driver updates since acceptance, independent of score ticks.
The helper returns a snapshot without changing playback.

```js
const fade = cps1.sequence.fadeState425(0xf9, 255, 71);
// {active: true, phase: 18106, fm: 35, oki: 8}
```

FM and OKI values are attenuation offsets. Larger values make subsequent
notes quieter. These [sound latch commands](VERIFICATION.md#sf2ce-sound-latch-fades)
are separate from MASTER_VOL in a sequence.

### SF2CE 4.25 OKI stop byte

`cps1.sequence.okiStop425(control, effectMask)` computes the OKI write for $F2 (stop effects) or $F7 (stop music). Supply the four ownership bits, V1 at bit 0 through V4 at bit 3. Keep the mask in your script. The chip's busy bits can differ [near the end of a sample](VERIFICATION.md#sf2ce-stop-decisions-near-a-one-shot-end).

```js
const effects = 0b0101; // V1 and V3
const command = cps1.sequence.okiStop425(0xf2, effects); // 0x28
if (command !== null) oki.write(command);
```

The helper returns null for an empty target set. Only the explicit write affects the chip. This example does not stop FM tracks, update ownership or prevent future triggers.

### Step instruction

In Sequencer, open `duet.seq` and press Stop to rewind. Press **Step instruction** three times. With driver 4.25, tick 0 runs OKI1 REST, FM1 INSTR and FM1 NOTE in that order. The next press advances to OKI1 INSTR on tick 3. The register monitor still credits the intervening Key Off to tick 2. Manual stepping skips the elapsed listening time.

```js
const seq = await cps1.sequence.load('/sequences/duet.seq');
const frame = await seq.stepInstruction();
console.log(frame.instructions[0].pc, frame.tickComplete);
console.log(seq.getState().tracks.FM1.pc); // next PC
await seq.step(); // finish tick 0
await seq.play();
```

Each press executes one CPS1 score opcode across the active tracks. A single opcode can generate many register writes. This does not step Z80 machine instructions. While playing, pause first. A partial tick returns `tickComplete: false`. Step tick, Play or Resume finishes the remaining instructions before advancing time. The instruction limit applies across all steps within a tick. After END on all tracks the next step returns null.

### Monaco editing

Press Ctrl+Space for instructions. After `TRACK` the editor lists unused slots. After `GOTO` or the final comma of `LOOP` and `LOOP_BREAK`, it lists labels from the current track. Type `INSTR ` to inspect FM algorithms and feedback in all five profiles, and OKI phrase numbers in 4.25. The OKI sample bank determines whether a phrase is playable.

Hover over an instruction for its operand ranges and audition behavior. A space or comma opens parameter help. Red underlines identify the first assembler error. Editing the source or changing the driver revision runs validation again. The fallback text area still checks assembly on Play or Step.

Try these scores with V4.25 and the example banks.

- [duet.seq](duet.seq) plays an FM note and adds the kick on its repeat.
- [bass-and-drums.seq](bass-and-drums.seq) runs two loops together, alternating kick and snare using INSTR.
- [fm-bend.seq](fm-bend.seq) holds one note and changes KC/KF with BEND. It sets VOL 127 explicitly because the 5.00 and 5.02 profiles start FM tracks at zero volume.

In **Synth**, choose **Sequencer** between Keyboard and Code to keep chip controls above the score. In **Code**, it is beside the JavaScript tab. The dedicated **Sequencer** workspace puts the score first and places the JavaScript **Code** tab immediately after **Keyboard**. Open it to edit scripts without switching workspace modes. All three share the draft, audition and playhead. A held note can continue sounding when switching tabs. Use Stop to silence it.

Choose **Editor** to write a score, **Disassembly** for the linear instruction listing after the song header, or **Hex** for the full assembled bytes. Both views work before playback. Selecting a source line in the trace or register history returns to Editor.

**Step tick** executes all ready tracks for one score tick. The trace shows the slot, PC, source line and instruction in execution order. Select a line number to locate it in the editor. Stop, editing the source, or changing the driver revision rewinds execution; switching workspace modes preserves the current session. The sequence picker and Files share the same editable .seq files. The **Chip writes / reason** column lists the KC, KF and Key On register/value pairs generated for a plain FM note. They are available to JavaScript as `frame.instructions[i].fmPreview.writes`. For 2.00, 3.50 and 4.25, **Gate end** shows each Key Off, including repeated writes between ticks. Hover over the tick in the register history to see the scheduled time. Manual steps collect intervening writes in time order. Its PC and line link point to the originating NOTE, and the note's starting tick distinguishes repeats of the same line. Play advances the same ticks automatically. Pause freezes the sequencer’s FM and OKI renderers and retains the time left until the next scheduled update. Resume continues the interval. Stop silences both and rewinds.

The preview interprets the packed note, octave and signed transposes, then uses the Synth's OPM pitch encoder at nominal tuning. A loaded V4.25 record supplies its signed transpose and key mask. Without a mapped record the pitch preview uses zero instrument transpose and four enabled operators. V2.00 writes TL on VOL and INSTR. V4.25 applies VOL and the [shared MASTER_VOL](VERIFICATION.md#sf2ce-fm-master-volume) on NOTE. With MASTER_VOL 64 instead of 127, carrier TL increases by 63 up to a ceiling of 127. Modulators keep their levels. Held notes keep their previous TL. Exact sub-tick timing remains open. For unsupported revision and pitch combinations, the column gives the reason for omitting the preview. [Reference capture and comparison](VERIFICATION.md#fm-note-register-preview)

Select **Synth | Sequencer | Code**. The Sequencer design follows Tetorica MP2K's text editor: one instruction per line, comma-separated operands, labels ending in a colon and comments starting with two semicolons. The score assembles to CPS1 bytes. JavaScript remains available in Code.

Source for an original FM phrase that the track assembler accepts:

```text
TRACK FM1
phrase:
    INSTR $00
    GATE  255
    NOTE  $01, 3  ;; pitch code 1, duration selector 3
    REST  3
    END
```

`TRACK` optionally identifies the intended FM1–FM8 or OKI1–OKI4 slot. The single-track assembler emits only the track body. Labels and comments occupy no track bytes. In this example the track bytes are `08 00 06 FF 61 60 17`. NOTE and REST each encode one byte. Selector 3 indexes the active duration table. The gate factor determines how long the FM note sounds within that interval.

In the 1941 (2.00) and SF2CE (4.25) profiles, FM tracks [start at GATE 0](VERIFICATION.md#initial-fm-gate-factor). An untied note receives Key Off on the next driver update even if the track waits much longer. Add `GATE 255` before the first NOTE in older scores to keep the former preview timing. The supplied duet and bass examples now specify it explicitly.

VGMTrans dispatches versions 2.00, 3.50, 4.25, 5.00 and 5.02 through its V2 track reader. The most complete audition profile is 4.25. Verification against an identified original driver is still pending. The V2 header reader consumes a flags byte and twelve big-endian track pointers (eight FM, four OKI slots). Zero denotes an unused slot. Through 4.25 pointers use the program address space; 5.00 and 5.02 add the song base. A sliced score therefore needs version and address context. The meaning of header flag bit 7 remains open.

Step instruction shows the score PC, consumed bytes and preview events. Step tick advances the logical score, including ticks with gate releases and no instruction fetch. The timer can require several iterations per tick. Neither step mode executes a Z80 instruction.

## Inspect an OKI phrase

At tick 3 of the duet, OKI1 reads `INSTR 1` and `NOTE 12, 1`. In 2.00 and 3.50 the selected instrument gives phrase 1. In 4.25 the selected program indexes a four-byte instrument record. The built-in `/banks/duet.rom` table maps instrument 1 to phrase 11. In 5.00 and 5.02 the packed note selects the phrase: note code minus one plus the octave offset gives 11. The trace displays `Phrase $0B · Select $8B` for these last three setups.

In the Sequencer, choose **OKI audition voice** and **Attenuation** before stepping a NOTE. The defaults are voice 1 and attenuation code 1. With voice 2 and code 4, tick 3 sends `$8B $24` to a dedicated MSM6295 on the PCM mixer bus. The demo ROM supplies snare (1), closed hat (2), arcade hit (3) and kick (11). Select a ROM from **OKI sample bank** to use a bank from Files at the same hardware phrase numbers. The initial `/banks/duet.rom` bank is independent of the Synth bank. Changing banks rewinds Step and stops the audition. Missing entries show **Phrase 11 · Empty** for phrase 11 and send no start request. **Stop selected voice** addresses just the selected hardware voice. Changing the selection affects subsequent notes. These manual settings apply with **Driver slots** off.

For 4.25 use **OKI instrument table → Load binary…** to open a raw table starting at its first record. The table lives in the driver program image; the separate OKI sample ROM supplies the waveform. The filename identifies the active table. Choose **None** to inspect an unresolved instrument. Choosing a table rewinds the score. Imported tables stay in the page session. In JavaScript pass the bytes as `okiInstrumentTable` to `Cps1Score.fromBinary` or the score constructor. The programmatic default has no table.

Each resolved OKI NOTE exposes `okiPreview.phrase` (1–127) and `okiPreview.selectByte` (the first start-command byte). The decoder leaves unknown or reserved selections unresolved. The [MSM6295 status tests](VERIFICATION.md#msm6295-status-replay-against-mame) cover busy and idle requests. The [PCM tests](VERIFICATION.md#msm6295-attenuation-and-competing-requests) cover all 16 attenuation codes. For [simultaneous attacks](VERIFICATION.md#simultaneous-fm-and-oki-attacks) the offline probe checks per-slot stops, starts and retries. Manual routing retains the selected audition voice and attenuation. The [busy-state experiment](VERIFICATION.md#oki-retries-on-busy-and-idle-voices) shows why a duplicate request can sound again for a short phrase. The [SF2CE stop test](VERIFICATION.md#sf2ce-stop-decision-at-natural-end) shows how an earlier status poll can cause a stop after the phrase has ended. The [SF2CE effect probe](VERIFICATION.md#sf2ce-bgm-and-effect-ownership) checks how a one-shot effect takes a BGM slot and when BGM returns. See the [effect priority table](VERIFICATION.md#sf2ce-effect-priorities-and-restarts) for overlapping effects on one slot, including the different results for equal and higher priorities. The [extended tests](VERIFICATION.md#sf2ce-priority-zero-cancellation-and-three-effects) cover priority zero, three competing effects and stop commands. See [stops during BGM and song changes](VERIFICATION.md#sf2ce-stops-during-bgm-and-song-changes) for effect ownership and priority across songs. The [multiple-owner tests](VERIFICATION.md#sf2ce-stops-with-multiple-effect-owners) cover $F2 and $F7 with two to four effects. The 2.00 and 4.25 BGM level mappings differ. [Format sources](../REFERENCES.md) · [Reference comparison](VERIFICATION.md#oki-phrase-selection)

## Assemble a song

[duet.seq](duet.seq) is an original FM1 and OKI1 score. FM1 repeats a note while OKI1 waits three ticks and enters on the repeat. Both tracks reach END at tick 6. Assemble the full song from the repository root:

```sh
node scripts/assemble_cps1_track.mjs 4.25 0x4000 docs/synth-cps1/sequencer/duet.seq duet.bin --song
```

In JavaScript, pass the same revision and header address to the assembler and loader:

```js
import {assembleSong} from './assembler.js';
import {Cps1Score} from './score.js';

const options = {version: '4.25', base: 0x4000};
const source = await (await fetch('./duet.seq')).text();
const score = Cps1Score.fromBinary(assembleSong(source, options), options);
console.log(score.stepTick()); // tick 0: FM1 INSTR, FM1 NOTE, OKI1 REST
```

Start each section with a unique TRACK slot. Labels belong to their section. The writer emits a zero flag byte, twelve big-endian pointers, and track bodies in source order. Unused slots have zero pointers. Absolute and relative pointer encodings follow the selected revision. Track endings and branches are written exactly as specified in the source; include END where execution should stop.

## Assemble a track

Save the phrase above as `phrase.seq`. Use the same version and Z80 base when moving between text and bytes:

```sh
node scripts/assemble_cps1_track.mjs 4.25 0x4000 phrase.seq phrase.bin
node scripts/disassemble_cps1_track.mjs 4.25 0x4000 phrase.bin --source
```

The [assembler](assembler.js) exports `assembleTrack(source, {version, base})` and returns a Uint8Array. Mnemonics are case-insensitive. Labels are case-sensitive and appear on their own lines. Numbers use decimal, `$hex` or `0xhex`. Byte operands represent raw unsigned values (for example, `$FF` for a signed transpose of −1).

Place `LOOP 0, 2, phrase` before END to branch back using loop slot 0. Through 4.25, LOOP writes a 16-bit absolute target. In [5.00/5.02](VERIFICATION.md#branch-reads-in-350-500-and-502), LOOP uses a signed 16-bit displacement from the end of the instruction. `LOOP.L` remains an alias. From 3.50 onward, a count of zero repeats indefinitely when the counter starts at zero and the branch returns to the same loop. In 2.00 it falls through.

Reassemble older 5.x text scores with labels before re-exporting. Old three-byte LOOP binaries cannot be identified reliably, and manually written numeric addresses may need adjustment. GOTO and LOOP_BREAK take labels or numeric addresses. Unknown bytes can be entered as `DB $1F, $00`. The disassembler’s `--source` output preserves the original bytes, including unknown instructions and truncated tails.

## Step through one track

The [track interpreter](track.js) accepts assembled bytes or a raw track slice. This example runs in an ES module alongside the sequencer files:

```js
import {assembleTrack} from './assembler.js';
import {Cps1Track} from './track.js';

const options = {version: '4.25', base: 0x4000};
const bytes = assembleTrack('GATE 128\nriff:\nNOTE 3, 3\nLOOP 0, 2, riff\nEND', options);
const track = new Cps1Track(bytes, options);
track.stepInstruction(); // GATE
track.stepInstruction(); // NOTE
console.log(track.getState()); // pc 0x4003, wait 12, gate 6
track.advanceTick();     // tick 1, wait 11, gate 5
```

Each instruction step returns the decoded instruction with its original PC and bytes. It returns null while waiting or after END. Each successful tick consumes one score tick; it returns false when an instruction must be fetched or the track has ended. A jump takes exactly one step, including a jump to itself. Unknown or truncated instructions and out-of-slice fetches throw with the revision and PC. State snapshots are independent copies; reset rewinds the track and clears counters.

Wait and gate use the decoder's duration table and integer gate product. Gate is the computed score duration; exact chip key-off timing remains open. Instrument, volume, pitch controls, tempo and global parameters retain their raw operands for inspection. The score runner applies global transpose to the FM note preview in slot order. Play uses the separate audition clock documented below.

## Step FM and OKI tracks together

The [score runner](score.js) takes one to twelve named track slices. Each slice has its own address base. The first call to `stepTick()` dispatches tick 0. Later calls advance all pending waits by one score tick and dispatch the ready tracks. The returned instruction array is in execution order and includes the slot, PC and original bytes.

```js
import {assembleTrack} from './assembler.js';
import {Cps1Score} from './score.js';

const version = '4.25';
const fm = assembleTrack('INSTR 1\nriff:\nNOTE 3, 1\nLOOP 0, 1, riff\nEND', {version, base: 0x4000});
const oki = assembleTrack('REST 2\nNOTE 1, 1\nEND', {version, base: 0x5000});
const score = new Cps1Score([
  {slot: 'FM2', base: 0x4000, bytes: fm},
  {slot: 'OKI1', base: 0x5000, bytes: oki}
], {version});

for (let frame; (frame = score.stepTick()) !== null;) {
  console.log(frame.tick, frame.instructions);
  if (frame.fault) throw Error(frame.fault.message);
}
```

At tick 6 FM2 completes its loop and ends, and OKI1 reaches its note. OKI1 ends at tick 9. The runner drains ready instructions for each slot before visiting the next. Driver 2.00 visits FM1–FM8 then OKI1–OKI4. Driver 4.25 visits OKI1, FM1, FM2, OKI2, FM3, FM4, OKI3, FM5, FM6, OKI4, FM7, FM8. Other revisions provisionally use header order. The last TEMPO executed determines the next increment. For example, if FM8 and OKI1 set different tempos together, OKI1 wins in 2.00 and FM8 wins in 4.25. The header and Track Monitor always list FM first. See [simultaneous TEMPO writes](VERIFICATION.md#simultaneous-tempo-writes). Score ticks have no wall-clock duration here. The per-track operand latches show what the track has read; the audition clock follows TEMPO writes in that slot order.

A tick with only waiting tracks returns an empty instruction array. Gate expiry can still occur on that tick: inspect `frame.gateReleases` for the slot, original `notePc`, starting `noteTick` and register/value pair. During 2.00, 3.50 and 4.25 playback, a release at a tick boundary precedes the instructions of its own slot. For simultaneous retriggers you will see FM1 release and restart before FM2 releases. Instruction stepping keeps later slots pending. For 2.00, 3.50 and 4.25 FM, the logical preview sends Key Off on positive gate expiry and once more on the following tick. GATE 0 releases on the next tick. Use TOGGLE_TIE for legato. See [driver updates](VERIFICATION.md#fm-gate-updates) for timing limits. During portamento, optional `frame.updates` contains Glide events with the originating NOTE PC. On a decode error or a zero-time loop that exhausts the per-tick instruction budget (default 4096), the result retains the completed instructions and reports the slot, PC and cause. After a fault or the last END, further calls return null. Use `getState()` to inspect the tracks or `reset()` to replay.

## Step a song binary

A song with its header and track bytes can be loaded directly. For example, this original song starts both FM1 and OKI1 at score tick zero:

```js
import {Cps1Score} from './score.js';

const bytes = new Uint8Array(29);
bytes.set([0, 25], 1);    // FM1, offset 25 from the song header
bytes.set([0, 27], 17);   // OKI1, offset 27
bytes.set([0x61, 0x17, 0x21, 0x17], 25);
const score = Cps1Score.fromBinary(bytes, {version: '5.00', base: 0x4000});
console.log(score.stepTick().instructions.map(({slot, pc}) => [slot, pc]));
// FM1 at 0x4019, OKI1 at 0x401b
```

`base` maps byte zero to a Z80 address. When the header is inside a larger program image, supply its CPU address as `headerAddress`. For example, an image mapped at 0x6000 with a header at file offset 8 uses `base: 0x6000, headerAddress: 0x6008`. Provide one mapped window (up to 64 KiB). Through 4.25 the pointers contain CPU addresses; in 5.x they are unsigned offsets from the header. A zero pointer disables its slot. Tracks can share code and jump anywhere inside the supplied window. Reset returns each active slot to its own entry.

[readSongHeader](song-header.js) returns the raw flags and each active slot's raw pointer and resolved entry. The loader reports incomplete headers, entries outside the image or inside the header, empty slot tables and unsupported flag bit 7. It expects a known header address and revision; ROM-set recognition and bank mapping are still pending.

## Disassemble a track

Run the CLI on a raw track slice with its driver version and Z80 address. It lists the entire supplied slice in physical byte order, including bytes following END or GOTO. Extract the track from its song header before using this command.

```sh
node scripts/disassemble_cps1_track.mjs 5.00 0x4000 track.bin
```

For input bytes `0E 02 03 17`, version 5.00 produces:

```text
$4000  0E 02 03     LOOP 0, $02, $4000
$4003  17           END
```

In version 4.25 the same four bytes form one loop instruction with absolute destination `$0317`. Unknown instructions retain their bytes as `DB`. A truncated tail is printed with its PC and makes the CLI exit with status 1. The [JavaScript reader](disassembler.js) returns the raw bytes, PC, display operands, resolved 16-bit target and decode status of each row. Targets outside the supplied slice are displayed without following them.

[Opcode survey](OPCODES.md) · [Verification procedure](VERIFICATION.md) · [Work list](TODO.md) · [Sources](../REFERENCES.md)

After each manual step, the **Track monitor** shows the interpreter state for each populated track, including ticks when no instruction is fetched. **Next PC** is the program counter after the step. At End it points just past the final instruction. Wait and Gate count logical score ticks. Each active loop displays its slot number (0–3) and counter byte. In 2.00 it counts up, in 4.25 it counts down. Both drivers share the byte across LOOP instructions using that slot on the same track. LOOP_BREAK exits at raw value 1. The API exposes this byte as `counter` on these profiles. A zero byte has no active entry. The older `remaining` field estimates jumps left if the same LOOP runs again without interference.

With a clear slot, `LOOP 0, 0, phrase` skips the destination in 2.00. In 4.25 it jumps every time and leaves the counter clear. Include a wait or note in a repeating phrase to avoid the instruction limit. The events table below shows the addresses executed during that tick.

**Events this tick** includes the hexadecimal opcode and operand bytes fetched at each PC. A gate release shows a dash in the Bytes column because the counter expired without fetching an instruction. Select **Hex** to inspect the assembled song header and track bodies at their mapped addresses, 16 bytes per row.

**Step tick** auditions FM on the Synth FM mixer bus. Each note starts on its step and stays audible until a later step releases it. Stop, leaving Sequencer, or reaching the end silences the audition. In the driver trace, [FM track END](VERIFICATION.md#tempo-changes-across-loop-breaks-and-fm-track-ends) resets each initialized 2.00 channel separately. In 4.25 a tied final note can reach END without an extra Key Off.

#### Try the hardware LFO

Open **fm-bend.seq** for a sustained phrase, or **duet.seq** for repeated
attacks. Select `vibrato.json` or `tremolo.json` in 4.25, then press **Play**. Choose `sine-pair.json` to hear the original. In 2.00 use the corresponding `.bin` files. No external bank is needed. Both example banks
use a triangle wave at rate $C8. Vibrato changes pitch with PMD 48
and PMS 5. Tremolo changes level with AMD 24, AMS 3 and AM enabled
on all four operators.

**YM2151** shows the shared waveform, rate and depths above the channels.
PMS and AMS are per-channel. The AM column shows enabled operator numbers
in OP1–4 order. A later INSTR can change the shared LFO while another
channel is sounding. Use **Register** to see the actual write order.
The two writes to $19 set different depths. On 4.25, $01 ← 2 then 0
after a key write resets the shared LFO phase when requested by the record.

#### Load an instrument table

In driver **2.00**, use **FM Table → Import .bin…** for a raw slice starting at instrument 0 (32 bytes per entry, up to 256 entries). The two example instruments are original. Step through `INSTR 1`, `VOL 100`, `PAN 192` and inspect the register monitor. Use 64, 128 or 192 to select output bits. Low PAN bits can change the algorithm and feedback. See [1941 FM records](VERIFICATION.md#1941-fm-records). Switching revisions resets an incompatible table selection.

For **5.00 and 5.02**, choose `sine-pair.bin`
or load 1–256 consecutive 32-byte records starting at instrument 0.
The [5.x layout](VERIFICATION.md#fm-instruments-and-levels-in-500-and-502)
places TL in bytes 28–31. A 2.00 table has the same length but a different
layout. Select the matching driver before loading a table.

Try this with either 5.x driver. Set VOL before the first note because
BGM starts at zero. Step through the second VOL and watch the four TL
writes appear on the following NOTE. With instrument 1, the modulator
at $60 stays fixed and the carrier at $70 gets quieter.

```text
TRACK FM1
    TEMPO 48
    INSTR 1
    VOL 127
    OCTAVE 3
    GATE 192
    NOTE 13, 3
    VOL 96
    NOTE 13, 3
    END
```

In driver **4.25**, choose **FM Table**. The example bank has two original voices. **Import .bin…** accepts an extracted table starting at instrument 0, with 1–128 complete 40-byte records. Expand an INSTR event to inspect Algorithm, Feedback and the patch writes. To compare both V4.25 voices on the same note, step through:

```text
TRACK FM1
    INSTR 0
    NOTE 13, 1
    INSTR 1
    NOTE 13, 1
    END
```

The audition applies signed instrument transpose and key-dependent TL at NOTE. The instrument summary displays the key mask and shows On/Off for each parameter slot. Mask bits $08, $20, $10 and $40 select parameter slots 1 through 4 respectively. Mask zero releases the channel. See [hardware LFO measurements](VERIFICATION.md#hardware-lfo-on-instrument-load). Additional key-scaling modes await verification. [Verification](VERIFICATION.md#v425-fm-instrument-table)

In **2.00 (1941)**, step to ticks 0, 3 and 6 to hear left, both and right on a held FM note. PAN 0 mutes both outputs. Keep the lower six bits clear unless you intend to OR them into feedback and algorithm. INSTR replaces these fields while retaining the output selection.

```text
TRACK FM1
    PAN 64
    INSTR 1
    TOGGLE_TIE
    NOTE 13, 1
    PAN 192
    REST 1
    PAN 128
    REST 1
    END
```

In **4.25 (SF2CE)** the same [PAN commands](VERIFICATION.md#fm-pan-on-two-drivers) leave the FM output unchanged. Compare **Pan cmd** in the track view with **LR** in the YM2151 monitor.

In the V4.25 FM audition, play `NOTE 13, 1`, then `VOL 111` and the same NOTE again. VOL stores a track value for the next attack. The first note retains its level. INSTR sets modulation sensitivity before the route and twenty operator settings. Each previewed NOTE writes all four TL values before KC, KF and Key On. Values above 127 retain the previous valid volume. See [NOTE levels](VERIFICATION.md#note-levels) for measured limits.


To hear the [upper pitch boundary](VERIFICATION.md#fm-pitch-range), select the example FM table and try this track with drivers 2.00 and 4.25.

```text
TRACK FM1
TEMPO 256
INSTR 0
OCTAVE 7
GATE 192
NOTE 10, 2
PORTAMENTO 128
TRANSPOSE 5
NOTE 10, 3
END
```

The first note starts at KC $7A. The second rises to $7E in 1941 but descends to $71 in SF2CE. The transpose raises the requested pitch beyond the regular range. SF2CE moves this target down an octave before starting the glide.

In [5.x](VERIFICATION.md#fm-gates-and-slides-in-500-and-502), use GATE 192 for a release three quarters through the remaining wait. GATE 0 disables timed release. A tied NOTE changes pitch without retriggering or resetting vibrato. BEND sets a signed fraction for the next NOTE. PORTAMENTO 64 moves half a semitone per waiting update. The doubled rate wraps to a byte, so 128 turns the glide off. Software vibrato follows the moving pitch.

For 2.00, 3.50 and 4.25 FM, BEND stores a signed byte until the next NOTE. Try [fm-bend.seq](fm-bend.seq). TOGGLE_TIE before a NOTE keeps the next NOTE connected without another Key On. A second TOGGLE_TIE before the last NOTE restores its normal gate. BEND 128 lowers that next pitch by half a semitone. PORTAMENTO 64 moves by half a semitone per waiting driver update. Changing TEMPO changes the number of updates per note. A REST skips the step on its own update, then the remaining glide continues. In 2.00, a new BEND applies to both endpoints on the next NOTE. In 3.50 and 4.25, the start retains the preceding note’s bend. [3.50](VERIFICATION.md#magic-sword-350-fm-pitch) applies a change within the same integer semitone immediately. [Timing examples](VERIFICATION.md#fm-tie-and-glide-timing). A 1941 descending slide can pass its destination and briefly write KC $0F near the [lower boundary](VERIFICATION.md#glide-tempo-and-lower-boundary) before returning to the target. See [driver measurements](VERIFICATION.md#driver-pitch-probes) for version differences.


### Audition clock

In 5.x driver mode, simultaneous FM attacks can delay the first OKI
command. The [startup estimate](VERIFICATION.md#fm-load-before-oki1-in-500-and-502)
covers consecutive FM tracks starting at FM1, optionally loading algorithm
4 or 7 instruments, and consecutive OKI slots starting at OKI1 (VOL + NOTE).
[Busy retriggers](VERIFICATION.md#concurrent-oki-starts-and-retriggers-in-5x)
also account for plain FM notes or matching algorithm 7 reloads.
When six to eight algorithm 7 reloads overrun the track update, the
[next OKI poll](VERIFICATION.md#pending-track-update-after-an-oki-overrun)
includes the estimated wait processing time. Other
layouts retain regular polling. FM register batches still share a timestamp.

Play uses [YM2151 Timer B](VERIFICATION.md#timer-b-and-irq-cadence-in-500-and-502) for 5.00 and 5.02 (about 62.4223 updates per second). Earlier versions retain 62.5 updates per second. Each iteration adds the big-endian TEMPO operand to an accumulator; each 256 units advances one score tick. The audition starts tick 0 immediately and defaults to 32 units per iteration (about 128 ms per tick) until TEMPO is set. TEMPO 0 suspends further clock advances once accumulated ticks are exhausted. Step remains a manual logical tick. Browser timers deliver events on the main thread, so actual audio timing depends on browser load. [Model and verification](VERIFICATION.md#tempo-and-transport-audition)

### Inspect a track and its writes

Open **Track**, then click a slot such as **FM1** or **OKI1**. **Track state** follows that slot until Stop or a score reset. Collapse it to keep just the counters. A dash means unset or inapplicable. Zero is a value. The table shows the remaining gate ticks, while **Gate factor** is the multiplier used at a note.

- On FM, **Octave** shows the separate OCTAVE operand in 2.00, 3.50 and 4.25 and bits 0–2 elsewhere. In these profiles, changing the low bits through NOTE_STATE or LOOP_BREAK leaves the base octave intact. **Octave +2** shows bit 3. **Octave offset** combines both in semitones. **Duration table** is the base table. **Next table** overrides it for one NOTE or REST.
- **Transpose** and **Global cmd** show signed operands from the selected track. **Global FM** shows the current shared transpose used by FM pitch calculations, initially zero. An instruction on another track can change it.
- **Bend raw**, **Portamento**, **Volume**, **Pan cmd**, **TL bias** and **Master cmd** show operand bytes. In particular, MASTER_VOL does not move the browser's Master slider. Master cmd shows the last operand issued by the selected track. All 4.25 tracks share the most recently executed setting.
- **Sent** means the browser posted a register batch or OKI commands to the audio port. A Key Off or muted instrument can still be silent. **No write** explains state changes, waits, and suppressed events. **Preview only** marks calculated register values withheld from the chip. The most recent skipped NOTE for each track remains visible with its tick and source line.

On [1941 and SF2CE OKI tracks](VERIFICATION.md#oki-control-instructions), **Gate** stays blank. The sample plays independently of note length. 1941 stores the octave and gate operands. SF2CE skips them. **Tie** shows the current switch and adds **hold** when the next NOTE will skip retrigger, even after REST. For example, step through this with an instrument mapped to a populated phrase.

```text
TRACK OKI1
    INSTR 1
    TOGGLE_TIE
    NOTE 13, 1
    REST 1
    NOTE 14, 1
    NOTE 15, 1
    END
```

1941 triggers the first and third notes. SF2CE triggers only the first. Check **Last skipped NOTE** for the reason. On 1941, PAN on OKI1–4 can change FM1–4 pitch via KC. The write monitor shows the actual destination.

Try this original score with driver 4.25 and the example FM bank.

```text
TRACK FM1
    MASTER_VOL 0
    OCTAVE 2
    NOTE 13, 1
    INSTR 0
    NOTE 13, 1
    END
```

Press **Step instruction** three times. FM1 now has octave 2 and master operand 0. The first NOTE has a pitch preview but no active patch, so **Register** is empty. Step through INSTR and the next NOTE to see the patch and pitch/key writes. MASTER_VOL 0 leaves the carriers at TL 127. Change it to 127 to hear the attack. The same distinction applies to the Code API. Compare a step's `fmPreview` with `seq.getTrace()` for dispatched groups.

### Inspect playback

Select **Track**, **Register** or **Events** beside **Hex** to inspect playback in the editor area. **Events** shows the latest step, including instructions that produced no chip writes and the reasons why. Each step replaces the rows, so a quiet tick can leave an empty table. **Register** retains the last 64 write events. Select a line in either view to return to the source or binary disassembly. During playback or stepping, open the **YM2151** or **MSM6295** chip tab in Sequencer mode. In Synth mode, leave Sequencer selected below the chip. The score view is read-only. Stop restores the Synth display without replacing presets or sample banks.

After Pause, select an FM channel that has received a key-on and play the computer keyboard. On MSM6295, F/G/H/J audition the last samples on voices 1–4. The preview has separate chip state and starts the sample from the beginning. Pause freezes audio rendering. While paused, **Step tick** applies one logical tick of commands with the audio cursors frozen. Resume starts rendering from that state.

- **YM2151 → Channel registers** shows eight key gates, score INSTR and VOL operands, raw KC/KF bytes, pan, algorithm and OP1–4 total levels in algorithm order. A blank VOL means no operand was read. Gate tracks Key On and Key Off, including the end of the gate before a release tail fades.
- **MSM6295** shows four renderer voices, the accepted phrase, attenuation code and decoded sample count. A request to a busy voice can appear in the log while the voice continues playing its previous phrase.
- **Register writes** groups the last 64 audition events by tick and track, newest first. Click a line number to reveal its instruction. Gate releases link to the original NOTE. A manual selected-voice stop has no score line. Stop clears the history.

### Reading a tied FM note

In 2.00, 3.50 and 4.25, **Tie · pitch updated without Key On** means the
driver updates pitch without restarting the operators. A taken
`LOOP_BREAK 0, $80, next` can do this even after the previous sound
was released. Use $40 to tie the destination note into the following
note instead. A skipped break leaves the flags unchanged.
See [the 1941 and SF2CE comparison](VERIFICATION.md#loop_break-fm-key-writes).
