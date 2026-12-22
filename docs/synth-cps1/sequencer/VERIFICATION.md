# Reference verification

The [implementation and capture plan](TODO.md) separates synthetic tests, VGM surveys and ymfm replay controls. The [synthetic MAME check](#external-mame-bus-capture) exercises the capture path. See the [first two audio ROM captures](#audio-rom-comparison) for the observed 2.00 and 4.25 builds.

1. Identify the local, lawfully supplied ROM set, board, driver revision, program/sample SHA-256, song ID and address base. Record the emulator build, clocks and start condition. Keep ROM contents and commercial music outside distribution.
2. In MAME record the Z80 IRQ boundaries, instruction PC and ordered bus writes with emulated timestamps. Resolve YM address/data pairs, raw OKI command bytes and each board-specific bank latch separately. Distinguish program banking from sample banking. Track PC and counters need driver RAM observations.
3. Select a short passage containing an FM note, OKI trigger and loop. Compare event counts, register addresses, values, ordering within each update and elapsed emulated time across updates. Record the time unit, alignment event and tolerance with the result. Report the first divergent update and neighboring writes.
4. Cross-check with VGM where available. VGM can establish chip-write order at the capture resolution. It cannot identify a track PC, an unlogged board latch or the cause of a write. Keep decoder-only, VGM and Z80 results distinguishable.
5. Publish reproducible tests with original fixture bytes, self-authored voices and samples. Record local reference observations, source revisions and mismatch summaries without bundling commercial assets.

For each result record the opcode and operands, starting state, revision, affected tracks/voices, expected and observed writes, timing difference, and a test or capture procedure. Shared timestamps must retain event order.

## Street Fighter II′ Champion Edition — Japan (Ryu) I

Local capture: `05 Japan (Ryu) I.vgz`. SHA-256 of the **decompressed VGM** is `52d82027a641fd9482dedcce646706f26d7a1493bd7f4a32b8612d0b0197ea4b`. From the repository root:

```sh
node scripts/trace_cps1_vgm.mjs "/path/to/05 Japan (Ryu) I.vgz" 316000 321000
```

Time is measured from the start of the VGM command stream in 1/44100-second units. The half-open window spans 5000 samples (113.38 ms) around the file's loop destination at sample 316586. One pass ends at sample 2376656. The extractor records every YM/OKI write in file order, including repeated writes and writes sharing a timestamp. Offsets address the decompressed VGM.

| VGM sample | Observation |
| ---: | --- |
| 316586 | YM register 08 receives 06 (CH7 key-off, channels numbered 1–8). |
| 316673, 316772 | Register 08 receives 7E then 7F (CH7 and CH8 key-on). |
| 318633 | OKI command 08 requests a stop on voice 1. |
| 318634 | OKI commands 8B then 11 at the same timestamp request phrase 0B on voice 1, attenuation 1. |
| 318644, 318645 | The same start request is issued again across two timestamps. Busy status and acceptance are unobserved. |
| 318730 | YM register 08 receives 79 (CH2 key-on), 96 samples after the first OKI start pair. |

The window contains **46 YM2151 and 5 MSM6295 writes**. Expected `writesSha256`: `4e67dd6b79c59d4b8d7aba5a713a3d4efafd594fe0c5fe7ae2bc5021f0ad9051` (compact JSON of the ordered writes, including file offsets). An independent walk of the raw VGM commands matched all 51 records, the loop marker time and the end time. For a later MAME comparison, use chip/register/value, order and elapsed time; offsets only identify positions in this file.

This marker identifies the VGM player's loop destination. The originating score instruction, its PC, IRQ phase, and Z80 ROM revision still require a driver trace. No song, ROM data or full trace is included here.

## FM note register preview

In the same decompressed Japan (Ryu) I capture, the half-open sample interval [318720, 318731) contains exactly three YM2151 writes. Channel 2 KC receives `$29 ← $32` at 318720, KF receives `$31 ← $00` at 318722, and Key On receives `$08 ← $79` at 318730. Four operator TL writes precede this interval.

Using `TRACK FM2`, `OCTAVE 3` and `NOTE 4, 1` in an original fixture produced the same three ordered register/value pairs. That input was chosen to exercise the captured output. The original score bytes and pitch corrections for this passage are unknown. This comparison checks the encoding and order of three writes; their spacing, instrument setup and opcode attribution still require a driver trace. [Regression tests](../fm-note.test.mjs)

## FM gate release preview

In the current duet with explicit GATE 255, FM1 NOTE at PC `$401D` starts at tick 0. Its wait is 3 ticks and its initial gate is floor(3 × 255 / 256) = 2. The counter reaches zero on tick 2. The step result contains a release for `$08 ← $00` and no instruction fetch. The loop starts the same NOTE again on tick 3; its release at tick 5 references the same PC and the new start tick. The UI resolves both events to line 6.

The Japan (Ryu) I reference window includes YM2151 CH7 Key Off at sample 316586 (`$08 ← $06`) and CH8 Key Off at sample 320129 (`$08 ← $07`). This checks the register and channel encoding. The capture alone cannot establish whether either command was caused by a gate counter or at which score tick that counter expired. Same-tick release ordering and zero initial gates still need a Z80 trace. [Synthetic regression cases](../fm-note.test.mjs)

## OKI phrase selection

The pinned CPS1TrackV2 and CPS1Instr readers identify separate mappings for 2.00/3.50, 4.25 and 5.00/5.02. For 4.25 the reader walks up to 128 four-byte records while bit 7 of byte zero is set. Byte one supplies the phrase number. VGMTrans subtracts one when indexing its sample collection, which begins with hardware phrase 1. The preview displays the hardware number. The other record fields remain uninterpreted.

The original duet with its synthetic 4.25 table produces select byte `$8B`. In the Champion Edition capture, sample 318634 contains OKI writes `$8B $11` in that order. This verifies the first-byte encoding for phrase 11. The original score bytes, table contents and voice allocation for this passage have not been recovered. A custom test table changes the same NOTE to `$89` without changing the score. In 5.00 the table is unused. [Tests](../oki-phrase.test.mjs) · [Source index](../REFERENCES.md)

### OKI voice and attenuation requests

The trace CLI also emits `okiCommands`. A start request is timestamped at its second byte and includes the first byte's time and file offset. Voice numbers run from 1 through 4. The raw 4-bit attenuation code is retained. Stop requests list the voices addressed by the stop mask.

Run the same command above with bounds `318645 318646`. The raw window contains one byte, $11 at offset 29412. Its preceding $8B is outside the window at sample 318644, offset 29408. Together they request phrase 11 on voice 1 with attenuation code 1. This repeated request does not establish whether the chip was busy or how the driver chose the voice. [Command decoding test](../../../scripts/cps1_oki_commands.test.mjs)

### Busy status around the duplicate start

Add `--oki-replay` to the CLI to run the Synth's OKI renderer from VGM time zero. Each decoded command includes the four voice busy bits before and after its write. Use the same capture with bounds `318633 318646`. At sample 318633 the stop changes the renderer mask from $7 to $6. At 318634 the start changes $6 to $7. At 318645 the second start reaches a busy voice 1 ($7 to $7). The renderer ignores a start on an already playing voice. Bit 0 denotes voice 1. This replay uses the embedded sample ROM, clock and recorded waits. It samples the renderer internally and cannot establish whether the Z80 read the port.

For a local Champion Edition driver capture, the [pinned MAME CPS1 map](https://github.com/mamedev/mame/blob/701cae983fdc844788fb9f6b2a2a85100128d927/src/mame/capcom/cps1.cpp#L637) maps the Z80 program address $F002 to the OKI read and write handlers. In the debugger, select the audio CPU, then log both access directions while reproducing the passage:

```text
focus audiocpu
wp f002,1,r,1,{ printf "OKI read PC=%04X\n",pc ; g }
wp f002,1,w,1,{ printf "OKI write PC=%04X byte=%02X\n",pc,wpdata ; g }
g
```

Align the log on the stop and both start pairs. A read logged between those writes establishes a port access; inspect the surrounding Z80 instructions to determine which bits it tested. Record the ROM identity and the polling/branch instructions before assigning the result to a driver revision. The read watchpoint records the access only. The debugger documents `wpdata` for writes. [MAME watchpoint commands](https://docs.mamedev.org/debugger/watchpoint.html)

## FM step audition

The browser regression steps the original duet using a dedicated ymfm endpoint connected to the FM mixer bus. At tick 0 it compares the expanded patch and note preview (25 patch writes plus KC, KF and Key On) in order with the batch sent to that endpoint, and observes nonzero audio output. Tick 2 sends the single gate write $08 ← $00. The FM level falls back below the channel activity threshold. The test steps to the next attack and resets during the held note to check that the bus goes quiet again. These measurements exercise the original demo patch and logical score ticks. They do not measure Z80 register timing or recover a ROM instrument.

## V4.25 FM instrument table

The record layout and static attenuation model follow the [pinned VGMTrans instrument definitions](https://github.com/vgmtrans/vgmtrans/blob/cf8eddb0ebbd2bd3f43076d2410ac42fe5aea802/src/main/formats/CPS/CPS1Instr.h). The 40-byte stride and signed pitch offset also appear in the [SF2 tune extractor](https://github.com/bentorkington/cps1-sound-extract/blob/e09d19fc226aa9e7f588e477ead1b50706b2c545/bin/extract-tune.js). The importer accepts whole records and stops at the reader's zero-word sentinel at offsets 0 and 4. No commercial instruments are bundled.

The original FM1 fixture switches instrument 0 (algorithm 7, feedback 0) to instrument 1 (algorithm 4, feedback 4). The tests compare identical KC, KF and Key On writes, render 8192 native stereo frames from each patch with ymfm, and check that both left-channel buffers contain signal and differ. An independent imported-table browser case makes the second record instrument 0 and checks channel register $20 receives $E4. Static preview TL uses maximum master volume; dynamic attenuation, LFO and original write timing are unverified. [Tests](../fm425-table.test.mjs)


### V4.25 slot mask

The pinned VGMTrans reader identifies byte 7 of the instrument record as SLOT_MASK and passes it unchanged to its OPM export. For the audition we interpret bits 3–6 as register $08's operator enables and supply the FM track's channel in bits 0–2. All 16 masks were tested on FM8 with the unused record bits set. Mask zero issues Key Off and has no later synthetic gate release. In 16 independent ymfm renders with only one register slot configured for attack, the responding key bit was $08, $20, $10 and $40 for register slots 1, 2, 3 and 4 respectively. [Synthetic and PCM tests](../fm425-table.test.mjs) · [YM2151 application manual](https://map.grauw.nl/resources/sound/yamaha_ym2151_synthesis.pdf)

Champion Edition's Japan (Ryu) I capture contains 1318 writes with no slots and 1321 with all slots. A separate capture, Mega Man: The Power Battle, “10 Stage 5 (Gemini Man).vgz”, contains a partial mask. Run the trace CLI on samples 27871 to 27872: the only write is $08 ← $74 (FM5, mask $70). Decompressed VGM SHA-256: `5cd3c9783723f6a8c2833e5367cdba4ee3e8c68340692fa6a2038f69cddea5ae`. This confirms a partial chip command in a CPS1 capture. Neither its driver revision nor the originating instrument record is identified by that write. A V4.25 Z80 trace relating a specific record to the command is still needed.

One linear pass through each of the 178 local CPS1-directory VGZ files found mask $70 in 10 files (1441 writes). Across all files the remaining mask counts were $00: 163392 and $78: 162528. Counts group register $08 values by bits 3–6 only; this mixed corpus does not identify instrument record formats.

### FM PAN on two drivers

The pinned [VGMTrans track reader](https://github.com/vgmtrans/vgmtrans/blob/cf8eddb0ebbd2bd3f43076d2410ac42fe5aea802/src/main/formats/CPS/CPS1TrackV2.cpp) labels three pan anchors. These informed the old audition model. Direct driver measurements supersede that model for the two sets below.

Run `python3 scripts/probe_cps1_hoot.py /path/to/roms --pan` with the local sets described below. [Original test scores](../../../scripts/cps1_pan_probe.mjs) replace music and two instruments in memory. Each of eight FM tracks tests 32 consecutive operands at TEMPO 256. Issue PAN before the first instrument, then during a tied note. In one pass INSTR follows PAN immediately. In the other the next note precedes INSTR. Compare ordered non-timer YM2151 writes by driver update after removing the leading silence sequence and 1941's final silence sequence.

| Local set | PAN then INSTR | PAN then NOTE | Observed routing |
| --- | ---: | ---: | --- |
| 1941 (2.00) | 8,664 | 8,664 | Immediate $20–27 write. Bits 7–6 select mute, L, R, LR in ascending order. Low bits accumulate by OR until INSTR, which retains the output bits. |
| SF2CE (4.25) | 9,392 | 9,392 | No routing write from PAN. Per channel all 33 routing writes came from INSTR with both outputs enabled. |

All 36,112 writes matched in MAME 0.289. This checks update indices, not CPU cycle offsets. The inspector retains the command operand without assuming that SF2CE stores it in RAM. No assertion about OKI, other revisions or board variants. A separate [ymfm test](../fm425-table.test.mjs) renders 2,048 stereo frames per tick on 1941 FM3 and checks the active sides after 16 frames of pipeline latency.

### V4.25 track volume audition

Historical preview. [NOTE levels](#note-levels) supersedes the immediate VOL behavior.

Two Champion Edition captures contain TL changes on FM6 after Key On and before the next key command on that channel. In “05 Japan (Ryu) I” the channel uses algorithm 4. Register $75 changes from 14 to 17 at sample 1912201, then $7D receives 17 at 1912215. In “32 Ending (Ryu)” (decompressed SHA-256 `4ad64b102f9e11d66c4b46a98824372222bab53d73c8224ece24872bbbc90a8d`) algorithm 7 is active. Registers $65/$6D/$75/$7D receive 36/28/35/30 at samples 2369784/2369798/2369812/2369825. To reproduce the register groups, run the reference CLI with windows [1912181,1912266) and [2369764,2369849). The observed register groups select the two or four carriers respectively. VGM omits the originating score PC and volume operand.

The audition uses an explicit model: add (127 − VOL) to each carrier's instrument TL, saturating at 127, and leave modulators at their instrument setting. The [sf2ua extractor](https://github.com/bentorkington/cps1-sound-extract/blob/e09d19fc226aa9e7f588e477ead1b50706b2c545/bin/extract-tune.js) logs that operand complement for opcode $07. The [VGMTrans instrument reader](https://github.com/vgmtrans/vgmtrans/blob/cf8eddb0ebbd2bd3f43076d2410ac42fe5aea802/src/main/formats/CPS/CPS1Instr.h) distinguishes carrier and modulator TL when exporting a static patch with master attenuation. Neither proves that V4.25 uses the same arithmetic for track volume. Command-step application and register spacing are preview choices pending an opcode-aligned Z80 trace. MASTER_VOL and OKI volume are separate.

With the original two instruments, switching 127 → 111 → 127 while holding one note produced one Key On total for each algorithm. TL moved from 18 to 34 on the unsaturated carrier. Steady-state RMS at 111 was between 20% and 30% of the preceding RMS at 127 and recovered to within 10% after restoration. The test measures the chip's stereo renderer (left channel, 8192 native frames per tick, excluding the first 128). [Tests](../fm425-table.test.mjs)

### V4.25 FM bend audition

Historical preview only. The [driver pitch probes](#driver-pitch-probes) supersede its immediate BEND and KF masking assumptions.

The pinned [VGMTrans track reader](https://github.com/vgmtrans/vgmtrans/blob/cf8eddb0ebbd2bd3f43076d2410ac42fe5aea802/src/main/formats/CPS/CPS1TrackV2.cpp) discards the low two bits of opcode $0C's operand and treats the upper half of the resulting range as nonpositive in its MIDI conversion. Its cents calculation divides by 63 and subtracts 100 in that range. The audition uses YM2151's 64 KF positions per semitone, interpreting the six bits as −32…+31. These differ at the endpoints: $FC is −1/64 semitone here and maps to zero cents in that export. Original driver rounding is unresolved.

The original held-note fixture sends one Key On, applies $80 at tick 3, and restores zero at tick 6. KC/KF change together and no extra Key On is issued. At an octave boundary a negative bend selects the preceding octave's last KC. With the sine demo instrument the regression measures rising zero-crossing periods over 32768 native samples per tick, skipping the first 128 samples. The half-semitone drop and subsequent return match expected period ratios within 0.002. Additional cases cover bend before attack, discarded low bits, pitch-range underflow, gate expiry and reset. [Register tests](../fm-note.test.mjs) · [Audio test](../fm425-table.test.mjs)

In the Champion Edition Japan (Ryu) I capture, channel 2's last key command before sample 1116254 is Key On at 1110786. At 1116254 register $31 changes from $00 to $F0 while the gate is on. The trace window [1116220,1116260) contains just this write. This shows a held pitch can change at the chip. The score opcode, cause (e.g. bend or modulation), and relationship to sequencer ticks are unobserved; the audition's KC/KF batch is not an order or timing match to this window.

### Same OKI phrase on different voices

Run `node scripts/compare_cps1_oki_phrase.mjs "/path/to/05 Japan (Ryu) I.vgz" 11` and repeat with `32 Ending (Ryu).vgz` (Champion Edition, decompressed hashes above). The tool runs a synthetic V4.25 instrument/NOTE through the score runner and compares its select byte to the first raw write of every matching pair in one linear VGM pass. The second byte comes from the capture. Counts are requests, including retries.

| Capture | Voice | Raw second byte × occurrences |
| --- | --- | --- |
| Japan (Ryu) I | 1 | $11 × 432, $12 × 10, $13 × 28, $14 × 14, $15 × 10 |
| Japan (Ryu) I | 2 | $21 × 4, $22 × 4, $23 × 4, $24 × 4 |
| Ending (Ryu) | 1 | $12 × 34, $13 × 30 |

All 574 first bytes matched $8B. At sample 275695 in Japan (Ryu) I, the pair $8B $24 addresses voice 2 with attenuation 4. Running the trace CLI with `275660 275700 --oki-replay` shows renderer busy mask $1 → $3: voice 1 continues while voice 2 starts. This rules out a fixed hardware voice or attenuation per phrase for this capture. The originating score slot, driver allocation policy and conversion from VOL to attenuation remain unknown.

### Step audition with independent sample banks

A synthetic V4.25 table maps instrument 1 to phrase 11. With audition voice 2 and attenuation 4, the chip receives $8B $24. Two original ROMs point entry 11 at kick and snare data respectively. Rendering 256 output frames at 44100 Hz gives nonzero, different PCM blocks for the same command pair. The browser regression also selects the two starter Files banks for phrase 1, captures the actual ROM and command messages sent to the audition worklet, and renders those payloads through the OKI core. The empty starter bank produces a phrase-specific Empty trace. These tests cover user-selected banks for audition. Board bank-latch behavior during game playback requires separate evidence. [Phrase tests](../oki-phrase.test.mjs) · [Browser check](../../../scripts/check_cps1_synth.mjs)

### Tempo and transport audition

The pinned [CPS1 V2 track reader](https://github.com/vgmtrans/vgmtrans/blob/cf8eddb0ebbd2bd3f43076d2410ac42fe5aea802/src/main/formats/CPS/CPS1TrackV2.cpp#L180-L187) reads opcode $05 as a big-endian 16-bit value in units of 1/256 tick per iteration. Its tempo conversion uses [62.5 Hz](https://github.com/vgmtrans/vgmtrans/blob/cf8eddb0ebbd2bd3f43076d2410ac42fe5aea802/src/main/formats/CPS/CPS2Format.h). The audition models integer carry across tempo changes and uses the last TEMPO in score execution order. The initial increment, IRQ phase/rate, zero handling, and exact carry/overflow rules still require a revision-specific Z80 trace.

Synthetic V4.25 score: TEMPO 100 at tick 0, TEMPO 160 at tick 3. Model tick times through tick 6 in milliseconds are 0, 48, 96, 128, 160, 176, 208; note starts occur at 0 and 128. These are model deadlines, not measured board or Web Audio timestamps. The browser regression compares per-chip FM register batches and OKI command pairs for Play with Pause/Resume versus seven manual steps of duet.seq. [Clock test](../audition-clock.test.mjs) · [Browser test](../../../scripts/check_cps1_synth.mjs)

### Track inspection and dispatch

[Inspection tests](../sequence-inspection.test.mjs) run an original four-track score with a silent OKI bank. The UI dispatch path and Code trace agree on tick, track, PC, mnemonic and bytes for each emitted group. FM3 sends the only NOTE. FM1 has no patch, FM2 exercises tie, the following note and nonzero portamento, and OKI1 requests an empty phrase. MASTER_VOL updates the operand without a write. A second score checks signed transposes, a one-shot duration, a 64 gate factor yielding 4 ticks from 18 and reset defaults.

The [browser checks](../../../scripts/check_cps1_synth.mjs) compare the FM1–FM3 state and reasons with the Register tab after instruction and tick steps. They check that the selected track and skipped note survive an empty tick and clear on Stop. These checks describe the current audition. They do not establish how the Z80 driver handles the suppressed cases.

### Sequencer monitors

The workspace test opens the same score below the Synth controls, in the dedicated Sequencer workspace and beside Code. For the original duet it checks the first decoded instruction at $4019 before playback and the header at $4000 in Hex. It switches workspaces while paused, checks the same tick and Resume state, and compares the resulting chip commands with manual stepping. It also checks that a manually held FM note survives workspace changes and Stop clears the activity indicator. This covers the browser UI and audition state only.

The [browser regression](../../../scripts/check_cps1_synth.mjs) opens all three monitors, pauses the duet, and steps to tick 3. The trace sends $8B $24 for OKI1. The worklet reports voice 2 at sample 0 of 1800, phrase 11 and attenuation 4. Resume advances the sample cursor. The history records the batches dispatched to each audition port. Worklet snapshots report actual OKI playback, with periodic updates at about 20 Hz during active playback. Timing and gates refer to the browser audition.

## V4.25 ordered comparison harness

The [comparison CLI](../../../scripts/compare_cps1_sequence.mjs) runs the Synth's V4.25 score interpreter, audition dispatch and preview clock offline. It compares two ordered streams without sorting, deduplication or searching for a favorable alignment. The first write on each side defines elapsed time zero. It reports the first mismatching chip/register/value or missing write, and separately the first timing mismatch and maximum absolute sample delta over the matching prefix. Delta is preview minus reference. Tolerance defaults to zero. A mismatch exits with code 1. Empty windows are errors.

Reproduce the two **encoding probes** below on the Japan (Ryu) I file identified above. Save each JSON object as its own local file. Inputs were chosen to exercise observed outputs. Neither fixture recovers the original program.

```json
{"source":"TRACK FM2\nINSTR 0\nOCTAVE 3\nNOTE 4, 1\nEND","ticks":1,"skipWrites":25}
```

```json
{"source":"TRACK OKI1\nINSTR 1\nNOTE 12, 1\nEND","ticks":1}
```

```sh
node scripts/trace_cps1_vgm.mjs "$VGM" 318720 318731 > /tmp/fm.trace
node scripts/compare_cps1_sequence.mjs /tmp/fm.trace /tmp/fm.json
node scripts/trace_cps1_vgm.mjs "$VGM" 318634 318635 > /tmp/pair.trace
node scripts/compare_cps1_sequence.mjs /tmp/pair.trace /tmp/oki.json
node scripts/trace_cps1_vgm.mjs "$VGM" 318633 318646 > /tmp/window.trace
node scripts/compare_cps1_sequence.mjs /tmp/window.trace /tmp/oki.json
```

| Probe | Observed result at 44100 Hz |
| --- | --- |
| FM, explicitly excluding 25 demo patch writes | All 3 register/value pairs match. KF is 2 samples early, Key On 10 samples early. Timing fails. |
| OKI start only | Both bytes match with zero elapsed time in both streams. |
| OKI including the surrounding stop and repeated start | 5 reference writes versus 2 preview writes. First mismatch at index 0, stop $08 versus select $8B. |

For a same-song comparison replace `source` with `"score":"mapped.bin"`, a local mapped Z80 window of at most 64 KiB. Set numeric `base` (default 16384), `headerAddress` (default base), `ticks` and local paths `fmInstrumentTable`, `okiInstrumentTable` and `sampleBank`. Paths resolve beside the config. Omitted banks use the original audition fixtures. Record the report's input hashes and config. The default voice 1 and attenuation 1 are explicit audition choices, configurable as `voice` and `attenuation`. Do not discard setup writes for a full comparison. The CLI accepts the trace extractor's JSON schema with integer sample times. A separate capture and time conversion would be needed for a MAME log.

The preview assigns a single rounded deadline to each tick and compares dispatch order before the two audio worklets. Neither scheduling jitter nor actual inter-chip bus timing is measured. Board bank latches and IRQs are outside this comparison. No local Z80 program or MAME executable was identified for this run. V4.25 names the selected interpreter profile only.

## VGM timing survey

Run `node scripts/survey_cps1_writes.mjs /path/to/pack/*.vgz`. Input identity is SHA-256 of the newline-joined sorted list of decompressed SHA-256 hex digests. Count each file once through its end. For each YM2151 Key On with a nonzero operator mask, inspect the two immediately preceding YM writes for same-channel KC then KF. Other chip traffic does not interrupt this test. Delays from KC to Key On are in VGM samples. Quantiles use floor(p × (n − 1)).

For OKI, count completed start requests regardless of busy status. A close stop means the previous decoded command stopped exactly the requested nonempty voice mask within 16 samples before selection. A close repeat means an identical phrase and start byte on consecutive starts within 16 samples between completions. The 16-sample window is a survey choice, not a driver constant.

Champion Edition (47 files, corpus `a35d754f9784cdc46acea23ac851ba85ada552437b64334dd47c25decf1940db`)

- 47,011 Key Ons, 650 adjacent triples, none simultaneous. Minimum, P05, median, P95 and maximum were 5, 6, 11, 17 and 18 samples.
- 19,555 starts, 11,556 with simultaneous select and start. 7,157 followed a close stop. 3,829 were close repeats, including 2,977 whose preceding start followed a close stop.

The remaining Key Ons do not satisfy this narrow adjacency condition. Neither the distribution nor repeated requests establish the instruction, the driver revision, or whether a busy voice actually restarted. No constant delay or automatic duplicate writes were introduced.

All five unpacked local packs including Champion Edition (178 VGZ files, corpus `d4c1c5f49663824a16638c835347cdf9f48013febd433d8b68ba67251b7fa271`)

- 163,969 Key Ons, 8,179 adjacent triples, none simultaneous. The same five statistics were 4, 4, 5, 11 and 18 samples.
- 54,438 starts, 32,550 simultaneous pairs, 15,196 following close stops and 7,462 close repeats, including 5,864 whose preceding start followed a close stop.
- This mixed collection does not identify a single driver version. Its median differs from Champion Edition's by six samples.

## OKI voice replay and duplicate requests

Run `node scripts/survey_cps1_writes.mjs --oki-replay /path/to/pack/*.vgz` separately for each pack or pass all five sets of paths from the survey above. [Replay logic](../../../scripts/cps1_oki_replay.mjs) · [Synthetic checks](../../../scripts/cps1_oki_replay.test.mjs)

Each song starts with fresh MSM6295 instances at its recorded clock and 44,100 output frames/s. Replay embedded ROM blocks, configuration writes and waits through the end of one pass. On the second byte of each start, compare the targeted slot's busy bit before and after the command. Check that a busy slot keeps its sample, cursor and attenuation. Count stops per targeted slot. All 54,438 starts specified exactly one slot. No OKI bank configuration writes (registers 14–19) were recorded. VGM cannot rule out unlogged board operations.

| Pack | Files | Starts requested | Idle to busy | Already busy | Idle stayed idle | Stereo frames compared |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Final Fight | 20 | 3060 | 3055 | 0 | 5 | 33861929 |
| Mega Man The Power Battle | 31 | 6692 | 6692 | 0 | 0 | 62645822 |
| Street Fighter Alpha CPS Changer | 35 | 6457 | 6432 | 0 | 25 | 67201726 |
| Street Fighter II Champion Edition | 47 | 19555 | 9779 | 9776 | 0 | 72508806 |
| Street Fighter II The World Warrior | 45 | 18674 | 9338 | 9336 | 0 | 68285827 |

| Slot | Starts requested | Idle to busy | Already busy | Busy stops | Close stop then start |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 | 30867 | 18713 | 12124 | 12733 | 9278 |
| 2 | 12329 | 7475 | 4854 | 4846 | 3752 |
| 3 | 6155 | 4084 | 2071 | 2834 | 1711 |
| 4 | 5087 | 5024 | 63 | 4084 | 455 |

- All 19,112 busy requests matched the playing phrase and attenuation. Each was the first duplicate of its accepted start. The interval between second bytes ranged from 7 to 272 samples. The earlier 16-sample adjacency test captured only 7,462 of these. In 18,981 cases another slot was idle.
- All 15,196 close stop/start sequences started successfully. The stop interrupted a playing slot in 15,086 cases, including 8,693 replacements by a different phrase. Among all accepted starts, 971 began while another slot played the same phrase.
- In the control renderer, defer selection to the second byte, then omit the pair only for an identical single-slot request on a busy voice. Retain stops, replacements and layers. Both channels matched sample for sample across 304,504,110 output frames. Busy masks also matched after every completed command. This uses the same emulator on both sides and checks its behavior only.
- Keep duplicate writes in traces. Sending them to free slots would add layers not requested by the captured masks. The data does not identify the driver's allocation algorithm, polling behavior, BGM versus SFX ownership, or why two packs repeat their starts. All 30 idle-to-idle requests targeted slot 1. The six address bytes were present in VGM ROM blocks and decoded to start = stop = 0 (phrase 75 once, 76 four times and 0 twenty-five times). The renderer requires start < stop. This describes the supplied VGM image only. The survey reports these as `idleRanges` keyed by slot/phrase/start/stop/table coverage.

## OKI slot selection

Run `node scripts/survey_cps1_writes.mjs --oki-replay /path/to/pack/*.vgz` separately for each pack in the preceding survey. Inspect `replay.allocation`. [Allocation counters](../../../scripts/cps1_oki_allocation.mjs) · [Replay tests](../../../scripts/cps1_oki_replay.test.mjs)

Use the busy mask immediately before the second start byte. Count only single-target starts accepted by the renderer. A song/phrase is one phrase number within one file. Do not equate IDs across songs. The fixed-slot test includes all 35,296 accepted starts. In 173 of 777 song/phrase combinations with at least two starts, the target slot changed at least once.

For the priority test, exclude 15,196 starts immediately following a matching close stop (defined above) and 163 starts with only one idle slot. For each remaining start, predict the first idle slot in each of 24 fixed orders. Score each prediction against the recorded target. These are in-sample matches, with no fitted driver parameters or assumptions about reserved slots.

| Pack | Multiple slots / repeated song-phrases | Best order | Matches / choices | Match rate |
| --- | ---: | --- | ---: | ---: |
| Final Fight | 6 / 79 | 1234 or 1243 | 2959 / 3055 | 96.86% |
| Mega Man The Power Battle | 24 / 134 | 4321 | 5492 / 6098 | 90.06% |
| Street Fighter Alpha CPS Changer | 65 / 153 | 1234 | 5233 / 5792 | 90.35% |
| Street Fighter II Champion Edition | 40 / 211 | 1234 | 2499 / 2581 | 96.82% |
| Street Fighter II The World Warrior | 38 / 200 | 1234 | 2341 / 2411 | 97.10% |

A third test asks whether the same phrase with the same busy mask always selected the same slot within a song. Exclude close stops and count each song/phrase with a repeated mask once. Conflicts occurred in 2/79, 7/127, 8/141, 0/109 and 0/101 respectively, in table order. Ten conflicts occurred even with all four slots idle. Example from Final Fight, decompressed SHA-256 `0b4c51158fa0b2cec51ade3fdfa9552f57df40e9a88501965870281b4a1b4a63`: phrase 67 used slot 1 at sample 1629 and slot 2 at 48270, both from mask 0.

The pre-stop mask matters. Of 15,086 close stops interrupting a busy slot, 14,990 occurred while another slot was free. A policy that interrupts only when all four slots are occupied does not explain these observations. Stop causality, logical track ownership, internal reservations, polling time and revision still require a Z80 trace. Keep the explicit audition slot until these are resolved.

## Previous phrase slot versus idle priority

Use the same 178 VGZ files as the slot survey. Run `node scripts/survey_cps1_writes.mjs --oki-replay /path/to/pack/*.vgz` once per pack and inspect `replay.reuse`. [Observer](../../../scripts/cps1_oki_reuse.mjs) · [Synthetic tests](../../../scripts/cps1_oki_replay.test.mjs)

Remember the last accepted single-slot start per phrase within each file. Busy retries and empty ranges do not replace it. A new accepted start updates history even if excluded from scoring. Exclude first occurrences, matching close stops, a still-busy previous slot and forced choices. At least two slots must be free immediately before the second byte. Further exclude starts whose select byte is within the stated number of samples after **any** targeted stop, even on another slot. Cutoffs are sensitivity checks at 44,100 Hz.

Compare the previous slot to the first free slot in the best order from the preceding survey (descending for Mega Man, ascending elsewhere). Only disagreements distinguish these predictions. The last three columns count outcomes among disagreements. These are descriptive counts on the same corpus used to select the orders.

| Pack | Reused / eligible, 16 samples | Disagreements | Reused | Priority | Neither |
| --- | ---: | ---: | ---: | ---: | ---: |
| Final Fight | 2956 / 2959 | 95 | 93 | 2 | 0 |
| Mega Man | 5496 / 5671 | 456 | 373 | 78 | 5 |
| Street Fighter Alpha | 4556 / 4714 | 627 | 473 | 153 | 1 |
| Champion Edition | 2137 / 2251 | 154 | 40 | 114 | 0 |
| The World Warrior | 1979 / 2090 | 139 | 28 | 111 | 0 |

| Pack | Reused / disagreements at 64 | At 320 | At 706 |
| --- | ---: | ---: | ---: |
| Final Fight | 93 / 95 | 91 / 91 | 0 / 0 |
| Mega Man | 195 / 253 | 95 / 123 | 95 / 123 |
| Street Fighter Alpha | 330 / 402 | 177 / 204 | 176 / 203 |
| Champion Edition | 40 / 154 | 33 / 147 | 26 / 140 |
| The World Warrior | 28 / 139 | 21 / 132 | 14 / 125 |

Zero disagreements at 706 in Final Fight leave no basis for comparison. In Champion Edition, phrase 11 in decompressed file `b9cb3e0345c4466c6ac426565a2a09b01c8f44f29dfb8295141f3ca658fee318` moved from slot 2 at sample 67977 to slot 1 at 89060. All slots were idle at the second request, with no targeted stop in the preceding 706 samples. This contradicts unconditional reuse by phrase.

A phrase can occur on multiple score tracks and a track can switch phrases. None of these comparisons establishes track ownership. For a Z80 test, identify the track RAM entry and sequence PC generating each request, record the assigned slot before and after stop and natural expiry, then compare the same track switching phrases with different tracks playing the same phrase. Retain the explicit audition slot until the ownership evidence is available.

## FM modulation survey

Run `node scripts/survey_cps1_writes.mjs /path/to/pack/*.vgz` separately for the five packs identified above. The [observer](../../../scripts/cps1_fm_modulation.mjs) uses the Synth's YM2151 inspector. The register map and score decoder are [separate references](../REFERENCES.md#fm-modulation). Neither VGM nor the PCM comparison identifies the originating sequence instruction.

A gate begins at a nonzero operator mask on register $08 and ends at the next key command on that channel or file end. Count a gate once per condition, including changes during the gate. PM requires nonzero PMD and PMS. AM requires nonzero AMD and AMS with AM enabled on a keyed operator. Both exclude moments with LFO reset asserted. These are configuration checks. They do not measure duration, audibility, operator routing or envelope level. LFO frequency and waveform are shared. The two depths are separately latched via $19.

| Pack | Gates | PM configured | AM configured | Gates with KC / KF / TL changes | Consecutive KF intervals | P25 / median / P75 in samples |
| --- | ---: | ---: | ---: | --- | ---: | --- |
| Final Fight | 12490 | 4 | 0 | 75 / 74 / 0 | 862 | 705 / 707 / 708 |
| Mega Man | 34508 | 0 | 0 | 2204 / 2279 / 89 | 53993 | 702 / 707 / 712 |
| Street Fighter Alpha | 25610 | 0 | 0 | 3593 / 5134 / 194 | 133309 | 702 / 706 / 711 |
| Champion Edition | 47011 | 10528 | 5374 | 45 / 43 / 21 | 291 | 706 / 706 / 707 |
| The World Warrior | 44350 | 10281 | 5269 | 33 / 31 / 21 | 110 | 706 / 707 / 707 |

Changes require a previous observed register value and a difference in significant bits. TL counts only keyed operators. KF intervals include unchanged writes on the same channel within one gate. The medians correspond to about 16 ms at 44100 Hz. This is compatible with the existing audition interval but does not prove a Z80 IRQ period or LFO frequency.

Mega Man and Street Fighter Alpha had no observed $18, $19 or $1B writes. To flag repeated changes, count four direction reversals in one KF or TL register within a gate. Restart the KF series at KC changes and skip the first subsequent KF transition. Mega Man had 17 qualifying KF gates, Alpha had 290 KF and 4 TL gates. The other packs had none. Reversals need not be periodic. A bend, portamento, articulation, volume automation or instrument change may also cause register changes. Conversely, hardware modulation can run without a stream of KC/KF or TL writes.

### Differential YM2151 playback

[Comparison tool](../../../scripts/compare_cps1_modulation.mjs). Replay from time zero in two fresh ymfm instances using the VGM clock. Round absolute VGM times to native PCM frames (55930 Hz here). Compare left and right exactly before mixing, counting a frame once if either differs. The control clears PMS or AMS on sensitivity writes in the selected window, or omits writes to one selected KF or TL register. PCM before the window must match. No OKI data is rendered. A difference establishes output dependence, not perceptual magnitude.

```sh
node scripts/compare_cps1_modulation.mjs "$CE/05 Japan (Ryu) I.vgz" pm 0 2376656
node scripts/compare_cps1_modulation.mjs "$CE/05 Japan (Ryu) I.vgz" am 0 2376656
node scripts/compare_cps1_modulation.mjs "$CE/10 U.S.A. (Guile) I.vgz" am 0 3142558
node scripts/compare_cps1_modulation.mjs "$ALPHA/01 Opening Demo.vgz" 0x35 373457 379793
node scripts/compare_cps1_modulation.mjs "$ALPHA/32 Dan Ending.vgz" 0x7d 55497 88664
```

| Capture / intervention | Changed writes | Different / compared frames |
| --- | ---: | ---: |
| Champion Edition Ryu PMS | 10 | 2783230 / 3014203 |
| Champion Edition Ryu AMS (negative control) | 0 | 0 / 3014203 |
| Champion Edition Guile AMS | 6 | 2670659 / 3985562 |
| Alpha Opening Demo CH6 KF | 9 | 7114 / 8036 |
| Alpha Dan Ending CH6 TL, register slot 4 | 6 | 35684 / 42064 |

Decompressed SHA-256 in capture order (Ryu listed once):

- Ryu `52d82027a641fd9482dedcce646706f26d7a1493bd7f4a32b8612d0b0197ea4b`
- Guile `b9cb3e0345c4466c6ac426565a2a09b01c8f44f29dfb8295141f3ca658fee318`
- Opening Demo `894ef10c92631fa4a9e808478db51c3c38a48d7612984e8db28b83eb6a6950f3`
- Dan Ending `ca49cf09231bdfa24bda02e88eebef4afe20301ad4cdc79b29b8c4913c821307`

Next capture the score PC and operand alongside writes to $01, $18, $19, $1B, $38–$3F and $A0–$BF. Observe KC/KF and TL over multiple updates while changing one operand at a time. Keep the audition's opcode mapping unresolved until then.

### Held pitch prediction

Run from the repository root on the same five packs as the [FM modulation survey](#fm-modulation-survey).

```sh
for pack in "$HOME"/Documents/tetorica-soundchip/cps1/*/; do
  node scripts/survey_cps1_pitch.mjs "$pack"*.vgz
done
node --test scripts/cps1_pitch_model.test.mjs
```

Use the first run of 64 KF writes per gate spaced 500–900 VGM samples apart. Start a fresh gate on any nonzero operator mask in $08. At each KF write take the most recent seven-bit KC for that channel. Missing KC or a low pair of 11 resets the run. Unpack pitch as
`(KC - (KC >> 2)) * 256 + KF` using the inverse of the [OPM mapping](../../js/soundchip_pitch.js). Keep all bus bits for raw comparisons and drop two low bits for chip comparisons. This samples writes, including repeated values. KC-only updates and the time between writes are not predicted.

Fit only writes 1–48. For sine and triangle search 2048–16384 phase units per write on a 65536-unit cycle (periods 4–32 writes). Search rate and initial phase at increments of 64 and 1024, then refine locally at 4 and 64, then 1 and 8. Fit center and positive amplitude by least squares. For triangle round both to integers, fold phase into a signed ±16384 wave, multiply by amplitude and divide by 16384. Compare nearest (half toward positive infinity), floor and truncation with the same fit. The grid variant rounds rate and phase to multiples of 64 after fitting and uses nearest. The sine and linear controls round their final predictions.

Of 178 files, Mega Man yielded 199 windows and Alpha yielded 472. The other three packs yielded none. All 671 prefixes varied. Score only writes 49–64 (10736 predictions). The last column requires all 16 predictions within one chip step (1/64 semitone).

| Model | Exact raw | Exact chip | Windows within tolerance |
| --- | ---: | ---: | ---: |
| Triangle nearest | 3839 | 5332 | 322 |
| Triangle nearest, 1024 phases | 3922 | 5378 | 321 |
| Triangle floor | 2746 | 5030 | 322 |
| Triangle truncate | 3180 | 5134 | 322 |
| Sine | 352 | 1987 | 103 |
| Linear | 112 | 532 | 0 |

Requiring triangle nearest amplitude ≥8 raw units and maximum prefix error ≤2 selects 71 windows in 11 Mega Man files and 291 in 25 Alpha files. In this subset, 305/362 windows met tolerance and 4975/5792 chip predictions matched exactly. Selection favors triangle nearest. Repeated phrases can contribute multiple windows. The grid variant was added after inspecting fitted rates, so its comparison is exploratory.

These captures support triangle-like pitch changes in a subset of gates. Neither accumulator width nor rounding rule is resolved. The remaining windows may contain different shapes, interrupted modulation or unrelated pitch changes. An opcode attribution needs synchronized Z80 PC, operands and ordered KC/KF writes over several cycles. No driver ROM comparison was performed here.

### Held TL prediction

The [FM modulation survey](#fm-modulation-survey) corpus plus Carrier Air Wing, Ghouls'n Ghosts, UN Squadron and Varth gives 292 VGZ files. The SHA-256 of the sorted decompressed file hashes joined by LF is `e0e03fd117cc3c3daa653f1f53e9f625ca623544498219462ad28e7d0497838b`. Use one extracted directory per pack.

```sh
node scripts/survey_cps1_tl.mjs "$PACKS"/*/*.vgz
node scripts/compare_cps1_modulation.mjs "$PACKS"/Ghouls*/21\ Name*vgz 0x7c 1882768 2113694
node scripts/compare_cps1_modulation.mjs "$PACKS"/Varth*/20*HAWK.vgz 0x60 262493 378267
node --test scripts/cps1_tl_model.test.mjs
```

Count each keyed register slot separately from key command to next key command, algorithm change or file end. Require a known algorithm and previous TL. Use the carrier thresholds in [fm-audition.js](fm-audition.js), mask TL to seven bits and omit repeats when scoring. A reversal uses the sign of successive changes including the transition from the previous TL.

| Role | Series with changes | Longest run of changes | ≥4 reversals | ≥16 changes |
| --- | ---: | ---: | ---: | ---: |
| Carrier | 1204 | 23 | 7 | 45 |
| Modulator | 358 | 8 | 6 | 0 |

The 48+16 pitch experiment cannot be repeated here. For each eligible series use the starting level and eight changes to predict changes 9–16. Across 360 predictions, repeating the first eight changes matched 42 values and holding level eight matched 7.

Six prefixes had constant absolute increments and a direction reversal. All six came from a single passage in Ghouls'n Ghosts track 21, CH4 and CH5, algorithm 5. For these 48 predictions, reflecting the signed integer step at the observed extrema matched 40 values, as did repeating the first eight. A rounded cosine with the same extrema, last level, direction and half-cycle length (range divided by step magnitude) matched 20. Holding matched 5. These prefixes were selected for step regularity. The example motivated the model and does not constitute independent validation.

On CH5 register $7C the step magnitude was 3 and the gaps between changes ranged from 5217 to 85303 VGM samples. The sequence of levels repeats despite irregular timing. Scripted volume changes remain plausible. No periodic software tremolo, update clock, rounding rule or sequence operand has been established.

Suppressing only the indicated writes in the intervals above during ymfm replay gave the following stereo frame differences.

| File SHA-256 | Role | Writes omitted | Different / compared frames |
| --- | --- | ---: | ---: |
| `e829d43282f5c44c23d240daa8d8fa25ddba2620bd2e50c8c84b47c63b43acc6` | Ghouls'n Ghosts carrier $7C | 16 | 256086 / 292873 |
| `37546392a697db737ca8198104af93bd82658ee75f7971b6eee332b87c9cb140` | Varth modulator $60 | 5 | 3537 / 146831 |

A modulator TL change can affect timbre. Frame differences alone cannot identify amplitude modulation. Capture concurrent driver PC, volume events, TL and hardware AM state before assigning a command.

### Held pitch ramps

Use the same 292 files and digest as [Held TL prediction](#held-tl-prediction).

```sh
node scripts/survey_cps1_glides.mjs "$PACKS"/*/*.vgz
node scripts/survey_cps1_glides.mjs "$PACKS"/Varth*/*.vgz
node scripts/compare_cps1_modulation.mjs "$PACKS"/*Alpha*/01\ Opening*vgz 0x31 689150 694810
node --test scripts/cps1_glide.test.mjs
```

Sample the [unpacked pitch](#held-pitch-prediction) at KF writes within each nonzero key command. Carry the last KC across gates. Discard a point and reset the window on unknown or reserved KC, multiple KC writes since the previous KF within the gate, or non-increasing KF timestamps. A new key command ends the search. Keep at most one complete window per gate. Require five strictly ascending or descending points and score the next four regardless of direction. No maximum gap is imposed. This excludes isolated bends and misses KC-only movements.

Of 3856 windows, 250 moved at least 256 raw units (one semitone) over the first four intervals. Of these, 117 stayed within one raw unit of the straight line joining the prefix endpoints. The table scores all four subsequent writes exactly, including the low KF bits, using a constant signed increment rounded from the prefix span divided by four.

| Pack | At least one semitone | Near-linear prefix | Exact continuation among near-linear |
| --- | ---: | ---: | ---: |
| Mega Man | 86 | 39 | 0 |
| Street Fighter Alpha | 98 | 26 | 11 |
| Champion Edition | 16 | 16 | 16 |
| The World Warrior | 4 | 4 | 4 |
| Varth | 46 | 32 | 32 |
| Four remaining packs | 0 | 0 | 0 |

Across all 250 wide windows the integer model predicted 63 complete suffixes. Accumulating the fractional increment before rounding each output also gave 63. Rounding uses JavaScript Math.round (ties toward positive infinity). Converting both prefix endpoints to chip steps first and rounding the resulting increment to whole chip steps predicted 39 complete suffixes at chip precision. The raw model predicted 24 additional suffixes at that precision and lost none. Holding the last pitch predicted zero. This supports retaining sub-step precision for experiments. It does not establish an accumulator width or a driver rounding rule.

The 10th, 50th and 90th percentiles of the 2000 wide-window KF gaps were 666, 707 and 774 VGM samples. Extrapolating the mean prefix interval from point five put every suffix timestamp within 44 samples in 86 windows. Using a fixed 706 samples (about 16 ms, chosen from the pooled median over all 3856 windows) gave 131, including 45 with exact raw integer pitch. This exploratory timing comparison includes capture jitter and potentially skipped writes. It cannot establish a Z80 timer period.

In Alpha Opening Demo (hash above), CH2 gate at 528830, the prefix changed by −320 raw units and the next four changes continued at −80 each. Suppressing the nine KF writes in [689150, 694810) while retaining KC changed 7099 of 7179 stereo frames in ymfm. No score PC, target note, tie or operand was observed. A ramp could also be part of vibrato or explicit automation. Compare isolated $0C and $0D changes against synchronized driver traces before assigning either effect.

### Pitch ramps across key commands

Use the [292-file corpus](#held-tl-prediction). This survey detects runs before inspecting key commands, so the population differs from [Held pitch ramps](#held-pitch-ramps).

```sh
node scripts/survey_cps1_articulation.mjs "$PACKS"/*/*.vgz
node scripts/compare_cps1_modulation.mjs "$PACKS"/*Champion*/42*.vgz rekey7 130085 150085
node scripts/compare_cps1_modulation.mjs "$PACKS"/*Mega*/06*.vgz rekey1 1823983 1843983
node --test scripts/cps1_articulation.test.mjs
```

At each KF write combine the current valid KC and all eight KF bits. Find at least four consecutive identical signed increments of magnitude ≥64 (quarter semitone) spaced 1–900 VGM samples apart. Extend through one smaller nonzero increment in the same direction within 900 samples if present. Count $08 writes on that channel after the first KF through the final KF in bus order. A mask describes the last key command, not the audible envelope or the score's tie flag.

| Observation | Runs |
| --- | ---: |
| All candidates | 251 |
| No active mask at first KF | 23 |
| Active initially, no key write through final KF | 148 |
| Active initially, Key Off during run | 80 |
| Active initially, any nonzero key write during run | 0 |

Of the 80 releases, 30 had a subsequent nonzero key command within 900 samples **after** the final KF, including same-timestamp writes later in bus order. No assumption is made about the next note's identity.

Of the 148 uninterrupted runs, 88 had at least 1412 samples after the endpoint before any key command, KC or KF change, or capture end. All 88 included a shorter last step. 67 ascended and 21 descended. 64 ended on a raw whole semitone. This is consistent with stopping at a target but the target itself is unknown. The selection includes other possible automation and multiple runs per song.

For two uninterrupted examples replay the original writes in ymfm and compare with an artificial release immediately after the endpoint KF followed by the same operator mask 44 VGM samples later. Preserve pitch writes in both renders. The release duration is an experimental choice. Count different stereo frames over 20000 VGM samples starting at the endpoint.

| Capture | Decompressed SHA-256 | Channel | Endpoint | Different / total frames |
| --- | --- | ---: | ---: | ---: |
| Champion Edition 42 | `54a72bdcc9ae7be744da2394f8923c73e6c82a42692044aa734ab5c0b2122042` | 7 | 130085 | 25284 / 25365 |
| Mega Man 06 | `1029b7ab907efaa9fdc7af052100286d8f761f4bd95d172dcfe61741a8d6edfb` | 1 | 1823983 | 25311 / 25365 |

Re-attacking changes the output in both examples. These traces do not establish execution of $01 or $0D. Compare identical and changed notes with tie toggled and rate zero versus nonzero in a driver trace, recording PC, source and target pitch, gate expiry and ordered $08/KC/KF writes. Keep the audition guard until that evidence exists.

### Landing and release during pitch ramps

Re-run the [key command survey](#pitch-ramps-across-key-commands) on the same 292 files. The landing and release groups use raw pitch (256 units per semitone).

**Landing.** For each of the 88 stable uninterrupted runs, take the last full step's pitch P. Given an offset F, choose the closest point strictly ahead in the direction of travel on the grid F + 256n. All 88 step magnitudes were below 256. The test uses the observed last full step, so it cannot predict the stop time, note number from attack alone or how the target was encoded.

| Grid offset | Exact endpoints |
| --- | ---: |
| Zero | 64 / 88 |
| First point minus one signed step | 81 / 88 |
| KC/KF at most recent nonzero $08 command | 87 / 88 |

The exception was Alpha 33 Credits Roll, CH8, sample 1886691, decompressed SHA-256 `31117bba69f8ebf5d1990f5104b51170a0359db77cd75cba4803db71217f650a`. Attack KF was 12 and endpoint KF was 232. Preserve the exception when testing other explanations. The attack offset was chosen after inspecting this corpus.

**Release.** Among the earlier 80 runs containing Key Off, 72 had at least one full step after release and 34 had at least two. All 12 shortened endpoints in that group matched the attack grid. These counts condition on the run extending across the release.

To include ramps that stop at release, separately select a release within 900 samples after five consecutive KF points under one active mask, with four equal signed steps of magnitude ≥64 and 1–900 samples per gap. Require 900 samples of remaining capture before EOF or an invalid KC. Continue only while the gap between successive KF points stays in range and no further key command intervenes. Use bus order at equal timestamps.

| First post-release KF observation | Releases |
| --- | ---: |
| Same signed step | 49 |
| Shorter step in the same direction | 8 |
| Other change or repeat | 10 |
| No adjacent point before cutoff or key command | 7 |

18 of the 74 releases had at least two consecutive full steps after release. A step is dated by KF, so a preceding KC write can fall before release. Missing adjacent points do not establish that the driver stopped updating pitch.

**Differential replay.** Keep the release and suppress only subsequent KC and KF writes to that channel until the exclusive end. The tool rejects a missing release or another key command inside the interval.

```sh
node scripts/compare_cps1_modulation.mjs "$PACKS"/Varth*/17*.vgz freeze2 293474 313474
node scripts/compare_cps1_modulation.mjs "$PACKS"/Varth*/17*.vgz freeze8 300626 320626
node scripts/compare_cps1_modulation.mjs "$PACKS"/Varth*/07*.vgz freeze6 473675 477832
```

| Varth capture | Channel | Writes omitted | Different / compared stereo frames |
| --- | ---: | ---: | ---: |
| 17 | 2 | 9 | 9810 / 25365 |
| 17 | 8 | 10 | 8700 / 25365 |
| 07 | 6 | 7 | 5162 / 5272 |

Decompressed SHA-256 for 17 is `97f3865c34d9d88063fd5e5a20ec3a3f83664d7da086d34148010f8514d14c28` and for 07 is `7a01e569e7d22a36fe3b838921628f46d70230970e84a94a48c0e6337bdf0b42`. Post-release writes affect ymfm output in these examples. Neither opcode identity nor Z80 control flow is present in VGM. Verify the target and the release update rule with synchronized driver state before changing playback.

### Attack pitch inheritance

Revisit the [landing exception](#landing-and-release-during-pitch-ramps) using the same 292-file corpus. This separate detector starts at a nonzero key command following an observed release with known KC and KF. It includes KC-only writes and pairs a KC with the next KF on that channel within the chosen gap, timestamped at KF. Stop at the next key command or capture end. Require the entire pitch sequence to contain at least two equal signed increments of magnitude 64–255, then a smaller increment in the same direction and at least 1412 samples without another pitch write. Gaps after the first point must be 1–900 samples. Compare raw KF including both low bits.

```sh
node scripts/survey_cps1_attack_ramp.mjs "$PACKS"/*/*.vgz
node scripts/compare_cps1_modulation.mjs "$PACKS"/*Alpha*/33*.vgz attackKF8 1886691 1906691
node scripts/compare_cps1_modulation.mjs "$PACKS"/*Alpha*/33*.vgz attackKF8 1996955 2016955
node --test scripts/cps1_attack_ramp.test.mjs
```

| KC to KF gap limit | First update limit | Files matching | Runs | Same attack and final KF | Final KF zero |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 900 | 0 | 0 | 0 | 0 |
| 8 | 900 | 3 | 41 | 40 | 24 |
| 44 | 900 | 3 | 41 | 40 | 24 |
| 44 | 44100 | 28 | 187 | 186 | 122 |

All times are VGM samples. These nested selections overlap the earlier survey. Exact timestamp pairing loses the examples. In the widest selection 141 runs had only two to four full increments. All 141 retained attack KF. The other 46 included one mismatch.

On Alpha 33 Credits Roll CH8 the last release was at 1765872. Operator parameters were written starting at 1879639. The next key command at 1879721 reused KC $3E and KF $0C without intervening pitch writes. Nine increments of 254 and a final increment of 238 reached KF $E8 at 1886691. The next attack at 1992689 retained $E8 and its ramp ended at $E8. The observed offset changed across the first ramp. This was the only qualifying run both inheriting pitch without a write and having operator programming between release and attack. The operator marker counts any write to $40–$5F or $80–$FF for that channel, even if unchanged. It cannot identify a score instrument command or establish causality.

Replace only the endpoint KF with the attack KF in the ymfm control render. The first intervention changed 25173 of 25365 stereo frames. The next endpoint was already equal and changed zero of 25365 frames. Do not force an attack offset in playback. A synchronized score trace is needed to distinguish a new instrument's tuning, a bend or an explicit target.

### Instrument programming order and attack KF

Run the [292-file corpus](#held-tl-prediction) and the two Street Fighter II packs separately. The latter contains 92 files with corpus digest `2fe7b2a7b49677b0c0a6f83c7703a1c83adba2854887ccee0e80da1315a3e907`.

```sh
node scripts/survey_cps1_patch_order.mjs "$PACKS"/*/*.vgz
node scripts/survey_cps1_patch_order.mjs "$PACKS"/*Fighter_II*/*.vgz
node --test scripts/cps1_patch_order.test.mjs docs/synth-cps1/fm425-table.test.mjs
```

For each channel, observe the writes between an explicit all-slot release and the next nonzero key mask. Restart the window on repeated release. Carry register state across windows and require known feedback/algorithm, valid KC, KF and all 20 non-TL operator parameters at attack. Count a programming window when it includes at least one non-TL operator parameter write. This can include partial edits or multiple commands. VGM does not identify INSTR boundaries or driver revision.

Compare the channel-relative subsequence of route ($20) and operator registers against this order, skipping absent addresses but rejecting duplicates or reversals. Ignore sensitivity, pitch and unrelated registers for this comparison.

```text
20
40 48 50 58
80 88 90 98
A0 A8 B0 B8
C0 C8 D0 D8
E0 E8 F0 F8
60 68 70 78
```

| Observation | All packs | Street Fighter II pair |
| --- | ---: | ---: |
| Attacks with known state | 252697 | 89647 |
| Programming windows | 10047 | 1557 |
| Subsequence matches | 9730 | 1555 |
| Complete 25-address matches included above | 1535 | 239 |
| Non-TL operator writes ascending | 10017 | 1555 |
| TL present and all TL after non-TL parameters | 9678 | 1552 |
| Operator subsequence matches previous slot-major preview | 0 | 0 |

In the two SF2 packs, 796 programming windows wrote KC then KF, 627 wrote only KC and 134 wrote neither. This does not establish whether the original driver or a capture optimization omitted writes.

The V4.25 table audition now uses the observed grouped order for its full 25-write batch. It retains all values, with no inserted delays or redundant-write suppression. The original two-entry fixture rendered identical stereo samples in ymfm across four blocks of 2048 frames when comparing this order with the previous slot-major order. This checks atomic preview batches only. Tests separately check register order on FM1–FM8.

**Tuning control.** Compare all known attacks, including those without new programming. Group by feedback/algorithm (excluding pan), key mask and the 20 operator settings, then repeat with all four TL values required and included. Ignore channel, pitch, PMS/AMS and global state. A matching register signature cannot identify a ROM instrument.

The [Credits Roll exception](#attack-pitch-inheritance) signature without TL occurred at 609 attacks across 11 files on FM1–4 and FM6–8. Raw KF values 0, 12, 24, 232 and 236 occurred 566, 1, 18, 20 and 4 times. With TL included, 21 attacks matched on CH8 of the same file, once at 12 and 20 times at 232. Across the corpus, 278 of 4958 signatures including TL had more than one KF. Keep signed instrument transpose and track bend separate. Resolving fine tuning needs the actual record, track state and commands before and after the transition.

### Missing patch writes and spacing

Use the [instrument order survey](#instrument-programming-order-and-attack-kf) with the same files and digests. Only grouped programming windows enter the timing report. A missing address means that no such write was recorded in the window. A repeat means an exact byte match to the last observed value at that address on that channel, including writes outside the window. An unknown previous value never counts as a repeat.

```sh
node scripts/survey_cps1_patch_order.mjs "$PACKS"/*Fighter_II*/*.vgz
for pack in "$PACKS"/*/; do
  echo "$pack"
  node scripts/survey_cps1_patch_order.mjs "$pack"*.vgz
done
for file in "$PACKS"/*Fighter_II*/05*.vgz; do
  node scripts/compare_cps1_modulation.mjs "$file" skipRepeats 0 1323000
done
node --test scripts/cps1_patch_order.test.mjs
```

In the two SF2 packs, 1555 grouped windows give 1555 possible route writes and 6220 possible writes per operator field. The last two columns are subsets of recorded writes.

| Field | Missing | Recorded | Prior unknown | Repeated |
| --- | ---: | ---: | ---: | ---: |
| Route | 111 | 1444 | 688 | 25 |
| DT1/MUL | 558 | 5662 | 2752 | 84 |
| KS/AR | 758 | 5462 | 0 | 108 |
| AM/D1R | 884 | 5336 | 0 | 100 |
| DT2/D2R | 3015 | 3205 | 0 | 232 |
| D1L/RR | 50 | 6170 | 0 | 24 |
| TL | 282 | 5938 | 0 | 24 |

Measure gaps in 44100 Hz VGM samples on one channel. Keep other intervening traffic in elapsed time. Across the 239 complete SF2 batches, the median span of the 20 non-TL operator writes was 48 samples and the four TL writes spanned 41 samples. Divide by 19 and 3 respectively. For pairs in incomplete batches separated by at least one missing address within the same phase, predict elapsed samples by multiplying the estimate by the distance in the full order and rounding once. Compare with always advancing one position. Count absolute errors of at most one sample. Complete batches and tested gaps are disjoint, though the songs can overlap.

| SF2 phase | Estimated samples per position | Pairs | Position model hits | One-step hits |
| --- | ---: | ---: | ---: | ---: |
| Non-TL operators | 2.526 | 1939 | 1868 | 0 |
| TL | 13.667 | 90 | 84 | 0 |

For non-TL positions one through four apart the median intervals were 3, 5, 8 and 10 samples. For TL one and two apart they were 14 and 27. In complete batches the median last TL to Key On interval was 13 samples. The non-TL to TL transition across grouped windows ranged widely (10th/50th/90th percentiles 26/40/84663). Do not use it as a fixed delay.

The apparent spacing also varies across packs. Estimating TL spacing separately gave 7/3 samples for Alpha, 8/3 for Mega Man and 41/3 for each SF2 pack. Pooling all nine packs gave just 9/246 TL position hits. Timing alone cannot determine whether the driver, capture or subsequent processing omitted writes. A Z80 trace must include unchanged writes, busy waits and intervening instructions.

**Replay control.** In the first 30 seconds of each Japan (Ryu) I capture, suppress exact repeats only for $20–$27 and $40–$FF throughout playback, including outside programming windows. Preserve every other write and timestamp. In ymfm both comparisons matched exactly.

| Pack | Decompressed SHA-256 | Skipped | Changed / compared stereo frames |
| --- | --- | ---: | ---: |
| Champion Edition | `52d82027a641fd9482dedcce646706f26d7a1493bd7f4a32b8612d0b0197ea4b` | 37 | 0 / 1677900 |
| World Warrior | `1b075e41ca30318f8b84f68489d8df3cb0f789782d724fa30127d3dab8c8754f` | 34 | 0 / 1677900 |

This control covers only the selected addresses, intervals and renderer. Keep the V4.25 preview batch intact until the original driver policy is known.

### Event view and package checks

The FM instrument detail now derives the slot and field from the actual register address. It preserves the dispatched order for both the grouped V4.25 table and the slot-major demo. S1–S4 denote register slots, corresponding to OP1, OP3, OP2 and OP4 in key-mask order. The FM monitor's TL columns use logical operator order.

```sh
node --test docs/synth-cps1/*.test.mjs scripts/*cps1*.test.mjs
node scripts/check_cps1_synth.mjs
archive=$(sh scripts/package_itch_cps1_synth.sh "verify-instr-$(date +%s)")
stage=$(mktemp -d)
unzip -q "$archive" -d "$stage"
node scripts/check_cps1_synth.mjs "$stage"
```

The address tests covered both batch orders on all eight FM channels. Chromium passed on the source tree and the extracted web ZIP with the fallback editor. For a partial mask of $20 the browser check verifies that register slot 2 is enabled and that $48, $F8 and $68 display the correct fields. The ZIP included the license files and the original scores. A separate V4.25 interpreter check using the extracted modules ran duet, bass-and-drums and fm-bend through END in 7, 49 and 16 tick calls respectively. This was a local packaging check.

## External MAME bus capture

Use MAME as an external reference only. The capture tools and temporary images stay outside the Synth package. The tested target is the standard CPS1 sound map in MAME 0.289, machine `sf2ce`. See [source and API links](../REFERENCES.md#external-mame-capture). Do not use these addresses for QSound.

### Check without game data

```sh
python3 scripts/check_cps1_mame.py
node --test scripts/trace_cps1_mame.test.mjs
```

The Python 3.10+ check uses MAME's XML for image sizes, then builds blank temporary regions, a looping main CPU stub and an original Z80 program. No game ROM input is used. MAME checksum warnings for these synthetic images are expected. The Z80 waits for Lua initialization, writes the program bank and OKI pin, sends Tetorica demo voice 0 twice then voice 1, triggers an FM note, issues an OKI start pair and reads status. The blank OKI region cannot validate sample playback. The fixture checks the bus path only.

The synthetic fixture now starts OKI1 before FM1 to exercise the observed 4.25 order. It produced 151 accesses and 75 chip writes (66 patch, seven FM note and two OKI bytes). All matched in order and value. The largest timing delta was 37 samples.

### Record an identified local set

Use a private working directory and absolute paths. Set ROMDIR to the directory containing your own verified set. The session below starts the machine. Select the passage using the emulator controls, then exit MAME normally. Skip this step until the matching set is available.

```sh
mame sf2ce -rompath "$ROMDIR" -verifyroms
mame sf2ce -rompath "$ROMDIR" -autoboot_delay 0 \
  -autoboot_script "$REPO/scripts/capture_cps1_bus.lua" > bus.log
node "$REPO/scripts/trace_cps1_mame.mjs" bus.log > bus.json
```

The header records the application version and machine. Preserve the program and sample hashes, driver identification, clocks, score ID and starting conditions separately. The standard machine XML reports an audio CPU clock of 3579545 Hz. Lua taps begin at script startup. They cannot recover earlier writes. A YM data byte with no observed address is rejected in the chosen window.

- `bus` preserves read/write order, raw address, value, observed Z80 PC and absolute emulated time in attoseconds as a decimal string. The PC observed during the access may already point past the instruction. It is distinct from the score PC. The fixture's first store starts at $000B and reports $000E.
- `writes` contains resolved YM address/data and OKI commands, with links back to the bus event IDs. The importer retains repeated writes and resolves the YM latch before windowing. Read accesses, the $F004 program bank and $F006 OKI pin remain in the bus log. Neither port establishes a sample bank change.
- Choose zero-based bus IDs FIRST and END (exclusive). Use an independently identified score image and [comparison configuration](#v425-ordered-comparison-harness). Check the first aligned divergence and inspect the raw events for sub-sample order. Keep captures and score images local.

```sh
node "$REPO/scripts/trace_cps1_mame.mjs" bus.log "$FIRST" "$END" > window.json
node "$REPO/scripts/compare_cps1_sequence.mjs" window.json config.json
```

IRQ entry, score fetch PC, command operands, track RAM and busy-loop branches still need a driver-specific debugger trace. A chip bus capture alone cannot assign an opcode or identify a driver revision.

### Timer B and score reads in fixed ROM

The second fixture in `python3 scripts/check_cps1_mame.py` assembles an original FM1 track with the 4.25 profile at $4000. A minimal IM 1 handler reads the track from $4019. It consumes INSTR 0, translates the two specific note bytes to KC and stops timer B on END. It does not implement a game driver or generate a full note.

| Vector visit | Score reads | YM2151 register and value (hex) |
| --- | --- | --- |
| 1 | $4019 08, $401A 00 | 14 2A |
| 2 | $401B 2D | 28 0E, 14 2A |
| 3 | $401C 2E | 28 10, 14 2A |
| 4 | $401D 17 | 14 20 |

MAME 0.289 recorded four reads at $0038, five score reads and eight YM writes including setup ($12 C8 and $14 0A). The three successive vector intervals measured 16.019354, 16.019634 and 16.020751 ms. These include CPU dispatch latency for this fixture. They do not establish the game's tempo or IRQ rate.

To enable probes, prefix the MAME capture command with environment assignments. The fixture uses `CPS1_VECTOR=0038 CPS1_SCORE_FIRST=4019 CPS1_SCORE_LAST=401D`. Use independently identified addresses for another program. The vector and inclusive score range are independently optional, disjoint and limited to four hex digits in $0000–$7FFF. Leave them unset for the original bus-only capture. Keep raw logs private as score reads contain program data.

The importer records V and S as reads on `vectorRead` and `scoreRead`. A vector read resets the score context. Bus events and chip writes retain the latest `vectorEvent`, `lastScoreReadEvent` and `lastScoreAddress` when available, including references before a selected window. Event numbers include probes. A vector address may be read as data. A score read may fetch an operand, another track or a future command. For example, the first acknowledgement follows $401A even though INSTR starts at $4019. Verify control flow before interpreting these fields.

### Work RAM and track counters

Run `python3 scripts/check_cps1_mame.py` for the original synthetic FM1 counter test on MAME 0.289. The third program implements just two durations, a half gate and two tempo values. It publishes B (wait), C (gate) and DE (tempo) to $D000–$D003, then writes $D004 once per completed logical tick. $D005 holds fractional carry. **These addresses and the marker are fixture choices.** No commercial driver's RAM layout has been identified.

For the [external capture](#external-mame-bus-capture), set both `CPS1_RAM_FIRST=D000 CPS1_RAM_LAST=D005` to enable the inclusive write probe. Only $D000–$D7FF is accepted. Use `CPS1_VECTOR=0038` for this fixture. RAM stores appear as `workRam` events and never as chip writes. Keep the selected window's initialization stores and first vector. The importer does not synthesize a RAM image from before the window.

Use the same trace conversion and comparison CLI with the following config to compare state. Omit `ramMap` for the separate chip write comparison.

```json
{
  "source": "TRACK FM1\nTEMPO 256\nGATE 128\nNOTE 13, 1\nTEMPO 128\nNOTE 14, 2\nEND",
  "ticks": 10,
  "ramMap": {
    "slot": "FM1", "boundary": 53252, "compareVectors": true,
    "wait": [53248], "gate": [53249], "tempo": [53250, 53251]
  }
}
```

Use one or two byte addresses per field, least significant first. Identify a store that occurs once after the track update, including ticks without new instructions. The comparison samples RAM after that store, retaining unchanged bytes. An unseen byte gives a null field and a missing boundary gives a null observation. The first mismatch reports the tick and available event IDs. Comparison stops at the requested tick count or song end. Optional `compareVectors` compares vector counts relative to the first boundary against the audition clock's 16 ms iterations. It does not check absolute time or startup phase.

| Tick | Vector offset | Wait | Gate | Tempo |
| --- | --- | --- | --- | --- |
| 0–2 | 0, 1, 2 | 3, 2, 1 | 1, 0, 0 | 256 |
| 3–8 | 3, 5, 7, 9, 11, 13 | 6, 5, 4, 3, 2, 1 | 3, 2, 1, 0, 0, 0 | 128 |
| 9 (END) | 15 | 0 | 0 | 128 |

All ten observations matched the Sequencer over sixteen vector visits. This exercises capture and comparison only. The fixture does not issue note writes or establish the gate calculation, tempo overflow or track update order of an original driver.

### Track order and loop counters

The fourth test in `python3 scripts/check_cps1_mame.py` runs two original FM tracks on MAME 0.289. Each has a separate Z80 register set selected by EXX. FM1 plays a three-tick note with LOOP slot 0 and count 3. FM2 plays a six-tick note with LOOP slot 1 and count 1. The handler supports only these notes, absolute loop targets and the final END. It reads the fixed tempo at startup.

| Tick | Tracks fetching score bytes in order | FM1 remaining | FM2 remaining |
| --- | --- | --- | --- |
| 0 | FM1, FM2 | 0 | 0 |
| 3 | FM1 | 3 | 0 |
| 6 | FM1, FM2 | 2 | 1 |
| 9 | FM1 | 1 | 1 |
| 12 | FM1, FM2 | 0 | 0 |

All 13 ticks matched, including the eight ticks with no score reads. Both tracks published state in FM1, FM2 order on each tick. The test independently groups score reads by vector and track range. The next PC after a taken loop points past the newly consumed note. The final PC points past END.

The following `ramMap` replaces the single-track map. Capture $D000–$D022 including tempo initialization. The example deliberately lists FM2 first to check that the expected order comes from the Sequencer.

```json
{
  "boundary": 53282, "compareVectors": true, "tempo": [53280, 53281],
  "tracks": [
    {"slot":"FM2","marker":53269,"wait":[53264],"gate":[53265],"pc":[53267,53268],"loops":{"1":[53266]}},
    {"slot":"FM1","marker":53253,"wait":[53248],"gate":[53249],"pc":[53251,53252],"loops":{"0":[53250]}}
  ]
}
```

Each marker is a distinct store address visited once per active track, including its END tick. Count marker visits even when the value is unchanged. The shared boundary follows all updates. Previously ended tracks retain their final values without another marker. Optional `pc` and `loops` fields also work with the single-track map. Loop keys are 0–3 and an inactive counter is represented by zero. Missing bytes remain unknown. Confirm these conventions and addresses independently for any real driver. This measures a synthetic implementation of the audition rules, with no evidence yet for original slot order, count-zero behavior or loop breaks.

### Zero count, nested loops and conditional exit

The fifth fixture in `python3 scripts/check_cps1_mame.py` runs a synthetic FM1 track in MAME 0.289. Its Z80 routine implements the audition rules for absolute destinations, selector 1 and the four counter slots. This is a consistency test of the 4.25 profile. No original driver code was executed.

| Tick | Observed synthetic execution |
| --- | --- |
| 3 | Slot 0 loads zero and jumps to the immediately following instruction. The first note plays once. |
| 9, 12 | Slot 1 goes from 1 to 0. Slot 2 branches back with 1 remaining on tick 12. |
| 18, 21 | Slots 1 and 2 both hold 1 at tick 18. Both clear on tick 21. |
| 24, 30 | Slot 3 is inactive, then has 2 remaining. Both breaks fall through without changing flags. |
| 36 | Slot 3 has 1 remaining. The break clears it, sets flags to $20 and jumps to $4035. The next note lasts two ticks with gate 1. |
| 38 | END leaves PC at $4037. |

All 39 post-tick snapshots matched for wait, gate, tempo, next PC, note flags, counter bytes and relative vector count. A separate check at the Z80 opcode reader verified 26 fetches including multiple commands during one tick. The fixture consumes TEMPO before the first interrupt. For this program only, $D000–$D003 hold the counters and $D004 holds flags. Set optional `noteFlags` to `[53252]` in the corresponding RAM track map. Identify the correct address separately for any other program.

Node tests exercise zero, nested reuse and all four break slots in profiles 2.00, 3.50, 4.25, 5.00 and 5.02, including independent FM octave storage on 2.00 and 4.25. See [original loop counters](#original-loop-counters) for the two measured profiles. See [break flags](#original-loop-break-flags) for the later mask comparison.

### Gate rounding and tie preview

The sixth Z80 fixture in `python3 scripts/check_cps1_mame.py` exercises the current 4.25 **audition policy**. It deliberately skips patch loading and pitch writes, uses a four-operator key mask and sends real $08 writes to MAME's YM2151. No audio or game-driver equivalence is inferred. The CPU counts the carries in three additions of the gate factor starting from zero. The Sequencer takes the high byte of the product. Each note waits three ticks.

| Tick starting the note | Factor | Gate ticks | Key On / Off ticks |
| --- | --- | --- | --- |
| 0 | 255 | 2 | 0 / 2, 3 |
| 3 | 85 | 0 | 3 / 4 |
| 6 | 86 | 1 | 6 / 7, 8 |
| 9 | 0 | 0 | 9 / 10 |
| 12 | 128 | 1 | 12 / 13, 14 |
| 15, 18 | 128 | 1 | attack at 15 only, tie holds |
| 21 | 128 | 1 | no attack, release at 22, 23 |
| 24 | 128 | 1 | 24 / 25, 26 |

The test ends at tick 27. MAME 0.289 matched 28 snapshots and 19 key writes. See [driver pitch probes](#driver-pitch-probes) for the separate game driver experiment.

To check a local capture, add `"compareKeys": true` to the RAM map and regenerate the trace JSON with `trace_cps1_mame.mjs`. Choose boundaries after both track publication and key writes. The comparison includes every YM $08 data byte for mapped FM channels since the previous boundary (or the window start). The report's `keys` lists ordered decimal bytes including repeated values. An empty string means no writes. A zero byte is FM1 Key Off. Use a matching INSTR and instrument table because the audition only dispatches initialized slots. This checks tick placement and order. Use the separate ordered bus comparison for sub-tick timing.

### Bend and portamento preview at an octave boundary

The seventh synthetic Z80 program in `python3 scripts/check_cps1_mame.py` targets FM1 NOTE 14 with the 4.25 audition profile. It skips instrument setup, uses one base pitch and supports only the durations and gates in this test. The Z80 selects KC $10 or $0E from the sign bit and copies the full operand into KF. This provides a check against the Sequencer's signed pitch calculation at a single octave crossing.

| Tick | Commands and observed register writes in hex |
| --- | --- |
| 0, 1 | BEND 3, KC $10, KF $03, Key On then Key Off |
| 3, 6, 9 | BEND 127, 128 and 255 change the latch only |
| 12 | BEND 4 followed by NOTE writes $10/$04 then Key On |
| 13, 14 | Key Off |
| 15 | BEND 252 followed by NOTE writes $0E/$FC then Key On, release at 16 and 17 |
| 18, 19, 20 | BEND 0 and PORTAMENTO 0 restore $10/$00 and Key On, then Key Off |
| 21 | BEND 12 updates RAM without sending pitch after release. END |

MAME 0.289 matched 22 snapshots and 19 writes (four pitch pairs, eleven key commands).

For a RAM comparison set `comparePitch` on the RAM map. Also set `compareKeys` to check key and pitch order together. The report's `pitchWrites` contains decimal register=value pairs in bus order for mapped FM channels, preserving duplicates. Optional per-track fields `bendRaw` and `portamentoRate` use address lists like `noteFlags`. This fixture uses $D000 and $D001 respectively. Set both operands explicitly before the first compared boundary when mapping both fields. An unset latch has no assumed reset byte. See [the gate procedure](#gate-rounding-and-tie-preview) for alignment and [held pitch ramps](#held-pitch-ramps) for separate VGM observations.

### Volume, pan and master operand

The eighth program in `python3 scripts/check_cps1_mame.py` plays demo instrument 1 (algorithm 4, feedback 4) on FM1 with GATE 0. It releases at tick 1, writes the patch once and records raw PAN and volume without another attack. The test uses the 4.25 audition rules, with MASTER_VOL 127 at the only attack.

| Tick | Raw changes (decimal) | Selected YM2151 writes (hex) |
| --- | --- | --- |
| 0 | VOL 127, PAN 16, MASTER_VOL 127, INSTR 1, NOTE 14 | $20=E4, $60=10, $68=7F, $70=15, $78=7F, $28=10, $30=00, $08=78 |
| 3 | VOL 96, PAN 0 | None |
| 6 | MASTER_VOL 0 | None |
| 9 | VOL 0, PAN 32 | None |
| 12 | VOL 127, PAN 16, MASTER_VOL 127, END | None |

MAME 0.289 matched 13 snapshots and 9 selected writes. The synthetic program records PAN for inspection without writing the route.

Set `ramMap.compareLevels` to true to include routing/FB/algorithm ($20–27) and TL ($60–7F) for the selected FM channels. The report's `levelWrites` preserves order with any selected key and pitch writes. Optional track fields `volume`, `pan` and `masterVolume` take byte addresses as arrays ($D000, $D001 and $D002 in this fixture). Initialize mapped operands before the first boundary. These fields compare the last operand on the issuing track. They cannot establish whether the original driver scales all tracks, how it combines levels or when it updates held notes.

### MSM6295 status replay against MAME

The ninth test in `python3 scripts/check_cps1_mame.py` installs a temporary original ADPCM image in the two OKI regions of MAME 0.289's sf2ce machine. Phrase 1 spans 512 bytes and phrase 11 spans 64. An original Z80 program sets pin 7 high and reads $F002 before, between and after commands. The same image and timed writes then drive Tetorica's existing Oki6295AudioEngine.

| Operation | MAME and Tetorica busy masks (hex, V1 = bit 0) |
| --- | --- |
| Idle, select phrase 1, start V1 | 0, 0, 1 |
| Request short phrase on busy V1, then idle V2, wait about 36 ms | 1, 3, 1 |
| Start long phrase on V2, V3 and V4 | 3, 7, F |
| Stop V1 and V3, restart short V1, stop V2 and V4, wait | A, B, 1, 0 |
| Start, stop and immediately restart long V1, then stop all | 1, 0 |
| Start long V1, wait three intervals, repeat on busy V1, wait two more intervals | 1, 1, 1, 1, 1, 0, 0 |

All 22 low-nibble observations matched across 11 start requests and 5 stop commands. The long phrase survived the busy replacement request while the short one on V2 expired. The duplicate at about 108 ms did not extend the original playback to a second full duration. These observations test slot activity at sampled times. They do not compare decoded audio, attenuation or the exact last frame.

To replay a complete unsliced standard-board capture from idle, use a local, mapped 256 KiB sample image and a known initial pin level. The initial level can be omitted if a pin store precedes the first command.

```sh
node scripts/compare_cps1_oki_bus.mjs bus.json mapped-oki.rom 1
```

The comparator assumes 1 MHz, advances in 44100 Hz frames, preserves same-frame bus order and reports the first differing status with command context. Reads do not clear a pending selection. A $F004 program bank store does not change this sample image. The Node tests separately exercise the 4.25 Sequencer's two demo instrument selections with two note codes and four explicit audition slots. Neither test establishes the original driver's BGM/SFX ownership, allocation or polling rules.

### MSM6295 attenuation and competing requests

Run `python3 scripts/check_cps1_mame.py`. The tenth fixture records MAME 0.289 sf2ce mono 16-bit WAV at 44100 Hz with FM silent. It replays the same bus times and sample image through Tetorica, collecting the left float output through the optional fourth argument to `compareOkiBus`. WAV, ROM and captures are temporary. The two original ADPCM phrases use runs of nibble 3 and B with periods of 32 and 16 nibbles. These signals keep the step index constant and do not exercise clipping or the full decoder.

For each attenuation code use frames [200,1400) relative to the start command's second byte. Divide RMS by each renderer's own code-0 RMS. This removes board gain. The acceptance limit is 0.01 absolute difference in normalized level.

| Code | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9–15 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| MAME | 1 | .6841 | .4992 | .3398 | .2472 | .1835 | .1216 | .0898 | .0590 | 0 |
| Tetorica | 1 | .6873 | .5029 | .3457 | .2512 | .1883 | .1255 | .0941 | .0627 | 0 |

A long phrase on V1 stands in for BGM. About 36 ms later the Z80 requests a short effect. Measure 500 frames starting at offsets 1700 and 2500 from the background start, still relative to the same code-0 baseline. The short window covers a different part of the waveform, so the background alone need not read exactly 1.

| Request | MAME during / after | Tetorica during / after |
| --- | --- | --- |
| Background only | 1.0481 / 1.0388 | 1.0463 / .9930 |
| Effect to busy V1 | 1.0486 / 1.0380 | 1.0446 / 1.0025 |
| Effect to idle V2 | 1.4574 / 1.0373 | 1.4589 / 1.0006 |
| Stop V1 then start effect there | .4905 / 0 | .4967 / 0 |

One alignment from the first burst (Pearson correlation, ±25 frames) placed the MAME window 10 frames later. With this offset held fixed, minimum correlation was .90915 across the nine audible codes and four effect trials. The regression threshold is .85. This comparison does not establish sample equality, absolute gain or a fixed hardware latency. Separate Node controls compare Tetorica PCM exactly against the background, the sum of independent voices and the replacement from the stop frame. Silent attenuation codes still occupied the slot. The synthetic program chooses slots explicitly. Original BGM and effect priority, attenuation mapping and preemption rules remain open.

### MSM6295 pin 7 and Z80 program bank

The eleventh fixture in `python3 scripts/check_cps1_mame.py` uses the [standard sound map](../REFERENCES.md#external-mame-capture) of MAME 0.289 sf2ce. The input clock stays at 1 MHz. Bit 0 of $F006 selects the divider. Each trial starts the same 512-byte phrase on V1, then writes pin 7 again at 58.23 ms without another start. The 32-nibble triangle exposes the effective rate through its period. Measure rising midpoint crossings before and after the write, excluding the transition. The end interval runs from the last busy read to the first idle read, relative to the start command.

| Pin 7 | MAME tone Hz | Tetorica tone Hz | End interval ms |
| --- | --- | --- | --- |
| 1 → 1 | 236.72 → 236.72 | 236.75 → 236.73 | 134.63–138.25 |
| 0 → 0 | 189.37 → 189.37 | 189.37 → 189.34 | 167.35–170.98 |
| 1 → 0 | 236.21 → 189.38 | 236.75 → 189.42 | 152.79–156.44 |
| 0 → 1 | 190.01 → 236.72 | 189.37 → 236.73 | 145.51–149.16 |

All 204 status observations matched. Rates were within 1% of 1 MHz divided by 132 (high) or 165 (low), then by 32. Each end interval includes the predicted time to consume 1024 nibbles at the two successive rates. The polling interval does not resolve the exact transition sample.

During each trial, writes to $F004 selected program banks 0, 1 and 0. The Z80 read $5A, $A5 and $5A at $8000 and copied each result to $D000. A control program with identical instruction timing selected only bank 0 and always read $5A. Within each renderer the two runs produced identical PCM. No sample bank command was sent.

A separate Node test changes the generic OKI renderer's VGM bank register $0F mid-phrase. Its PCM matches a single image containing the corresponding splice at the byte cursor. This is a renderer test only. A board with a different sound map needs its own evidence. These synthetic trials do not establish when a game driver changes pin 7.

## Mapped sequence inspection

The [image tests](../sequence-image.test.mjs) compare reachable rows with PCs visited by the Tetorica interpreter on a shared two-track loop across all five revision profiles. They also cover a cyclic GOTO with unused bytes, out-of-window and overlapping targets, unknown opcodes and truncated operands.

The [browser test](../../../scripts/check_cps1_synth.mjs) imports an original 4.25 image at $BFE0 with its header at $BFE6. FM1 INSTR spans $BFFF and $C000. Both bytes highlight across the row boundary, then Step instruction advances to NOTE at $C001. The test checks invalid header rejection, OKI1 selection, the event jump, unsaved text recovery, exact cassette bytes and mapping after reload. The new fixture checks the bank display across the two rows. These checks establish agreement between the inspector and the preview interpreter. The displayed PC is the track bytecode address, distinct from the CPU instruction address in a MAME capture.

## Reproducible sequence exports

The [export checks](../../../scripts/cps1_sequence_export.test.mjs) compare full write records from a mapped duet with offline replay on five driver profiles. With the 4.25 demo banks the original CLI matched all 35 writes over seven ticks with zero relative sample delta. Changing one unused sample-bank byte caused the fingerprint check to fail. A separate four-tick run checked TEMPO 64 with the OKI table disabled.

The export and offline comparison share the interpreter, preview clock and dispatch logic. Agreement checks serialization, mapping, order and timing within this model. An original Z80 driver capture remains outstanding.

The [Chromium integration suite](../../../scripts/check_cps1_synth.mjs) passed against the source tree with the textarea fallback and the unpacked web ZIP with Monaco. It downloaded the ZIP after the first INSTR, checked all bank hashes and writes against offline replay, continued stepping, and exported a mapped binary byte for byte. The suite also covers cassette restore, Files, pause, resume, Stop and switching to Code.

## Audio ROM comparison

Run `python3 scripts/probe_cps1_hoot.py /path/to/roms` from the project root with extracted 1941 and sf2ce subfolders. The [runner](../../../scripts/probe_cps1_hoot.py) checks audio CPU and OKI SHA-1s against MAME XML, links those files in a temporary directory and supplies blank regions and a waiting 68k stub. Non-audio checksum warnings are expected. Song numbers come from the local HootArchive20180626 xml2/capcom.xml. The [board map](../REFERENCES.md) supplies the command latch. No Hoot runtime is required.

MAME 0.289, four emulated seconds per process, command sent at frame callback 30 to 0x800180. Each separate zero-command control produced zero Key Ons and zero OKI starts. The [comparison](../../../scripts/compare_cps1_hoot.mjs) uses the fixed ROM window for the observed addresses. The model runs up to 1024 ticks and compares a prefix per slot. The PC reported by the read tap identifies the reader. IX identifies the slot even when tracks share addresses.

| Measurement | 1941 Stage 1 | sf2ce Japan (Ryu) I |
| --- | --- | --- |
| Version string, command, header | 2.00, $40, $1F16 | 4.25, $01, $23B6 |
| Audio CPU SHA-1 | 3a00dd5772f38081fde11d8d61ba467379e2a636 | 8258fcaca4ac419312531eec67079b97f471179c |
| Reader PC | $0B36 | $0579 after 12 entry checks |
| IX base and stride | $D280 + $20 per slot | FM $D300 + $20, OKI $D200 + $40 |
| Per-slot fetch addresses matched | 280/280, 208 instructions | 240/240, 160 instructions |
| First track observed vs preview | FM1 vs FM1 | OKI1 vs OKI1 |
| First to last opcode fetch vs preview | 3353 vs 3328 ms | 3481 vs 3472 ms |
| Largest absolute offset after aligning first opcode | 25 ms | 23 ms |
| YM2151 Key Ons including eight before fetch | 49 | 37 |
| KC and KF at eligible Key Ons | 41/41 | 29/29 |
| OKI phrase matches by note | 24/24 | 24/24 |
| OKI start command pairs | 24 | 48 |
| Writes to $F004 | 280 | 277 |

Each comparison uses the latest timed event on the same FM channel, or the latest timed OKI event across OKI tracks. Only notes with one associated Key On and preview pitch writes enter the pitch comparison. Of 49 and 30 FM NOTE events, 41 and 29 had associated Key Ons. Initial key writes are excluded. This attribution is a working model. A matching phrase ID does not verify voice allocation or busy handling. All 24 sf2ce groups contained two identical start pairs. Hardware acceptance of the second pair remains open.

The 4.25 driver skipped two target bytes on a fallthrough LOOP_BREAK. The interpreter decodes the full operand. FM7 also read code in FM1's region. See [simultaneous TEMPO writes](#simultaneous-tempo-writes) for track order. Full bus ordering, work RAM, IRQ cadence and bank selection remain open. The timing comparison aligns first fetches and includes time spent processing other tracks.

For sf2ce, using the big-endian table pointers at $1102 and $1104, eight FM INSTR windows were observed. From the route write until the next opcode fetch, six matched all first 21 modeled writes in order. Excluding timer registers $10, $11 and $14 gives eight matches. None of these eight windows included TL writes. The earlier preview appended four TL writes immediately. See [NOTE levels](#note-levels) for the revision. See [1941 FM records](#1941-fm-records) for V2.00.

## NOTE levels

Repeat the [audio ROM comparison](#audio-rom-comparison) first. In the observed sf2ce window, the same-channel TL write counts between consecutive opcode reads were 116 after NOTE, zero after INSTR and zero after VOL. For each of 29 comparable attacks the filtered TL, KC, KF and key register stream was identical in order and value (203 writes). One further NOTE lacked an associated attack. The 21-write patch comparison starts at the route register and excludes timer traffic and earlier modulation programming. The initial two-attack duet had 55 writes. It now has 56 including the initial channel sensitivity clear.

In 1941 the corresponding counts were 32 after VOL, 32 after INSTR and zero after NOTE. The [1941 model](#1941-fm-records) now matches all 16 groups of four TL writes.

For a controlled run use `python3 scripts/probe_cps1_hoot.py /path/to/roms --levels`. The [generator](../../../scripts/cps1_level_probe.mjs) supplies original scores and 40-byte test records. Lua changes only the private MAME memory image before sending the command. The file on disk keeps its checked hash. The probe compares each channel's ordered TL data bytes after checking the four initial silence writes.

- Four runs covered 96 semitone indices and low scale nibble 0–15 at volume 127. All 1,536 values matched.
- One run covered eight algorithms, nine volumes (127, 126, 119, 111, 96, 80, 64, 32, 0) and four operator slots. All 288 values matched.
- An exploratory held-note test with VOL 127, 80 and 60 and rests between commands produced no intermediate TL group. The next attack used 60.

The following integer model fits those observations. For [one-based attack KC semitone](#attack-tl-at-pitch-boundaries) k (OCTAVE 3 and NOTE 1 give 36 before transpose), compute s = max(0, floor((k − 10) × 2 / 3)), then m = min(255, round(s × 256 / 52)). Add floor(m × lowScale / 128) to the existing static slot level. Carriers add 3 + 127 − VOL and clamp at 127. Modulators retain the low seven bits. This is an empirical fit. See [FM master volume](#sf2ce-fm-master-volume) for the additional carrier offset. Upper scale bits, extreme overflow, ties and other revisions need separate experiments.

## 1941 FM records

Scope is the 2.00 audio CPU image identified in [Audio ROM comparison](#audio-rom-comparison). The big-endian pointer at $1001 points to $10DB. Read taps near $0946/$0948 and $0957 showed the pointer and a stride of 32 bytes. The comparison bounds the local slice at $1DDB (104 slots). This bound is specific to the probe.

| Record offset (decimal) | Observed YM2151 programming |
| --- | --- |
| 0 | NOTE key bits 3–6 for $08. The preview only uses valid operator mask bits. |
| 1–6 | Nonzero +1 enables writes to $1B, $18, $19, $19 using +2, +3, +4 OR $80, +5. Then $38+ch gets +6, or zero if disabled. |
| 7 | $20+ch gets (previous AND $C0) OR byte 7. Reset routing defaults to both outputs. |
| 8–11, 16–31 | Groups $40, $80, $A0, $C0, $E0 in that order. Each group uses offsets 0, 8, 16, 24 plus channel. |
| 12–15 | Four TL base values. INSTR writes these last with track volume applied. VOL repeats this group immediately. |

The first carrier algorithm per register slot is 7, 5, 4, 0. Modulators pass through unchanged. For carriers the empirical rule is `min(127, (base + 127 - VOL) & 255)`. Before the first INSTR, VOL behaved like zero bases and algorithm 0. Default VOL was 127. PAN writes `(previous & 63) | operand`. On algorithm 4, PAN 1 followed by PAN 64 left algorithm 5 active ($45). VOL 100 then raised slot 2 TL from 22 to 49. Reloading the instrument restores its low bits.

The Stage 1 prefix matched 8/8 patch sequences from the first modeled register through TL after filtering YM timer registers $10, $11, $12 and $14. Only 2/8 were contiguous without filtering. All 64 TL writes matched by channel, address, order and value across VOL and INSTR. This does not verify IRQ placement.

Run `python3 scripts/probe_cps1_hoot.py /path/to/roms --levels200`. Two original eight-track scores replace only in-memory data. The test checks 16 INSTR and 48 PAN windows, with alternating LFO enable, eight algorithms, PAN operands 0, 1, 16, 32, 64, 128, 192, 255 and repeated routing changes. Both runs matched all 256 TL data bytes each (one load plus seven volume changes per channel), including high-bit and wrap cases. Initial and final silence writes are checked separately in the probe. The INSTR windows overlap the TL test. Additional NOTE modulation, special key flags, exact timing, MASTER_VOL and end-of-track silencing in the preview remain open.

## Driver pitch probes

Run `python3 scripts/probe_cps1_hoot.py /path/to/roms --pitch` with the SHA-1 checked sound programs listed in [Audio ROM comparison](#audio-rom-comparison). The [generator](../../../scripts/cps1_pitch_probe.mjs) installs original tracks and demo FM records in private MAME memory. The Z80 program runs unchanged. For each FM slot, compare the ordered KC, KF and Key On writes, retaining duplicates. Exclude the initial key-on and the final silent key-on in 1941. This test excludes Key Off, TL, timing and cross-channel ordering.

| Eight-track case, TEMPO 256 | 1941 2.00 matches | SF2CE 4.25 matches |
| --- | ---: | ---: |
| Held, BEND then REST | 24 | 24 |
| Same and changed pitches with tie | 80 | 80 |
| Three-tick slides with tie | 164 | 164 |
| Twelve-tick slides with tie | 418 | 356 |
| Descending two semitones from eight starting notes | 216 | 88 |
| Three-tick slides with separate attacks | 180 | 180 |

BEND values 0, 1, 3, 4, 124, 128, 252 and 255 appeared in the raw KF byte on NOTE. Negative offsets borrow one semitone from KC. The YM2151 uses the high six fraction bits. BEND followed by REST gave no new pitch pair. With tie set the first note attacks, the following notes write pitch without Key On, including the first NOTE after clearing the flag.

For rates 0, 1, 4, 16, 64, 127, 128 and 255, the tested nonzero slides started from the previous target, including interrupted slides. The model steps by twice the unsigned rate in 1/256-semitone units on intervening ticks. Rising results clamp at the target. SF2CE descending results stop after passing it and writing the target, repeating an exact landing once. In 1941 a rate-128 descent from KC $41 to $3E continued through $3D down to $32 within the twelve-tick note. The [lower boundary probe](#glide-tempo-and-lower-boundary) extends the descending model below the normal KC range. See [FM tie and glide timing](#fm-tie-and-glide-timing) for the later BEND and REST tests. Exact IRQ offsets remain unverified.

## FM gate updates

Run `python3 scripts/probe_cps1_hoot.py /path/to/roms --gates` with the audio images above. The [original fixture](../../../scripts/cps1_pitch_probe.mjs) uses FM1–8 with factors 0, 1, 85, 86, 128, 170, 171, 255. Four notes include a tied transition and end with a rest. The probe checks initialization and 1941 cleanup separately. It matches YM $08 values in order per slot and indexes each event by that slot's wait decrement count. A gate decrement precedes the wait decrement in the same update.

| Program | FM1 base, slot stride | Gate store PC / offset | Wait store PC / offset |
| --- | --- | --- | --- |
| 1941 | $D280, $20 | $056E / +6 | $0588 / +4 |
| SF2CE | $D300, $20 | $0741 / +5 | $075B / +3 |

| TEMPO | Updates per track | Matched key writes per game |
| --- | ---: | ---: |
| 64 | 108 | 137 |
| 128 | 54 | 89 |
| 192 | 36 | 76 |
| 256 | 27 | 65 |
| 320 | 22 | 63 |
| 384 | 18 | 59 |
| 512 | 14 | 55 |

MAME 0.289 matched 544 writes per game. All seven runs now use [PlaybackClock](audition-clock.js), shared by the panel, Code API, trace export and CLI comparison. Positive gate values produced Key Off at zero and again on decrement to $FF. Initial zero produced only the latter. Tie inhibited these writes. The clock subtracts whole ticks of lateness before multiplying the wait by the gate factor, then accounts for fractional lateness in units of 1/256 tick. At TEMPO 512, tick 3 begins on update 2 and a six-tick wait loads as five. Factor 170 gives gate 3 and a single release at update 4. At TEMPO 64 a gate of one generates five releases on updates 4–8.

At TEMPO 256 the 26 FM1 wait intervals averaged 16.018 ms in 1941 and 14.639 ms in SF2CE. The $0038 vector tap counted 6–7 and 2–6 entries per interval respectively. The SF2CE intervals varied from 7.911 to 24.474 ms during this short eight-track run. These are RAM write intervals including processing latency. They cannot establish a constant IRQ frequency. The preview schedules updates at nominal 16 ms intervals. Browser timers and audio delivery can add jitter. Exact wall time, simultaneous channel ordering and long waits require further tests.

The trace includes intermediate updates before the requested tick limit. A release exactly at the next tick belongs to that tick, before its instructions. With TEMPO 64 and GATE 0 a one-tick export includes releases at 16, 32 and 48 ms. The next tick includes the release at 64 ms. The [export test](../../../scripts/cps1_sequence_export.test.mjs) checks these positions and the RAM comparison windows. The [Code test](../sequence-code.test.mjs) compares pause/resume, tick stepping and instruction stepping with a glide and repeated releases. Raw Cps1Score steps alone still operate in logical ticks.

## TEMPO during held notes

Run `python3 scripts/probe_cps1_hoot.py /path/to/roms --tempo` with the same local audio images. The [fixture](../../../scripts/cps1_pitch_probe.mjs) initializes all eight tracks with the starting tempo. FM1 or FM8 writes the second tempo at tick 3 and restores the first at tick 9. The other seven tracks use gate factors 63, 64, 85, 128, 170, 192 and 255 with notes lasting 12 and 6 ticks followed by 3 ticks of rest.

| Program | Tempo low/high addresses | Store PC | Fraction address | Reset PC |
| --- | --- | --- | --- | --- |
| 1941 | $D01D / $D01E | $08FF | $D01B | $0903 |
| SF2CE | $D048 / $D049 | $0D8B | $D046 | $0D8F |

Each TEMPO writes the low byte, high byte and then zero to the fractional accumulator. In the 192 → 320 → 192 run the fraction reached $40 before the second change. Keeping that fraction produced an extra FM1 Key Off on update 14 with FM8 controlling tempo. Clearing it gave the observed releases on updates 15 and 16. The [playback clock](audition-clock.js) now discards the fractional progress of outstanding gates and retains whole ticks. This also applies to a repeated 320 operand.

| Start → second → start | Updates per track | Matched YM $08 writes per run |
| --- | ---: | ---: |
| 64 → 256 → 64 | 66 | 72 |
| 256 → 64 → 256 | 39 | 54 |
| 192 → 320 → 192 | 25 | 44 |
| 320 → 192 → 320 | 21 | 42 |
| 128 → 512 → 128 | 33 | 51 |
| 512 → 128 → 512 | 18 | 37 |
| 320 → 320 → 320 | 18 | 38 |

Both conductor positions gave the same counts. Across 14 runs per program the [MAME probe](../../../scripts/probe_cps1_hoot.py) checks 676 ordered key writes per program by channel and update, plus 140 tempo/reset triplets per program. Cross-channel bus order and absolute IRQ timing remain open. The [ROM-free regression](../sequence-code.test.mjs) checks FM1 with FM8 controlling tempo under both stepping modes.

## Simultaneous TEMPO writes

Run `python3 scripts/probe_cps1_hoot.py /path/to/roms --tempo-conflicts`. The [fixture](../../../scripts/cps1_pitch_probe.mjs) writes distinct tempo operands at ticks 3 and 9, reversing their assignment at tick 9. Each combination runs again with the assignments swapped. All runs start at effective tempo 320. The full twelve-slot runs also distinguish the initial writes, with no notes. Other runs use the remaining FM slots for held notes.

The [probe](../../../scripts/probe_cps1_hoot.py) indexes the low byte, high byte and phase reset by stores to the global integer increment ($D01C at PC $00E3 for 1941, $D047 at $00CA for SF2CE). The first store counts as update zero. Using FM1's wait counter would put SF2CE's OKI1 writes one update early. The probe separately checks each FM slot's wait count and YM $08 events.

| Program | Observed order at startup and at both changes | Final writer with all slots |
| --- | --- | --- |
| 1941 | FM1 through FM8, then OKI1 through OKI4 | OKI4 |
| SF2CE | OKI1, FM1, FM2, OKI2, FM3, FM4, OKI3, FM5, FM6, OKI4, FM7, FM8 | FM8 |

| Writers | First change operands in listed order | 1941 final update, forward / reversed | SF2CE final update, forward / reversed |
| --- | --- | --- | --- |
| FM1 + FM8, FM3 + FM4, or OKI1 + OKI4 | 64, 320 | 56 / 37 | 56 / 37 |
| FM8 + OKI1 | 64, 320 | 56 / 37 | 37 / 56 |
| FM1 + FM4 + FM8 | 128, 256, 384 | 31 / 23 | 31 / 23 |
| All in header order | 80 through 256 by 16 | 48 / 35 | 33 / 30 |

MAME 0.289 matched 202 tempo/reset triplets and 535 key writes in 12 runs per driver. The last writer sets the next increment. Replaying the local unmodified songs also matched the first slot and all 280 and 240 compared per-slot fetch addresses respectively. These results establish TEMPO order for the two measured drivers. They do not establish the complete ordering of interleaved FM and OKI bus traffic or the behavior of other revisions.

## Simultaneous FM and OKI attacks

Run `python3 scripts/probe_cps1_hoot.py /path/to/roms --bus` with the private, SHA-1 checked images above. The [fixture](../../../scripts/cps1_bus_probe.mjs) replaces the score and instrument data in temporary emulator memory. It selects phrases 1–4 on OKI1–4, using an original four-byte-per-entry table at $2222 for SF2CE. FM uses the demo patch, octave 3 and gate 192. All parts wait three ticks, attack at ticks 3, 6 and 9, then rest at 12. The two layouts use all eight FM slots or just FM4. Each layout keeps all four OKI slots.

The [capture check](../../../scripts/probe_cps1_hoot.py) compares one ordered stream of (driver update, register or port, value) from update 1 through the update reaching tick 12. The global increment stores above mark update boundaries. The comparison includes YM2151 data for key ($08), KC/KF ($28–37), TL ($60–7F) and all MSM6295 command bytes ($F002). It excludes patch setup, final cleanup, timers, bank writes, address latch timing and sub-update latency.

| Driver | Tempo | YM writes, FM1–8 / FM4 only | OKI bytes per layout |
| --- | ---: | ---: | ---: |
| 1941 | 128 | 144 / 18 | 36 |
| 1941 | 256, 320 each | 120 / 15 | 36 |
| SF2CE | 128 | 240 / 30 | 56 |
| SF2CE | 256, 320 each | 216 / 27 | 56 |

All 12 runs matched in MAME 0.289. The playback clock and dispatcher now order each boundary Key Off before that channel's next attack. At tempo 256, update 6 has FM1 Key Off, FM1 pitch and Key On, FM2 Key Off, FM2 pitch and Key On, and so on. SF2CE also writes TL before pitch. The [stepping test](../sequence-code.test.mjs) checks tick, instruction and mixed stepping.

The following OKI behavior is an **offline prediction for this fixture**. The panel and Code API still use the chosen audition voice, one start pair per playable NOTE and the chosen attenuation.

- 1941 issued stops $08, $10, $20, $40 after the FM slots on every attack. The next update issued $81 $10, $82 $20, $83 $40, $84 $80 after that update's FM writes. At tempo 320 the first starts followed the FM releases on update 4.
- SF2CE issued each start pair twice in one update. For OKI1 the first pair preceded FM1 and the second preceded FM2. OKI2–4 followed the same pattern with the next FM pairs. The second request persisted with missing FM slots. Each retrigger added one stop before its first pair. The initial attack had no stop inside the comparison window.

A repeated request does not establish two audible attacks. The tests use the local sample ROMs and a fixed note spacing. See [busy and idle voices](#oki-retries-on-busy-and-idle-voices) for the follow-up. The comparison checks port writes, not final audio or cross-chip Web Audio synchronization.

## OKI retries on busy and idle voices

Run `python3 scripts/probe_cps1_hoot.py /path/to/roms --oki-busy`. The [probe](../../../scripts/probe_cps1_hoot.py) uses the same two private Z80 programs and simultaneous attack scores as above. It substitutes a temporary original sample image with phrase lengths 2, 32, 256 and 2048 bytes, then reverses the assignment. All four phrases repeat byte $19. Each driver runs both assignments with FM4 alone and FM1–8 at TEMPO 128, 256 and 320. Each trial attacks three times per voice.

In MAME 0.289 the write tap samples the low four bits of $F002 before each command byte and again at the following opcode fetch. These are observer reads. No conclusion about which driver instruction polls status follows from them. Repeating every trial with the observer disabled gave identical command bytes, PCs, update indices and emulated write times in all 24 comparisons. The window starts at update 1 and ends at the tick 12 rest, excluding initialization and cleanup.

| Observed behavior | 1941 (2.00) | SF2CE (4.25) |
| --- | ---: | ---: |
| First start pairs | 144 | 144 |
| Stops targeting busy / idle voices | 40 / 104 | 40 / 0 |
| Retry pairs targeting busy / idle voices | 0 / 0 | 126 / 18 |
| Command bytes | 432 | 616 |

- 1941 wrote a stop at PC $088C before every attack, including all idle targets. The following update wrote the select and trigger at $07F7 and $0800.
- In those trials SF2CE issued a stop at $06BD only for targets observed busy. The [boundary sweep](#sf2ce-stop-decision-at-natural-end) below tests the interval between polling and writing. Every first pair ($06DB, $06E1) was followed by a retry ($06F6, $06FB). All 18 idle retries switched the target from idle to active. For the 126 busy retries the bit remained set. The bit alone cannot distinguish a running sample from a restart. The earlier [independent busy replacement test](#msm6295-status-replay-against-mame) checks that distinction over longer intervals.
- The gap between trigger bytes in SF2CE was 162.59 microseconds with FM4 alone and 2174.30–2404.22 microseconds with all FM tracks. In the latter layout the two-byte phrase on V1 or V4 ended before each retry. At the shorter interval the same phrase was still active. Dropping repeated bytes unconditionally would lose real starts. These timings depend on the code path and are not fixed delays for the Synth.

### Replay and limits

The [replay](../../../scripts/compare_cps1_oki_bus.mjs) drives Tetorica's existing MSM6295 renderer at 1 MHz. In the original comparison command times were rounded to 44,100 Hz and both status checks used the command frame. Pin 7 low and high are separate sensitivity checks. Neither result establishes the physical pin level. The probe reports differences on the addressed voice separately from differences in the complete four-bit status.

| Driver | Status observations per pin setting | Addressed bit differences low / high | Full mask differences low / high |
| --- | ---: | ---: | ---: |
| 1941 | 864 | 4 / 0 | 80 / 12 |
| SF2CE | 1232 | 0 / 0 | 48 / 0 |

The four addressed-bit differences with pin 7 low occurred at TEMPO 128 with only FM4 in the 1941 fixture. Other voices can reach their sample ends between adjacent writes. See the [follow-up](#oki-short-phrase-end-timing) for the 12 high-pin differences. These tests compare status, not PCM waveform equality. The [ROM-free tests](../../../scripts/compare_cps1_oki_bus.test.mjs) check cursor preservation and restart on all four voices with representative gaps. Interactive audition still sends one pair using the selected voice and attenuation. Driver scheduling and the audio renderer are unchanged.

## OKI short phrase end timing

Repeat the preceding `--oki-busy` probe with the updated scripts. Each observer read now retains its own $F002 timestamp, including the read at the next opcode fetch. The 12 differing masks in 1941 all concerned bit 0 while addressing other voices. V1 played the two-byte phrase (four nibbles). Sampling before and after adjacent writes counted four distinct ends multiple times.

| TEMPO | FM tracks | Update | Differing reads | Renderer first idle frame | MAME model first idle frame |
| ---: | --- | ---: | ---: | ---: | ---: |
| 256 | 4 | 10 | 2 | 29927 | 29930 |
| 128 | 1–8 | 19 | 4 | 36657 | 36654 |
| 320 | 1–8 | 6 | 2 | 27471 | 27473 |
| 320 | 4 | 6 | 4 | 27092 | 27095 |

Frames are derived at 44,100 Hz from capture origin, rounding the predicted MAME end up to the next frame. They describe status boundaries, not measured audio latency.

[MAME 0.289](../REFERENCES.md#external-mame-capture) uses an integer stream rate. At fixed pin 7 high, 1 MHz divided by 132 gives 7575 Hz there. The renderer retains the fractional rate (about 7575.758 Hz). The diagnostic advances the existing decoder to the whole tick count at each absolute timestamp, preserving event order. Changing one factor at a time gives these full-mask mismatch counts.

| Capture | Reads | Renderer, rounded frames | Fractional, raw time | Integer, rounded frames | Integer, raw time |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1941 | 864 | 12 | 11 | 2 | 0 |
| SF2CE | 1232 | 0 | 0 | 0 | 0 |
| Original Z80 test | 6432 | 539 | 544 | 115 | 0 |

Run `python3 scripts/check_cps1_mame.py` for the independent Z80 test (32 starts with varied delays, 201 reads each). For a full fixed-pin trace with attosecond timestamps use `node scripts/compare_cps1_oki_bus.mjs trace.json bank.rom 1 --clocks`. Only the integer/raw comparison determines success in this mode. The result explains the emulator observations without changing playback, allocation or retry behavior. It does not establish a rounded clock on physical hardware.

## SF2CE stop decision at natural end

Run `python3 scripts/probe_cps1_hoot.py /path/to/roms --oki-stop` with the private SF2CE sound program and MAME 0.289. Run `python3 -B scripts/probe_cps1_hoot_test.py` without ROMs to check the trace analysis. This experiment targets driver 4.25, the simultaneous attack score above and original test samples.

The decision follows the **saved status bit**. A voice can expire before the stop reaches the chip. The PCs below are the register values logged by the bus taps at access time.

| PC | Access | Observation |
| --- | --- | --- |
| $05D9 | Read $F002 | Poll MSM6295 status |
| $05DD | Write $D022 | Save the polled byte in work RAM |
| $06B4 | Read $D022 | Read the saved byte before handling this voice |
| $06BD | Write $F002 | Send the stop mask when the saved bit is set |
| $06DB / $06E1 | Write $F002 | Send the first sample and voice pair |
| $06F6 / $06FB | Write $F002 | Repeat the pair |

The probe distinguishes the poll at $05D9 from observer reads and the driver's read at $06C0 after a stop. For every attack it checks the polled byte against both RAM accesses, then checks the presence or absence of the stop, its mask and the two pairs. A separate run without the extra status and RAM read taps checks command PCs, bytes, update indices and timestamps.

At each tempo and FM layout the first run uses 2048 bytes per phrase. For each voice, count the whole 7575 Hz ticks from its first trigger to the poll preceding its second attack. Divide by two and round down for a short length in bytes. Repeat with that length, one extra byte, and both alternating assignments across voices. These lengths target the second attack. The third attack is also counted, with its own poll and timing.

| TEMPO | FM tracks | Idle at poll, no stop | Ended after poll, stop | Still busy, stop | Status reads around commands |
| ---: | --- | ---: | ---: | ---: | ---: |
| 256 | 1–8 | 24 | 8 | 8 | 512 |
| 256 | 4 | 17 | 15 | 8 | 526 |
| 128 | 1–8 | 10 | 22 | 8 | 540 |
| 128 | 4 | 17 | 15 | 8 | 526 |
| 320 | 1–8 | 24 | 8 | 8 | 512 |
| 320 | 4 | 24 | 8 | 8 | 512 |

All 240 retriggers followed the saved bit. Of these, 116 skipped the stop, 76 stopped an already idle voice and 48 stopped a busy voice. The gap from poll to the first command (stop or select) ranged from 459.83 to 15684.95 microseconds. For example, at TEMPO 256 with FM1–8, increasing the four lengths from 159/141/122/103 bytes to 160/142/123/104 produced four stops on already idle voices across eight retriggers, up from zero.

All 30 controls matched. All 3128 observer reads matched the fixed-high [MAME clock diagnostic](#oki-short-phrase-end-timing), including the 120 initial attacks excluded from the retrigger counts. This result applies to these BGM tracks. Effect arbitration and other RAM flags remain untested. The [4.25 preview](#driver-slots-in-the-preview) now stores a tick snapshot. The measured gaps remain open.

## SF2CE BGM and effect ownership

Run `python3 scripts/probe_cps1_hoot.py /path/to/roms --oki-effects` with MAME 0.289 and the local SHA-1 checked SF2CE sound ROMs. The [probe](../../../scripts/probe_cps1_hoot.py) runs the 4.25 Z80 program. The BGM, effect record and sample image are original fixtures in temporary memory. The two sends go through the main CPU sound latch at $800180. No game music or samples are required in the repository.

- Frame 30 sends command 1, the TEMPO 256 / FM4 fixture. BGM tracks OKI1–4 select phrases 1–4 at driver updates 3, 6 and 9. Each phrase is 2048 bytes.
- Frame 32 or 35 sends command $25. Its replacement at $228A has type $80, phrase 5, a single voice bit in the upper nibble with attenuation zero, and a priority byte. The 200-byte test uses priority 1. The 2048-byte tests use 0 and 5. Each runs separately on V1–V4.
- The tap sees $D050 set to the target mask at PC $0375. In the short runs it returns to zero at $0D16 before the next eligible BGM attack. The long runs end observation before the effect ends. Each trigger mask comes from the second OKI byte independently of the phrase number.

| Effect start | Length in bytes | Runs | BGM start updates on the targeted slot | Suppressed BGM updates |
| --- | ---: | ---: | --- | --- |
| Before first note, update 1 | 200 | 4 | 6, 9 | 3 |
| Before first note, update 1 | 2048 | 8 | None | 3, 6, 9 |
| During first note, update 4 | 200 | 4 | 3, 9 | 6 |
| During first note, update 4 | 2048 | 8 | 3 | 6, 9 |

All 12 effects arriving during the first note stopped the busy BGM slot before selecting phrase 5. The other 12 started on an idle slot. In all eight short trials, the missed BGM note stayed silent after the effect ended until the next scheduled note. There was no immediate restart or relocation to another voice. All other slots retained their three scheduled starts. Both the first and retry pairs are checked separately.

All 24 controls without observer status reads matched the instrumented runs in command bytes, PCs, updates and timestamps. Across 1216 command bytes, 2432 bracketing status reads matched the [fixed-high MAME timing comparison](#oki-short-phrase-end-timing). The [ROM-free tests](../../../scripts/probe_cps1_hoot_test.py) reject a wrong ownership mask, missing stop or missing return to BGM.

Priority 0 and 5 gave the same ownership outcome against BGM for long one-shot effects. This does not establish how two effects compare their priorities, what type $81 does, or how starting a new song affects an existing effect. The first send was always the BGM command, even when the effect sounded first. These are bus and status results. The audition engine is unchanged.

## SF2CE effect priorities and restarts

Run `python3 scripts/probe_cps1_hoot.py /path/to/roms --oki-priority` with the same SHA-1 checked SF2CE sound program and MAME 0.289. This [probe](../../../scripts/probe_cps1_hoot.py) sends only effects. In temporary memory it redirects commands $25–$2C to eight original four-byte records. The two synthetic phrases use 240 and 160 bytes. Both select one fixed voice with attenuation zero. No program code is patched.

For V1–V4 send A (phrase 5, priority 3) at video frames 30, 48, 66 and 84 respectively. Send B (phrase 6) two frames later while A is busy. Stop collecting at frame 102. Earlier slots can keep repeating as later slots start. Group writes by the actual stop or trigger mask. Each table cell was tested on all four voices.

| A | B | Lower B (1) | Equal B (3) | Higher B (5) |
| --- | --- | --- | --- | --- |
| $80 | $80 | A finishes | B cuts A, then idle | B cuts A, then idle |
| $80 | $81 | A finishes, then B repeats | B cuts A and repeats | B cuts A and repeats |
| $81 | $80 | A repeats | B cuts A, then idle | B cuts A, then A repeats |
| $81 | $81 | A repeats | B cuts A and repeats | B cuts A and repeats |

For these nonzero priorities an equal or higher B stopped the active voice and started immediately in all 32 cases. None of the 16 lower-priority requests interrupted A. A lower $81 could still become the next repeating phrase when A was $80. The equal-priority $80 cleared the saved $81 priority, whereas a higher $80 left it available after the interruption.

The probe checks each stop and its busy transition, the first start pair, the immediate busy retry and the later starts on an idle slot. A repeat means at least two further starts in the observation window. These are fresh sample commands, not continuation at a saved sample offset. For each slot, RAM writes at $D440 + 16 × (voice − 1) + 1 tracked active priority. The last priority at offset +4 (zero if never written) agreed with the repeating phrase or idle outcome.

All 12 paired runs with observer status reads disabled matched command bytes, PCs, timestamps and the sequence of tracked RAM writes. The [fixed-high clock comparison](#oki-short-phrase-end-timing) matched all 4280 status observations around 2140 command bytes. The [ROM-free tests](../../../scripts/probe_cps1_hoot_test.py) reject missing stops, incorrect saved priorities and incorrect returns. Priority zero, a third competing effect, explicit cancellation and other driver revisions remain open. This diagnostic does not change interactive playback.

## SF2CE priority zero, cancellation and three effects

Run `python3 scripts/probe_cps1_hoot.py /path/to/roms --oki-extended` with the same private SF2CE 4.25 audio program, original temporary records and MAME 0.289. The [probe](../../../scripts/probe_cps1_hoot.py) uses phrases A/B/C (IDs 5/6/7, 240/160/120 bytes). For priority and three-effect trials, send the records two video frames apart, starting at frames 30/48/66/84 on V1–V4. Observe through frame 102. Verify stops, select/trigger pairs, busy retries, fresh starts and active/saved priorities in work RAM.

**Priority zero.** A type $81 request at priority 0 starts on an idle slot but does not repeat after its natural end. A second $81 at 0 replaces it, as does a type $80 at 1. A lower $81 at 0 sent during a priority-3 $80 does not start after it ends. A priority-0 $80 does not interrupt a priority-3 $81 loop. These five trials on each voice distinguish permission to start from a nonzero saved restart priority.

**Three effects.** A is $81 priority 3. B is $80 priority 5 and interrupts A. While B plays, the next request C can compete separately with B and with the saved A.

| C type | C priority | Immediate interrupt of B | Repeats after the one-shot |
| --- | ---: | --- | --- |
| $81 | 2 | No | A |
| $81 | 3 | No | C |
| $81 | 4 | No | C |
| $81 | 7 | Yes | C |
| $80 | 3 | No | A |
| $80 | 7 | Yes | A |

The equal saved rank (3) case is distinguishable by phrase ID even though the rank is unchanged. After a higher one-shot C, A starts again without replaying B. This supports a single saved repeating effect in the tested sequences.

**Explicit cancellation.** Start four $81 loops at priority 3 on frames 30/32/34/36. Send one control on frame 37 or 38, then a $80 on each slot at frames 42/44/46/48, using priority 1 or 3 in separate trials. Observe the mask written at PC $05CC and both status reads. Frame 37 caught all four voices busy for $F2–$F6. By the $F0 stop write, some voices had already ended. At frame 38 V3 was between starts. All stopped slots ceased repeating.

| Latch command | OKI stop byte | Target | Priority after stop | Priority 1 accepted | Priority 3 accepted |
| --- | --- | --- | ---: | --- | --- |
| $F0, $F2 | $78 | All four | 0 | Yes | Yes |
| $F3 | $08 | V1 | 0 | Yes | Yes |
| $F4 | $10 | V2 | 0 | Yes | Yes |
| $F5 | $20 | V3 | 3 | No | Yes |
| $F6 | $40 | V4 | 3 | No | Yes |

For $F5/$F6 the active and saved priority bytes remained 3 despite silence. Local inspection of the SHA-1 checked sound program with MAME unidasm shows direct addresses at $045A/$0461 and indirect loads at $0468/$046F before the common clearing path. This may explain the asymmetry. It does not establish design intent or behavior on another revision. The table only describes OKI effects. In particular $F0 and $F2 need not be equivalent for music.

All 35 runs (5 zero, 6 triple, 24 cancellation) matched their controls without status taps for command PCs, bytes, timestamps and tracked RAM writes. All 9352 bracketing status reads around 4676 OKI command bytes matched the fixed-high MAME clock comparison. A multi-voice stop is checked against the full mask. No commercial audio assets are distributed. These tests do not change the Synth's interactive playback.

## SF2CE stops during BGM and song changes

Run `python3 scripts/probe_cps1_hoot.py /path/to/roms --oki-song` with MAME 0.289 and the private SF2CE 4.25 sound program. The [assembler fixture](../../../scripts/cps1_bus_probe.mjs) places two original TEMPO 256 scores at $23B6 and $2FD9. Both play FM4 and all four OKI tracks. Song 1 uses phrase IDs 1/2/3/4 and song 2 uses 2/3/4/1. Each sample is 2048 bytes. The [probe](../../../scripts/probe_cps1_hoot.py) compares YM2151 register $08 key sequences, OKI commands and status, the $D050 ownership mask and active priority writes.

Frame 30 starts song 1. Frame 35 sends a priority-3 type $81 effect (phrase 5) on one slot after the first BGM attack. Frame 36 optionally sends a control. Each row runs separately on V1–V4. The individual control always targets the slot occupied by the effect. The mask below is the four-bit voice mask, before shifting left three bits for the OKI stop byte.

| Control | Stop mask at PC $05CC after control | Later BGM attacks | Effect |
| --- | --- | --- | --- |
| None | None | FM4 and three free slots | Repeats |
| $F0 | All four | None | Stops |
| $F1 | None | FM4 and three free slots | Repeats |
| $F2 | Effect slot | FM4 and all four slots | Stops |
| $F3–$F6 | Selected slot | FM4 and all four slots | Stops |
| $F7 | Three BGM slots | None | Repeats |

The FM check separates the eight-channel key sweep from the three scheduled FM4 attacks. The $F1 result concerns this score only. It does not establish a general no-op. The $F2 mask differs from the four-loop trial because only one slot was owned by an effect here.

**Song change.** Four additional trials per slot send song 2 on frame 38 and a type $80 effect (phrase 6) on frame 43, between the first and second attacks of song 2.

| Frame 36 control | Incoming priority | Result on the target slot |
| --- | ---: | --- |
| None | 1 | Original loop continues through the song change. Song 2 skips its slot. Phrase 6 is rejected. |
| $F2 | 1 | Song 2 uses the slot, then phrase 6 takes it on all four voices. |
| Individual stop | 1 | Song 2 uses the slot on all voices. Phrase 6 takes V1/V2 but is rejected on V3/V4. |
| Individual stop | 3 | Phrase 6 takes the slot on all voices. |

After $F5/$F6 the ownership bit cleared and the rotated song played, yet the active priority byte ($D461/$D471) retained 3. The song command did not clear it. The equal-priority trial distinguishes this from a disabled voice. These findings cover a single effect, the two synthetic songs and a running driver, not power-on or other revisions.

All 40 runs matched paired controls without observer status reads for OKI command bytes, PCs, timestamps, tracked RAM writes and YM key sequences. The fixed-high MAME clock replay matched 5364 status reads around 2682 command bytes. The [ROM-free test](../../../scripts/probe_cps1_hoot_test.py) rejects a spurious priority reset, missing FM key event or unexpected phrase 6 on V3. Interactive playback remains unchanged.

## SF2CE stops with multiple effect owners

Run `python3 scripts/probe_cps1_hoot.py /path/to/roms --oki-multi` with the same local SF2CE 4.25 sound program and MAME 0.289. The [probe](../../../scripts/probe_cps1_hoot.py) selects the original FM4 and four OKI track score at TEMPO 128. Frame 30 starts song 1. Frames 32–35 send a priority-3 $81 loop (phrase 5) for each selected slot V1–V4 before the first BGM attack. Each phrase is 2048 bytes. Frame 39 falls between the first and second scheduled BGM attacks. Observe until frame 102.

For each of the six two-slot, four three-slot and one four-slot combinations, compare no control, $F2 and $F7. The effect mask E is the low nibble of $D050. Check its progression as effects start, the $05CC stop byte and the busy bits immediately before and after that write. Separate the initial $78 song setup and per-note $06BD stops from the control under test.

| Frame 39 | OKI stop byte | Later FM4 attacks | Later OKI starts |
| --- | --- | --- | --- |
| No command | None | Both | BGM only in slots outside E. All loops repeat. |
| $F2 | E shifted left 3 | Both | All four BGM tracks return on the next note. No effect repeats. |
| $F7 | (15 XOR E) shifted left 3 if nonzero | None | Only the effects repeat. With E = 15 there is no OKI stop write. |

For example, V1 and V3 give E = $05. With all slots busy, $F2 sends $28 and leaves status $0A. In the separate $F7 trial it sends $50 and leaves $05. The mask is relative to ownership even when the same sample is playing on multiple slots.

Six more runs start with all four slots owned by effects. $F0 stops all four and ends FM attacks. $F3–$F6 each release just one slot. That slot plays the two remaining BGM notes while the other three effects keep repeating. This includes V3 and V4 despite their retained effect priority. Switching to song 2 produces the YM key sweep and three new FM4 attacks, with no OKI stop or song 2 sample starts. Occupying all OKI voices does not suspend FM sequencing.

All 39 controls without observer reads matched OKI command bytes, PCs, timestamps, tracked RAM writes and YM key sequences. The fixed-high MAME clock comparison matched 3746 status reads around 1873 command bytes. The [ROM-free tests](../../../scripts/probe_cps1_hoot_test.py) reject swapped masks, a spurious full stop, lost ownership and missing restarts. These results cover individual looping effects assigned before the first note. They do not establish arbitration for simultaneous natural ends or shared multi-bit effect records. Interactive playback is unchanged.

## SF2CE stop decisions near a one-shot end

Run `python3 scripts/probe_cps1_hoot.py /path/to/roms --oki-end` with the local SF2CE 4.25 sound program and MAME 0.289. As in the multiple-owner test, start the TEMPO 128 FM4 score at frame 30. Send a priority-3 loop (phrase 5, 2048 bytes) at frame 32, a priority-3 one-shot (phrase 6) at frame 35 and $F2 or $F7 at frame 39. Rotate the one-shot across V1–V4, with the loop on the next slot wrapping V4 to V1. Vary the one-shot length across 160, 220, 235, 250, 300 and 400 bytes. These lengths bracket this fixture's boundary only.

The [probe](../../../scripts/probe_cps1_hoot.py) captures the driver's $D050 ownership reads at tap PCs $0452/$0453 for $F2 and $04CA for $F7. The two reads for $F2 agreed. Independently observe the physical busy mask immediately before and after the OKI stop write at $05CC. These instants differ. An idle bit at the write does not establish that the sample had ended when the driver read ownership.

| Control | Released before ownership read | Owned at read, idle at write | Owned at read, busy at write |
| --- | ---: | ---: | ---: |
| $F2 | 8 | 4 | 12 |
| $F7 | 8 | 8 | 8 |

With the one-shot on V1 and loop on V2, 220 and 235 bytes both gave status $0E before the stop. At 220 bytes $D050 had already fallen to $02, giving $10 for $F2 or $68 for $F7. At 235 bytes the driver read $03, giving $18 or $60 respectively. The same busy bits therefore produce different commands. After $F2 all four BGM tracks played their next two notes. After $F7 the loop continued without further BGM starts.

The [Sequencer helper](oki-audition.js) predicted all 48 stop bytes from the captured ownership values. All 48 runs matched paired controls with the observer status reads disabled for command bytes, PCs, timestamps, tracked RAM accesses and FM key sequences. Fixed-high replay matched 3936 status reads around 1968 command bytes. The helper models the OKI byte for these two controls only. Ownership tracking, song state and polling times are not inferred by this API.

## Driver slots in the preview

The optional 4.25 player uses the [one-shot](#sf2ce-bgm-and-effect-ownership),
[priority](#sf2ce-effect-priorities-and-restarts) and
[stop](#sf2ce-priority-zero-cancellation-and-three-effects) experiments above.
These tests use generated scores and the original Tetorica demo kit.

- [Code test](../sequence-code.test.mjs) checks V3 ownership, a stale completion
  after replacement, loop recovery, a suppressed note and the next BGM start.
- [Browser test](../../../scripts/check_cps1_synth.mjs) exercises both the panel
  and the Code worker through the audio worklet. A loop must produce another
  start after the sample ends. Stopping it must clear ownership.
- [Trace test](../../../scripts/cps1_sequence_export.test.mjs) compares exported
  and CLI writes with explicit expected bytes for simultaneous V2/V3 starts,
  a busy V3 retrigger and a later idle start.

The live player tags each command batch and accepts status only for the latest
batch. The offline player counts elapsed nibble clocks. BGM snapshots the busy
mask at the first dispatch of each score tick. A change during instruction
stepping leaves the saved bits intact. For example, if the renderer reports an
idle V1 after INSTR, the following NOTE still sends $08 if V1 was busy at the
start of the tick. An explicit individual stop or effect takeover cancels a
pending music retry on that slot.

### Comparing the preview dispatcher with SF2CE

Run the [local probe](../../../scripts/probe_cps1_hoot.py) twice with the ROM
directory and respectively `--bus` and `--oki-stop`. Both use the Synth's
[dispatchTick](dispatch.js) for 4.25. The bus fixture keeps long samples busy.
Across six SF2CE layouts the selected 756 FM writes and 336 OKI bytes matched
in driver update and relative order. The six 1941 controls now use the
2.00 preview clock (432 FM writes and 216 OKI bytes).

For the [boundary sweep](#sf2ce-stop-decision-at-natural-end), feed the
measured low status bits from each poll to the dispatcher before processing
that update. Compare the resulting OKI bytes and update numbers against the
capture. The comparison does not supply expected stops or retry bytes to the
dispatcher. All 1,564 command bytes matched across 30 trials, including
240 retrigger decisions (116 idle, 76 expired after polling, 48 still busy).
This checks the decision given the poll, not prediction of poll time.

The trace places each music retry between the corresponding odd and even FM
slots, including when either slot is absent. The worklet schedules [initial and BGM retries](#sf2ce-initial-and-music-retry-timing)
and [automatic restarts](#sf2ce-browser-loop-timing) separately from the first request.
Separate Web Audio ports do not guarantee cross-chip timing. For the
observed range of gaps see [busy and idle voices](#oki-retries-on-busy-and-idle-voices).

## SF2CE OKI volume

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-volume`.
The [generator](../../../scripts/cps1_oki_volume_probe.mjs) assembles original
scores for the same private SF2CE 4.25 program as the busy tests. Each has FM4,
OKI1–4, TEMPO 256 and attacks three updates apart. Use generated 18-byte
phrases for idle starts and 2048-byte phrases for the busy case. Compare every
write to $F002 from updates 1–99 in order, including stops, retries and missing
commands. The expected stream uses the Synth dispatcher. Initial starts use
no VOL or MASTER_VOL.

| Sweep | Cases | Matched bytes |
| --- | ---: | ---: |
| VOL 0–255 with initial master | 2 | 68 |
| MASTER_VOL 0–255 with VOL 8, 12, 15 and 16 | 8 | 2,284 |
| Single master writer on FM4 or OKI2 | 2 | 1,056 |
| Busy voices with VOL 8, 9, 10, 255, 7, 0, 1, 8 | 1 | 416 |
| VOL 0–31 at master 0, 3, 31, 63, 64, 66, 67, 127, 128 and 255 | 10 | 1,600 |
| INSTR record offsets +2 and +3 separately, 0–255 at VOL 5 | 8 | 4,224 |

The total is 31 cases and 9,648 command bytes. Tables use at most 64 records
per run to keep the patch at $2222 clear of the score at $23B6. Neither
trailing byte changed the observed attenuation for these type $80 records.

The following integer model fits those observations. It describes external
behavior. The exact Z80 arithmetic and untested operand combinations remain
open.

- The initial output is consistent with track volume 8 and master offset 0.
- For a written master byte M, the offset is 15 at 0–2 and 128–255.
  For 3–127 use `((66 - M) >> 2) & 15` with arithmetic right shift.
  Thus 63–66 select offset 0, and 67 returns to 15.
- Compute `8 - VOL + offset`. Codes 0–8 go into the low nibble of both
  triggers. Results outside that range produce no command, including no stop
  on an already busy voice. A later valid note can still retrigger.
- A master write on FM4 affects OKI3 and OKI4 in the same update. OKI1
  and OKI2 already ran. A write on OKI2 before NOTE affects OKI2–4.
  The model captures the level on each note, including during stepping.

Manual audition, interactive effect attenuation and the Web Audio Master
slider remain separate. No conclusion about 1941, FM TL scaling, fades or
the original sample bank follows from this comparison.

## 1941 OKI volume and start delay

Use the private 1941 sound program with MAME and command $40. Run
`python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-volume200` and
repeat with `--bus`. The [volume generator](../../../scripts/cps1_oki_volume_probe.mjs)
uses original tracks mapped at $1F16 and synthetic sample data. The
[bus generator](../../../scripts/cps1_bus_probe.mjs) uses the same playback
clock and dispatcher as the Synth for 2.00. No probe-side start shift or
sorting is applied.

| Volume fixture | Cases | Matching $F002 bytes |
| --- | ---: | ---: |
| Each of V1–4 plays all 256 VOL operands, 18-byte samples | 8 | 3,168 |
| Repeated VOL 0–8 with 2048-byte samples | 1 | 396 |
| VOL then rest before NOTE, 2048-byte samples | 1 | 204 |

All 3,768 command bytes matched in order and driver update through update
100. The gap case covers only the attacks in this window. In the six
additional 1941 bus runs the selected 432 YM writes and 216 OKI bytes
matched in relative order at TEMPO 128, 256 and 320 with FM4 or FM1–8.

- An attack writes the single-slot stop mask even when idle. One driver
  update later the driver sends the phrase and trigger after FM processing.
  No duplicate pair was observed. The preview uses 16 ms per update.
- The initial trigger matches VOL 8. For voice number V (1–4), the observed
  second byte is `(0x10 << (V - 1)) | ((8 - VOL) & 255)`. The low nibble
  selects attenuation. Underflow can set additional voice bits. The tests
  compare command requests, not whether all requested voices sounded.
- The [dispatch probe](#1941-opcode-table-boundary) explains why $1A
  disrupted the attack sequence. No 4.25 master scaling or effect
  priority is applied to 2.00. Exact IRQ duration,
  concurrent SFX and zero-delay note collisions remain unverified.

## 1941 opcode table boundary

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --dispatch200`
with the 1941 program identified above. MAME 0.289 runs command $40 with
an original score in memory at $1F16 and one track at $1F30. Repeat for
FM1 and OKI1. The read tap checks these address sequences in order.

| Score opcode | Vector reads | Handler entry |
| --- | --- | --- |
| $00 | $0891, $0892 | $08C5 |
| $19 | $08C3, $08C4 | $0B1B |

The table occupies 52 bytes from $0891 through $08C4. In a separate
exploratory trace, $18 used $08C1–$08C2 and entered $0AFF. With $1A
at $1F36, both slots read $08C5–$08C6 and jumped to $203E in the
score area. Those vector bytes are actually the start of the $00 handler.
The repeatable test avoids that jump. Tetorica stops at $1A–$1F rather
than executing arbitrary score data. This finding applies to the tested
1941 program only. SF2CE has a separate $1A handler.

The $19 handler calls the byte reader at $0B1F and returns via $0B1E.
Each track toggles $00 twice, then plays 32 attacks. Insert eight $19
commands before each attack, sweeping all 256 operand values once.
Each modified track fetched 618 consecutive score bytes and entered
$0B1B 256 times. Compare against the same track omitting those commands.
Across updates 0–101, all 282 FM1 and 96 OKI1 non-timer writes matched
by update, destination, value and order. Each run included 1,650 YM
timer writes. Their interleaving can change, including $12/$14 during
update 3. This test establishes neither cycle equality nor the absence
of other RAM effects. SKIP_BYTE describes the observed score behavior.

## SF2CE operator level bias

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --bias425`.
The [probe](../../../scripts/probe_cps1_hoot.py) uses the SHA-1 checked
SF2CE program in MAME 0.289 with synthetic scores for command $01.
The first two pairs of runs compare FM1 and OKI1 with and without
eight $19 commands before each of 32 notes. Each operand occurs once.
The modified track at $23D0 has 619 bytes and 620 observable reads through
$0579, including a second read of its first byte.

| Slot | $00 vector → entry | $19 vector → entry | $1A vector → entry |
| --- | --- | --- | --- |
| FM1 | $0D1B → $0D51 | $0D4D → $0F1B | $0D4F → $0F22 |
| OKI1 | $0F5B → $0F91 | $0F8D → $107F | $0F8F → $1079 |

These are two-byte vectors. Each table occupies exactly 54 bytes before
the first handler. The probe checks vector reads and the $00 entry
without jumping through $1B–$1F. The other entry addresses come from
single-instruction memory read traces. The editor treats $1B–$1F as
out of table for 4.25. No conclusions follow for 3.50 or 5.x.

In FM1 the Z80 initializes $D314 to $7F. All 256 operands appeared in
order at $D314 with observed write PC $0F21. A separate read tap showed
four reads per attack at $09A6. OKI1 entered its ordinary byte reader,
with no corresponding FM1 stores. With MASTER_VOL 64, VOL 6 and an
18-byte phrase, all 129 OKI command writes including retries matched
the control in value and order. This comparison does not test timestamps.

The [level fixtures](../../../scripts/cps1_level_probe.mjs) sweep all
256 operands across eight algorithms, with varying operator weights.
For register slot s in 0–3, take bits 4–6 of instrument byte 10 + 3s
as weight w. For operand b, let p = (b >> 2) & 31. The signed adjustment
to the base TL is truncation toward zero of the following expression.

```
(p < 16 ? 15 - p : 16 - p) * w / 8
```

Both carriers and modulators receive this adjustment. With weight 7,
operands 0, 64 and 127 contribute +13, 0 and −13. The original default
of 127 reproduces the earlier fixed deduction. The calculation runs on
the CPU before YM2151 TL writes. The editor calls this operand TL_BIAS
as a description of the measured behavior. All 8,192 TL values matched
in channel-local order for 2,048 attacks at VOL 96. The sweep does not
cover every combination of key scaling, tied notes and TL overflow.

## SF2CE FM master volume

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --master425`
with the same SHA-1 checked SF2CE program and MAME 0.289. The
[level fixtures](../../../scripts/cps1_level_probe.mjs) replace the song
at $23B6 and eight 40-byte instruments at $1222 in memory. The
[bus checker](../../../scripts/probe_cps1_hoot.py) compares the score
against Z80 writes in order, including driver update number, YM address
and value for $08, $28–37 and $60–7F. Updates use the $00CA write
to $D047. The comparison starts at update 1 after initialization and
ends on the rest after the final attack.

| Writer and conditions | Runs | FM attacks | Selected writes matched |
| --- | ---: | ---: | ---: |
| OKI1, master 0–255, default VOL and TL_BIAS | 8 | 2,048 | 18,432 |
| OKI1, master 0–255, varying VOL and TL_BIAS | 8 | 2,048 | 18,432 |
| FM4 and OKI2 separately, master 96–127, varying VOL and TL_BIAS | 2 | 512 | 4,608 |
| OKI1 changes master to 64 during eight sustained notes | 1 | 16 | 144 |

All 41,616 writes matched, including 18,496 TL values. FM1–8 used
algorithms 0–7 respectively. In mixed runs VOL cycles through 127, 96,
64 and 0. TL_BIAS cycles through 127, 64, 0 and 255 every four notes.
These are paired cases, not a full Cartesian product.

- At reset the FM result matches master 127. With M in 0–127, add
  127 − M to the existing carrier attenuation before saturation at 127.
  With M in 128–255 every tested carrier TL was 127. Modulator TL
  still follows its patch and TL_BIAS. The measured output does not
  identify the exact intermediate Z80 arithmetic.
- At TEMPO 256, a note at tick 3 with duration 12 and GATE 192 was
  already sounding when OKI1 set M at tick 6. No immediate TL change
  occurred. All eight tracks used the new setting at tick 15.
- OKI1 runs before FM1. OKI2 runs between FM2 and FM3. FM4's write
  before its own note affects FM4–8 in that update. Earlier attacks
  retain their original values. The [OKI attenuation rule](#sf2ce-oki-volume)
  consumes the same operand with a different scale.

This covers ordinary attacks, not fades, tied notes, exact Z80 cycle
timing or other revisions. The Web Audio Master slider is independent.

## SF2CE levels through ties

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --tie425`.
The [level fixture](../../../scripts/cps1_level_probe.mjs) uses the FM
master setup above with eight tracks, algorithms 0–7, TEMPO 256 and
32 notes per track. Enable tie before the first note and clear it
before the last. Alternate two notes at code 13 with two at code 17.
Mix VOL and TL_BIAS as above. One of OKI1, FM4 or OKI2 sets MASTER_VOL
96–127 before each note in three separate runs.

All 4,680 selected YM writes agreed by update, address, value and order.
All 768 notes refreshed four TL registers, including consecutive notes
at the same pitch. Only the first note per track keyed on. The last
note exited the tie and allowed gate release. The existing NOTE path
already reproduced this. The test does not cover simultaneous slides.

## SF2CE sound latch fades

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --fade425`.
The [probe](../../../scripts/probe_cps1_hoot.py) uses MAME 0.289 and the
same local SF2CE audio program. It installs [original tracks and an FM
record](../../../scripts/cps1_fade_probe.mjs) and an 18-byte OKI phrase.
The 68k side sends song 1 on frame 30. On frame 55 it writes speed to
$800188 then $F8 or $F9 to $800180. The Z80 sees $F00A and $F008.
The command byte belongs to the main CPU interface, separate from the
sequence opcode table. The earlier single-latch trial had zero speed.

The observed command update was 25 (RAM $D047 marker). Sample the final
RAM state after each update through 305 inclusive. Compare active flag
$D038, little-endian phase $D03C–D and the two attenuation offsets
$D03E–F. Also compare FM1 register $60 and every OKI write at $F002 in
update order. NOTE occurs every third update. FM1 uses algorithm 7 and
starts with TL 6 on the measured operator. OKI1 uses VOL 8.

| Speed | $F8 selected writes | $F9 selected writes |
| --- | ---: | ---: |
| 0 | 465 | 465 |
| 1 | 96 | 465 |
| 64 | 428 | 465 |
| 128 | 448 | 285 |
| 255 | 456 | 189 |

All 2,810 snapshots and 3,762 writes matched. Local address inspection
with MAME unidasm identified the control entries at $04CF and $04D6
and the update at $00CA. The [independent model](audition-clock.js)
uses the following observed behavior for a fresh command from idle.

- Zero speed clears the fade state. Otherwise add speed once per driver
  update after acceptance. On carry clamp to $FFFF and clear active.
- $F9 starts at phase 1. FM attenuation is the high byte shifted right
  once. $F8 starts at $B000. On acceptance the FM offset is 88, OKI is
  zero, and we observed TL 127 then 94 and OKI stop $78. On subsequent
  updates complement the phase high byte before shifting right once.
- After each increment the OKI offset is the FM offset divided by four,
  rounded down. In this fixture offsets beyond 8 suppress both triggers.
  FM attacks add the FM offset to 6 with saturation at 127. Test speed
  255 reached completion in both directions during the window.

The snapshot helper covers fresh commands. The following tests extend
coverage to the Code playback path.

## SF2CE fade direction and effects

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --fade-changes425`
with the same MAME and SF2CE audio program as the fresh fade test. The
[fixture](../../../scripts/cps1_fade_probe.mjs) adds a looping effect on
OKI2 at frame 45 (phrase 5, 2,048 bytes, attenuation 2, priority 3).
Send speed 255 at frame 55, release the command latch with $FF at frame
75, then issue the second command. The normal second send is at frame
78. The late reversal uses frame 160. In this fixture the observed
acceptance updates were 25, 49 and 135 respectively.

| First → second | New speed | Selected music writes |
| --- | ---: | ---: |
| F8 → F9 | 128 | 153 |
| F9 → F8 | 128 | 465 |
| F9 → F9 | 128 | 189 |
| F8 → F8 | 128 | 453 |
| F9 → F8 late | 255 | 405 |
| F9 → F9 | 0 | 465 |
| F8 → F9 | 0 | 453 |

All 1,967 end-of-update RAM snapshots matched the four fields in the
fresh fade test. Compare FM1 $60 and ordered OKI music writes separately
within each update (2,583 writes). All seven cases also retained eight
effect restarts from update 49 through 287, each sending $85 $22 twice.
Initial F8 matched another 206 writes per run in order, including the
FM reset sweep on all eight channels, FM1 patch and note restoration and
OKI stop $68 excluding voice 2. Exclude timer registers and the ordinary
FM1 gate release before acceptance. A separate FM1 rest trial restored
the patch without replaying the previous note.

For an active fade the same direction ignores the new nonzero speed.
Reversal complements the phase high byte, preserving the low byte.
When reversing into F8 the high byte has a floor of $B0. The late trial
gave $B093 at update 135. The offsets stay unchanged until the next
update. Speed zero clears the state in either direction.

The [Code implementation](fade425.js) advances on the playback clock.
The MAME comparison covers these fixtures and selected writes, not
arbitrary patches, competing FM effects, commands between browser
callbacks, full chip waveforms or cycle timing. The score editor does
not encode latch commands as opcodes.

### Sequencer fade controls

Run `node scripts/check_cps1_synth.mjs`. The browser fixture uses the
original demo score with 4.25 Driver slots and a looping effect on voice 2.
The test observes messages sent to the audio ports and the Register view.

- Fresh $F8 at speed 255 sends the FM silence/restore batch and OKI $68
  (stop voices 1, 3 and 4). Voice 2 retains its effect. Initial attenuation
  is FM 88 and OKI 0.
- At default tempo 32, the next score tick spans eight driver updates.
  Phase $B000 + 8 × 255 = $B7F8 gives FM 36 and OKI 9. Reversing to $F9
  at speed 128 keeps both levels at the command boundary. The view tabs
  retain their vertical position. Clear resets both levels.
- Pause accepts a fade command. Stop clears the latch and disables the
  commands until playback or stepping starts again. The controls stay
  hidden in manual mode and 2.00 Driver slots.

This checks browser integration. The separate [driver comparisons](#sf2ce-fade-direction-and-effects)
cover the latch model. No new game ROM or music data is used in this test.

## SF2CE fade matrix

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --fade-matrix425`
with MAME 0.289 and the SHA-1 checked local SF2CE audio program. The
[fixture](../../../scripts/cps1_fade_probe.mjs) generates eight original
40-byte records, eight tracks and two looping effect definitions. The
[runner](../../../scripts/probe_cps1_hoot.py) uses synthetic OKI phrases.
No game score, patch, sample or raw trace is required in the repository.

FM1–8 use TEMPO 256, explicit GATE 0, VOL 127 down to 29 in steps of 14,
and keys 13–20. Rotate all eight algorithms across the channels every
nine updates from update 33 through 96. Each direction tests 64 INSTR
changes and 208 attacks after latch acceptance. Effects on OKI voices 2
and 4 start via commands 37 and 38 on video frames 43 and 45. Send the
fade with speed 255 on frame 55. The Z80 read of $FF at $F00A occurred
in update 24 after that update's attacks, one earlier than in the FM1
experiment. Count $D047 markers at PC $00CA, not video frames.

Compare register, value and order by update from the speed read through
update 103 inclusive. Exclude YM timer registers $10–12 and $14. Separate
OKI effect restarts from the music stream. Both streams matched.

| Command | Music writes including initial reset | Effect writes | Restart updates (V2, V4) |
| --- | ---: | ---: | --- |
| $F8 | 3,489 | 16 | 45, 48 and 80, 83 |
| $F9 | 3,080 | 16 | 46, 49 and 80, 83 |

- Each music run includes 64 × 22 patch writes, 208 × 7 attack writes
  and 216 Key Off writes. Fresh $F8 adds 408 FM reset/restore writes
  and $28 to stop OKI voices 1 and 3. For the effects, replay the measured
  idle reports into OkiSlots425 and compare both select/trigger pairs per
  restart. This checks ownership and commands, not sample-end prediction
  or cross-chip ordering between a restart and a music write.
- Before the fix each INSTR missed $38+channel ← 0 immediately before
  $20+channel. Driver slots now use the same sensitivity reset as fresh
  $F8. This observation covers records with modulation disabled. Manual audition now also includes the sensitivity clear before the
  21-write route/operator group.
- In register slot order the fade offset affected TL starting at algorithms
  7, 5, 4 and 0 respectively, capped at 127. Modulator levels retained
  their unfaded values. The comparison covers these records and levels,
  not arbitrary modulation settings or the final analog signal.

### Initial FM gate factor

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --initial-gates`
with MAME 0.289 and the local 1941 and SF2CE audio programs identified
above. The [generated tracks](../../../scripts/cps1_pitch_probe.mjs)
use no fade or OKI commands. Each FM track plays four notes of 3, 6, 12
and 24 ticks followed by a three-tick rest. Run all eight channels with
GATE omitted, GATE 0 and GATE 255. Compare the gate-factor stores in
each 32-byte track block and every YM2151 $08 value and update per
channel. Check initialization and the 1941 cleanup separately.

| Program | FM1 factor | Initialization PC | GATE store PC |
| --- | --- | --- | --- |
| 1941 (2.00) | $D285 | $02AF | $090A |
| SF2CE (4.25) | $D304 | $0281 | $0D96 |

Both programs wrote zero on initialization. Only the explicit cases
wrote a second value. Counts below are per program across eight channels,
excluding initialization and cleanup. Repeated Key Off writes count.

| TEMPO | Omitted | GATE 0 | GATE 255 |
| --- | ---: | ---: | ---: |
| 128 | 96 | 96 | 128 |
| 256 | 64 | 64 | 96 |
| 384 | 64 | 64 | 64 |

All 1,472 key writes agreed across 18 runs. At TEMPO 256 the attacks
occurred at updates 0, 3, 9 and 21. With omitted or zero GATE, releases
were at 1, 4, 10 and 22. With 255, they occurred at 2/3, 8/9, 20/21
and 44/45. This explains the earlier update 25 release in the preliminary
fade trial. Initial FM state now uses zero for these two profiles.
Other revisions and OKI tracks retain the previous unverified default.

## Hardware LFO on instrument load

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --lfo` with MAME
0.289 and the two local programs identified in [Audio ROM comparison](#audio-rom-comparison).
The [original fixture](../../../scripts/cps1_lfo_probe.mjs) rotates 20 records
through all eight channels at TEMPO 256. Each track loads an instrument,
plays a tied pair and attacks again. The initial phase of the shared LFO
is a chip property. The Z80 programs its registers and requests resets.

| Record field | 1941 (32 bytes) | SF2CE (40 bytes) |
| --- | --- | --- |
| Enable shared writes | +1 nonzero | +1 bit 7 |
| $1B waveform | +2 | (+1 >> 5) & 3 |
| $18 rate | +3 | +2 |
| $19 PM depth | +4 OR $80 | +3 OR $80 |
| $19 AM depth | +5 | +4 |
| $38 + channel | +6 when enabled, else zero | +6 when enabled, else zero |
| Operator AM enables | +20 through +23 bit 7 | +28 through +31 bit 7 |
| Phase reset | None observed | +1 bit 1, independent of bit 7 |

Offsets are decimal from the record start. When enabled, the five
writes from $1B through sensitivity occur in table order above. When
disabled, only channel sensitivity is cleared before routing. Other
channels keep their sensitivity and the last shared settings remain.
On SF2CE a reset writes $02 then $00 to $01 after $08 on attack. The
second note of the tied pair had neither a new attack nor a reset.
The Z80 does not need to write a stream of KC/KF or TL values to produce
hardware vibrato or tremolo. This does not identify software modulation
opcodes or resolve the untested revisions.

The [comparison](../../../scripts/probe_cps1_hoot.py) checks every non-timer
YM write in order with its update number, using $D01C or $D047 markers.
Exclude $10, $11, $12 and $14, the 176-write silence sweep before playback
and the equivalent 1941 cleanup. Results include 160 instrument loads and
480 notes per program.

| Program | Matching YM writes | Phase reset pairs |
| --- | ---: | ---: |
| 1941 | 6,336 | 0 |
| SF2CE | 7,584 | 128 |

The same command repeats the [fade matrix](#sf2ce-fade-matrix) with
bit 7 and bit 1 set, four waveform codes and channel sensitivity $73.
$F8 matched 4,209 music writes and $F9 matched 3,752. Each also matched
16 effect writes. This includes restoration of the shared LFO on $F8.

The [WASM test](../sequence-lfo.test.mjs) renders the original sine voice
at KC $4A for 65,536 stereo frames on each profile. After the first 512
frames, rising zero-crossing intervals spanned 124–130 samples for vibrato
and 127–128 for tremolo. The maximum to minimum 512-frame RMS ratios were
approximately 1.02 and 7.2 respectively. These are measurements of ymfm
output. The MAME comparison covers bus writes and driver updates, not
sample-accurate audio equivalence, analog output or sub-update latency.

### OKI control instructions

Run `python3 scripts/probe_cps1_hoot.py /path/to/roms --oki-controls` with the SHA-1 checked 1941 and SF2CE sets. [Synthetic scores](../../../scripts/cps1_oki_controls_probe.mjs) replace the music and banks in temporary memory. No game bytes are required for the [unit tests](../oki-controls.test.mjs).

MAME 0.289 runs the sound CPU. At TEMPO 256, compare update number, order, address and value of all $F002 commands from update zero and all non-timer YM2151 writes after setup (updates 1 onward). Stop before END cleanup. At each subsequent update boundary sample the last stored bytes for all four OKI tracks. Markers are 1941 $00E3 → $D01C and SF2CE $00CA → $D047.

| Case | Updates | 1941 matched writes | SF2CE matched writes |
| --- | ---: | ---: | ---: |
| FM1–4 with OKI1–4, 18-byte samples | 0–62 | 568 | 948 |
| Same score, 2,048-byte samples still busy at retrigger | 0–62 | 568 | 1,000 |
| OKI1–4, 18-byte samples, operand sweep | 0–194 | 1,024 | 1,024 |

All 5,132 bus writes and 642 four-track snapshots agreed. The sweep assigns 64 consecutive values to each slot, covering 0–255 once per driver for PAN, GATE, BEND, TRANSPOSE and PORTAMENTO in combination. OCTAVE cycles through 0–7 and NOTE through 1–31. The mixed score separates commands with notes, changes global transpose with FM active, and crosses rests and repeated ties. These runs check update boundaries, not individual CPU cycles.

- 1941 at $D380 + 32 × (voice − 1) stores flags at +3, GATE at +5, octave × 12 at +7, transpose at +8, bend at +9, portamento at +13 and PAN at +18. No timed sample stop or phrase change followed those controls. PAN stores (old & $3F) OR operand and writes that byte to YM2151 $28–2B (KC of FM1–4). For example OKI1 PAN 69 then 128 wrote $45 then $85 to $28. This can affect a sounding FM note.
- SF2CE flags at $D482 + 16 × (voice − 1) were checked. The mixed trace showed no corresponding FM parameter writes in the OKI records for those controls. The UI retains the PAN operand for inspection. GLOBAL_TRANSPOSE affects the shared FM pitch in both cases.
- Bit 0 marks REST. Bit 7 on entry to NOTE suppresses the entire stop/start sequence, even if the previous sample has ended. REST preserves it. NOTE copies bit 6 to bit 7, clearing bit 6 on 1941 and retaining it on SF2CE. Clearing bit 6 does not cancel an already pending suppression. No sound is stretched or restarted to fill a tie.

Only these sets and ordinary music slots were measured. Other revisions and high OCTAVE operands remain open. See the separate effect experiment below.

### OKI tie during effect ownership

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-ties`. The [generator](../../../scripts/cps1_oki_tie_probe.mjs) supplies four synthetic OKI tracks, 2,048-byte music samples and one replacement sound command ($25) in temporary emulator memory. MAME 0.289 runs the identified sound programs above. The song starts at frame callback 30 and the effect at 35. TEMPO 256 gives one tick per update. Compare updates 0–20, excluding final cleanup.

The four music tracks attack at 3 and arm ties at 3 and 9. SF2CE explicitly toggles the persistent flag off at 6 and 12. The effect takes one voice at update 4. Test each voice in turn, plus an untied V1 control for each duration. At update 4 on 1941, the queued music start precedes the effect stop and start. At 6 the pending tie suppresses the note. The remaining three voices provide a concurrent check for unintended interference.

| Effect size | Ownership cleared, 1941 / SF2CE | First eligible music NOTE, tied / control |
| --- | --- | --- |
| 200 bytes | 7 / 8 | 9 / 9 |
| 400 bytes | 11 / 11 | 15 / 12 |

The longer effect blocks the NOTE at 9. The track still updates the tie, suppressing the NOTE at 12 even though the slot is free. The eligible NOTE sends a stop and queues a start one update later on 1941. SF2CE starts on that update and retries. No missed event is replayed.

All 20 runs matched the ordered $F002 bytes and update numbers (537 for 1941, 845 for SF2CE), 420 four-track flag snapshots and both ownership transitions per run. Ownership is observed at $D084–87 (1941, value 8 on the targeted voice) or $D050 (SF2CE, bit mask). Flag addresses and update markers follow the preceding experiment.

This is an ownership replay test. The generator supplies measured release updates for these particular scores, and checks them against the RAM trace. It does not predict end time from sample size. The 1941 clock uses the ownership mask from the same effect implementation as the Synth. The following experiment tests priorities and loops separately.

### 1941 interactive effects

Run from the repository root with local ROMs and MAME (tested with 0.289).

```sh
python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-effects200
python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-ties
```

The [generator](../../../scripts/cps1_oki_effects200_probe.mjs) redirects command pointers in the temporary 1941 sound ROM image. Command $25 uses a big-endian pointer at $104D. Each synthetic record contains five bytes in order, $80 for one-shot or $81 for loop, phrase, attenuation, one-hot voice mask and priority. The [runner](../../../scripts/probe_cps1_hoot.py) compares the Z80 writes to $F002 against the Synth's generated commands. No game samples or scores are included.

- An accepted trigger sends a single-voice stop even when idle ($036A), then one select and start pair ($079D, $07A1). A natural loop restart sends only the pair.
- Equal or higher priority can interrupt the current effect. A lower-priority one-shot is ignored. One pending loop can survive a higher-priority one-shot or wait for it to end. A weaker loop cannot replace a stronger saved loop. A one-shot matching the saved priority clears that loop.
- Priority zero starts on an idle slot but leaves ownership clear ($D084–87). Command $F2 stops occupied effect slots individually in ascending voice order. The Synth's targeted stop has no verified equivalent in this experiment.

All 607 bytes matched across ten cases. Counts were priorities 12, attenuation 24, loop 133, resume 136, deferred loop 133, saved priority 136, equal priority 6, zero priority 3, stop all 16 and stop subset 8. The comparator requires at least two complete repeats for looping cases and takes the repeat count from the capture. This checks byte order, not exact restart timing. Live playback uses renderer status reports. The separate tie comparison above also passed again with both drivers.

### 1941 OKI loop restart timing

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-loop200` with MAME 0.289 and the same local 1941 sound CPU as above. The [generator](../../../scripts/cps1_oki_effects200_probe.mjs) sends one looping effect to one voice per run. The [checker](../../../scripts/probe_cps1_hoot.py) consumes actual Z80 reads without adding status reads. [ROM-free tests](../../../scripts/probe_cps1_hoot_test.py) cover delayed and spurious writes.

Each read at $0055 ($F008) marks a scan. In the initial scan the trigger replaces the targeted slot's status read. Subsequent scans read $F002 at $077B four times in V1–V4 order. Only the target read with the corresponding busy bit clear permits a restart. The checker uses the Synth's expected select/trigger bytes and verifies both PCs and time deltas, rounding MAME attosecond differences to the nearest 3,579,545 Hz Z80 clock.

| Synthetic bytes | V1 restarts | V2 | V3 | V4 | Interrupted |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 11 | 1060 | 1059 | 1059 | 1061 | 7 |
| 12 | 717 | 736 | 726 | 740 | 7 |
| 200 | 65 | 65 | 65 | 65 | 0 |
| 512 | 25 | 25 | 25 | 25 | 1 |

All 7,518 restarts followed the observed target read. In 7,503 cases the phrase select ($079D) followed 183 clocks later. In 15 cases an intervening YM timer A status read at $003E ($F001 bit 0) accompanied a delay of 738 clocks. The trigger ($07A1) followed the select by 17 clocks in every case. These 200 and 755 clock totals start at the driver's poll, excluding time spent waiting for that poll.

**Independent end prediction.** For each read compare the low nibble against a busy interval ending at floor(trigger time in seconds × 7575) + 2 × byte length, using the integer MAME stream rate at pin 7 high. Of 71,280 reads, 71,279 matched. In both runs the 12-byte V4 case read idle at 1.079999832380874720 s, about 0.168 microseconds before the predicted 1.080 s boundary. The cause remains open. The checker prints these differences separately from driver decision failures. No correction offset is applied.

The measurement covers isolated looping effects. It does not establish the scan schedule with concurrent music or multiple effects. The browser still responds to worklet status reports and does not reproduce Z80 instruction timing.

### 1941 concurrent OKI loop timing

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-concurrent200` with the same MAME 0.289 setup. The [fixture generator](../../../scripts/cps1_oki_effects200_probe.mjs) assembles four original OKI tracks at TEMPO 256, each playing 60 notes at VOL 6 with phrases 5–8. Command $40 starts music at frame 30. Starting at frame 35, one priority-4 looping effect is requested per frame. Test all six pairs of slots and the reversed order V4, V3, V2, V1 with both 11- and 200-byte effect phrases.

The [checker](../../../scripts/probe_cps1_hoot.py) begins on the first $0055 scan after all requested effects have triggered. The first music note on each track precedes the comparison. Each scan must poll V1 through V4. For an idle effect slot the next two OKI accesses must match the Synth's select and trigger in physical voice order. Check delays independently on either side of the select. Reject music stops and starts on owned voices. Each free voice must receive the remaining 59 music attacks with its own phrase and attenuation.

| Effect bytes | Slots | Status reads | Restarts | IRQ before select | IRQ between writes | Music attacks |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 11 | Six pairs | 25,932 | 12,072 | 62 | 6 | 708 |
| 11 | All four | 4,280 | 3,987 | 14 | 0 | 0 |
| 200 | Six pairs | 25,932 | 756 | 3 | 0 | 708 |
| 200 | All four | 4,280 | 251 | 2 | 0 | 0 |

All 17,066 restarts matched the observed status decisions and expected bytes. Normally $077B to $079D took 183 clocks and $079D to $07A1 took 17. A timer A interruption added 555 clocks to the affected interval. In six cases (two V1/V4, four V3/V4), the delay occurred **after** the select, making the byte gap 572 clocks. Treating the pair as an atomic write would conceal this difference.

Counts span the capture window, including loops continuing past the end of the score. This experiment uses measured polls and does not predict the chip end boundary, measure simultaneous FM load, or implement CPU scheduling in Web Audio. The isolated V4 status discrepancy above remains open.

### 1941 FM load and OKI polling

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-fm-load200` with the same 1941 setup. Compare the preceding seven slot combinations at each of two lengths, with and without eight FM tracks (28 runs). The [generator](../../../scripts/cps1_oki_effects200_probe.mjs) adds the original demo bank, INSTR 0, octave 3, gate 192, a rest and 60 changing notes per FM track. OKI score, effect requests and frame numbers stay fixed. The [checker](../../../scripts/probe_cps1_hoot.py) requires at least 50 key-on writes to YM register $08 per channel in the loaded window and none in the control. Music triggers on the remaining OKI slots and effect command order are checked as above.

Under FM load, a timer B interrupt can read $F008 at $0055 during a scan. Anchor the slot index at the final new effect trigger and advance cyclically on $077B reads. Check the selected phrase and physical voice against the expected pair on every restart. The unloaded control retains the additional per-command-read scan check. [Tests](../../../scripts/probe_cps1_hoot_test.py) include a command read between a poll and select and reject absent FM activity.

Pool events by poll time over 0.7 ≤ t < 3.3 seconds of machine time in each run. For each restart, estimate the end of that voice's previous sample from its measured trigger and twice the byte count at the integer 7575 Hz stream rate described above. Wait is the elapsed time from this estimated end to the idle read that causes the restart. No negative waits occurred. Percentiles below use the nearest rank for p95. Counts are sums over seven runs per row.

| Bytes | FM channels | Status reads | Restarts | Median wait (ms) | p95 (ms) | Max (ms) | Timer A / B interruptions during restart |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 11 | 0 | 23128 | 12258 | 0.26449 | 2.48435 | 3.33213 | 61 / 0 |
| 11 | 8 | 21172 | 10404 | 0.28978 | 5.32918 | 7.42151 | 46 / 15 |
| 200 | 0 | 23128 | 775 | 0.70220 | 1.95034 | 2.98880 | 5 / 0 |
| 200 | 8 | 21228 | 775 | 0.72389 | 4.91842 | 7.55848 | 3 / 0 |

For the 11-byte fixture, FM load reduced restart count by 15.1%. For 200 bytes the count stayed constant despite a longer tail of waits. After a qualifying read the usual select and trigger delays remained 183 and 17 clocks. The observed timer B interruption added 429 clocks (629 total), versus 555 added by timer A. These results measure the particular MAME Z80 workload and use observed bus timestamps. They do not establish a general slowdown factor, an exact physical sample end, or an equivalent delay for Web Audio.

### 1941 browser loop timing

Run `node scripts/check_cps1_loop_latency.mjs` with Playwright Chromium installed. The [benchmark](../../../scripts/check_cps1_loop_latency.mjs) uses the Sequence API and actual OKI AudioWorklet with a silent output gain, original synthetic ROM bytes and a 48 kHz AudioContext. It timestamps accepted voice starts by counting rendered frames in a test-only wrapper. Each 1.6 s trial stalls the page thread for 35 ms every 120 ms. The control omits loop metadata to force the old message round trip. Both paths run in the same page without the editor or Code worker. Numbers are start-to-start intervals including the sample itself, not the end-to-poll waits in the MAME experiment.

| Bytes | Restart path | Starts | Median frames | Maximum frames | Maximum ms |
| ---: | --- | ---: | ---: | ---: | ---: |
| 11 | Host | 228 | 256 | 1792 | 37.33 |
| 11 | Worklet | 509 | 151 | 155 | 3.23 |
| 200 | Host | 28 | 2560 | 3328 | 69.33 |
| 200 | Worklet | 30 | 2568 | 2571 | 53.56 |

The [worklet](../oki-worklet.js) approximates the unloaded $F5 timer B cadence using 11 × 1024 / 3579545 seconds, retaining the fractional frame remainder. At each scan it tests all managed voices together and issues the select/trigger pair after the normal 200-clock delay rounded to frames. It does not simulate a staggered Z80 scan, the 17-clock separation of the command bytes, timer interrupts or FM-load stalls. The longer sample has a slightly longer median with this cadence. Host results depend on scheduling. Rendered frames do not measure device latency or underruns.

The initial implementation measured here handled steady loops only. The [follow-up](#1941-browser-effect-handoff) extends this to saved loops. Reports include the managed mask so a transient idle status cannot cause a duplicate host trigger. Restart entries are returned with voice reports and use the host score time, not a Z80 timestamp. The [processor test](../oki-loop.test.mjs) covers pause during a pending trigger, delayed message handling, interruption and recovery, targeted stop and epoch reset.

### 1941 browser effect handoff

The host decides which loop to retain using the [1941 priority rules](#1941-interactive-effects). It passes the saved select and trigger bytes to the OKI worklet even while a higher-priority one-shot plays. A deferred loop can change that record without issuing any chip writes. Once the voice becomes idle, the worklet restarts the saved phrase from its beginning on the same scan schedule as a steady loop. The report updates the host's owner and priority without sending a duplicate trigger.

Each slot has a revision so unrelated command batches preserve an unacknowledged handoff. A replacement invalidates an armed restart on that slot. Stop clears the associated record. The [processor test](../oki-loop.test.mjs) delays reports across another voice's trigger, replaces a pending loop, stops during the poll-to-trigger gap and verifies cancellation. Hosts without worklet loop support retain the status-report fallback.

Run `node scripts/check_cps1_loop_latency.mjs`. After the steady-loop test, trigger a priority 7 one-shot over a priority 1 loop eight times per configuration. The phrases use distinct IDs with identical synthetic bytes. Stall the page for 90 ms immediately after each request. The 48 kHz render-frame interval runs **from the accepted one-shot start to the first accepted loop restart**, including the one-shot duration. All 32 attempts resumed and restored priority 1.

| Bytes | Host fallback frames (min–max) | Worklet frames (min–max) | Worklet maximum |
| ---: | ---: | ---: | ---: |
| 11 | 4096–4352 | 158–268 | 5.58 ms |
| 200 | 4096–4352 | 2541–2685 | 55.94 ms |

This checks independence from page stalls after the request reaches the renderer. UI updates, Code state and new priority decisions still depend on message delivery. These figures do not model CPU load or measure physical output latency. See the [4.25 follow-up](#sf2ce-browser-loop-timing) for its separate retry timing.

### SF2CE browser loop timing

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-loop425` with MAME 0.289 and the same SHA-1 checked SF2CE sound program. The [probe](../../../scripts/probe_cps1_hoot.py) uses four original $81 records selecting phrase 5 at priority 3, attenuation 0. Send one per voice at frames 30, 48, 66 and 84. The sample data is synthetic. Each trial has 874 complete intervals bounded by consecutive $05D9 reads. The trailing partial interval is excluded.

| Bytes | Restarts | Idle first scans with no restart |
| ---: | ---: | ---: |
| 2 | 1519 | 1522 |
| 11 | 1519 | 931 |
| 16 | 1519 | 0 |
| 200 | 216 | 0 |
| 240 | 183 | 0 |

All 4,956 restarts matched the following rule for these isolated effects. Use the busy mask read at $05D9. Skip the first scan after a start even if already idle. On subsequent scans restart each idle owned voice in ascending order. At $06DB/$06E1 and $06F6/$06FB the same select and trigger bytes occurred twice. All 4,976 groups including the 20 initial triggers had a 719-clock trigger-to-trigger gap at 3,579,545 Hz. [ROM-free tests](../../../scripts/probe_cps1_hoot_test.py) reject a premature restart, changed retry byte or incorrect gap.

The [worklet](../oki-worklet.js) approximates the timer A cadence ($C8, $00) at 14,336 clocks per scan. For 4.25 automatic restarts it uses the [measured simultaneous return offsets](#sf2ce-simultaneous-loop-returns). Other work in a scan can shift them. The two bytes in each pair are applied together, rounded to audio frames. A stop or replacement cancels pending writes for that voice. Priority handoffs share the saved-loop mechanism with 2.00. The comparison checks the driver's decisions on measured reads, not cycle identity with browser output.

Run `node scripts/check_cps1_loop_latency.mjs` for both profiles. Under the [same page stalls](#1941-browser-loop-timing), one 48 kHz Chromium run gave the following SF2CE start-to-start intervals. The final column includes the duration of the higher-priority phrase as in the [handoff test](#1941-browser-effect-handoff).

| Bytes | Path | Median frames | Maximum frames | Maximum handoff (ms) |
| ---: | --- | ---: | ---: | ---: |
| 11 | Host | 256 | 1792 | 90.67 |
| 11 | Worklet | 384 | 398 | 8.10 |
| 200 | Host | 2560 | 3328 | 90.67 |
| 200 | Worklet | 2691 | 2705 | 56.17 |

All 32 SF2CE handoffs restored priority 1. The longer median on short loops reflects the two-scan minimum. [Processor tests](../oki-loop.test.mjs) check the separate retry and stop between pairs. The page test checks the reported bytes, ownership and fade controls.

### SF2CE initial and music retry timing

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-retry425` with the local SF2CE set. The [fixture generator](../../../scripts/cps1_bus_probe.mjs) supplies original notes, instrument tables and the [probe](../../../scripts/probe_cps1_hoot.py) uses two-byte OKI phrases. MAME runs the 4.25 Z80 driver. Each of V1–V4 plays three notes (13, 14, 15) at TEMPO 256. The nine layouts exercise FM1 through FM8 individually and then all eight together. FM uses instrument 0, octave 3 and gate 192.

Measure the gap between trigger writes to $F002 at PCs $06E1 and $06FB in 3,579,545 Hz clocks. All 108 matched the following base delays after accounting for timer service.

| Intervening odd FM slot | Cases | Base clocks |
| --- | ---: | ---: |
| No FM writes | 84 | 582 |
| Four TL writes, KC, KF, Key On | 8 | 7783 |
| Key Off followed by the same attack | 16 | 8029 |

Also measure from the retry at $06FB to the next adjacent voice trigger at $06E1 in the same update. FM2 sits between V1 and V2, FM4 between V2 and V3, and FM6 between V3 and V4. All 81 gaps matched after accounting for timer service.

| Intervening even FM slot | Cases | Base clocks |
| --- | ---: | ---: |
| No FM writes | 63 | 1863 |
| Four TL writes, KC, KF, Key On | 6 | 9064 |
| Key Off followed by the same attack | 12 | 9310 |

Across both measurements, the timer register sequence $10, $11, $14 added 570 clocks in 33 gaps (three each for FM1 through FM7 alone and twelve with all channels). The probe checks the register sequence and the elapsed time. The [timer estimate](#sf2ce-mixed-commands-and-timer-phase) builds on these base delays. Unclassified FM paths provisionally use the corresponding no-write delay. For initial interactive effects see [active OKI tracks](#sf2ce-active-oki-tracks).

The [worklet regression](../oki-loop.test.mjs) counts actual voice starts at 48 kHz. Without FM1, the retry at frame 8 finds V1 busy. With FM1, the retry at frame 104 starts V1 again. A Stop before the next retry cancels V1 while preserving the queued V2 attack. Times are rounded to audio frames. V2 starts at frame 33 without FM and frame 129 with either FM1 or FM2. Only FM1 delays the V1 retry. See [busy destinations](#sf2ce-stop-before-bgm-restart) for the second run. See [skipped OKI slots](#sf2ce-skipped-oki-slots) for nonadjacent attacks. Manual instruction stepping across batches supplies its own delay. Trace exports keep score time and do not measure audio delivery.

### SF2CE Stop before BGM restart

The same `--oki-retry425` command also runs each layout with four 2048-byte phrases. All four voices remain busy at the second and third attacks. The probe checks the Stop mask against the following trigger and measures two separate intervals on $F002.

| Interval | Cases | Base clocks |
| --- | ---: | ---: |
| Previous retry ($06FB) to next Stop ($06BD), no intervening FM writes | 42 | 1747 |
| Same, with Key Off and the next FM attack | 12 | 9194 |
| Stop ($06BD) to same-voice trigger ($06E1) | 72 | 160 |

All 108 retry gaps, 27 idle transitions, 54 transitions to Stop and 72 restarts matched after accounting for 33 timer services in the long run. The 160 clocks include sample selection at $06DB. At 48 kHz the worklet sends the pair together about two frames after Stop. The regression checks the busy bit on both sides of this gap and cancellation during it. Both editors use the same offsets. This covers BGM only. The even FM attack without Key Off before a busy destination uses the idle-path FM cost provisionally.

### SF2CE skipped OKI slots

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-skip425` with the same local set. The [generator](../../../scripts/cps1_bus_probe.mjs) pairs V1→V3, V2→V4 and V1→V4. Each intervening OKI track is either absent or counting down REST 6. Cross these cases with no FM tracks, FM4 only or all eight FM tracks, and two-byte or 2048-byte samples. The [checker](../../../scripts/probe_cps1_hoot.py) measures from the first voice's retry to the destination's trigger or Stop within one score update.

| Intermediate OKI slots | Retry to idle trigger | Retry to Stop |
| --- | ---: | ---: |
| One absent | 3196 | 3080 |
| One waiting | 3378 | 3262 |
| Two absent | 4529 | 4413 |
| Two waiting | 4893 | 4777 |

Units are Z80 clocks without FM writes or interrupts. Relative to adjacent voices each absent slot adds 1333 clocks and each waiting slot adds 1515. Each intervening FM attack adds 7201 clocks, or 7447 with the preceding Key Off. For V1→V4 this includes FM2 through FM6. Collect writes by FM channel so that multiple attacks in this gap remain identifiable.

All 36 cases matched for 108 transitions, 216 retries and 72 Stop-to-start gaps after accounting for 154 complete timer services across those intervals. The [48 kHz worklet test](../oki-loop.test.mjs) checks that V4 first becomes busy at frame 69 with V2/V3 absent and frame 73 with both waiting, measured from the first V1 trigger without FM.

Waiting during a held note still uses the REST countdown estimate.

### SF2CE active OKI tracks

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-active425`. The [fixture](../../../scripts/cps1_bus_probe.mjs) crosses V1→V3 and V2→V4 with FM4 present or absent, 2 or 2048 bytes per BGM sample, and three intermediate track programs. Each plays three updates with attacks. The tie case plays the middle slot on the first attack and suppresses the next two. For the effect case command $25 at frame 32 assigns sample 5 (2048 bytes, priority 5) to the middle voice before the first BGM attack.

| Intermediate slot | Slot cost | Previous retry to idle trigger | Previous retry to Stop |
| --- | ---: | ---: | ---: |
| Execute REST 1 | 1921 | 3784 | 3668 |
| NOTE suppressed by Tie | 2001 | 3864 | 3748 |
| NOTE blocked by effect ownership | 2176 | 4039 | 3923 |

Times are Z80 clocks excluding FM work and timer service. The existing FM4 attack costs also held in these cases. All 80 slot transitions, 160 retries (including eight effect triggers) and 48 restarts matched after separately accounting for 36 timer services. The [worklet tests](../oki-loop.test.mjs) check the delays emitted by the Code API.

For an initial effect on V2 or V3 with the corresponding BGM track waiting, the retry took 757 clocks. Additional controls moved command $25 between V1 and V4 on the REST fixtures. With tracks 1–3 present the gaps were 757 and 719 respectively. With tracks 2–4 present they were 719 and 757. These controls had no active odd FM neighbour. See the follow-up below. Automatic loop restarts retain their effects-only timing. The controls do not establish the cost of every other track state.

### SF2CE mixed commands and timer phase

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-mixed425`. The [fixtures](../../../scripts/cps1_bus_probe.mjs) exercise V1→V4 with V2/V3 executing REST and Tie in both orders, an effect-owned NOTE or tied NOTE followed by REST, and setup before REST with V3 waiting. Each runs with zero or eight FM tracks and 2 or 2048 bytes per BGM phrase. The 20 cases matched for 68 transitions, 136 retries and 40 restarts after separating 122 timer services.

* With effect ownership, a tied NOTE cost 2112 clocks (5896 minus 1863 and 1921). The same NOTE without Tie cost 2176. A tied NOTE without the effect cost 2001.
* INSTR 2 added 727 clocks and VOL 64 added 640 before REST. Together they added 1367. Other operands, orders and terminal instructions remain unverified.
* Initial effect retries took 795 clocks with both the corresponding OKI track and its odd FM neighbour present. With V2 assigned, individual FM1–8 controls gave 795 for FM3 and 757 for the others. V1/FM1, V3/FM5 and V4/FM7 also gave 795. Both editors estimate 719 plus 38 per non-ended matching track. FM alone without the OKI track remains an extrapolation.

The [worklet](../oki-worklet.js) sums base work from the first Stop or trigger in each batch. The [timing helper](../timed-audio.js) charges 570 clocks per timer service. The measured period is 14336 clocks, leaving 13766 work clocks between services. For these captures, using the time since the last timer register $14 write at batch entry, the last boundary without an additional service was 13898 clocks and the first with it was 13939 (after subtracting complete work periods). The initial preview used 13920 as a fitted threshold. See [startup phase](#sf2ce-startup-phase) for the revised estimate. Its starting phase estimate is 2320 clocks for a V1 trigger or 2200 for Stop, plus 1333 per earlier slot. The first two values approximate the common observed ranges 2308–2337 and 2192–2221. Earlier slots are assumed absent. Heavy prior FM work can move the phase.

The [checker](../../../scripts/probe_cps1_hoot.py) also compares cumulative offsets **including** interrupts. Run each option below with the same ROM directory. Offset zero and the initial effect pair are excluded. These are calibration results from MAME logs compared to the worklet calculation before rounding to audio frames.

| Option | Exact offsets | Total |
| --- | ---: | ---: |
| `--oki-retry425` | 439 | 450 |
| `--oki-skip425` | 388 | 396 |
| `--oki-active425` | 280 | 280 |
| `--oki-mixed425` | 200 | 236 |

Across 98 cases the initial preview was one service (570 clocks, about 159 µs) early at 55 of 1362 offsets. The other 1307 matched. This does not measure host scheduling latency, timing between batches or synchronization with the FM audio port.

### SF2CE startup phase

The first 55 early offsets all occurred with eight FM tracks. The $00CA writes to $D047 and Timer A register $14 writes show that an update can start late after instrument setup. The time since the last $14 write at the first OKI trigger varied from 2308 to 10612 clocks in the V1 fixtures without effects and reached 11712 with an effect. The standard estimate of 2320 clocks missed timer services near the start of dense songs.

Run the [probe](../../../scripts/probe_cps1_hoot.py) with the same local SF2CE set and the four options above, then `--oki-phase425` and `--oki-holdout425`. The [generator](../../../scripts/cps1_bus_probe.mjs) varies the FM and OKI track counts. The probe reports each residual with batch and event numbers, elapsed clocks and the measured phase at batch entry. Phase measurements are diagnostic only.

The [dispatcher](dispatch.js) uses a fitted model for full ticks with TEMPO 256, six to eight initial FM instruments, OCTAVE 3, GATE 192 and REST 1. The calibration uses demo instrument 0. It estimates the first OKI delay at tick 3 and remaining work at tick 6. Other tempos and instruction stepping retain the ordinary phase estimate.

* With four OKI tracks, first V1 phases for six, seven and eight FM tracks were 4592, 716 and 10612. Unwrapping by 13766 work clocks per timer period gives an average increment of 9893 per FM track. The OKI setup terms estimate 2946 per fully initialized track and 1312 per wait-only track. These are combined workload estimates, not individual opcode timings.
* The eight-FM, four-OKI second attack starts near 5484 clocks. Its fitted recovery of 18894 clocks is adjusted for the preceding OKI workload and an intervening effect. V2 starts account for the preceding FM pair. The estimate expires after the second attack. No Z80 program or ROM contents are shipped.
* The new fixtures narrow the timer boundary to (13932,13939] clocks after removing complete work periods. The [timing helper](../timed-audio.js) uses 13936. This is an empirical boundary, not a hardware constant.

| Comparison including timer service | Exact offsets | Total |
| --- | ---: | ---: |
| Original retry / active / skipped / mixed, 98 configurations | 1361 | 1362 |
| Phase calibration, 12 configurations | 177 | 180 |
| Separate nonconsecutive FM layouts, 8 configurations | 142 | 144 |

The phase set includes a repeat of the original eight-FM four-OKI short sample case. In the first two sets every remaining discrepancy is batch 3, event 3 with phase 2337 instead of the ordinary 2320. MAME measured 26508 clocks and the preview predicted 25938. The separate layouts also had two offsets early by 570 clocks. The estimates do not reproduce individual instruction boundaries or host audio latency. Tests compare offsets before rounding to audio frames.

### SF2CE polling between attacks

Run these synthetic 4.25 scores against the local SF2CE Z80 driver under
MAME 0.289 with the same ROM and probe setup as above.

```sh
python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-steady425
python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-alternate425
```

Both probes issue twelve attacks three ticks apart at TEMPO 256 with six
to eight FM tracks and three or four OKI tracks. Two-byte samples finish
before the next attack. The 2048-byte case exercises Stop and restart.
Compare each subsequent OKI write time to the first write of its batch,
in Z80 clocks before conversion to audio frames.

We observed writes to $D047 at PC $00CA relative to the periodic YM $14
timer writes. Removing 570 clocks per service leaves 13766 work clocks
per 14336-clock period. Idle waits advance in multiples of 42 clocks.
Using the most recent timer write as a fresh origin loses the remainder.
For example, attacks 10 and 11 of the eight-FM, four-OKI short case both
started 2330 clocks after that write, but the third offset changed from
25938 to 26508 clocks.

The [dispatch estimate](dispatch.js) fits whole update intervals. Let f
and o count missing FM and OKI tracks. P(x) adds the fewest nonnegative
42-clock passes needed to reach at least 745. Starting at tick 3, retain
the unrounded phase across attacks.

```
origin  = 13519 - 114*(f+o)
load    = 104002 - 8915*f - 2238*o
lead    = 28362 - 431*f - 296*o
phase   = P(origin + load + 2*lead - 11*13766)
attack  = 87154 - 7315*f - 1226*o + 44*stops
          plus 246*(8-f) after the first attack
release = 28834 - 490*f - 296*o
wait    = 30314 - 675*f - 296*o
next    = P(phase + attack + release + wait - 12*13766)
```

V1 select follows the update by 1557 clocks, or Stop by 1441.
The original five-clock alignment mapped the fitted boundary of 13931 to the existing
13936 threshold. The tempo comparison below refines this to four clocks. These are empirical timing estimates. The model drops
out on a cadence change, other score commands or effect ownership.

| Probe | Configurations | Exact offsets / compared |
| --- | ---: | ---: |
| Steady | 12 | 1095 / 1095 |
| Alternate FM and OKI layouts used during fitting | 12 | 918 / 918 |
| Additional nonconsecutive FM layouts with all four OKI tracks after fitting | 4 | 424 / 424 |
| Previous retry, active, skipped and mixed sets | 98 | 1362 / 1362 |
| Previous phase and separate layout sets | 20 | 324 / 324 |

Totals include the previously noted repeated fixture. The six prior
one-service differences are resolved in this comparison. Absolute song
latency, other tempos, different FM workloads and longer runs remain
unverified.

### SF2CE polling at different tempos

```sh
python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-tempo425
```

Same SF2CE driver and MAME setup as above. Each tempo uses six, seven and
eight FM tracks with two-byte and 2048-byte OKI samples, twelve attacks
each. The previous TEMPO 256-only estimate put 63 offsets one timer
service early in the first 36 configurations.

For a fixed TEMPO T, count updates from the initial tempo reset with
U(t) = ceil(256 × t / T). The initial wait count becomes U(3) − 1 and
the initial timer count becomes 4 × U(3) − 1. For an attack at tick t,
the measured GATE 192 workload splits at tick t + 2. Using the prior
work coefficients, the phase recurrence becomes

```
a = U(t)
b = U(t+2)
c = U(t+3)
next = P(phase + attack + (b-a-1)*release + (c-b)*wait - 4*(c-a)*13766)
```

Rounding each note separately would lose the fractional tick carry.
With the original alignment, TEMPO 224, seven FM tracks, two-byte samples,
attack 8, event 3 was predicted at 26508 clocks. MAME measured 25938.
The normalized position of 13931 was still before service. Moving the
fitted threshold to 13932 corrected this offset. All previous 4123
offsets still match. The three additional tempos with V3 absent were
run after setting this threshold.

| TEMPO | OKI voices | Configurations | Exact offsets / compared |
| --- | --- | ---: | ---: |
| 96, 128, 160, 192, 224, 240 | 1, 2, 3, 4 | 36 | 3816 / 3816 |
| 144, 200, 255 | 1, 2, 4 | 18 | 1377 / 1377 |

These offsets are relative to the first write of each attack. The
implementation interpolates between tested tempos in 96–256. The next section covers
mid-song TEMPO writes. Other gate lengths and absolute playback latency
remain unverified here.

### SF2CE TEMPO writes before NOTE

Run the generated 4.25 scores with the local SF2CE sound driver under MAME 0.289.

```sh
python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-change425
```

Count $D047 writes from PC $00CA starting at update zero. Compare the
update containing the first OKI write of each attack with the Synth
playback clock. Separately compare offsets from that write in Z80 clocks,
including timer service. Check Stop, retry and inter-slot work after
removing the observed timer services.

* With eight FM tracks and four OKI voices, the second attack normally
  took 89122 work clocks between update markers for a two-byte sample.
  Inserting TEMPO immediately before NOTE raised this to 90016 on FM1
  and 90026 on OKI1. The measured increments are 894 and 904 clocks.
* FM1 extended the first retry gap from 8029 to 8923. FM2 instead
  extended the following inter-slot gap from 9310 to 10204. OKI3
  raised its incoming gap from 9310 to 10214. OKI1 shifted the first
  trigger itself from 1557 to 2461 clocks after the update marker.
* Charge each increment at its position in driver execution order and
  once in the complete attack workload. Keep the timer phase, but restart
  the fractional score tick calculation at the write. Even a same-value
  TEMPO clears the fraction. For simultaneous writes the last writer in
  driver order determines the next interval.

| Schedule (one-based attack numbers) | Configurations | Attack updates | Relative offsets |
| --- | ---: | ---: | ---: |
| Initial 256, then 128 at 2, 224 at 5 and 7, 256 at 10 | 20 | 240 / 240 | 2120 / 2120 |
| Initial 192, then 160 at 3, both 128 and 200 at 6, 255 at 9 | 4 | 48 / 48 | 306 / 306 |

The first set places the changes on OKI1, FM1, FM2, OKI3 or FM6, using
six or eight FM tracks. The second set uses seven FM tracks, omits V3
and writes on FM3, OKI2, FM7 or OKI4, then FM5. Both use two-byte and
2048-byte samples. All 9316 earlier offsets still match recorded traces.
These estimates cover the regular three-tick pattern with GATE 192.
Changes during a rest, competing effects and other gate lengths require
separate measurements.

### SF2CE GATE work between OKI writes

Run with the same local SF2CE Z80 driver and MAME 0.289 setup.

```sh
python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-gate425
```

Each score sets a GATE factor per FM track before the lead-in, then plays
twelve simultaneous three-tick notes. Compare every YM2151 register $08
data byte in order, including repeated Key Off writes, at the update
identified by the $D047 store from PC $00CA. Also compare the update of
each first OKI write and subsequent offsets in Z80 clocks within the attack.

| Test | Configurations | FM key writes | OKI attack updates | OKI offsets |
| --- | ---: | ---: | ---: | ---: |
| Eight FM, V1–4, TEMPO 128/224/256 | 42 | 12480 | 504 | 4452 |
| Six to eight FM, V1/2/4, TEMPO 96/200/255 | 18 | 5112 | 216 | 1377 |

All comparisons matched. The first set uses uniform factors 0, 85, 86,
128, 170, 171 and 255. The second tests a separate mix of factors
1, 63, 87, 127, 169, 172, 201 and 254 in FM order, truncated to the
channel count. Both sets cover two-byte and 2048-byte samples.

The existing key scheduler matched the reference. The OKI preview needed
to account for FM work between writes. With TEMPO 256 and short samples,
the first V1 retry to V2 start gap was 9052 clocks at GATE 0, 9058 at
128, 9064 at 192 and 9076 at 85. Factors 85 and 86 give different
release times but the same first gap. The observed fit is six extra
clocks per set bit of the factor. This does not establish the precise
Z80 multiplication routine.

For these notes the integer gate is floor(3 × factor / 256), changing
at 86 and 171. Intermediate updates with a Key Off add 185 clocks per
channel to the idle path, plus two on the last release. A subsequent
attack costs 59 extra clocks when release has finished, or 246 when
the final Key Off coincides with that attack. Count the latter once.
This adjusts CPU timing only. It does not send a gate command to MSM6295.

The earlier 11742 OKI offsets still matched saved traces. The FM checks
resolve driver updates and order, not exact sub-update FM timestamps.
Other note durations and GATE changes during playback remain unverified
for this timing estimate.

### SF2CE variable note durations

Run with the same local SF2CE Z80 driver and MAME 0.289 setup. The second
command rechecks selected offsets and key ordering without a ROM.

```sh
python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-duration425
node --test scripts/cps1_bus_probe.test.mjs
```

All tracks start with REST 1 and attack together. The default duration
table supplies 3, 6, 12, 24, 48, 96 and 192 ticks. As in the preceding
sweep, compare register $08 values, order and driver update numbers,
then each OKI attack update and the write offsets from its first command.

| Durations in ticks | Cases | FM key writes | OKI attack updates | OKI offsets |
| --- | ---: | ---: | ---: | ---: |
| 6, 3, 12, 6, 24, 3, 6, 3 | 16 | 3246 | 128 | 1120 |
| 3, 12, 6, 6, 3, 12, 3 | 4 | 646 | 28 | 176 |
| 48, 96, 192, 3, 6 | 4 | 404 | 20 | 100 |

All comparisons matched. The first set uses TEMPO 256 or 200, eight FM
channels and V1–4. Keep GATE 192 or change FM1, FM2 or FM5 before
attacks 2–7 to 0, 128, 255, 255, 86 and 192. At TEMPO 256 the second
attack's V1 retry gap was 7842 clocks without a change and 8455 with
GATE 0 on FM1. Accounting for the 12-clock decrease in multiply work
gives 625 clocks for the opcode. A repeat of GATE 255 at attack 5
also incurs this cost. Charge the next write gap and the update workload.

Use the preceding note's gate to decide whether a final Key Off shares
the new attack. Use the new note's duration and factor to compute its
own release. For example, at update 54 FM1 writes Key Off then Key On,
even though its new factor is 86. The new note releases at 55 and 56.

The second set combines GATE and TEMPO changes on the same update,
including both commands on FM3, with V2 absent. Both sets use two-byte
and 2048-byte phrases. The long set uses six or eight FM channels,
TEMPO 256 or 224, V1/2/4 and simultaneous GATE changes on multiple FM
tracks. It uses an eight-second capture and only short phrases because
the long waits would invalidate the always-busy assumption.

All 17571 prior relative offsets still match saved traces. This estimate
requires synchronous notes on the default table. Independent rhythms,
alternate duration tables and exact FM sub-update timestamps remain open.

### SF2CE alternate duration tables

Use the same local SF2CE Z80 driver and MAME 0.289 setup as above.
The first command compares generated synchronous scores. The second
compares zero waits separately. The last needs no ROM.

```sh
python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-table425
python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-table-edge425
node --test scripts/cps1_bus_probe.test.mjs
```

| Schedule | Cases | FM key writes | OKI attack updates | OKI offsets |
| --- | ---: | ---: | ---: | ---: |
| Toggle, one-shot and both at TEMPO 256 and 192 | 12 | 2144 | 84 | 732 |
| Full triplet and nonzero dotted ranges, repeated commands at 256 and 224 | 6 | 805 | 36 | 180 |

All entries above matched in value/order and update number for YM2151
$08, and in update number and relative write times for MSM6295. All
18967 previous relative offsets still matched recorded traces. These
figures exclude the 26 boundary cases below.

TOGGLE_TABLE ($00) selects 2, 4, 8, 16, 32, 64 and 128 ticks until
toggled back. NEXT_TABLE ($02) takes precedence for one lookup. Its
selectors 2–6 give 9, 18, 36, 72 and 144 ticks. The previous selection
then resumes. Capture the table and wait before clearing the one-shot
bit. Only retain the regular timing estimate when the actual waits agree.

After subtracting timer service, the first OKI1 trigger followed the
$D047 marker by 1557 clocks on a standard attack, 2026 on entry into
triplets, 1589 on the next triplet, and 1994 when toggling back. This
fits 437 clocks per toggle and 32 extra per triplet lookup. A one-shot
attack measured 2020 clocks, or 2435 with two NEXT_TABLE commands.
This fits 415 per command and 48 extra per dotted lookup. The repeated
commands incur both costs but consume just one lookup.

#### SF2CE zero waits

For selectors 1 and 7, play NEXT_TABLE and the selected NOTE followed
by NEXT_TABLE and NOTE with selector 3. Both selectors gave these first
two OKI1 starts and corresponding FM1 register $08 data in driver updates.

| TEMPO | First OKI1 and FM1 $78 | Second OKI1 and FM1 $00 |
| --- | ---: | ---: |
| 256 | 3 | 4 |
| 224 | 4 | 5 |
| 128 | 6 | 7 |

The 4.25 playback clock now consumes one driver update per zero wait.
At TEMPO 128 the first two attacks share tick 3. Only the waiting slot
resumes early. At TEMPO 256 all tracks advance to the next tick.
An FM NOTE immediately following either zero event writes a zero key
mask. A REST after the zero NOTE produces no separate gate release.
The raw score API without a playback clock still reports logical ticks.

The six scores above use seven FM and three OKI slots. Twenty more pair
FM1 and OKI1 at TEMPO 96, 128, 224 and 256 with GATE 128. Each tests
NOTE/NOTE, REST/NOTE, NOTE/REST, REST/REST or two successive zero NOTEs,
then an ordinary NOTE. The first event uses NEXT_TABLE selector 1.
At TEMPO 128 the consecutive zero case starts OKI1 on updates 6, 7 and 8.
The retry gaps measure 8240, 8017 and 7554 clocks. Relative to a first
attack the FM zero-mask path saves 223 clocks. The corresponding OKI
path saves 95 in the dense model. These are empirical timing differences.

| SF2CE comparison | FM $08 writes | OKI attack updates | Relative OKI offsets |
| --- | ---: | ---: | ---: |
| Seven FM and three OKI slots | 742 | 36 | 180 |
| FM1 and OKI1 | 121 | 44 | 44 |

All counts matched the MAME traces, including timer service for the
relative offsets. The previous 19879 offsets also matched saved traces.
Other revisions, tempos above 256 and arbitrary asynchronous patterns
have not been verified for zero waits.

### SF2CE independent FM and OKI rhythms

Run the original generated scores on the local SF2CE driver in MAME.
The sample fixture is two bytes long so each subsequent attack finds
the OKI voice idle. No game sequence, instrument or sample is required
by the Node tests.

```sh
python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-rhythm425
node --test scripts/cps1_bus_probe.test.mjs
```

All tracks start with a three-tick rest. The table gives successive
waits in score ticks. Repeat each case at TEMPO 256, 224 and 128.

| FM1 | OKI1 | FM GATE |
| --- | --- | --- |
| 8 × 3 | 4 × 6 | 192 |
| 4 × 6 | 8 × 3 | 192 |
| 2 × 12 | 8 × 3 | 64, 112, 128, 192 |
| 3, 6, 12, 3 | 6, 3, 3, 12 | 192 |

The driver visits FM1 between the first OKI1 trigger and its retry.
The old prediction of 582 Z80 clocks omitted FM work whenever no new
note started. With FM1 waiting, the measured gap was 958 clocks.
It rose to 1143 on a Key Off and 1145 on the final Key Off.
For example, six ticks into a 12-tick note, GATE 128 starts release
there while GATE 112 started one tick earlier and finishes there.
Keeping the previous FM gate across independent OKI events also
restores the 59-clock repeat cost for an attack after release.

All 21 traces matched 244 YM2151 register $08 writes in order and
update number, 144 OKI attack updates and 144 relative retry gaps.
The previous 20103 relative offsets still matched saved traces.
This measures one FM and one OKI track. It does not establish absolute
bus phase or the gaps between independently moving OKI voices.

### SF2CE four independent OKI tracks

Run the generated scores against the local SF2CE sound driver in MAME.
The Node and Python unit tests need no ROM.

```sh
python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-poly425
node --test scripts/cps1_bus_probe.test.mjs
python3 -B scripts/probe_cps1_hoot_test.py
```

Each score starts with a three-tick rest. Four OKI voices use distinct
two-byte phrases. The eight schedules run at TEMPO 256, 224 and 128.
Three permute fast (3 ticks), medium (6), slow (12) and changing
(3, 6, 12, 3) waits. Four add FM1, FM2, FM4 or FM6 playing 12-tick
notes at GATE 192. The last alternates voices 1 and 3 with 2 and 4.

The V1 retry to V2 trigger gap measured 2239 clocks when FM2 held a
note. Counting only register writes gave 1863. With OKI2 and OKI3
waiting, the V1 retry to V4 trigger took 5269 clocks, including 1515
for each waiting OKI slot and 376 for the waiting FM slot. The driver
visits FM2 between V1 and V2, FM4 between V2 and V3, and FM6 between
V3 and V4. The comparison resets the previous retry at each $D047
update so separate passes cannot create an inter-slot gap.

All 24 traces matched 80 YM2151 key writes and 1848 OKI command bytes
by update and order, including both sample selections and triggers.
Across 192 attack updates, all 462 retry gaps and 270 inter-slot gaps
matched. All 732 offsets from the first trigger in each update matched
including timer service. The previous 20247 offsets still matched
saved traces. These short samples finish before another attack on
the same voice. The next section covers busy restarts.

### SF2CE independent busy restarts

Repeat the eight four-track schedules above at TEMPO 256, 224 and
128 with each of two synthetic banks. Run the first command against
a local SF2CE driver. The second needs no ROM.

```sh
python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-poly-busy425
node --test scripts/cps1_bus_probe.test.mjs
```

The probe builds the same phrase addresses, inclusive end addresses
and synthetic bytes as the MAME fixture. It calls the trace exporter's
replaySlots and seek at each update using the 44.1 kHz score position.
It receives no busy flags from MAME. The comparison checks the update
and value of every OKI command, including Stop masks, both sample
selections and both triggers. It separately measures each interval
from Stop to the first trigger, excluding observed timer service.

| Phrase lengths in bytes, V1–V4 | Stop counts, V1–V4 | OKI bytes | Relative offsets |
| --- | --- | ---: | ---: |
| 2048 / 2048 / 2048 / 2048 | 114 / 84 / 84 / 84 | 2214 | 1098 |
| 2048 / 300 / 560 / 2048 | 114 / 28 / 65 / 84 | 2139 | 1023 |

In the staggered score, each voice repeats every six ticks. With the
mixed bank, V2 finishes before the next attack at all three tempos.
V3 still needs Stop at 256 and 224 but finishes in time at 128.
V1 and V4 always need Stop on repeat. Each Stop precedes the trigger
by 160 work clocks. In the V1 to V3 transition, the gap from the V1
retry to the next write is 3262 clocks with Stop or 3378 without.

Across 48 MAME traces all 4353 OKI bytes and 160 YM2151 key writes
matched in order and driver update. All 657 Stop-to-trigger gaps,
924 retries and 540 inter-slot gaps matched. The 2121 offsets relative
to the first write in each of 384 attack updates also matched including
timer service.

These cases use short synthetic tracks and compare relative bus times.
They do not establish behavior for a sample ending between the status
poll and the trigger or an effect taking ownership during playback.

### SF2CE one-shot effects over independent tracks

```sh
python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-poly-effect425
node --test scripts/cps1_bus_probe.test.mjs docs/synth-cps1/oki-slots.test.mjs
```

Use the outer, rotate, FM2 and FM4 schedules from the four-track probe
at TEMPO 256 with 2048-byte BGM samples. On video frame 35 send command
$25 for an original priority-5 one-shot on V1, V2, V3 or V4. Phrase 5
has 400 or 800 bytes. Count updates from $00CA writes to $D047 and
compare $D050 ownership separately from the OKI command stream.

| Effect length | Voice | Claim update | Release update |
| --- | --- | ---: | ---: |
| 400 | V1–V4 | 4 | 11 |
| 800 | V1–V2 | 4 | 17 |
| 800 | V3–V4 | 4 | 18 |

A blocked BGM note advances the score without extending the physical
sample. Only accepted starts replace its end time. The next BGM note
can start on the release update. The driver does not replay missed notes.

The fixture calibrates the frame-35 input against these MAME traces.
The effect starts two Timer A periods into update 4 plus about 1754
Z80 clocks for V1 and 1423 more per subsequent slot. The probe polls
at 14336-clock intervals using the replay sample clock. These are
fixture timings, not a prediction of arbitrary interactive input latency
or the browser audio callback schedule.

An owned waiting voice costs 111 more clocks than an unowned wait.
A release on the current pass adds 231 clocks before the next trigger.
When V1 is blocked and V2 starts first, include the blocked slot and
FM1/FM2 work in the timer phase. In the FM2 score with an 800-byte V1
effect this accounts for one 570-clock interrupt affecting three offsets.

All 32 MAME traces matched 64 ownership writes, 96 YM2151 key writes
and 2769 OKI bytes by update and order. The 429 Stop-to-start gaps,
585 retries and 297 transitions matched after removing timer service.
All 1311 relative offsets matched including timer service. Looping and
replacement effects are outside this matrix.

### SF2CE interrupted loops over independent tracks

```sh
python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-poly-resume425
node --test scripts/cps1_bus_probe.test.mjs docs/synth-cps1/oki-loop.test.mjs
```

Repeat the outer, rotate, FM2 and FM4 scores at TEMPO 256 for V1–V4.
On video frame 35 command $25 starts a 2048-byte looping phrase 5
(priority 2). Frame 38 sends $26 for one-shot phrase 6 (priority 5)
on the same voice. Check ownership at $D050 and priority at
$D441 + 16 × (voice − 1) as well as every OKI command.

| One-shot bytes | Loop start | Interruption | First return | Further loop starts |
| --- | ---: | ---: | ---: | --- |
| 400 | 4 | 7 | 14 | 48, 82 |
| 700 | 4 | 7 | 19 | 53, 87 |

Numbers are driver updates from $00CA. The effect keeps ownership.
Priority returns to 2 and the driver selects phrase 5 again from its
start. No intervening BGM note on that slot is replayed. This is a
fresh sample trigger, not a continuation at the interrupted position.

The measured interval from trigger to retry was 757 Z80 clocks on
first return with the OKI track active, then 719 after the score ended.
The worklet now uses the same active-track count as direct effects.
The fixture approximates the returning trigger at 750 + 1333 ×
(voice − 1) clocks after the poll. Starting the sample at the status
read instead made the third loop one update early. This calibration
is specific to these schedules. The worklet rounds delays to audio
frames. Its test checks a silent track end at 48 kHz. See also [looping effects after music END](#looping-effects-after-music-end).

All 32 MAME traces matched 64 ownership writes, 160 priority writes,
96 FM key writes and 3016 OKI command bytes by update and order.
All 424 Stop-to-start gaps, 648 retries and 238 inter-slot gaps matched.
All 1310 offsets relative to the first write in each batch matched
including timer service. Simultaneous saved loops on different voices
and replacement of the saved loop during interruption remain outside
this matrix.

### SF2CE competing loops during interruption

```sh
python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-poly-replace425
node --test scripts/cps1_bus_probe.test.mjs docs/synth-cps1/oki-loop.test.mjs
python3 -B scripts/probe_cps1_hoot_test.py
```

Repeat the outer and FM2 schedules above at TEMPO 256 on each voice.
Start loop 5 at priority 2 on frame 35, then interrupt it with the
400-byte one-shot 6 at priority 5 on frame 38. On frame 41 (update 10)
send command $27 for a different 2048-byte loop, phrase 7.

| Requested priority | Action on update 10 | Next loop starts |
| --- | --- | --- |
| 0 or 1 | Keep the saved phrase 5 | 5 at updates 14, 48, 82 |
| 2 or 4 | Save phrase 7 while phrase 6 continues | 7 at updates 14, 48, 82 |
| 5 or 6 | Stop phrase 6 and start phrase 7 immediately | 7 at updates 10, 44, 78 |

The two equalities matter. Matching the saved priority replaces the
pending loop. Matching the active priority interrupts the one-shot.
For the deferred path the Z80 writes the saved priority, sample select
and trigger bytes at $D444–$D446 plus 16 times the zero-based voice
index (PCs $0347, $034A, $034D). There is no OKI command for the
replacement at that point. The comparison checks those RAM writes
independently of the active priority and sample output.

All 48 MAME traces matched 240 saved-record bytes, 240 active-priority
writes, 112 ownership writes, 144 FM key writes and 4720 OKI commands.
All 688 Stop-to-start gaps, 1008 retries and 390 transitions matched.
The 2086 relative offsets also matched including timer service.
A separate AudioWorklet test covers all six priorities on V1 and checks
both the playing phrase and the priority returned to the host. The
same timing calibration and playback limits as the interruption probe
apply. The next matrix covers simultaneous returns.

### SF2CE simultaneous loop returns

Use the same local MAME setup with synthetic effects and no BGM.
Start a priority 2 loop of 3500 bytes on each voice. Interrupt each one
with a priority 5 one-shot, first in V1–V4 order and then in reverse.
For each order, vary the lengths to make every nonempty subset of the
four voices idle together. The other voices get 300 more bytes and
return on a later scan. See `joint_cases425` for the latch schedule.

Across 30 runs and 58 groups the driver resumed idle slots in ascending
voice order. All 480 first-return command bytes and 240 trigger and retry
offsets matched. Count Z80 clocks from the $05D9 read of $F002 to the
second byte at $06E1. For voice v (1–4) with n earlier starts in this scan,
the offset was `934 + 1444 × (v − 1) + 468 × n`. The retry at $06FB followed
719 clocks later. With all four idle the first triggers were at 934, 2846,
4758 and 6670 clocks. The worklet applies this rule to the 4.25 path and
rounds each offset to the audio frame. Tests exercise four masks at both
44.1 and 48 kHz.

The first returns fell on polls 109 and 129, counting the first logged
$05D9 read as 1. For the next 120 starts, 68 on polls 340 and 360 needed
another 158 clocks each. The other 52 on polls 341 and 361 needed none.
The probe checks the second pass separately against these observed shifts
and the measured idle bits. The [scan counter comparison](#sf2ce-fourth-scan-delay) below explains the shift.

```sh
python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-joint425
python3 -B scripts/probe_cps1_hoot_test.py
node --test docs/synth-cps1/oki-loop.test.mjs
```

### SF2CE fourth scan delay

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-loop-phase425`
with the same SF2CE program. The local Z80 program increments $D000 at
$009F. After polling OKI, $00AC–$00AE tests its low two bits. When both
are zero, the driver updates two words ($D040 and $D046), then checks
the fade flag at $D038. With fading inactive the extra cost is
`2 × (16 + 13 + 7 + 4 + 11 + 16) + 13 + 4 + 12 − 5 = 158` Z80 clocks.
The last subtraction accounts for the shorter branch at $00AE.
These are driver cycles before the first voice, charged once per scan.

Repeat the all-idle first return in both request orders with loop lengths
63, 128, 257, 511 and 3500 bytes. Observe the RAM counter, both word
writes and the fade read. From poll 109 onward, use each complete poll's
idle bits to predict command bytes and trigger times. The first logged
counter was $79. The test also covers the byte wrapping through zero.

| $D000 low bits | Starts | Extra clocks per trigger and retry |
| --- | ---: | ---: |
| 0 | 185 | 158 |
| 1 | 265 | 0 |
| 2 | 196 | 0 |
| 3 | 228 | 0 |

All 874 starts and 874 retries matched. The 4.25 worklet anchors the first
loop command to phase 1 and advances on each subsequent scan, including
busy and cooldown scans. It retains phase across changes to active slots.
The starting phase after a gap without loops is an estimate. See the [fade and music comparison](#sf2ce-loop-returns-with-fades-and-music) for additional work.

### SF2CE loop returns with fades and music

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-loop-fade425`.
Use the same local MAME setup, a 63-byte synthetic loop and three conditions
per arrangement (no fade, $F8 or $F9 at speed 128 on frame 55). Send
the solo effect at frame 30, or start synthetic music at 30 and send the
effect at 45. Exclude the initial manual trigger. Count Z80 clocks from
$05D9 to $06E1 and from there to $06FB.

| Music and effect | No fade | $F8 | $F9 | Starts on active fade updates |
| --- | ---: | ---: | ---: | ---: |
| V1 effect alone | 124 | 124 | 124 | 52 |
| FM1 and V1 effect | 111 | 112 | 111 | 50 |
| FM1 + OKI1 and V2 effect | 111 | 112 | 111 | 50 |

All 1040 restart timings and retry gaps matched the trace classification
below. The probe uses observed RAM and intervening bus writes to classify
work. This is a regression baseline for these scores, not a prediction of
arbitrary BGM execution time.

On every fourth scan, an active $D038 adds 160 clocks for $F8 or 161 for
$F9 to the usual 158. The branch at $00EB costs five more clocks when
taken, skipping the four-clock complement at $00ED. V1 therefore starts
at 934 clocks on ordinary scans, 1092 on inactive updates and 1252 or
1253 on active updates. The worklet includes this common cost once per
scan. Both Sequencer and Code send the active direction with loop state,
including direction changes without chip writes. The final accumulator
overflow update was outside this capture.

* Solo retry gap was 719. With FM1 the ordinary gap was 757. On fourth
  scans the gaps were 1095, 1282 and 7954 for 0, 1 and 7 intervening YM
  data writes respectively.
* With FM1 + OKI1, V2 started at 2343 on ordinary scans. On fourth scans
  subtract the active fade increment above. For preceding (YM data, OKI)
  write counts (0,0), (1,0), (7,4) and (7,0) the offsets were 2983,
  3170, 10772 and 10468. V2 retry gap stayed at 719.

The worklet still estimates the initial phase and BGM workload. These
score-specific timings are confined to the probe.

### SF2CE FM work during loop returns

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-loop-work425`.
The [probe](../../../scripts/cps1_fade_probe.mjs) assembles a single FM
track with TEMPO 256, a rest and repeated three-tick notes. The same bytes
feed the score and the local SF2CE driver. Request a synthetic 63-byte loop
at frame 45. Exclude the manual request at poll 64. Tick 0 starts at poll
4. For each observed automatic return, use the poll number to look up
the Synth's predicted offsets, independently of the observed YM writes.
Compare both command pairs, poll to trigger and trigger to retry.

* Ten FM channel / voice combinations (1/1, 1/2, 2/2, 3/2, 4/2, 1/3,
  1/4, 5/3, 7/4 and 2/1) produced 1109 returns.
* Five further FM1/V1 runs with GATE 1, 64, 128, 192 and 255 produced 555.
* All 1664 command groups and 3328 clock differences matched. This
  conditions on the actual return poll. It does not establish identical
  audio frame placement or predict when the chip becomes idle.

A preceding empty slot costs 1333 clocks, versus 1444 for a busy loop.
The two FM channels after each OKI slot affect subsequent slots. Only
the odd channel lies between that slot's trigger and retry. On ordinary
scans each live FM track costs 38 clocks. On music updates, waiting takes
376, key-off takes 561 or 563, and the repeated GATE 0 attack takes 7235.
The measured repeated attacks are 13 clocks shorter than the inter-OKI
estimate in this score. The reason for this difference is still open.
The same gate calculation accounts for the extra six clocks per set
GATE bit. With GATE 192 the final key-off shares the attack and the
V1 retry gap becomes 8153 clocks.

The worklet consumes each reported FM tick at most once, then falls back
to waiting costs. The browser's alignment to the music update and behavior
under late messages remain approximate. See [mixed music](#sf2ce-mixed-music-during-loop-returns) for BGM OKI attacks.
Multiple heavy FM tracks crossing a timer interrupt and other instruments
or pitch paths need separate comparisons.

### SF2CE mixed music during loop returns

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-loop-mixed-work425`.
The [generator](../../../scripts/cps1_fade_probe.mjs) adds one OKI music
track to the single-FM experiment above. Ten track placements cover music
before, on and after the effect slot. Five placements also use a 512-byte
phrase instead of 18 bytes, keeping it busy until the next three-tick
attack. One case uses VOL 9 and two change only the initial OKI rest
from three ticks to two. The effect is still a 63-byte loop.

| OKI music activity | Extra Z80 clocks over an absent track |
| --- | ---: |
| Ordinary scan | 38 |
| Music update, waiting | 182 |
| NOTE blocked by the effect on the same slot | 732 |
| NOTE rejected at VOL 9 | 808 |
| NOTE starting an idle slot | 1112 |
| NOTE stopping and restarting a busy slot | 1156 |

Work in an earlier slot delays both effect writes. Work on the effect
slot falls between the trigger and retry. Later slots do not affect
either time. For example, with FM1 attacking and OKI1 starting an idle
phrase, V2 triggers 10772 clocks after the poll. Stop adds 44 clocks.
The retry follows 719 clocks later. With V1 owned by the effect, the
same music instead gives a 1092-clock trigger offset and 8686-clock
retry gap. The blocked music note emits no OKI command.

All 18 runs matched 111 automatic returns each (1998 groups, 3996 timing
differences). The checker compares the combined OKI byte order including
music Stops, and times the effect triggers at $06E1 and $06FB. The
single-FM baseline also passed again (1664 groups). The timing comparison
uses the observed return poll. The fixture predicts music busy state from
the two fixed lengths. It does not measure browser thread alignment,
arbitrary phrase endings, or the timing of individual music writes.
See [rhythm comparisons](#sf2ce-rest-tie-and-concurrent-oki-music) for silent commands and multiple music slots.

### SF2CE REST, Tie and concurrent OKI music

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-loop-rhythm-work425`
with the same local MAME configuration. The [generator](../../../scripts/cps1_fade_probe.mjs)
places FM7 after the V1–V3 retries. Each letter denotes an OKI music
track in slot order. R repeats REST, T enables Tie before the initial
rest and repeats a note, and N repeats ordinary attacks. Test R, T, NN,
NNN, NNNN, RTN, NTR and TNR with a 63-byte effect on each of V1–V3.
Music samples are 18 bytes. The manual effect at poll 64 is excluded.

| Activity on a music update | Clocks above an absent track |
| --- | ---: |
| Waiting between events | 182 |
| New REST | 588 |
| Tied continuation without a sample command | 668 |

For V1 the isolated REST and Tie cases leave the trigger at 1092 clocks
and move the retry to 1307 and 1387 clocks after the trigger. With the
effect on V2, OKI1 instead moves the trigger to 3013 and 3093 clocks.
The retry gap stays at 719. The first attack of a tied series still
uses the ordinary note path.

The checker inserts the effect pair and retry at the position predicted
by the score, including between earlier and later music commands. All
24 runs matched the combined OKI byte order, 2669 trigger offsets and
2669 retry gaps. The previous mixed matrix also matched all 1998 returns.

**Polling limitation.** At the recorded poll times, the nominal duration
of 63 × 2 × 132 microseconds (16.632 ms) predicted every busy bit across
13416 reads after the manual trigger. The checker measures from the
first trigger byte at $06E1, ignoring its duplicate at $06FB. The closest
busy read was at 16.488 ms and the closest idle read at 16.784 ms. This
does not establish the exact end cycle.

NNNN on V1 gave 116 automatic returns over 623 polls, compared with 111
in each other run. Of those 116 intervals, 22 took four polls and 94
took five. At four polls the 22 idle reads were already beyond the sample
duration. The [variable poll comparison](#sf2ce-variable-oki-poll-intervals) below tests whether the Synth can predict those polls independently.

### SF2CE variable OKI poll intervals

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-loop-rhythm-work425`
and `node --test docs/synth-cps1/oki-loop.test.mjs`. The [score generator](../../../scripts/cps1_fade_probe.mjs)
predicts status before the MAME run. It advances in Z80 clocks from the
manual command at poll 64, using the synthetic 63-byte duration and the
predicted trigger offset. Neither MAME timestamps nor busy bits feed this
calculation. The [checker](../../../scripts/probe_cps1_hoot.py) separately
compares the predicted bit, observed sample duration, command order,
trigger and retry offsets, and elapsed poll intervals.

The [scan model](../timed-audio.js) uses an empirical base of 6463 clocks
including one timer service. Add 111 per retained loop, 468 per automatic
start, fourth-scan overhead and work on all active tracks, including those
after the last retry. For example, the four-note V1 case with no restart
on the attack scan took
`6463 + 111 + 158 + 7235 + 732 + 3 × 1112 = 18035` clocks.
Timer A still runs every 14336 clocks. The next poll is 3699 clocks late,
so the next interval can shrink to 10637 clocks if the remaining work fits.
Excess work carries forward without moving the underlying timer.

| Conditions | Runs | Predicted and observed automatic returns |
| --- | ---: | ---: |
| Original FM7 matrix | 24 | 2669 |
| FM5 with NNNN on V1 and V2 | 2 | 116 + 111 |
| FM7 with NNNT on V1 | 1 | 116 |

All 15093 predicted busy bits after poll 64 matched. All 3012 returns
occurred on the predicted polls. From poll 66 through 623, the 15039
intervals differed by −41 to +40 clocks (observed minus predicted).
The model omits the precise phase of the driver's 42-clock idle loop.
The first manual scan and its recovery are excluded from interval error.

The Node worklet test feeds score ticks at the music update boundary
and renders the real OKI engine at 44100 and 48000 Hz. Both rates gave
116, 111 and 111 returns for NNNN on V1, V2 and V3 respectively, with
22 four-poll gaps on V1. Browser message jitter, the initial phase of a
manual effect between ticks, and prolonged multi-interrupt overload
remain unverified. The 2.00 timer path is unchanged.

### SF2CE multi-period FM bursts

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-loop-load-work425`
with the same local SF2CE 4.25 setup as above. The six synthetic scores
point FM1 through FM3–8 at one note stream. Each score runs once per
effect slot, with no OKI music. The 63-byte effect starts manually at
poll 64. The next poll skips a restart even if the chip is already idle,
as observed with eight tracks and V1. Poll 66 can restart it.

The [worklet](../oki-worklet.js) carries excess CPU work between polls.
The previous scan estimate already includes one 570-clock service per
14336-clock period. Each additional period has 13766 usable clocks.
For accumulated excess work x, estimate extra service time as
`570 * floor((x + 395) / 13766)`. Add the difference between the end
and start estimates to each interval, including poll to trigger and
trigger to retry. This also removes the budgeted service on a short
recovery scan that contains none. With eight attacks and no restart,
the interval was 66322 clocks, including four services. A following
restart took 7346 clocks, then the next scan took 6308.

The original phase estimate of 500 was refined to 394 under sustained load and then 395 with shifted requests.
The probe alone estimates manual request lateness at 1209 clocks for
V1 plus 52 per subsequent slot (observed V1 range 1192–1226), and
charges 280 extra clocks for the manual command instead of 468 for an
automatic one. These constants were fitted on this matrix. The check
replays the same conditions with no per-poll trace input.

Across 24 runs of 623 polls, all 13416 status predictions after poll 64
matched. All 2319 automatic returns matched in poll number, bytes, order,
trigger offset and retry gap. The 13368 intervals from poll 66 onward
differed by −40 to +40 clocks. The worklet test checks scheduling at
44100 and 48000 Hz with controlled status bits. This does not validate
browser message delivery, arbitrary starting phases, or continuous
overload without a recovery period.

### SF2CE sustained FM load

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-loop-sustained-work425`
and `node --test scripts/cps1_bus_probe.test.mjs`. The synthetic stream
adds TOGGLE_TABLE after the initial rest. Repeated seven-write attacks
on two-tick notes take 7267 clocks per FM track, 32 more than the
three-tick case. This correction applies only to the measured loop path.

In three seconds seven tracks still reached 623 polls. Eight tracks
reached 606, with the manual request at poll 62 instead of 64. The
[probe](../../../scripts/cps1_fade_probe.mjs) starts its prediction at
poll 64. For eight tracks the observed V1 lateness was 18644 clocks
relative to the nominal grid, including one extra service. Seed CPU
debt at 18074 plus 52 per preceding slot. The manual trigger took 746
plus 1409 per preceding slot. Two ordinary scans to poll 64 took
13466 clocks including manual work and one fewer timer service.

With the 63-byte V1 sample the timer boundaries constrained the initial
work phase modulo 13766 to [4700, 4704). Choosing 4702 gives a phase
offset of 394 after subtracting the seeded debt modulo 13766. This is a
calibration, not a measured driver constant. The worklet uses the phase
estimate but does not assume the probe's manual request or initial debt.
The 80, 100 and 120-byte cases reuse the same calibration.

| FM tracks | Effect bytes | Returns V1 / V2 / V3 / V4 | Poll interval error in clocks |
| --- | --- | --- | --- |
| 7 | 63 | 70 / 70 / 70 / 69 | −34 to +9 |
| 8 | 63, 80, 100 (each) | 68 / 68 / 68 / 68 | 0 |
| 8 | 120 | 67 / 67 / 67 / 60 | 0 |

All 1356 counted returns matched in scan, command order and trigger
and retry offsets. Of 10900 measured intervals, all 8672 under sustained
overload matched exactly. For eight tracks the last poll can end mid-write
at the capture cutoff. Check its status and command prefix but count only
returns through poll 605. The earlier 24 burst and 27 rhythm runs also
passed on replay. Independent start phases and wall-clock scheduling
of browser messages during sustained overload have not been checked.

### SF2CE shifted effect requests

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-loop-shift-work425`
or the ROM-free regression `node --test scripts/cps1_bus_probe.test.mjs`.
Keep the eight-track two-tick stream at frame 30. Send the synthetic
63-byte looping effect on each slot at frames 46 through 61. Compare
the common window from poll 62 through 606 (last poll not counted as
a complete scan). No MAME event times feed back into individual runs.

The [probe](../../../scripts/cps1_fade_probe.mjs) uses a common calibrated
origin at poll 62 (0.75980047743494 s, 31503 clocks of CPU debt before
dispatch). Frame callbacks are 16.768 ms apart. Estimate the first
$F008 read after a request on a 14336-clock grid with a read 4432 clocks
before the origin. Observed minus estimated latch time ranged from −9
to +84 clocks. The checker allows 100 clocks on this read only.

The first pairs occurred at polls 65, 70, 73, 77, 81, 87, 89, 95, 97,
103, 105, 113, 113, 120, 121 and 128 in frame order. Dispatch adds
1207 clocks plus 52 per preceding slot. In frame 57 the latch changed
just before poll 112, but the first pair arrived at 113. The measured
extra work split into 115 clocks and the remaining 1092 plus slot cost.
Deferring dispatch within one 570-clock service is a working hypothesis,
not a verified instruction boundary.

At phase offset 394 three intervals were one service too short and the
next intervals one service too long. In all three cases the work was
one clock before the modeled boundary. Offset 395 resolved these and
retained all 71 prior rhythm, burst and sustained cases on replay.
Frames 58–61 were tested after this adjustment. Across all 64 runs,
34816 poll intervals, 64 manual starts and 4060 automatic returns
matched, including command bytes, order, trigger and retry offsets.
The frame grid and initial debt belong to this MAME experiment only.
The worklet uses the refined service boundary, not a fixed video frame
schedule. Other song start phases and host delivery jitter remain open.

### SF2CE shifted song starts

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-loop-song-work425`
or `node --test scripts/cps1_bus_probe.test.mjs` for the ROM-free regression.
The original matrix (expanded below) starts the synthetic eight-track load on frames 31–42 instead of
30. Send the 63-byte effect on frame 61 for all twelve starts and on
frame 57 for starts 31–38, testing each of the four slots separately.

| Song frame | First FM update after polling begins | Manual trigger poll at frame 57 | Manual trigger poll at frame 61 |
| --- | --- | --- | --- |
| 31–34 | 4 | 105, 105, 97, 97 | 121, 120, 113, 113 |
| 35–38 | 3 | 88, 87, 80, 79 | 104, 103, 96, 95 |
| 39 | 3 | untested | 88 |
| 40–42 | 2 | untested | 85, 79, 77 |

The [predictor](../../../scripts/cps1_fade_probe.mjs) counts 14336-clock
periods from the reference BGM latch read (11483 clocks after frame 30).
The period count modulo four shifts the FM update schedule. The poll
origin also drifts within a 42-clock idle iteration. For this fixture,
fit −2 clocks per frame and −19 per phase, wrapping into [−6, 35].
This is empirical. The first poll and poll 62 were 856659 clocks apart
in all 80 runs. The checker tests both endpoints and the first non-timer
FM address write after polling starts. It does not compare every startup
interval.

Frame 57 illustrates why the old one-service deferral estimate was too
wide. After subtracting modeled command work, the latch preceded the
poll by about 79 clocks for song frame 30 and 469 for frame 38. Only
the former deferred. The probe uses 256 as an interim cutoff between
these observations. Neither the exact test instruction nor its threshold
has been established. The 32 frame-61 runs with song starts 31–38 were
checked separately after this adjustment.

All 39200 intervals from poll 62 to 552 matched in Z80 clocks. All 80
manual pairs and 4512 automatic returns matched in poll, command order,
trigger and retry offsets. The previous 64 frame-30 runs still passed.
These are offline comparisons. No MAME video timing is imposed on the
browser. The initial observation of FM activity on poll 1 for frames 24–29
included a pre-command scan at frame 29. See the corrected alignment below.

### SF2CE first-poll FM startup

The expanded `--oki-loop-song-work425` probe counts polls after the Z80
reads song 1 at $F008 (PC $0044). Frame 29 has an OKI read and FM
writes after the host sends the command but **before** this latch read.
Including them misidentified the first song update as poll 1 instead of
poll 4. Frame 30 remains covered by `--oki-loop-shift-work425`.

| Song frame | First FM update poll | Effect frame |
| --- | --- | --- |
| 22–23 | 2 | 61 |
| 24–28 | 1 | 61 |
| 29 | 4 | 61 |
| 31–34 | 4 | 57 and 61 |
| 35–38 | 3 | 57 and 61 |
| 39 | 3 | 61 |
| 40–44 | 2 | 61 |
| 45–48 | 1 | 68 |

For signed timer count p relative to frame 30, use floor(p/4) and a
nonnegative remainder for the two drift terms in the previous study.
The frame-30 first poll is at 0.520479837521222 s. The calibrated CPU
debt there is 48770 clocks before drift. The model now accumulates the
first 61 intervals instead of assuming a fixed delay to poll 62.

Counting timer reads between polls and subtracting 570 clocks per
service gave these CPU costs. The per-track column divides the excess
over the 6051-clock update baseline by eight. These are fitted costs
for this score, not measurements on a single track.

| Update | CPU clocks | Per track | FM address writes excluding timers |
| --- | ---: | ---: | ---: |
| Setup | 68747 | 7837 | 176 |
| Two waits, each | 8587 | 317 | 0 |
| First attack with table change | 67211 | 7645 | 56 |
| Release | 10555 | 563 | 8 |
| Repeated attack | 64187 | 7267 | 56 |

When setup falls on poll 1, another attack fits on poll 61. It replaces
6197 clocks of ordinary work with 64187 and adds four timer services.
The resulting 60270 extra clocks explain the increase from 856659 to
916929 clocks. The separate frame 45–48 runs also reproduced this path.

Across 136 runs (four slots each), the first 61 intervals and FM write
counts matched in all 8296 scans. Through poll 552 for song frames up to
42 and poll 512 thereafter, all 73976 intervals matched in clocks, as
did the command order and offsets of 136 manual starts and 7432 returns.
The last poll is a boundary, not a counted start. This checks address
counts during startup, not every FM data byte. The calibration is confined
to the offline eight-track fixture and does not change browser playback.

### SF2CE light FM startup

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-loop-light-work425`
or `node --test scripts/cps1_bus_probe.test.mjs` for the ROM-free regression.
Use the same two-tick FM stream on FM1 through FMn. Send the 63-byte
effect at frame 61. V1 and V4 use song frames 24, 31, 35 and 40. The
additional checks use V2 at frame 29 and V3 at frame 38. Each capture
lasts two seconds. Compare through poll 300, excluding its open scan.

| FM tracks | Frame 24 first interval (Z80 clocks) | Automatic returns over ten runs |
| ---: | ---: | ---: |
| 1 | 14458 | 355 |
| 2 | 22865 | 350 |
| 3 | 30702 | 335 |
| 4 | 39109 | 341 |
| 5 | 46946 | 292 |
| 6 | 55353 | 291 |
| 7 | 63190 | 226 |

The eight-track estimates of 7837, 317, 317 and 7645 incremental
clocks per track held without refitting. With fewer tracks the Z80
often finishes before the next timer service. Subtracting modeled work
and observed services left multiples of 42 clocks. Relative to the
calibrated grid the idle loop exits at the first pass reaching −21
clocks (range −21 through +20). The command dispatch cost follows
that wait. The manual trigger cost belongs inside the following scan.
The [clock helper](../timed-audio.js) uses whole passes only when the
caller supplies an aligned phase. The browser still uses its nominal
period because it lacks the MAME start phase.

For FM1 alone with V4, counting 16.632 ms from each trigger missed
sample ends. At frame 24, poll 170 read idle about 62 microseconds
earlier than that estimate. The shifted probes now count MAME stream
ticks from the absolute trigger and read times at 7575 Hz, as in the
earlier status replay. The 126th tick can arrive between polls even
when less than 126 whole periods have elapsed since the trigger.
This MAME-specific calculation does not change the chip emulation.

Across 70 runs all 20930 intervals matched in clocks, including 4270
startup scans checked for FM address counts. All 70 manual starts and
2190 automatic returns matched in poll, byte order and timing. The 64
shifted effect and 136 shifted song traces still passed on replay.
Sparse FM layouts, different instruments and browser delivery remain
outside this comparison.

### SF2CE sparse FM tracks

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-loop-sparse-work425`
with local SF2CE data. The ROM-free regression is in
`scripts/cps1_bus_probe.test.mjs`. Bit zero selects FM1. Each active
track points to the same test phrase used above. Masks in hex:

| Active tracks | Masks |
| ---: | --- |
| 1 | 80, 01 |
| 3 | 85, 07, 54, A8 |
| 4 | 55, AA, 0F, F0 |
| 7 | 7F, FE |

For each mask, request the song at frame 24, 29, 38 or 40 for OKI
V1, V2, V3 or V4 respectively. Send the looping 63-byte effect at
frame 61. Compare 299 closed status intervals per two-second run,
starting at the first poll after the song latch read. Pair YM address
and data writes at F000/F001, excluding timer registers 10, 11 and
14 (hex). Check register, value and order inside each interval,
including intervals with no expected FM writes. The YM comparison
does not measure individual write offsets within the interval.

Across 48 MAME runs, all 14352 intervals and 54516 YM register/value
pairs matched. All 48 manual triggers and 1569 automatic returns matched
the predicted poll, OKI command order, trigger offset and retry delay.
At V2 poll 138 both masks 07 and 85 took 7786 clocks to the next
poll. The trigger arrived 2343 clocks after the read with FM1/2/3
and 2305 with FM1/3/8. Counting active tracks alone would miss the
38-clock difference. Both retries followed 757 clocks later.

The existing timing model passed without changes. The 70 contiguous
light-load captures also passed on replay. Independent FM rhythms,
other instrument records and browser delivery remain unverified here.

### SF2CE independent FM rhythms

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-loop-independent-work425`.
The ROM-free timing regression is in `scripts/cps1_bus_probe.test.mjs`.
Use the sparse probe's four song/effect phases and 299 closed intervals.
After the same initial rest and nine two-tick notes on every track,
the first three active FM tracks repeat notes of 2, 4 and 8 ticks
respectively. The optional fourth alternates a two-tick note with a rest.

| Masks (hex) | Fourth part | V1 poll 101 / 109 interval (Z80 clocks) |
| --- | --- | --- |
| 07, 85, 54, A8 | absent | 21531 / 14640 |
| 55, AA | rest 2 ticks | 29309 / 15424 |
| 0F, F0 | rest 4 ticks | 21848 / 21848 |
| 87, 4B | rest 8 ticks | 21848 / 14957 |

The former two-tick correction missed 64 clocks at V1 poll 85 on
mask 07 (28928 predicted, 28992 observed). Both longer seven-write
attacks also cost 32 extra clocks on table zero. At poll 93 mask 55
needed 408 more clocks than an ordinary 376-clock wait. Model the
silent REST as 784 clocks, subsequent rest waits as 317, and the next
attack without the repeated-note surcharge of 59. V4 poll 94 confirms
the placement: the retry took 2073 clocks with FM7 resting and 1289
with FM8 resting. The first trigger took 13110 clocks in both cases.

After correction, all 11960 intervals, 30730 non-timer YM writes
(register, data and order within scans), 40 manual triggers and 1381
automatic returns matched across 40 local MAME runs. The previous 48
sparse captures passed on replay. These costs are for the tested
4.25 loop path with table zero selectors 1–3. Longer rests, different
gate factors and real-time browser delivery remain separate checks.

### SF2CE independent gates

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-loop-gate-work425`
or use `node --test scripts/cps1_bus_probe.test.mjs` for the ROM-free regression.
Reuse the independent rhythm startup and four OKI request phases. At tick
21 each active FM track issues one GATE before the first divergent note.
Factors are in ascending active channel order. The first three parts use
2, 4 and 8 ticks. The fourth alternates a two-tick note and two-tick rest.

| FM masks (hex) | GATE factors (decimal) | V1 intervals at polls 85 / 117 (clocks) |
| --- | --- | --- |
| 07, 85 | 127, 191, 223 | 30993 / 29118 |
| 54, A8 | 128, 192, 224 | 30903 / 29589 |
| 55, AA | 128, 192, 224, 64 | 38801 / 36803 |
| 49, 92 | 255, 255, 255 | 31011 / 29697 |
| 0B, 83 | 1, 64, 128 | 30885 / 29010 |

For mask 07 the former prediction missed 1875 clocks on poll 85,
exactly three 625-clock GATE operations. Charge each to its FM track.
With durations d and factors f at the boundary, floor(d × f / 256)
equals d − 1. The second Key Off then precedes the new attack on
the same update. At tick 29 mask 54 writes YM register 08 values
02, 7A, 04, 7C, 06, 7E in hex. The eight-write attack still pays
the 32-clock table-zero lookup. V1 poll 93 measured 14833 clocks
instead of the prior 14801. A standalone Key Off pays no such cost.

All 40 local MAME captures matched across 11960 closed intervals,
29600 non-timer YM register/value pairs in scan order, 40 manual OKI
triggers and 1385 automatic returns including retry timing. The prior 40
independent rhythm captures passed on replay. These tests keep the gate
constant after tick 21. Changes between successive notes, absolute YM
write offsets and browser delivery are outside this check.

### SF2CE changing gates between notes

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-loop-changing-gates425`
or `node --test scripts/cps1_bus_probe.test.mjs` for the ROM-free regression.
At tick 21 start issuing GATE before every NOTE. Each track alternates
its two factors independently. REST does not advance the alternation.
Use the same startup, 2/4/8-tick parts and four OKI phases as above.

| FM masks (hex) | Gate pairs in active channel order | Rest after each two-tick note on part 4 |
| --- | --- | --- |
| 07, 85 | 127/128, 191/192, 223/224 | — |
| 54, A8 | 128/127, 192/191, 224/223 | — |
| 49, 92 | 255/0 on all three parts | — |
| 0B, 83 | 1/128, 64/192, 128/224 | — |
| 55, AA | 128/127, 192/191, 224/223, 64/128 | 2 ticks |
| 0F, F0 | same four pairs | 4 ticks |
| 87, 4B | same four pairs | 8 ticks |

The previous factor determines whether the second Key Off coincides
with the new command. For mask 07, FM1 attacks without a simultaneous
Key Off at tick 23 and with one at tick 25. Mask 49 reverses that order.

Mask 55 exposed an uncharged Key Off at tick 27 when FM7 entered
REST. V1 poll 109 took 16650 clocks versus 16463 predicted. The same
187-clock difference (563 minus 376) appeared inside V4 poll 110's
retry gap, increasing it from 1503 to 1690. Charge 971 clocks for the
combined visit and keep 784 for REST alone. With mask AA, FM8 handles
the same work after the retry. Both V4 scans took 17229 clocks and
triggered at 14719, but AA retried after only 719 clocks.

All 56 local MAME captures matched across 16744 closed intervals,
43124 non-timer YM register/value pairs in scan order, 56 manual OKI
triggers and 1928 automatic returns including retry timing. On replay
all 128 prior sparse, independent rhythm and fixed-gate captures passed.
This comparison covers the synthetic 4.25 table-zero loop fixtures,
excluding individual YM write offsets and real-time browser scheduling.

### SF2CE browser gate delivery

Run `node scripts/check_cps1_loop_latency.mjs --gates`. The local test
server instruments the OKI processor in memory. Chromium runs the
sequence API on the page at 48 kHz with the changing-gate FM7/FM8
fixtures and a synthetic 63-byte V4 loop. FM instructions contribute
work estimates only. The harness does not render YM audio or exercise
the Code worker relay. It stalls the page for 35 ms every 120 ms in
the loaded runs. Results from one run:

| Mask | Stall (ms) | Updates received (ticks 21–74) | Not sampled at phase zero | Select/trigger pairs including retries | Maximum local error (frames) |
| --- | ---: | ---: | ---: | ---: | ---: |
| 55 | 0 | 54 | 0 | 132 | 0.4823 |
| 55 | 35 | 54 | 11 | 134 | 0.4823 |
| AA | 0 | 54 | 0 | 132 | 0.4970 |
| AA | 35 | 54 | 14 | 136 | 0.4970 |

The probe checks delivery order and measures each automatic command
pair's render position relative to its own poll over the entire run.
It compares with the unrounded SF2CE model using the state available
at that poll. This checks frame rounding, not absolute MAME alignment.
The counts vary with scheduling. A later setLoops message can replace
the previous FM work before the next phase-zero poll. Missing an FM
work estimate here does not establish that a YM note was dropped.

The default latency probe now includes the phase-zero 158-clock
update before an automatic V1 trigger. At 48 kHz its offset rounds to
15 frames instead of 13. This explains a 399-frame short handoff and
a 386-frame median for two-scan loops. All 64 host/worklet priority
handoffs passed across both versions and phrase lengths on rerun.

### Bounded live timing queue

Repeat `node scripts/check_cps1_loop_latency.mjs --gates` after the
[initial delivery probe](#sf2ce-browser-gate-delivery). The probe now
also runs the same score in the production Code worker with a page
relay to the OKI processor. It verifies the ordered phase-zero ticks,
including delivery after a 35 ms page stall every 120 ms. One 48 kHz
Chromium run gave the following results over ticks 21–74 per mask.

| Source | Stall (ms) | Used / received ($55 and $AA) | Max wait $55 / $AA (ms) |
| --- | ---: | ---: | ---: |
| Page | 0 | 108 / 108 | 1.85 / 1.85 |
| Page | 35 | 108 / 108 | 17.50 / 33.52 |
| Code worker | 0 | 108 / 108 | 17.88 / 17.88 |
| Code worker | 35 | 108 / 108 | 48.65 / 49.92 |

Wait measures rendered frames between receipt by the OKI processor
and use in a music scan. It excludes message transit and device latency.
The largest local command rounding error was 0.4970 frame. This does
not verify alignment with the separate YM processor or actual note onset.

Live 4.25 timing reports now retain up to four distinct updates for
successive phase-zero scans. This host policy trades latency for order.
Longer bursts discard the oldest pending estimates. Stop, revision
changes and manual stepping discard pending history. Only timing uses
queued snapshots. Commands still use current slot ownership. The
[processor test](../oki-loop.test.mjs) exercises duplicates, overflow,
replacement and stop. The queue is not a claim about Z80 hardware.

### Browser FM and OKI onset alignment

Run `node scripts/check_cps1_loop_latency.mjs --onsets` with the local
YM2151 WASM build. The [probe](../../../scripts/cps1_render_onsets.mjs)
routes the production FM and OKI worklets to separate stereo inputs of
a silent meter in one 48 kHz AudioContext. An onset is the first sample
at or above 0.001 absolute amplitude on either side after at least 20 ms
below threshold. Match within 60 ms of the OKI onset; reject overlapping
search windows. A test-only hook reports currentFrame at YM register 08
writes. This is the rendering quantum, not the physical output time.

Use 4.25 TEMPO 256, the demo sine, a synthetic 63-byte sample and 12
same-batch FM1/OKI1 attacks spaced 12 ticks (192 ms) apart. The worker
path uses code-worker.js with a page relay. Stalls block the page for
35 ms every 120 ms. Two Chromium runs gave these results. Delta is
OKI minus FM in frames for matched attacks. Interval error is the
largest deviation of the OKI inter-onset interval from 192 ms.

| Path | Stall ms | FM GATE | FM count (runs 1, 2) | Delta range (1 / 2) | Interval error ms (1 / 2) |
| --- | ---: | ---: | --- | --- | --- |
| Page | 0 | 0 | 12, 12 | −5…1 / −6…255 | 0.08 / 5.35 |
| Page | 35 | 0 | 12, 10 | −5…0 / −5…1 | 21.31 / 21.44 |
| Page | 35 | 192 | 12, 12 | −5…0 / −5…0 | 16.04 / 21.44 |
| Worker | 0 | 0 | 12, 12 | −6…1 / −6…1 | 5.35 / 0.08 |
| Worker | 35 | 0 | 10, 9 | −6…1 / −5…1 | 37.29 / 32.02 |
| Worker | 35 | 192 | 12, 12 | −6…0 / −6…1 | 37.29 / 32.02 |

All 144 OKI onsets and all 144 FM Key On writes were observed.
Exactly seven FM attacks lacked an onset. In each case the next
Key Off was applied in the same rendering quantum as Key On. The
original probe accepted this failure for stalled GATE 0 only and checked
the missing indices against the register trace. The 255-frame outlier
(5.31 ms) also warrants checking cross-port delivery. This test does
not establish a fixed bound, MAME parity or device latency. The live
loop timing queue covers OKI work estimates, not the actual FM writes.

### Shared sequence render frames

Repeat the [onset probe](#browser-fm-and-oki-onset-alignment) with
`node scripts/check_cps1_loop_latency.mjs --onsets` and add `--44100`
for 44.1 kHz. The probe now requires all attacks and rejects onset
separation or OKI interval error of 1 ms or more for this fixture.

The Sequencer panel and Code relay use a shared frame origin for each
sequence's FM and OKI nodes. The first timed batch reserves 50 ms of
headroom in the AudioContext. Later batches use absolute score time
relative to that origin, rounding only the final frame. Worklets split
render blocks at queued boundaries. Pausing shifts pending deadlines on
resume. Natural end is scheduled, explicit Stop clears pending work.
Keyboard and manual steps do not start this clock. Interactive commands
on a running sequencer follow already queued score writes in port order.

| Chromium output | Paired attacks | Missing FM | OKI minus FM frames | Max OKI interval error |
| --- | ---: | ---: | ---: | ---: |
| 48 kHz, two runs | 144 | 0 | −6 to +1 | 0.08 ms |
| 44.1 kHz, one run | 72 | 0 | −5 to +1 | 0.07 ms |

The same page and worker cases include 35 ms stalls every 120 ms.
The gate delivery probe also consumed 432 of 432 updates. Its worklet
wait now starts when the scheduled batch executes, excluding queue time.
These synthetic browser checks measure worklet output. Board timing and
device latency are outside their scope.

### Host stalls and monitor timing

Run `node scripts/check_cps1_loop_latency.mjs --onsets --stalls` and
repeat with `--44100`. Each rate covers the page and Worker paths,
65 ms stalls with gate 0 and 90 ms stalls with gates 0 and 192. The
page spins every 240 ms. Each case has 12 synthetic FM/OKI attacks
192 ms apart. Before recovery, the 48 kHz Worker run lost two FM
attacks at 65 ms and one at 90 ms with gate 0. All OKI attacks sounded.

The browser starts with 50 ms of lead. When a new score timestamp
would leave fewer than 256 frames for delivery, move that timestamp
and the unsent suffix forward together. Equal timestamps still share
one frame. Already posted writes keep their dates. This host policy
preserves spacing within a burst, at the cost of stretching the interval
across a stall. Accumulated delay persists until reset. Further stalls
between posting and rendering can still miss a deadline.

| Chromium run | Paired attacks | Missing FM | Max absolute OKI error vs scheduled frame | Max interval error vs 192 ms |
| --- | ---: | ---: | ---: | ---: |
| 48 kHz, 0 and 35 ms | 72 | 0 | 6 frames | 0.08 ms |
| 48 kHz, 65 and 90 ms | 72 | 0 | 6 frames | 48.13 ms |
| 44.1 kHz, 65 and 90 ms | 72 | 0 | 5 frames | 44.67 ms |

The stall test checks detected audio against both the other chip and
the scheduled frame. It reports interval error separately because the
host can deliberately delay a batch. These measurements are individual
runs, not worst-case guarantees.

The panel defers the track snapshot, PC, instruction rows, FM state
and write history until AudioContext time reaches the batch frame.
Resume shifts pending snapshots with the worklet queues. Manual stepping
drains frozen snapshots first. Reset discards them. OKI positions still
come from the chip, and interactive effects and fade controls report
driver actions directly. `node scripts/check_cps1_synth.mjs` observes
the first tick against the posted frame and checks pause, resume,
reset and natural end. Display refresh can lag the audio clock. This
does not measure the time sound reaches the speakers.

### SF2CE fade carry

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --fade-boundary425`.
MAME 0.289, SF2CE 4.25, same local audio CPU and synthetic V1 effect as
[the earlier loop experiment](#sf2ce-loop-returns-with-fades-and-music).
Start the loop on frame 30 and issue the fade on frame 55. Measure from
the OKI read at $05D9 to the V1 ownership read at $0CDA ($D440).
This works even when the chip is busy and there is no start command.
Count $D038 reads of $FF and verify that the clear at $00E2 occurs
on the final active update. The next inactive update takes 648 clocks.

| Command | Updates at 128 | Updates at 255 | Active clocks | Carry clocks |
| --- | ---: | ---: | ---: | ---: |
| $F8 | 160 | 81 | 808 | 830 |
| $F9 | 512 | 257 | 809 | 831 |

All 1,010 active updates matched. The shared work increases by 22 Z80
clocks on carry. The worklet charges this once for the update before
slot processing. It applies to both the poll budget and the estimated
start offset. The measured endpoint is the slot read. A simultaneous
restart at every possible carry phase has not been measured.
A step that jumps across multiple driver updates can only report the
transition on the delivered snapshot.

### Z80 program bank boundary

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --banks`.
MAME 0.289 with the [local audio CPUs](#audio-rom-comparison).
Inject original TEMPO 256, REST, END fixtures into the audio CPU region
at offset $10000 plus the logical address minus $8000. Put distinct
continuations in bank 0. In each revision, run FM1 and OKI1 separately
at $BFFC, $BFFD, $BFFE, $BFFF and $C010. Match each score window read
to its own preceding write to $F004, including address and returned byte.
Only the indicated reader PCs enter the counts.

| Game | Select PC | Read PC | Cases | Window reads |
| --- | --- | --- | ---: | ---: |
| 1941 2.00 | $0B32 | $0B36 | 10 | 54 |
| SF2CE 4.25 | $0578 | $0579 | 10 | 60 |

SF2CE reads the entry byte twice and retains bank 1 after reaching
$C000. 1941 reads $C000 from bank 1 at $8000, then reads the next
byte from bank 0 at $8001. Direct entry at $C010 also returns to
bank 0 at $8011. The logical file offset and Z80 bus address are
therefore different. The [branch comparison](#banked-branches) extends this result to
operand fetches, skipped destinations and execution across rows.

For comparison the four-second original song probes ($40 and $01)
selected bank 0 on all 280 and 277 writes respectively. Neither song
read the bank window in that interval. These are program banks.
See the [separate board experiment](#msm6295-pin-7-and-z80-program-bank) above
for the limits of inferring OKI sample bank changes.

### Five-minute render drift

Run `node scripts/check_cps1_loop_latency.mjs --onsets --long`.
Chromium, 48 kHz, Worker, gate 0, 1,563 synthetic pairs 192 ms apart.
Block the page for 90 ms every 240 ms during the first and last 30 s.
The first probe closed the context at a wall-clock deadline and counted
only 1,561 OKI onsets. The repeat logged 1,561 on both chips at that
deadline, with the last target still 192 ms ahead of the audio clock.
Waiting through the last target plus 100 ms yielded all 1,563 pairs.
Maximum absolute OKI deviation from its scheduled frame was seven
frames. OKI minus FM ranged from −6 to +2 frames.

Relative to the first target, scheduled time minus nominal score time
was +51.333 ms at 30.720, 149.760, 268.800 and 299.904 score seconds.
Peak absolute interval error was 26.60 ms overall and 0.0834 ms or less
in the unstressed middle (attacks 160–1400, zero based). The tempo
recovered while the offset persisted. This single run measures audio
frames, not device output latency or wall-clock synchronization.

### Banked branches

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --bank-branches`
with the same MAME 0.289 setup as [the window probe](#z80-program-bank-boundary).
The [generator](../../../scripts/cps1_bank_probe.mjs) builds 14 original
fixtures for each revision and each of FM1 and OKI1. It runs the
Sequencer and projects the selected instruction bytes onto the Z80
window. The [probe](../../../scripts/probe_cps1_hoot.py) compares the
ordered triples of bank, CPU address and value against MAME. SF2CE's
additional entry check is included once per trial. No game data or bus
dumps are stored.

| Driver | GOTO | LOOP, both visits | Break skipped | Break taken including setup | Total |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1941 2.00 | 28 | 110 | 18 | 60 | 216 |
| SF2CE 4.25 | 36 | 120 | 24 | 66 | 246 |

All 56 trials matched. At $BFFF the GOTO has its high operand at $C000.
With different low operands at $8001 and $C001 the two drivers jump to
$C020 and $C010 respectively. At $BFFE an exhausted LOOP reads $BFFE
and $BFFF then skips the destination word, landing at $C002 in both
drivers. Moving it to $BFFF puts the count at $C000, so 1941 falls
through to $8003 while SF2CE continues to $C003. LOOP_BREAK shows the
same skip behavior. The comparison covers slot 0 with count 1 and a
zero flag byte. The next experiment extends this to four counters, nesting and zero counts.

Mapped decoding and playback now share the address calculation. The
browser test checks the 1941 GOTO listing, three separate Hex marks,
bank transitions, next PC and unmodified binary export. The linear
file disassembler remains a contiguous byte dump. The reachability
check conservatively requires both possible destinations of conditional
branches, even if a particular run will skip one. These tests establish
read order, not cycle counts or changes to the OKI sample ROM.

### Original loop counters

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --loop-counters`.
The bank probe places original short scores at $8100 in memory. For each
trial it compares two ordered lists independently against Cps1Track.
The first contains each bank, window address and fetched byte, including
the extra 4.25 entry check. The second contains counter slot and value
for each store between the first score fetch and END. No ROM or song
excerpt is needed in the test source.

| Game | FM1 RAM | OKI1 RAM | LOOP at zero | Active slot |
| --- | --- | --- | --- | --- |
| 1941 (2.00) | $D299–29C | $D399–39C | Zero operand exits, otherwise increment and jump | Compare with this operand. Clear on equality, otherwise increment modulo 256 and jump. |
| SF2CE (4.25) | $D31C–31F | $D48C–48F | Load operand and jump even for zero | Ignore operand, decrement, exit when zero. |

Each game and track ran six cases. Zero targets the very next instruction
so the two extra address reads distinguish a jump from a skip. Two reuse
cases switch LOOP PCs with larger and smaller operands. Four nested slots
produce 30 stores. A break before each count-2 LOOP clears raw byte 1
on the first return in 1941 and the second in SF2CE. Count 255 completes
after 256 stores. Two additional 1941 trials chain 255 forward jumps
then change the operand to zero. The byte wraps to zero on a taken jump
and the next zero comparison exits.

All 26 trials matched 7,370 reads and 1,874 counter writes. These tests
cover control flow and counter values. They do not establish CPU cycle
costs, LOOP_BREAK flag merging with nonzero operands or other revisions.

### Original loop break flags

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --break-flags`.
The same private MAME setup runs the original drivers with synthetic
tracks at $8100. Set TEMPO 256 and OCTAVE 3, prepare slot 0 at count
1 or leave it inactive, then execute NOTE_STATE and LOOP_BREAK. Both
paths lead to two NOTE 2, 2 events and END. The presence of the two
destination reads distinguishes the paths.

| Old flags | Operand | Taken | Result | First and second waits (ticks) |
| --- | --- | --- | --- | --- |
| $FF | $00 | Yes | $97 | 9, 6 |
| $00 | $FF | Yes | $FF | 9, 4 |
| $7D | $20 | Yes | $35 | 9, 4 |
| $20 | $48 | Yes | $48 | 6, 6 |
| $02 | $15 | Yes | $17 | 9, 6 |
| $68 | $97 | No | $68 | 4, 4 |

All 24 runs matched 420 score reads and 72 RAM snapshots. Sample flags
before each NOTE and END, and retain the first wait store after each
NOTE. Flags and wait occupy adjacent bytes starting at $D283/$D383
(1941 FM1/OKI1) and $D302/$D482 (SF2CE FM1/OKI1). Taken breaks give
`(old & $97) | operand`. Bit 4 overrides the duration table once.
NOTE clears bit 0 and copies bit 6 to bit 7. Only 1941 OKI clears
bit 6 in the same step. For example $48 becomes $88 then $08 there,
and $C8 then $C8 in the other three tracks.

FM base octave stays at 36 semitones in $D287 and $D306. Separate
OCTAVE 8 and 255 probes stored $60 and $F4. The interpreter keeps
the operand as `fmOctave` and wraps the semitone product to a byte.
Bit 3 adds two octaves independently. These snapshots cover track RAM
and sequence reads. They do not compare final YM key writes or pitch
outside the normal range. Other driver revisions remain unverified.

### LOOP_BREAK FM key writes

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --break-keys`.
The pitch fixture replaces song and patch data in temporary memory.
1941 and SF2CE each play two eight-track scores at TEMPO 192, 256 and
320. Each channel uses GATE 192, OCTAVE 3 and notes 13–16 of duration
selector 2, then a rest. Channel index bits select a tie on note 13,
operand $40 and operand $80 respectively. The first score primes a loop
counter to 1 before LOOP_BREAK. The control leaves it inactive. Both
paths reach note 14, then NOTE_STATE 0 precedes note 15.

| State before note 14 | Effect |
| --- | --- |
| Bit 7 set by note 13 or by the taken break | Write KC and KF without Key On for note 14. |
| Bit 6 set | Suppress note 14 gate expiry and copy the tie into bit 7 for note 15. |
| Bit 6 clear | Schedule normal gate expiry even if note 14 omitted Key On. |
| Skipped break | Ignore both operand bits and keep the existing state. |

At TEMPO 256 on FM5, note 13 keys on at update 0 and keys off at 4
and 5. The taken $80 break suppresses the attack at 6 despite the
previous release. Key Off still occurs at 10 and 11. Key On resumes
at 12. A model based solely on the previous note's tie added an
unwanted Key On at 6.

All 12 runs matched 836 writes to $08 and 768 KC/KF writes. Compare
register, byte and driver update in order within each channel, excluding
startup and cleanup as in the gate probe. This does not measure cycles
within an update, cross-channel interleaving or arbitrary patches.

### FM tie and glide timing

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --tie-glide`.
The [pitch probe](../../../scripts/cps1_pitch_probe.mjs) uses the private
1941 and SF2CE drivers and original generated scores and FM patches.
Each run plays eight tracks. The channel index selects tie into the
second note, tie out of it and ascending or descending motion independently.
Starting at OCTAVE 3 and GATE 192, play note 13 for six ticks, note 16
or 10 for twelve, then 13 for six, followed by a six-tick rest. Test
TEMPO 192, 256 and 320 with PORTAMENTO 32 and 127. Repeat with BEND 127
before the second note and BEND 128 (signed −128) before the third.

| Driver | Bend sequence | Runs | KC + KF writes | Key writes |
| --- | --- | ---: | ---: | ---: |
| 1941 | 0, 0, 0 | 6 | 2,024 | 288 |
| 1941 | 0, 127, −128 | 6 | 2,024 | 288 |
| SF2CE | 0, 0, 0 | 6 | 1,664 | 288 |
| SF2CE | 0, 127, −128 | 6 | 1,616 | 288 |

All 8,480 writes matched by update number, register and value in order
within each FM slot. The [gate probe](#fm-gate-updates) supplies the
update index and excludes startup and cleanup. The comparison does not
establish ordering across channels, exact CPU cycles or elapsed audio
time. PlaybackClock models an update as 16 ms.

- Tie controls articulation. KC and KF continue through Key Off.
  A pending glide advances by twice the rate in 1/256 semitone units
  per waiting driver update. TEMPO changes how many such updates fit
  between notes. A REST consumes its own update and keeps the glide
  for later waiting updates. For FM1 at tempo 256 and rate 32 without
  bend, the descending KF goes from 192 at update 23 to 128 at 25.
  REST at 24 emits no pitch pair.
- An interrupted glide starts at the previous target pitch. In 1941
  the new bend applies to both endpoints. SF2CE keeps the previous
  target's bend at the start. With the bends above, FM1 at tempo 256
  and rate 32 writes KC/KF 62/127 then 65/128 on updates 6 and 18 in
  1941, compared to 62/0 then 66/127 in SF2CE (decimal).
- Use PlaybackClock for the measured update cadence. Bare Cps1Score
  steps retain a logical tick timebase. Node tests compare live,
  tick and instruction stepping through the clock. See the [tempo and lower boundary tests](#glide-tempo-and-lower-boundary) below.

### Glide tempo and lower boundary

Run the [pitch fixture](../../../scripts/cps1_pitch_probe.mjs) against
the same private audio images with both commands.

```sh
python3 -B scripts/probe_cps1_hoot.py /path/to/roms --glide-tempo
python3 -B scripts/probe_cps1_hoot.py /path/to/roms --glide-floor
```

| Test | Driver | Runs | KC + KF | Key writes |
| --- | --- | ---: | ---: | ---: |
| Tempo change | 1941 | 8 | 1,932 | 292 |
| Tempo change | SF2CE | 8 | 1,604 | 292 |
| Lower boundary | 1941 | 4 | 808 | 192 |
| Lower boundary | SF2CE | 4 | 512 | 192 |

All 5,824 writes matched in order within each FM channel, including
the update number, register and value. The [gate comparison](#fm-gate-updates)
handles initialization and cleanup separately. This does not measure
cross-channel ordering, CPU cycles or the resulting analog signal.

**Tempo.** FM1 or FM8 changes TEMPO at score ticks 9 and 15 while
the other seven channels glide at rates 1, 16, 32, 64, 127, 128 and 255.
Test both directions of 192 ↔ 320 and 128 ↔ 512, restoring the initial
tempo on the second change. Compare shared tempo and phase stores too.
For 192 → 320 → 192 the changes land on updates 12 and 17. The rate-1
track starts its glide on update 8, reaching KF 8 and 18 at the two
changes without restarting. REST consumes update 21. The next KF is
26 at update 22. Live, tick and instruction stepping reproduce this
case through PlaybackClock.

**Lower boundary.** Descend from note 5 to note 2 at octaves 0 and 1
with rates 128, 127, 129, 255, 64, 32, 16 and 1. Two further runs per
driver target notes 3 and 4 at octave 0 and rate 128, with BEND bytes
0, 1, 127, 128, 129, 254, 255 and 64 across FM1–8.

The following model fits the captures in units of 1/256 semitone
relative to the lowest regular key code. A descending 1941 slide
writes KC $00 from −256 through −1 and KC $0F from −512 through −257,
retaining the low byte as KF. When the next step would fall below
−512 it writes the target and finishes. For example at octave 0,
rate 128, note 5 → 2, KC from the second NOTE onward is 4, 2, 1,
0, 0, 15, 0. SF2CE gives 4, 2, 1, 0, 0 and stops at the target.
These are register bytes. The comparison does not identify the
underlying Z80 lookup table. The following experiment tests direct NOTE separately.

### FM pitch range

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --pitch-range`.
The [fixture](../../../scripts/cps1_pitch_probe.mjs) supplies original
FM tracks and demo instruments to both private drivers. Each program
runs ten eight-track scores at TEMPO 256. Compare the high byte of
the target pitch at each NOTE and the ordered KC, KF and key writes
per channel using the [gate probe](#fm-gate-updates) update index.

| Driver | FM1 target, stride $20 | Store PC | Target stores | KC and KF | Key writes |
| --- | --- | --- | ---: | ---: | ---: |
| 1941 | $D28E | $067A | 192 | 540 | 576 |
| SF2CE | $D30D | $0880 | 192 | 624 | 576 |

All 384 target bytes and 2,316 register writes matched. Cases cover
OCTAVE 0 and 8 with track offsets −3 through +4 and BEND 0, 127, 128
and 255, wider signed offsets including −128 and 127, combined global
and track transpose, low note codes 1–8 and upward slides at rates
64, 128 and 255. The comparison excludes TL, cross-channel ordering,
CPU cycle counts and acoustic output.

The following integer model fits these observations. Let n be the
transposed semitone relative to OCTAVE 0, NOTE 2, before bend.

- 1941 takes the low byte of n + 2 and limits it to 97.
- SF2CE takes the low byte of n + 1, adds one, then subtracts 12
  repeatedly while the result exceeds 98.
- Subtract 2 from that result and multiply by 256. Add the signed
  BEND byte. SF2CE adds 3,072 units if this drops below −256.
  Choose glide direction using the resulting target.

The exceptional KC writes are local observations for these images.
For the integer semitone after taking the floor of the bent pitch,
1941 gives $38, $0F and $00 at −3, −2 and −1. SF2CE gives $00 at −1
and $3A at 96. KF retains the low byte. These bytes do not establish
a general YM2151 pitch conversion rule. Unmeasured driver profiles
retain the previous range guard.

For example, starting at OCTAVE 7, NOTE 10 and applying TRANSPOSE 5
to another NOTE 10 requests n = 97. At PORTAMENTO 128, 1941 writes
KC $7A, $7C, $7D, $7E for the second note and its glide. SF2CE writes
$7A, $79, $78, $76, $75, $74, $72, $71, $71.

## Attack TL at pitch boundaries

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --pitch-levels`.
The same two local MAME audio CPU images as [FM pitch range](#fm-pitch-range)
ran 13 synthetic sequences each at TEMPO 256, GATE 192 and VOL 96. FM1–8
use algorithms 0–7 respectively. The extra sequences cover key scaling
thresholds, all 16 scale nibbles at the high edge and a long slide in
each direction. No commercial sequence or instrument is required in
the test fixtures.

All 26 runs matched. The comparison includes RAM pitch targets and
per-channel ordering and driver update numbers for TL, KC, KF and key
writes. Counts below exclude the separately checked initialization and
cleanup writes.

| Image | NOTE targets | TL writes | Total compared FM writes |
| --- | ---: | ---: | ---: |
| 1941 (2.00) | 264 | 832 | 2660 |
| SF2CE (4.25) | 264 | 1056 | 2968 |

- 1941 wrote four TL values on INSTR and four on VOL per track. NOTE,
  bend and glide steps produced no additional TL writes in these runs.
- SF2CE wrote four TL values immediately before the attack KC/KF pair.
  For [NOTE levels](#note-levels), use k = KC − floor(KC / 4) + 1.
  In direct0 on FM2, changing BEND from 127 to 128 moves KC from $72
  to $71. The last TL changes from 88 to 87. Scaling from the unbent
  target incorrectly retained 88.
- OCTAVE 8 NOTE 2 with zero bend writes $3A. Its TL matched OCTAVE 3
  NOTE 10 for every scale nibble. On the scale-slide FM2 track, TL
  in register order was 16/19/22/59 for both the low note and the
  upward glide, then 17/28/41/88 on the downward glide. The glide
  starts at the previous target and intermediate KC/KF updates did
  not rewrite TL.

This is a fit to the observed bus values. It does not establish the
Z80 instruction sequence, cycle offsets within an update, or behavior
of other driver revisions.

## Instrument changes during ties

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --tie-levels`.
The [pitch probe](../../../scripts/cps1_pitch_probe.mjs) drives the
same MAME images and eight FM algorithms as [the attack TL test](#attack-tl-at-pitch-boundaries).
Each track starts tied at VOL 96. At update 6 it changes VOL, changes
INSTR, combines them in either order, combines them with PORTAMENTO 32,
repeats the old INSTR, or changes both before REST 1. The replacement
reverses algorithm order and changes the first multiplier and key mask.

Both images matched across all seven cases per image. The comparison
uses the Synth dispatch path and checks the per-channel order, values
and driver updates for YM2151 register $08 and $20–FF plus pitch
targets in RAM. Reset writes are checked separately from these counts.

| Image | NOTE targets | TL writes | Total channel writes including TL |
| --- | ---: | ---: | ---: |
| 1941 (2.00) | 280 | 800 | 4176 |
| SF2CE (4.25) | 280 | 1120 | 4496 |

- On FM1, changing algorithm 0 to 7 and setting VOL 0 on 1941 gave
  TL 11/22/33/127 then 127/127/127/127 when VOL came first. With
  INSTR first, it gave 42/53/64/75 then 127/127/127/127. Each command
  uses the algorithm and volume in effect at its own execution.
- SF2CE gave identical channel writes for the two orders. With REST 1,
  FM1 wrote algorithm/feedback/route $CF and DT1/MUL $08 at update 6.
  The four TL writes waited for NOTE at update 9. No Key Off occurred
  during this tied rest on either image.
- Both drivers reprogrammed a repeated INSTR. Switching FM1 from
  key mask $48 to $78 left the initial Key On in place through the
  tied notes. The new mask appeared at the fresh Key On at update 27
  (30 with the extra rest). The existing dispatch behavior matched.

These tests use instruments without shared LFO changes. They measure
register writes per driver update, without claiming CPU cycle accuracy
or measuring the resulting analog output.

## Shared LFO during ties

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --tie-lfo`
and `node --test docs/synth-cps1/sequence-lfo.test.mjs`.
The [original sequences](../../../scripts/cps1_lfo_probe.mjs) use the
two MAME audio programs from [hardware LFO on instrument load](#hardware-lfo-on-instrument-load).
FM1 holds a note with PM or AM sensitivity enabled but shared depths
initially zero. FM2 changes instruments during a tie. In the competing
runs FM3 writes zero depths after FM2 in the same update.

MAME and the Synth agreed on update, order, register and value for
1,580 non-timer writes, excluding initialization and cleanup. Per mode
(vibrato or tremolo), 1941 had 163 writes with FM2 and 226 with FM2
and FM3. SF2CE had 169 and 232 respectively.

- Update 12 loads waveform 2, rate 200 and either PM depth 48 or AM
  depth 24. FM1 receives no new channel writes. FM3, when present,
  overwrites both depths before the end of this update.
- Update 24 switches FM2 to an unmodulated instrument. It clears FM2
  sensitivity ($39) and leaves the shared depths and FM1 sensitivity
  intact. FM2 reloads the modulated instrument at update 36.
- SF2CE writes $02 then $00 to $01 at the fresh FM2 attack (update
  42). The tied changes do not reset phase. No reset appeared on 1941.

The [YM2151 WASM test](../sequence-lfo.test.mjs) omits the other
channels' key commands to isolate FM1. It renders the ordered writes
at nominal 16 ms intervals. In the two 12-update windows starting at
12 and 24, vibrato increased the range of positive zero-crossing
periods from 1 to 6 samples. Tremolo raised the ratio of maximum to
minimum 512-sample RMS to 5.86 and 6.54 respectively (rounded for
both profiles). With FM3 writing last, period range remained 1 and
the RMS ratio stayed below 1.01. These are Synth measurements.
The MAME comparison checks the bus, without comparing audio samples
or resolving short transients between writes within an update.

## SF2CE phase reset during a held note

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --phase-lfo`
and `node --test docs/synth-cps1/sequence-phase.test.mjs`.
These [synthetic pairs](../../../scripts/cps1_lfo_probe.mjs) differ only
in FM2 record byte +1 bit 1. FM1 sustains vibrato or tremolo. FM2
attacks at update 12 or 24 without loading shared LFO settings.

The eight SF2CE MAME runs matched 536 non-timer YM writes after
initialization. Each control had 66 writes. Each reset run added
$01 = $02 then $01 = $00 immediately after $08 = $79 in the trace.
All four pulses measured 40.228577 microseconds between the two
$F001 writes (144 clocks at 3,579,545 Hz).

[YMFM](../../../src/ymfm_opm.cpp) samples the reset bit as the LFO
advances. Back-to-back writes in one audio batch previously produced
identical FM1 samples with and without reset. The CPS1 sequencer now
holds the bit for the measured interval rounded to device frames,
without inserting extra PCM or changing the logical trace. Both the
editor and Code use the same FM sender.

The [worklet test](../sequence-phase.test.mjs) disables FM2 stereo
output and starts the pulse on the last frame of a 128-frame block.
At 44.1, 48 and 96 kHz (2, 2 and 4 frames respectively), all 12 pairs
matched until FM2 attacked and diverged within the following 16 ms.
With FM1 sensitivity cleared at 48 kHz the four pairs stayed identical.
This checks Synth PCM against controls. MAME supplies bus timing only.
The isolated pulse measurement does not establish timing for multiple
resets in one batch. See [multiple resets](#multiple-phase-resets-in-one-update).

## Multiple phase resets in one update

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --multi-lfo`
and `node --test docs/synth-cps1/sequence-phase.test.mjs`. The
[fixtures](../../../scripts/cps1_lfo_probe.mjs) hold FM1 while other
voices attack after REST 3 (vibrato) or REST 4 (tremolo). They keep
the instrument bank and tempo of the single-reset comparison.

The SF2CE Z80 in MAME matched all 2,210 non-timer writes after
initialization across 16 runs. Each of the 50 resets lasted 144
clocks. The table gives measured $F001 times for $01 = $02 in
3,579,545 Hz clocks relative to the first reset in that update.
Both delays gave the same relative times.

| FM writers | Reset starts |
| --- | --- |
| 2, 3 | 0, 8907 |
| 3, 4 | 0, 8562 |
| 2, 4 | 0, 9401 |
| 2, 8 | 0, 12067 |
| 2 through 8 | 0, 8907, 16899, 25806, 34368, 42705, 51267 |
| 4, 6, 7 | 0, 9401, 18308 |
| 2, 5, 8 | 0, 10240, 20135 |
| 3, 5, 6, 8 | 0, 9401, 17393, 26794 |

The [timing model](../timed-audio.js) fits the intervals with 7,992
clocks per subsequent attack, 494 per skipped FM slot, 345 per
channel-pair boundary and 570 per timer service. The first service
is estimated at 4,600 clocks after FM2's reset, adjusted for the
first writer. Later services follow the 14,336-clock period. These
are empirical offsets for plain attacks after rests. Active intervening
tracks, instrument loads, different timer phases and OKI work can
change the intervals. The model extrapolates in those cases.

The worklet used to merge adjacent pulses. It now schedules each
following attack group relative to the first, keeping the four TL
writes, KC, KF and Key On together. It does not model individual
bus delays inside a group. The logical trace remains in driver updates.
At 44.1, 48 and 96 kHz the [worklet test](../sequence-phase.test.mjs)
checks both pulse edges in generated native samples. With only FM1
routed to output, the PCM matches the single-reset control until
the second reset and differs within the next 16 ms. Stopping after
the first of seven requests cancels the rest. These audio comparisons
use YM2151 WASM, not MAME audio.

## SF2CE OKI starts during phase resets

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-lfo`
and `node --test docs/synth-cps1/sequence-phase.test.mjs`.
The [fixtures](../../../scripts/cps1_lfo_probe.mjs) add synthetic 18-byte
phrases on idle OKI voices to the previous FM test. All 15 nonempty
OKI combinations run with FM2–8 after REST 3. The full combination
also runs after REST 4. Three sparser FM layouts use six combinations
each. FM1 holds a note throughout.

Across 34 MAME runs the Z80 and Synth matched 6,866 non-timer YM2151
writes and 264 MSM6295 command bytes by update, order, address and
value. The comparison checks both edges of 172 resets relative to the
first one in each attack batch. Times below are 3,579,545 Hz clocks.

| OKI starts | FM2 | FM3 | FM4 | FM5 | FM6 | FM7 | FM8 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| None | 0 | 8907 | 16899 | 25806 | 34368 | 42705 | 51267 |
| OKI2 | 0 | 9966 | 18011 | 26918 | 35480 | 43817 | 52379 |
| OKI1–4 | 0 | 9966 | 18581 | 27977 | 36592 | 45988 | 54603 |

The [timing model](../timed-audio.js) recognizes repeated select/start
pairs. Relative to an absent OKI track, the measured 1,112 extra
clocks split into 1,059 before the odd FM slot and 53 before the even
slot. Work before the first reset affects timer phase. The estimate
uses the existing 395-clock correction for the timer service boundary.
It is an empirical fit, not a generally measured interrupt latency.

170 pulses lasted 144 clocks. In both full FM2–8 and OKI1–4 runs,
FM7 held reset from 45,988 to 46,702. A timer control write ($14)
occurred inside each pulse, adding 570 clocks. The worklet now holds
the reset bit for the extended duration. The editor and Code forward
the same OKI commands to the FM timing calculation.

The worklet test checks pulse edges at 48 kHz for all cases and at
44.1 and 96 kHz for both full runs. It compares isolated FM1 PCM
against the FM-only control. It does not mix OKI audio into that
comparison. Busy-voice Stop/restart, SFX conflicts, other timer
phases and absolute FM-to-OKI audio alignment remain unverified here.

## SF2CE OKI retriggers during phase resets

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --restart-lfo`
and `node --test docs/synth-cps1/sequence-phase.test.mjs`.
The [fixture](../../../scripts/cps1_lfo_probe.mjs) starts four synthetic
OKI phrases at update zero, then repeats them with FM2–8 attacking
after 3, 6, 12 or 24 updates. FM1 holds a modulated note. Each phrase
uses 18 bytes (finished) or 2,048 bytes (busy). The offline player
derives the busy bits from sample ranges and elapsed chip clocks.
The test covers every combination of the four lengths per delay.

All 64 MAME captures matched 17,024 non-timer YM writes and 2,176
MSM6295 command bytes by update, order, address and value. All 448
reset pulses matched at both edges relative to the first reset.
The comparison also checks for a timer control write inside each
extended pulse. These are observations of the local SF2CE Z80 image.

Each busy voice added a Stop before its repeated select/start pairs.
This added 44 clocks before the odd FM slot. At update 12, with OKI2
alone busy, FM3 reset at 10,010 clocks instead of 9,966 relative to FM2.
An OKI1 Stop precedes the reference FM2 reset and affects timer phase.

| Attack update | Estimated first timer write relative to FM2, OKI1 idle (clocks) | Busy counts extending FM7 reset from 144 to 714 clocks |
| --- | ---: | --- |
| 3 | 6327 | none |
| 6 | 3498 | 0–2 |
| 12 | 3498 | 0–2 |
| 24 | 3517 | 0–3 |

The first 12-update model missed four of the 24-update cases. With
three Stops the timer service moved inside the pulse. In total 37
pulses included a 570-clock service. The [timing model](../timed-audio.js)
uses these empirical phase estimates only for the displayed attack
times and FM2–8 with all four OKI starts. Other timings retain the
general estimate. Different prior CPU work can change the phase even
at the same elapsed time. This is not a cycle-accurate CPU simulation.

The worklet tests cover all masks at 48 kHz. At 44.1, 48 and 96 kHz
they compare isolated FM1 PCM for all-busy and all-finished controls.
They do not compare MAME PCM. Near-end busy transitions, effect
conflicts and absolute inter-chip audio timing remain outside this test.

### SF2CE sample-end boundaries during phase resets

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --edge-lfo`.
Use the [same synthetic score](#sf2ce-oki-retriggers-during-phase-resets)
and replace the long/short samples with adjacent byte lengths.
For each voice, measure from the first trigger ($06E1, excluding retry)
to the last status read ($05D9) before the second attack. Convert each
absolute MAME timestamp to a tick with floor(seconds × 7575) before
subtracting. The 18-byte controls gave these elapsed nibble counts.

| Updates | OKI1 | OKI2 | OKI3 | OKI4 |
|---|---:|---:|---:|---:|
| 3 | 352 | 291 | 248 | 204 |
| 6 | 662 | 601 | 558 | 514 |
| 12 | 1391 | 1330 | 1287 | 1243 |
| 24 | 2847 | 2786 | 2743 | 2699 |

At floor(count / 2) bytes the voice was idle. One more byte produced
a busy bit and a Stop before the two start pairs. All 16 combinations
per delay retained the control timings. The probe predicts the busy
bits from length and those timings, then checks the actual poll,
ordered writes, relative reset offsets and widths. All 256 decisions,
19,200 writes and 448 resets matched under this timing assumption.

**Baseline.** The nominal replay clock starts all four
voices together and seeks to the nominal next attack. It reported all
four idle in every case, missing 128 Stops in 60 of 64 trials. These
deliberately selected boundary cases do not estimate the frequency in
music. The [dispatch model](dispatch.js) now estimates this initial interval
in both live and exported 4.25 driver traces. From the first poll the
four triggers arrive at 3868, 32858, 53065 and 73842 Z80 clocks.
The initial four scans take 91470 + 6349 + 6919 + 6349 clocks. Waiting
updates replace 91470 with 9944. Once the backlog clears, use the
Timer A grid (57344 clocks per update less 27092 clocks of initial
lateness, within 21 clocks). Convert both endpoints at 3579545 Hz,
with estimated starting phase 0.148 of an OKI tick. These are empirical
startup parameters, not constants of the OKI chip.

The probe uses the table above only to construct sample lengths. With
production dispatch the same 64 traces matched, including the 128 Stops
previously missing. Four additional MAME runs with FM1 NOTE 15 instead
of 10 and masks 5, 10, 5, 10 in delay order matched 1200 writes and
28 resets. The live comparison exercises dispatch with no worklet
reports. It does not measure audible output or callback latency.

Only the first simultaneous retrigger after the measured eight-FM,
four-OKI setup at tempo 256 is covered. Effects, incomplete steps and
intervening commands invalidate the prediction. Other layouts and
later attacks continue to use the existing status source.

### SF2CE repeated attacks with fewer FM tracks

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --repeat-lfo`.
Keep FM1 held and populate contiguous FM tracks up to 2, 4, 6 or 8.
All four OKI tracks attack at update 0, again at 3, 6, 12 or 24,
then 12 updates later. The original 16 control runs used 18-byte
samples. The probe's byte limits come from converting each control's
$06E1 and subsequent $05D9 timestamps to OKI ticks as above. Add one
byte on alternating voices (masks 5 and 10) to straddle a boundary.

| FM tracks | OKI triggers from initial poll, Z80 clocks | Initial OKI phase | Triggers from update 24 poll, no Stops |
|---|---|---:|---|
| 2 | 3868, 32858, 36839, 40820 | 0.7006 | 1762, 12081, 15096, 17541 |
| 4 | 3868, 32858, 53065, 57046 | 0.1831 | 1762, 12081, 30662, 33107 |
| 6 | 3868, 32858, 53065, 73842 | 0.6656 | 1762, 12081, 30662, 48673 |
| 8 | 3868, 32858, 53065, 73842 | 0.1481 | 1762, 12081, 30662, 48673 |

The empirical grid moves 228 clocks later per missing FM pair.
At update 3 the six-track poll followed the first by 152031 clocks,
18178 earlier than with eight tracks. The two- and four-track runs
were already on the grid. Only the byte boundary is predicted here.
The six-track timer write at 48 ms came 10354 or 10398 clocks after
the first reset depending on the OKI1 Stop. Moving that service past
FM3 corrected a 570-clock error in the relative reset offsets.

MAME matched all 40 runs, including 8712 ordered writes, 160 reset
pulses and 320 per-voice decisions across both retriggers. 32 runs
targeted the first boundary. Eight targeted the second at update 36
after an idle update 24 restart. The live dispatch comparison stops
at the targeted attack since it has no worklet reports. The next section extends this to shorter leads following Stops. No audio comparison.

### SF2CE second retrigger after Stops

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --stop-lfo`.
The repeated-attack setup above uses leads of 3, 6 or 12 updates,
then a fixed 12-update interval. Twelve 2048-byte control runs gave
the last idle lengths for the four-Stop case. The probe brackets those
lengths with alternating one-byte increments. In mixed runs either
voices 1 and 3 or voices 2 and 4 use 18-byte samples. The other two
straddle the boundary in both orders.

Each Stop delays its own trigger and subsequent triggers by 44 Z80
clocks. At update 3, a timer service adds 570 clocks before voice 2
with six or eight FM tracks, and before voice 4 with eight. The first
restart poll also has a small residual relative to the estimated
grid or backlog. These offsets in clocks were measured before the
Stops using the control runs.

| FM tracks | Update 3 | Update 6 | Update 12 |
|---|---:|---:|---:|
| 2 | +3 | +12 | −12 |
| 4 | −11 | +22 | +4 |
| 6 | 0 | −10 | +20 |
| 8 | 0 | 0 | −6 |

With Stops on 1 and 3, voice 3 started 44 clocks earlier than with
four Stops. At 696 bytes it was already idle by the second retrigger
for FM4/update 3 and FM6 or FM8/update 6. The verifier independently
computes remaining nibbles from the actual $06E1 and $05D9 timestamps
and checks the status reads before comparing the ordered bus writes.

MAME matched 72 cases, 576 voice decisions across two retriggers,
15765 ordered writes and 288 relative LFO reset timings. The last
24 cases reversed the mixed sample-length ordering. Predictions are
limited to these startup shapes and prior Stop masks $05, $0A and $0F.
The next probe extends coverage to the other masks.
No host audio timing or PCM equivalence is implied.

### SF2CE all prior Stop masks

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --mask-lfo`.
For each contiguous FM count 1–8, use all 16 possible busy masks at
the first retrigger. The lead is 3, 6 or 12 updates, selected by
(mask + FM count − 1) modulo 3. This rotates the lead across 128
cases rather than testing every lead for each pair. All four OKI
voices restart again 12 updates later. The probe uses independent
2048-byte control traces to set sample lengths near the first or
second poll boundary. Another 16 cases use 24-update leads with odd
FM counts and alternating masks, using 18-byte controls.

Measured odd-count startup offsets in Z80 clocks from the initial poll:

| FM count | OKI1 | OKI2 | OKI3 | OKI4 | OKI phase |
|---|---:|---:|---:|---:|---:|
| 1 | 3868 | 24460 | 28441 | 32992 | 0.45936 |
| 3 | 3868 | 32858 | 45237 | 49218 | 0.94185 |
| 5 | 3868 | 32858 | 53065 | 65444 | 0.42435 |
| 7 | 3868 | 32858 | 53065 | 73842 | 0.90684 |

The dispatch model uses the measured first poll offset relative to
the timer grid, including initial backlog. At seven FM tracks and
a three-update lead the first timer write followed the first reset
by 1474 clocks with no Stop on voice 1, or 1426 with Stop. The
fourth service precedes FM7. The relative pulse model uses the
existing 44-clock Stop cost, sufficient for this ordering.

MAME matched 28758 ordered writes, 1152 voice decisions and 496 LFO
reset pulses. FM1 alone has no reset writer. The ROM-free regression
keeps the low four status bits of the second retrigger for each of
the 128 short-lead cases. The empirical model is limited to this
startup structure, tempo 256 and a shared second interval. A 24-update
lead only predicts the second boundary after an idle first poll.
Later retriggers, intervening effects, independent rhythms and host
audio timing are outside this comparison.

### SF2CE later OKI rhythms

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --rhythm-lfo`.
With 1, 4, 7 or 8 FM tracks, sustain FM1 through update 48 and end
the other FM tracks at 18. All four OKI voices start at 0, 6 and 18.
One pattern restarts all four at 30 and 42. Four more patterns rotate
the waits 3, 6, 12 and 24 across voices so each restarts once more.
The 20 control runs used 2048-byte samples. Measure the last idle byte
length at each voice's third retrigger and add one byte to voices
selected by masks 0, 5, 10 and 15 for the 80 boundary cases.

At 18, each intervening FM END costs 784 clocks. A timer service adds
570 before voice four with seven or eight FM tracks. The update 18 poll
deviates from the estimated grid by −15, +12, −3 and +20 clocks for
the four respective FM loads following four Stops at update 6. With
three Stops the offsets decrease by two clocks. This matters with FM1
alone and waits in ascending order. Voice three starts 7028 clocks
after the poll and its 721 bytes have finished by update 30. Two
cases incorrectly sent Stop before accounting for the residual.
After the FM tracks end, an isolated attack has lower overhead than
a four-voice attack. The model retains separate end times in nibble
ticks and replaces only the retriggered voice.

MAME matched 19326 ordered writes and 320 relative LFO reset pulses.
The verifier also checks each trigger's update and status bit against
that voice's actual previous trigger and the last driver poll. The
live dispatch check runs without worklet reports. No audio comparison.
Prediction is limited to the measured startup, three or four initial
Stops and the waits above through update 42. Independent sustained
polyrhythms, effects and other tempos remain outside this test.

### SF2CE independent OKI cycles

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --cycles-lfo`.
After the common attacks at updates 0 and 6, rotate the four intervals
3, 6, 12 and 24 across voices. Repeat from update 18 to END at 90.
FM2 and above end at 18, FM1 releases at 47 and ends at 48. The four
FM loads (1, 4, 7, 8) and four rotations were first measured with
2048-byte controls. Near each rotation's measured short-lifetime
boundary the probe adds 0, 1, 2 or 3 bytes to all four lengths.

Observed timing for this tempo-256 schedule:

- The first possible trigger is 1762 clocks after the poll. Each earlier
  slot adds 1515 clocks and another 930 if it starts. Each Stop through
  the current voice adds 44. For voices 2–4 FM1 adds 376 while held,
  971 at END and zero afterward. The FM END costs at 18 still apply.
- Every three updates, advance the previous poll residual by 18 clocks
  plus six per start and two per Stop, wrapping into −18 through +23
  in steps of 42. The transitions from 45 and 48 add 17 and 5. With
  eight FM tracks the transition from 18 subtracts 14. These are
  empirical corrections for this load, not general Z80 instruction costs.

All 64 MAME trials matched 25973 ordered writes, 3392 trigger decisions
including initial starts, and 1472 poll timestamps at updates 21–87
in Z80 clocks relative to the initial poll. The comparison checks
the actual status bit before each start using each voice's previous
trigger, independently of the predicted Stop. The live dispatch test
has no worklet reports. Other tempos, changes to the repeating intervals,
effects and playback after update 87 remain outside this model.

### SF2CE tempo changes during OKI cycles

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms FLAG` with each
flag below. These use the same four rotations as the independent cycles.

| Flag | FM tracks | Tempo | Cases | Ordered writes |
|---|---|---|---:|---:|
| `--loads-lfo` | 2, 3, 5, 6 | 256 | 64 | 23872 |
| `--tempo-lfo` | 1, 4, 7, 8 | 256 → 192 or 128 → 256 | 64 | 26580 |
| `--tempo-loads-lfo` | 2, 3, 5, 6 | same changes | 64 | 24472 |

OKI1 issues TEMPO before its note at score ticks 42 and 66.
A three-tick interval takes four driver updates at 192 and six at 128.
The return to 256 occurs at update 74 or 90 respectively. The probe
compares the playback clock's update positions with the Z80 marker,
and independently derives each voice's due updates from score ticks.
Tempo trials use two lengths per voice around the slowed attack
intervals. No MIDI or PCM comparison is involved.

Measured corrections to the previous modulo-42 recurrence:

- The four-Stop update 18 residuals for FM counts 2, 3, 5, 6 are
  +8, −11, −7, +16 clocks. The following transition adds −14, +14,
  −14, +14 respectively. A TEMPO command on OKI1 adds 904 clocks
  before its trigger and subsequent triggers in the same update.
- Replace the FM release and end corrections during the slow section.
  For intervals starting at ticks 42, 45, 48 and later, add 14, 9,
  11, 6 at 192 or 40, 10, 23, 18 at 128. At tick 66 add 22 instead.
  These are empirical residues for this schedule. At 128 the separate
  FM1 release between ticks 47 and 48 must preserve the pending poll.

All 192 cases matched 74924 ordered writes, 10176 triggers including
initial starts and 4416 relative poll timestamps. The estimator only
covers these command positions and integral intervals. Fractional
tempo carry, changes on other tracks, and other change positions
are outside this comparison.

### SF2CE fractional tempo and change position

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --fraction-lfo`.
Keep the independent OKI cycles and FM loads 1–8. OKI1 changes 256
to 224 at tick 30, 42 or 54 and restores 256 exactly 24 ticks later.
Use the three rotations in which OKI1 attacks at both commands for
30 and 54, and all four rotations for 42. From 2048-byte controls,
take the longest last-idle length per voice in the changed interval
with FM1 alone. Test those lengths and one byte longer for each FM load.

The successive three-tick waits took 4, 3, 4, 3, 4, 3, 3, 4 driver
updates. At the restore command 28 updates have elapsed. The dispatch
model carries surplus units after crossing each 256-unit tick boundary.
TEMPO clears the surplus. The independent Python check rounds up once
for the whole portion of the elapsed score played at 224. Rounding up
each three-tick wait separately would incorrectly consume 32 updates.

The extra update in a four-update wait changes the poll residue by
−8 before FM1 ends and +6 from its END at tick 48 onward. A tempo
write contributes +22 modulo 42 in addition to the 904 clocks before
the trigger. These are empirical offsets for the tested schedules.

All 160 cases matched 64937 ordered writes, 8480 trigger decisions
and 3680 relative poll times in Z80 clocks. The existing 336 independent
and staggered rhythm cases also matched. Coverage is limited to the
listed positions and 24-tick tempo windows on OKI1. It does not establish
arbitrary tempo automation or audible PCM equivalence.

### SF2CE fractional tempo on different OKI tracks

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --writer-lfo`.
Use FM loads 1–8 and independent OKI waits of 3, 6, 12 and 24 ticks
in voice order. One OKI track writes TEMPO immediately before its note
at tick 42 and restores 256 at tick 66. Cross all four writers with
160, 176, 208, 224 and 240. Choose each sample length at the last idle
byte for its first subsequent attack with FM1 alone and OKI4 writing TEMPO.

In the all-busy control at tick 42, times from the status read at $05D9
to each second start byte at $06E1 were as follows (Z80 clocks).

| TEMPO writer | OKI1 | OKI2 | OKI3 | OKI4 |
| --- | ---: | ---: | ---: | ---: |
| OKI1 | 2710 | 5575 | 8064 | 10553 |
| OKI2 | 1806 | 5575 | 8064 | 10553 |
| OKI3 | 1806 | 4671 | 8064 | 10553 |
| OKI4 | 1806 | 4671 | 7160 | 10553 |

The 904 clocks affect the writer and subsequent voices. With FM1 alone,
combining each voice's Stop bit at its own next attack gives $7, $6,
$4 and $0 respectively at all five tempos. The next poll also depends
on how many Stops ran. For five-update waits the measured additions
modulo 42 at ticks 42, 45 and 48 were 6, 18 and 17, then 12 after
FM1 ended. Tick 45 needs a separate observation in the model.

All 160 cases matched 64169 ordered writes, 8480 trigger decisions,
3680 relative status read times and 1280 read-to-start intervals on
the two TEMPO ticks. Rechecked the previous 496 rhythm cases. This
covers a single writer and a 24-tick window. Different writers for
change and restore, simultaneous writes and PCM output remain unverified.

### SF2CE TEMPO handoff and simultaneous OKI writes

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --handoff-lfo`.
Use the same sample boundaries and ticks 42 and 66 as the single-writer
probe. Test FM loads 1 and 8 with final slow values 160 and 224. Each
combination covers 12 ordered handoffs between distinct OKI tracks,
six pairs writing at the change, restore or both (18 cases), four
triples and all four tracks. Competing commands use different values.

The last OKI writer in track order determines the shared tempo.
The 24-tick window takes 39 updates at 160 and 28 at 224. Restoring
256 on a different track works. Each TEMPO still costs 904 Z80 clocks
before its own start and every later start, and adds 22 modulo 42 to
the next poll residue. With FM1 alone, OKI1 writing 160 and OKI2
restoring 256 gave Stop mask $4 at tick 66. Inserting 208 on OKI1
and moving 160 to OKI2 gave $C at that tick. The extra command delayed
OKI4 enough to require a Stop despite identical elapsed driver updates.

All 140 cases matched 56163 ordered writes, 7420 trigger decisions,
3220 relative poll times and 1120 read-to-start intervals. The previous
656 cases also matched. The timing model for competing writes is limited
to these two final tempos and this window. Mixed FM/OKI writers, other
window lengths and audible PCM equality remain outside this comparison.

### SF2CE FM1 and OKI tempo competition

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --mixed-tempo-lfo`.
FM1 writes TEMPO just before END at tick 48. One or both OKI tracks
attacking at that tick also write TEMPO, immediately before NOTE. The
last selected OKI track restores 256 at tick 72. Rotate the 3/6/12/24
tick waits through all four voices. Use initial FM loads 1 and 8 and
final slow values 160 and 224, with 208 as the competing value.
From 48 controls using 2048-byte samples, take the FM1-only last idle
lengths at each affected voice's next attack. Check these lengths and
one byte longer for each load.

OKI1 writes before FM1, which writes before OKI2–4. When OKI1 writes
208 and FM1 writes 160, the next 24 ticks take 39 driver updates. The
same interval takes 28 updates when FM1 writes 208 and OKI2 writes 224.
For either ordering the final write wins, including when the OKI pair
straddles FM1. Earlier starts still incur only the work done so far.

For the unrotated all-busy controls, the intervals from the status read
to the OKI1 and OKI2 second start bytes were 2710 and 7064 clocks with
OKI1 and FM1 writing, 1806 and 7064 with FM1 and OKI2, and 2710 and
7968 with all three. Compared with the previous FM1 END baseline,
the FM1 command adds 894 clocks after OKI1 (12 modulo 42), while each
OKI command adds 904 (22 modulo 42).

All 96 boundary runs matched 38454 ordered writes, 5088 trigger decisions,
2208 relative poll times and 384 read-to-start intervals across the two
command ticks. Rechecked 796 earlier rhythm cases. The measured FM cost
is specific to FM1 immediately before END. Other FM slots, a continuing
FM note and PCM waveform equivalence remain unverified here.

### SF2CE FM1 retrigger and FM2 to FM8 tempo writers

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --fm-writer-lfo`.
Use eight FM tracks and OKI waits of 3, 6, 12 and 24 ticks. FM1 writes
TEMPO before a second NOTE 10, 5 at tick 48, competing with OKI1 or
OKI2. In separate runs one of FM2–8 writes TEMPO before END at tick
18, competing with one of OKI1–4. The earlier writer requests 208,
the later writer requests 160 or 224. The OKI writer restores 256
after 24 ticks. Test three consecutive byte lengths per active sample
starting at the FM1 or FM2 vs OKI1 idle boundary from 2048-byte controls.

The order was OKI1, FM1–2, OKI2, FM3–4, OKI3, FM5–6, OKI4, FM7–8.
Each intervening FM TEMPO added 894 clocks. For example, with all
voices busy and OKI1 writing, moving the competing command from FM6
to FM7 reduced the OKI4 start offset from 15937 to 15043 clocks.
FM7 and FM8 can determine the final tempo after all four starts.

At tick 48, with OKI1 writing, the OKI2 start was 14142 clocks after
the poll versus 7064 with FM1 END. The measured FM1 contribution
excluding TEMPO therefore rises from 971 to 8049 clocks. The second
note keeps the 376-clock FM1 path on subsequent updates and the −8
residue per extra wait update through the measured interval.

All 180 cases matched 92974 ordered writes, 9540 trigger decisions,
4140 relative poll times and 1392 read-to-start intervals. The previous
892 rhythm cases also matched. The second note is a retrigger, not a
tie. Other note and patch combinations, concurrent FM writers and
PCM waveform equality remain unverified in this experiment.

### SF2CE tied lead and simultaneous FM pairs

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --fm-pair-lfo`.
Keep the eight-track load, OKI waits and three sample lengths from
the FM writer test. Compare two final tempos (160 and 224).

* In 12 runs FM1 toggles tie before its initial NOTE 10, 5 and clears
  it after TEMPO immediately before the same note at tick 48. OKI1 or
  OKI2 competes and restores 256 at tick 72. YM register $08 for FM1
  receives $78 at update 0 and no further write until the release at
  update 110 or 99 respectively. No new key edge occurs at tick 48.
* In 126 runs each of the 21 pairs from FM2–8 writes TEMPO before
  END at tick 18. The lower track writes 208 and the higher track sets
  the final value. OKI1 restores 256 at tick 42. Each FM write adds
  894 clocks only to subsequent starts, including when both writers
  fall between two OKI tracks. Even FM7 and FM8, after all starts,
  contribute to the next poll.

The tied FM1 path contributes 317 clocks during the first hold and
8006 at the continuation, excluding TEMPO. Its update-6 status read
moves by five clocks. With OKI1 idle at that read the first Timer A
write after FM2's reset occurs at relative clock 3542. Service crosses
FM7's reset at 46120, stretching the pulse from 144 to 714 clocks.
The playback scheduler uses the tied startup flag for this layout.

All 138 boundary runs matched 71230 ordered writes, 7314 trigger
decisions, 3174 relative poll times and 1056 read-to-start intervals
on the two TEMPO ticks. Rechecked 1072 earlier rhythm cases. These
measurements cover same-key tie and two FM writers. Changed-key
ties, portamento and three simultaneous FM writers remain outside
this comparison. No PCM waveform comparison was performed.

### SF2CE tied pitch changes during tempo competition

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --slide-lfo`.
Use the eight-track tied FM1 setup above. At tick 48 move from NOTE 10
to 8 or 12 for 48 ticks. Compare no PORTAMENTO command with rates 32
and 128 after TEMPO and before TOGGLE_TIE. Vary the competing writer
(OKI1 or OKI2), final tempo (160 or 224), and three adjacent sample
lengths starting at 300/591 or 240/409 bytes for OKI1/2 respectively.

YM2151 KC/KF pairs advance on driver updates including those between
score ticks. No FM1 key edge occurs at the transition. Without glide
the driver immediately writes the destination. At 32 the descending
path takes 10 pairs including the repeated endpoint $48/$00, the
ascending path takes 9. At 128 the counts are 4 and 3. The existing
pitch calculation matched these sequences.

The OKI timing model now keeps the predicted poll through those
FM1 glide updates. Relative to the same-key path, downward/upward
changes add 4/0 clocks before OKI2 without glide and 734/741 with
glide at tick 48. At tempo 224 and rate 32, tick 54 still has an
extra 682/661 clocks before OKI2 and OKI3. At tempo 160 with OKI1
writing and 301/592 bytes, the tick 54 Stop mask changes from $4
to $6 on adding PORTAMENTO 32 to the descent.

All 72 boundary runs matched 38195 ordered writes, 3816 trigger
decisions, 1656 relative polls and 576 poll-to-start intervals
(ticks 48, 51, 54 and 72). The earlier 1210 rhythm runs also matched.
The modulo-42 corrections are empirical for these waits, pitches
and rates. Other intervals, overlapping glides and audible PCM
equivalence remain unverified.

### Retargeting a tied glide

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --retarget-glide`.
Both 1941 and SF2CE play eight synthetic FM parts at TEMPO 160, 224,
256 and 320. Start a six-semitone glide with PORTAMENTO 16 or 32.
Three score ticks later redirect it, continue farther, return to the
original pitch or request the same destination. Exercise both directions
and retain the rate, set it to 64 or clear it. The new NOTE completes
the tie. Compare KC, KF and key writes per channel and driver update.

When portamento remains active, the next glide starts at the previous
NOTE's destination. For example, at TEMPO 256 and rate 32, FM1 has
reached KC/KF $3E/$80 at update 8. Reversing at update 9 writes
$46/$00, then $45/$C0 at update 10 ($45/$80 with rate 64). Clearing
the rate instead writes the new destination $39/$00 immediately.
There is no second key-on. The existing pitch implementation matched
13848 score writes in 48 runs (384 track cases), excluding initialization
and cleanup. This checks driver update indices, not cycle-level spacing,
simultaneous OKI activity or PCM output.

### SF2CE simultaneous FM groups

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --fm-group-lfo`.
Test all 99 subsets of three or more tracks from FM2–8. At tick 18
each selected track writes TEMPO before END. The first requests 208,
intermediate tracks request 180 plus the channel number and the last
requests 160 or 224. OKI1 restores 256 at tick 42. Use the same four
OKI rhythms as the pair test with byte lengths 301/600/1202/2350 at
160 and 241/418/838/1683 at 224.

Each additional FM writer contributes 894 clocks to subsequent starts
in the same pass and 12 modulo 42 to the next poll. The highest selected
FM number determines the eventual tempo. Removing the two-writer limit
in the timing model matched 101857 ordered writes, 10494 trigger
decisions, 4554 relative poll times and 1584 read-to-start intervals
in 198 runs. The previous 1282 rhythm runs also matched. This experiment
does not include competing OKI writes at tick 18, FM1 in the group,
or groups writing before another note.

### SF2CE glide reversal during OKI retriggers

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --redirect-lfo`.
In the eight-track load, FM1 starts a tied glide from NOTE 10 toward
8 or 12 at rate 32 on tick 48. After three ticks, clear tie and return
to 10. Test final TEMPO 160 and 224 with the competing command on OKI1
or OKI2. At tick 51 KC/KF starts the return at $48/$00 or $4D/$00.
The first leg adds 7872 or 7879 FM clocks before OKI2 excluding TEMPO.
At tick 54 the upward return adds 661 clocks above the held path and
the downward return adds 682. At 160 the first OKI1 Stop on tick 51
occurs at 301 bytes with OKI1 writing and 302 with OKI2 writing. At
224 these thresholds are 241 and 242 bytes.

All 24 runs matched 13270 ordered writes, 1272 trigger decisions, 552
poll times and 192 read-to-start intervals. The timing corrections
apply to this three-tick reversal, not arbitrary retargeting.

### SF2CE mixed tempo groups

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --mixed-group-lfo`.
At tick 18 use FM groups (2,3), (2,4,6), (3,5,7) and (2 through 8)
against every nonempty subset of the four OKI tracks. The last writer
sets 160 or 224. OKI1 restores 256 at tick 42. The 120 combinations
include 24 where five or six TEMPO commands precede the OKI3 start.
In those cases Timer A service adds 570 clocks before OKI3 instead of
between OKI3 and OKI4. The longest observed offset without service
was 13030 clocks and the shortest affected offset before adding service
was 13914. The [FM2 sweep](#sf2ce-oki3-single-clock-timer-boundary) narrows the boundary for this phase.

For the 24 affected runs also test the last idle and first busy OKI3
lengths at tick 30. With five commands, 1198/1199 bytes straddle the
boundary at 160 and 834/835 at 224. Six commands shift both boundaries
one byte earlier. All 168 runs matched 86756 ordered writes, 8904
trigger decisions, 3864 polls and 1344 read-to-start intervals.
The earlier 1480 rhythm runs also matched. No PCM waveform comparison
was performed. Other FM groups and timing windows remain unverified.

### SF2CE OKI3 single-clock timer boundary

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --timer-edge-lfo`.
At tick 18 use eight FM tracks, TEMPO 256, one Stop at tick 6 and
busy mask $C. OKI1–4 play 301, 600, 714 and 2350 bytes. Insert commands
before FM2 END while preserving tempo. Single-command MAME controls
gave 9424 Z80 clocks from status read to OKI3 trigger without extra work.
GATE 192, TOGGLE_TABLE, NEXT_TABLE, TEMPO 256, OCTAVE 3, NOTE_STATE 0
and PAN 0 added 625, 437, 415, 894, 979, 659 and 606 clocks respectively.
The probe checks 16 combinations in both orders. Compare the Timer A
control write with the second OKI3 start byte and the next Stop.

| Work before service | Timer write | Trigger | Nibbles elapsed at tick 30 | Stop |
| ---: | ---: | ---: | ---: | --- |
| 13355 | 13804 | 13355 | 1428 | No |
| 13356 | 13792 | 13926 | 1427 | Yes |

One more clock of work moved 570 clocks of service ahead of the trigger.
The 714-byte phrase therefore still had one nibble left at the next poll.
All 32 runs matched 16620 ordered writes and 736 relative poll times.
The 1672 earlier rhythm runs also matched. This threshold is relative to
the measured poll and driver phase. It is not a universal timer period
or a threshold for other startup loads.

### Longer tied glide intervals

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --retarget-intervals`.
Repeat the [retargeting experiment](#retargeting-a-tied-glide) at 6 and
12 ticks. Both drivers matched all 38064 KC/KF and key writes across
96 runs (768 track cases). At TEMPO 256 and rate 32 the ascending FM1
trajectory reaches $40/$40 or $41/$C0 on the update before reversal.
At updates 12 and 18 respectively, both restart at $46/$00. The existing
pitch logic already handles these intervals. See the SF2CE test below for concurrent OKI timing.

### SF2CE longer glides with OKI

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --long-redirect-lfo`.
Repeat the three-tick reversal experiment with 6 and 12 ticks, rates 8
and 32, both directions, TEMPO 160 and 224, a competing write by OKI1
or OKI2 and three phrase lengths per configuration. Restore TEMPO 256
at tick 72. The four OKI tracks repeat every 3, 6, 12 and 24 ticks.

At tick 54 the OKI2 to OKI3 gap was 3059 clocks for all 48 six-tick
turns, with one YM register $14 write in the gap. All 48 twelve-tick
cases took 2489 clocks with no such write. The difference matches the
570-clock timer service. At TEMPO 160, rate 32, target 8 with OKI1
writing, length 300 produced a poll at 3298882 clocks on update 58.
Length 301 produced 3298842. Normalizing negative idle-loop remainders
fixed nine polls that were a full 42 clocks early.

The 96 synthetic scores matched the local MAME traces for 56597 ordered
non-timer writes by driver update, 5088 trigger decisions, 2208 relative
poll times and 2304 read-to-trigger offsets (ticks 48 through 84).
Live and replay paths agreed. Idle-loop corrections were fitted to these
same traces. This does not verify arbitrary glide intervals, other
startup phases or PCM waveform equality.

### SF2CE reversal rates

Run the longer glide test above and repeat with `--rate-redirect-lfo`
for rates 16 and 64. The additional 96 runs matched 54298 ordered
non-timer writes by update, 5088 trigger decisions, 2208 relative poll
times and 2304 poll-to-start offsets. The earlier 96 runs still matched.

For these two-step pitch moves the rising leg finishes after 256/rate
driver updates and the falling leg takes one more. Count updates even
when the score tick has not advanced. For TEMPO 160, target 8, a
12-tick wait, OKI1 writing and 300 bytes, OKI2 starts 5206 clocks
after the read at update 58 for rate 16 and 4524 for rate 64. The
682-clock difference is the continuing downward step.

The calculation now accumulates work between polls instead of looking
up one array per score. Some costs are constrained only modulo the
42-clock idle cycle (including the rising finish represented by 683).
Do not infer an absolute instruction count from those residues. See the fractional portamento test below for four additional rates.

### SF2CE host start frames

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --timer-frames`.
Send the same song command at MAME probe frames 31 through 38 instead
of 30. Use the forward FM2 command order and sweep 13355 through
13361 clocks before service. Observe register $14 relative to OKI3
at update 18, then check the status bit and Stop at update 30.

| Command frame | First observed service before trigger | Stops in 7 runs |
| --- | ---: | ---: |
| 31 | 13358 | 4 |
| 32, 35 | 13360 | 2 each |
| 33, 34, 36, 37, 38 | Not reached | 0 each |

In 8 runs, service added 570 clocks and 1427 nibbles elapsed before
the next poll. All issued Stop. In 48 runs, 1428 nibbles elapsed and
the 714-byte phrase had finished. These are reference observations,
not browser matches. The score alone cannot identify the host command
phase. Keep the browser's frame-30 calibration (13356) and do not
apply the alternative thresholds globally.

### Fractional portamento

Run both probes with the local MAME sets and synthetic tracks.

```sh
python3 -B scripts/probe_cps1_hoot.py /path/to/roms --fractional-glide
python3 -B scripts/probe_cps1_hoot.py /path/to/roms --fractional-redirect-lfo
```

The first probe moves two semitones from NOTE 13 to 15 or 11, then
returns to 13 after 6, 12 or 24 ticks at TEMPO 160, 224, 256 or 320.
The eight tracks cover both directions at rates 12, 24, 48 and 96.
1941 and SF2CE matched 14062 KC, KF and key writes across 24 runs.

For a distance of 512 pitch units the driver adds or subtracts twice
the rate per update. SF2CE clamps on reaching or passing the ascending
target, and only on passing the descending target. Thus the ascending
count is ceil(256/rate) and the descending count is floor(256/rate)+1
when uninterrupted. For these four rates both counts are 22, 11, 6
and 3 respectively. At TEMPO 256, rate 12, FM5, the first descent
begins at update 6. Both drivers write $3C/$08 at update 27. SF2CE
writes $3C/$00 at 28 while 1941 continues to $3A/$F0. Both restart
at $3C/$00 on update 30 for the 24-tick case. This confirms the
existing pitch path. The mixed timing model needed integer counts.

The second probe repeats the SF2CE longer glide test with the four
rates. All 192 cases matched 108467 ordered non-timer writes by update,
10176 trigger decisions, 4416 relative polls and 4608 read-to-trigger
offsets. Live and replay commands agreed. In four of 48 groups changing
only the rate changed the OKI1 Stop at update 66. Each used TEMPO 224,
target 12 and lengths 241, 410, 2048 and 2048 bytes.

| Competing tempo writer | First leg (ticks) | Rates issuing Stop |
| --- | ---: | --- |
| OKI1 | 6 | 12, 24 |
| OKI1 | 12 | 12, 24, 96 |
| OKI2 | 6 or 12 | 12, 24, 48 |

These results apply to the measured SF2CE start phase and track load.
They do not establish sample equality or mixed timing for 1941.

### Tempo changes across loop breaks and FM track ends

Run both probes with the local 1941 and SF2CE sets.

```sh
python3 -B scripts/probe_cps1_hoot.py /path/to/roms --loop-tempo
python3 -B scripts/probe_cps1_hoot.py /path/to/roms --loop-end
```

The original eight-track fixtures use FM1 or FM8 to change TEMPO three
ticks into a 12-tick wait and restore it six ticks later. The first pass
adds a six-tick note. LOOP_BREAK skips that note on pass two. The final
note lasts six ticks with or without a tie. The second probe extends the
conductor's final note to twelve ticks. Gate factors by track are
0, 1, 64, 128, 192, 254, 255, 0. Initial and temporary tempos are
256/160, 160/256, 224/320, 320/224, 128/512 and 512/128.

For 256/160 with FM1 conducting, the tempo writes occur on updates
3, 13, 25 and 35. FM8 (Gate 0) keys off at update 1. FM7 (Gate 255)
keys off at 15 and 16 before attacking again at 16. After the break,
the last attack is at 38. An untied FM7 releases at 43 and 44.
A tied FM7 omits both gate releases.

| Driver | Observed FM END writes after gate processing |
| --- | --- |
| 1941 (2.00) | Four writes per operator group in order $60, $80, $A0, $C0, $E0 with values 127, 0, 0, 0, 255 respectively. Then $08 receives $78 plus the zero-based channel and finally the channel alone. |
| SF2CE (4.25) | No additional non-timer YM write, even for the tied ending. |

The 1941 reset occurs per track. Seven channels reset at update 44
while FM1 continues to update 50 in the staggered example. The audition
applies this reset to initialized FM slots. Explicit host Stop and
end-of-playback cleanup remain separate from the score trace.

All 96 runs matched 46128 ordered non-timer YM writes after chip
initialization, including 8448 track reset writes, and 1152 tempo
commands with their phase resets. The comparison uses driver updates,
not CPU-cycle spacing. The earlier LFO and PAN probes now include
1941 cleanup in the ordered comparison. This experiment does not
cover OKI track ends, effect ownership or other driver revisions.

### ADPCM track END and one-shot tails

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-track-end`
with local 1941 and SF2CE audio ROMs. The [generator](../../../scripts/cps1_oki_end_probe.mjs)
assembles four original tracks at TEMPO 256 with 2048-byte synthetic
samples. Each plays at update 3 after a rest. An optional LOOP repeats
the note at 6. Test with and without TOGGLE_TIE. Finish all tracks
together or keep three tracks waiting another 12 ticks. Send an optional
one-shot at frame 35, rotating the target across V1–V4.

Check the actual fetch address of every END (1941 PC $0B36, SF2CE
$0579) against the assembled PC and update. Compare all $F002 commands
after the first update, including writes after the score ends. Read the
chip status from the MAME frame callback separately from Z80 reads.
In 12 controls, removing those observer reads left every command and
its timestamp unchanged.

| Driver | Cases | END fetches | Ordered OKI bytes |
| --- | ---: | ---: | ---: |
| 1941 2.00 | 52 | 208 | 852 |
| SF2CE 4.25 | 52 | 208 | 1212 |

All matched. END at update 6 or 9 (18 or 21 on delayed tracks)
issued no Stop. An untied loop retriggers the music on free voices.
Tie suppresses that second attack. In the 64 effect trials, ownership
changed at update 4 and cleared at 38, surviving every music END.
All four busy bits remained set on frames 55–60 and cleared by frame
80 through 95. This establishes continued playback and natural completion
for these samples. It does not measure the precise last nibble or prove
equivalence for looping effects or other driver revisions.

Scheduled playback lets one-shots finish at the end of the score. Stop and reset still cancel
queued writes and silence the chip. Manual stepping keeps immediate
cleanup. These transport choices are separate from the driver trace.

### Looping effects after music END

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-loop-end`.
Repeat the four-track test above with a type $81 effect on one voice at
frame 35 and send $F2 at frame 130. Cross V1–V4 with tie on/off, a music
repeat on/off and simultaneous/staggered endings. Each driver ran 32 cases.

| Driver | END fetches | $F002 bytes | Restart writes per idle poll |
| --- | ---: | ---: | --- |
| 1941 (2.00) | 128 | 712 | One select/start pair |
| SF2CE (4.25) | 128 | 1080 | Two identical pairs |

All cases matched. Music ended by update 21. The effect acquired its slot
at update 4, restarted at 38 and 72 and released ownership at 103 with a
single voice-specific stop. Only that voice was busy on frames 80–95 and
115–130. All were idle on frames 131–160. The comparison uses measured
idle and stop updates for these 2048-byte samples as regression inputs.
It checks the resulting command stream and ownership, without predicting
the poll times for other phrase lengths.

During scheduled playback the final music batch retains the worklet loop.
Code reports the song as ended while the effect remains active. Stop
effects can still target one voice or all owners. Starting another score
clears the old audition. Manual stepping still stops immediately at END.

### Multiple looping effects across END

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-multi-end`.
For each driver, use all six pairs, four triples and the full set of four
voices, starting them in ascending and descending order. In the temporary
image, redirect consecutive commands from $25 to distinct type $81
records with synthetic phrases 5–8. Issue one per frame from frame 35.
The four music tracks finish together at update 12. Send $F2 at frame 130.

| Driver | Cases | END fetches | $F002 bytes | Stop at update 103 |
| --- | ---: | ---: | ---: | --- |
| 1941 | 22 | 88 | 712 | One byte per owner in ascending voice order |
| SF2CE | 22 | 88 | 1102 | One byte combining the owned bits shifted left three |

All 44 traces matched. For example, after starting V4 through V1, 1941
wrote $08, $10, $20, $40 and SF2CE wrote $78. Each of 112 effects
restarted twice. For start index i from zero the observed updates were
4+i, 38+i and 72+i, retaining the offset through END. The prediction
uses the prior single-effect poll interval for these 2048-byte samples.
The checker compares transitions at $D084–87 or $D050 and chip busy bits
on frames 55–60, 80–95 and 115–160. No effect remained busy at frame 131.

The [worklet regression](../oki-loop.test.mjs) also stops V2 alone
after END and checks that V1, V3 and V4 restart until Stop effects.
Individual stop on 1941 is a Synth control. The ROM comparison above
uses only the driver's group stop. No audio samples are compared here.

### Interrupted effect loops across music END

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-interrupt-end`.
Use the four music tracks above. Launch phrase 5 as a loop at update 4
(priority 8 on 1941, 1 on SF2CE). Optionally start phrase 6 in a different
slot at update 5. Interrupt phrase 5 at update 7 with a priority-10
one-shot (phrase 7). All four tracks fetch END at update 12. Check each
target voice alone and with each of the other three voices, using two
one-shot lengths. Frame 130 sends $F2.

| Driver | One-shot bytes | Observed updates selecting phrase 5 again | Cases |
| --- | ---: | --- | ---: |
| 1941 | 400 | 14, 48, 81 | 14 |
| 1941 | 400 | 14, 48, 82 | 2 |
| 1941 | 700 | 19, 52, 86 | 8 |
| 1941 | 700 | 19, 53, 86 | 8 |
| SF2CE | 400 | 14, 48, 82 | 16 |
| SF2CE | 700 | 19, 53, 87 | 16 |

The interrupted voice kept ownership through END. Its initial priority
returned at the first restart. The driver selected the original sample
from the beginning. Phrase 6, when present, restarted at 39 and 73.
The group stop cleared ownership at update 103. All 256 END fetches
and 2552 command bytes matched (992 on 1941, 1560 on SF2CE).

The fixed 34-update interval initially missed 30 of 32 cases on 1941.
For the interrupted slot the checker now takes observed trigger times
at $07A1 and Z80 scan times at $077B, indexed from $0055. It counts
two 7575 Hz sample ticks per byte, checks the busy bit at each target
poll, and expects the new select/start pair on the first idle poll.
This is a reconstruction using measured bus timing. SF2CE uses the
previously measured 400/700-byte handoff and repeat intervals. Neither
test establishes sample-exact browser timing.

The [worklet test](../oki-loop.test.mjs) schedules a 48 ms music END
during a 400-byte one-shot with one or four loops. It checks that the
original select is absent through 64 ms, returns by 149.4 ms, and can
still be stopped. No game assets are required for this test.

### Group stop before loop return

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-stop-pending`.
Repeat the preceding 64 interruption cases with $F2 on video frame 44.
All music tracks fetch END at update 12. The driver handles the group
stop at 13, before phrase 5 would return at 14 or 19 in the controls.

| Driver | Cases | $F002 bytes | Saved priority, select and trigger for zero-based slot i |
| --- | ---: | ---: | --- |
| 1941 | 32 | 704 | $D090+i, $D094+i, $D098+i |
| SF2CE | 32 | 984 | $D444–$D446 plus 16 × i |

All 256 END fetches and 1688 command bytes matched. Across 112 effect
slots the driver cleared all three saved fields at update 13. The
interrupted slot went directly from priority 10 to zero. The optional
second loop stopped too. No further $F002 writes occurred in the capture.
The busy mask was $F on frames 42–44. On frames 45–66 only the unowned
music voices remained busy. All four were idle on frames 67–160.

The worklet test calls Stop effects at 64 ms, after the scheduled 48 ms
END and during a 400-byte interruption. With one or four loops it checks
the exact stop bytes and absence of restarts for 128 more render blocks.
These results cover a stop before the idle poll. See the [same-update experiment](#stop-and-restart-in-one-update) below.

### Stop and restart in one update

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-stop-boundary`.
Use the preceding 400-byte interruption and the same 16 voice combinations
per driver. Music ends at update 12. The uninterrupted control path would
restart phrase 5 at update 14. Send $F2 four ways through the main CPU
sound latch at $800180. For the marker case a MAME write tap sends it
at update 14 (1941 PC $00E3 writing $D01C, SF2CE PC $00CA writing $D047).
The other cases use the video frame callback.

| Injection | First $F008 read of $F2, update | Observed command order | First video frame with effects idle |
| --- | ---: | --- | ---: |
| Frame 44 | 13 | Stop only | 45 |
| Update 14 marker | 14 | Stop only | 45 |
| Frame 45 | 14 | Restart, then stop in the same update | 46 |
| Frame 46 | 15 | Restart at 14, stop at 15 | 47 |

All 128 runs matched 512 END fetches and 3568 OKI command bytes
(1472 for 1941 and 2096 for SF2CE). The checker locates the first
$F2 latch read relative to every $F002 write. In the late cases the
driver had already restored priority and issued one select/start pair
on 1941 or two on SF2CE before that read. No loop returned after the
stop. The update number alone cannot determine which action wins.

The [worklet regression](../oki-loop.test.mjs) queues a stop within the
same 128-frame block, one audio frame before the first pending pair or
one after the final pair. It checks command order and silence over eight
blocks. This checks cancellation semantics without equating audio frames
with Z80 cycles. Neither MAME case injects a stop between the two SF2CE
pairs. The tests do not establish whether the brief restart is audible.

### SF2CE stop inside the retry window

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-stop-retry`.
Use SF2CE, the 400-byte interruption and all 16 target/companion choices
from the previous experiment. After frame 42 the next $06E1 trigger arms
a MAME write tap. At one of the following RAM writes, send $F2 through the
main CPU sound latch ($800180). Record the injection separately from the
Z80 read at $F008. The tap leaves Z80 RAM and program execution untouched.

| RAM write PC | Z80 clocks since trigger | Cases | $F002 bytes |
| --- | ---: | ---: | ---: |
| $0139 | 31 | 16 | 556 |
| $0179 | 361 | 16 | 556 |
| $019B | 538 | 16 | 556 |

In all 48 cases, update 14 contained the first pair ($06DB/$06E1),
the host write, the retry ($06F6/$06FB), the latch read ($0044) and
the group stop, in that order. The second trigger followed the first
by 719 clocks. The first $F2 read followed the second trigger by
8094–12233 clocks, and the stop write by 10429–14554 clocks at
3579545 Hz. The checker verifies both trigger PCs, injection offset,
retry interval, latch ordering, priority transitions, cleared saved
loops, chip status and all 1668 command bytes. The observed delay
ranges are measurements for these tracks and alignments only.

For post-END group stops in Code and Sequencer the worklet retains
the outstanding retry when the first pair was already sent. The [slot timing experiment](#sf2ce-group-stop-delay-by-slot) below
adds the delay between retry and stop. A stop before
the first pair cancels both. The worklet regression covers all three
positions within a render block. Individual voice stops and transport
reset still cancel pending retries. This experiment concerns the 4.25
automatic loop return, not other driver commands or 1941.

### SF2CE group stop delay by slot

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-stop-load`.
Choose one returning voice and any subset of the other three as busy
loop companions. The target starts on frame 35. Use frames 36, 39 and
40 for up to three companions, leaving frame 38 for the priority-10
interruption. Send $F2 at $0179, 361 clocks after the returning trigger.
A 400-byte interruption returns on an ordinary poll in update 14.
The 440-byte case returns on a music update poll in update 15. These
are observed idle boundaries for the test scores.

| Returning slot | 400 bytes, retry to stop in clocks | 440 bytes, retry to stop in clocks |
| --- | ---: | ---: |
| V1 | 14524–14554 | 14356–14413 |
| V2 | 13080–13221 | 12927–13080 |
| V3 | 11636–11888 | 11495–11720 |
| V4 | 10177–10513 | 10051–10387 |

All 64 captures matched 2464 command bytes. Measure from the $05D9
status poll to the retry at $06FB and the group stop at $05CC. The
existing timing model matched every retry exactly. Each preceding
slot adds 1333 clocks to the retry offset, plus 111 if owned. The
music update adds 158. Later slots therefore have less time left
before the next latch read. The measured retry-to-stop range was
2.81–4.07 ms at 3579545 Hz.

The worklet schedules Stop effects after the next nominal poll plus
1856 clocks, an empirical offset from the earlier two-owner traces.
The checker compares the measured stop to 14336 + 1856 clocks from
the observed poll. Residuals ranged from −30 to +32 clocks across
these cases, within one 42-clock idle pass. The original 400-byte
one- and two-owner conditions overlap the calibration set. This
comparison does not predict the absolute alignment of browser audio
with MAME. Worklet tests cover all masks at 44100 and 48000 Hz with
one-frame rendering to check rounding. The estimate applies to a
post-END group stop during the retry window. No simultaneous idle
companions, heavy FM work or timer overruns were tested here.

### SF2CE group stop during simultaneous returns

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-stop-joint`.
Use the preceding schedule with all 11 combinations of two to four
voices. Start the loops in ascending and descending order. To make all
owned slots idle at the same status poll, set the companion lengths
in launch order to 520, 336 and 258 bytes for the 400-byte interruption.
Add 45 bytes to each companion for the 440-byte case. Send $F2 at
$0179, 361 clocks after the first trigger of the chosen slot. Repeat
for each position in the restart order.

| Returning voices | Cases | $F002 bytes |
| --- | ---: | ---: |
| 2 | 48 | 1920 |
| 3 | 48 | 2352 |
| 4 | 16 | 928 |

In all 112 cases the Z80 completed the entire scan in ascending slot
order before reading $F2. Even when the host wrote during V1's retry
window, later idle slots received both pairs. For example, with four
returns on the ordinary scan the first triggers were 934, 2846, 4758
and 6670 clocks after $05D9. Each retry followed by 719 clocks.
Every trigger and retry offset matched the model. The group stop was
36 clocks early to 30 clocks late relative to the 16192-clock estimate.
This measures timing from the captured poll. It does not predict the
absolute poll time.

The worklet now keeps all remaining pairs from a scan that has begun
writing when a post-END group stop arrives. The 44.1 and 48 kHz tests
cover ordinary and music-update scans, varying which voice receives
the request during its retry window. Individual stops and transport
reset remain separate. See the mixed scans below.

### SF2CE group stop with busy companions

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-stop-mixed`.
Keep one or two companion samples at 2048 bytes. Cover all 22 owner
and idle mask combinations with at least two returning slots and at
least one busy owner. Interrupt the lowest or highest returning slot,
launch the other effects in ascending or descending order respectively,
and send $F2 during each return in turn on both scan phases.

MAME matched 144 two-return cases (6720 bytes) and 48 three-return
cases (2592 bytes). The low four bits at $05D9 confirmed the intended
busy mask. Only idle owners received start and retry pairs. The final
stop included busy owners too. For example, with V1 busy and V2/V3
returning on an ordinary scan, the starts occurred at +2378 and +4290
clocks, each retry followed 719 clocks later, and the stop byte was
$38. All start and retry offsets matched. Stop error relative to
poll +16192 ranged from −28 to +24 clocks. Worklet tests check each
pair and the stop at rounded output frames for 44.1 and 48 kHz.
Overruns spanning multiple scans remain unverified.

### SF2CE group stop just after the final retry

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-stop-complete`.
Start the owned loops in ascending order, expire them together, and arm
the host tap on the final $06FB write. Send $F2 at $0165, 90 clocks
later. Check all 15 nonempty masks on ordinary and music-update scans.

All 30 MAME runs matched the expected 1236 bytes at $F002. In the
ordinary V1 case, relative to the $05D9 status read, the last retry was
at +1653, host write at +1743, latch read at +13872 and stop at +16207.
The stop error across masks ranged from −36 to +30 clocks relative
to +16192. The worklet previously stopped immediately once its retry
queue emptied. It now remembers the return until the next poll and
schedules a group stop on the same boundary as an in-flight retry.
Tests request the stop one output frame after the final retry at both
44.1 and 48 kHz. Requests near the next latch read and scans spanning
timer overruns are outside this measurement.

### SF2CE group stop at the latch boundary

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-stop-latch`.
Repeat the final-retry experiment for all 15 masks and both phases.
After the last $06FB write, send $F2 on either the $06A6 write of $15
to $F001 or the $0066 write to $D001. Compare the request to the
$0044 read of $F008 and the group stop at $05CC. All times below are
Z80 clocks relative to the original $05D9 return poll.

| Host request relative to first read | First read | Predicted stop | Observed minus predicted |
| --- | --- | ---: | ---: |
| −59 | $F2 | 16192 | −36 to +30 |
| +40 | previous command | 30528 | −35 to +31 |

All 60 MAME trials matched the 2472 expected OKI bytes. In the late
case the next read took $F2. The extra 14336 clocks are one timer
period (about 4 ms). For V1 on the ordinary scan, the first read was
at 13872. Requests at 13813 and 13912 stopped at 16207 and 30509.

The worklet estimates the read at 13870, midway through the measured
13849–13891 range. Tests place requests on either side of that estimate
at 44.1 and 48 kHz. Frame rounding and the ±21-clock variation can
select different periods near the boundary. An exact tie is treated
as on time but was not measured. This model covers requests after
a return starts and before the following poll. Timer overruns and
requests coincident with another return scan remain open.

### SF2CE group stop during an FM overrun

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-stop-overrun`.
Use the loop-load FM attacks and a single 63-byte looping effect.
Count $05D9 reads from frame 30. At the selected scan send $F2 on
$06F6, the retry sample select 26 clocks before its trigger. Verify
that the slot was idle, both pairs and their times, the first $F2
latch read after the retry, the stop mask and the absence of further
OKI writes through the two-second capture.

Use the first eligible attack and the first after poll 125 for each
placement. Both start without inherited lateness. Polls 76, 88 or
100 form the first set and 136 or 148 the second. These are active
music scans, distinct from the post-END tests above.

| FM tracks | Returning voice | Cases | Predicted stop from poll | Observed |
| --- | --- | ---: | ---: | ---: |
| 3 | V1–3 | 6 | 31331 | 31332 |
| 3 | V4 | 2 | 44864 | 44852, 44894 |
| 4 | V1–2 | 4 | 38566 | 38567 |
| 4 | V3–4 | 4 | 45292 | 45293 |
| 5–8 | V3 | 8 | 46371, 53606, 61411, 68646 | prediction +1 |

All 24 cases matched the four return bytes and the final stop (120
bytes). Trigger and retry offsets matched exactly. Timer reads continue
while a long FM scan runs. With three FM tracks and V4 at poll 76,
the previous command was read at +28214. The request at +28629
missed it. Two busy polls at +29475 and +35593 preceded the first
$F2 read at +42546. The stop arrived at +44852. With eight tracks
and V3 the read at +42525 preceded completion of the long scan,
so the stop still waited until +68647.

The worklet projects ordinary busy scans until the first boundary
after the estimated read and adds the existing dispatch offset.
At 44.1 and 48 kHz tests inject one frame before retry for three
representative placements. Multiple owners, carried lateness at
attack entry, and replacement commands during recovery remain open.

### SF2CE group stop with four loops during FM overruns

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-stop-group-overrun`.
Use the same FM attacks with 3–8 tracks. Send effects 37–40 on
frames 45–48 to V1–4. To calibrate lengths, first use four 2048-byte
effects. Measure from each manual trigger to the midpoint between
polls 99 and 100 and round to whole bytes at 7575 nibbles/s. Keep
busy companions at 2048 bytes. Check the actual busy bits at poll
100. On that scan send $F2 on the selected $06F6 write, once per
return position in separate runs. The check covers all subsequent
$F002 writes through the two-second capture.

| Returning slots | Idle masks | Cases | $F002 bytes |
| --- | ---: | ---: | ---: |
| 2 | 6 | 72 | 648 |
| 3 | 4 | 72 | 936 |
| 4 | 1 | 24 | 408 |

All 168 cases matched 1992 bytes. The first read of the new $F2
during the scan added 115 clocks to later pairs, once even when
subsequent timer services read $F2 again. With eight FM tracks and
V1/V4 returning, the request at +9020 was read at +13890. V4
triggered at +51127 and retried at +59651. The stop at +69448
used $78, including the busy V2 and V3. All select, trigger and
retry clocks matched. Every stop was one clock later than predicted.
The shift affects pending writes. The stop estimate already includes
dispatch work and does not add the shift again.

The worklet tests compare three placements at 44.1 and 48 kHz.
They use the nearest frame for each trigger and retry and allow one
frame of stop error. Scope is a fresh attack without inherited
lateness. This experiment does not establish timing for a replacement
command, another sample ending during recovery, or a scan starting
with a CPU backlog.

### SF2CE first recovery scan after FM overload

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-stop-carry`.
Repeat the four-loop experiment with the short samples ending between
polls 100 and 101. Check that all four slots are busy at poll 100,
the interval to poll 101 matches the predicted attack duration, and
the requested subset is idle there. Send $F2 on each returning slot's
retry select in separate runs. Times below are relative to poll 101.

With eight FM tracks the preceding scan took 66655 clocks. When all
four slots returned, a request at +1665 preceded the latch read at
+4576. The later V3 and V4 starts shifted by 115 clocks to +5595 and
+7583. The stop arrived at +10940. A request at +8199 missed that
read, leaving V3 and V4 at +5480 and +7468 and moving the stop to
+24792. To predict the next read, account for both the CPU backlog
and timer service time already consumed before the recovery poll.

All 168 MAME cases matched the 1992 OKI bytes and the preceding scan
interval. All select, trigger and retry offsets matched. Every stop
was one clock later than predicted. Worklet tests at 44.1 and 48 kHz
exercise five placements with 3, 4, 6 and 8 FM tracks. The result is
limited to the first recovery scan. Later recovery scans, replacement
commands and newly idle companions during stop dispatch remain open.

### SF2CE second and third recovery scans

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-stop-late-carry`.
Repeat the four-loop matrix with short sample ends between polls
101–102 or 102–103. Check that all slots stay busy from poll 100
until the target, and compare every preceding interval independently.
At three FM tracks the backlog clears on entry to poll 103. That
interval measured 7189 clocks against a nominal 7217. Allow one
42-clock idle pass only on the final interval when caught up. Earlier
intervals and intervals with remaining backlog must match exactly.

| Target poll | Cases | OKI bytes | Observed stop minus prediction (clocks) |
| --- | ---: | ---: | ---: |
| 102 | 168 | 1992 | −22 to +1 |
| 103 | 168 | 1992 | −2 to +18 |

All 336 runs matched the return pairs, their timestamps and the stop
byte. The stop time matched within 22 clocks. On the eight-track
attack with all four slots returning at poll 103, preceding intervals
were 66655, 7211 and 6641 clocks. Relative to poll 103 the request
at +8199 missed the +5062 read. The next music update included FM
key-offs. The driver read the stop at +19396 and wrote $78 at +22509.

The worklet saves the next queued music timing before retiring loops
and projects across the phase 3 to 0 boundary. Without a queued update
it uses waiting costs. Tests at 44.1 and 48 kHz cover five additional
placements. This does not verify a replacement effect, another sample
ending while dispatch waits, or a fresh FM attack with inherited load.

### SF2CE one-shot replacement during FM overruns

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-replace-overrun`
with the local SF2CE MAME setup. Start four synthetic priority-3 loops
on frames 45–48 and attack 3–8 FM tracks at poll 100. With idle mask
$F inject effect $29 at V1's retry. With idle mask $5 inject it at
V3's retry, leaving V2 and V4 busy. In both cases the injection point
is PC $06F6, 26 Z80 clocks before the trigger. Target each of V1–V4
with a 63-byte one-shot (sample 9).

| Priority | Cases | Timed OKI bytes | Target after the in-flight scan |
| --- | ---: | ---: | --- |
| 2 | 48 | 576 | Reject request, keep looping |
| 3 | 48 | 816 | Stop, start and retry, discard saved loop |
| 10 | 48 | 816 | Stop, start and retry, restore saved loop on first idle poll |

All 2208 bytes and timestamps matched through the replacement retry
(or the end of the interrupted scan for priority 2). Even a rejected
request shifts outstanding writes after the latch read by 115 clocks.
The rest of each two-second capture was checked for loop identity and
the first idle poll for restoration. Later timestamps were not fitted.

For three FM tracks, all slots returning and V4 targeted, relative to
poll 100 the host wrote at +9020 and the driver read at +13862. The
old V4 triggers finished at +29788 and +30507. Priority 10 stopped V4
($40) at +37620 and triggered at +37780 and +38499. The first idle
poll at +100349 led to V4 returning at +105729. Priority 3 stopped
at +37676 and triggered at +37836 and +38555 without a V4 return.

AudioWorklet tests at 44.1 and 48 kHz cover these three priorities
for V4, including suppression of a spurious loop between stop and
start. They check restoration without requiring its exact timestamp.
This timing model is limited to four owners during the initial overrun.
Recovery scans, further incoming requests and fresh attacks with
inherited load remain unverified for replacement.

### SF2CE one-shot replacement during recovery

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-replace-recovery`.
Repeat the four-owner $29 matrix above on polls 101, 102 and 103
after the FM attack on poll 100. The previous polls must still see
all four slots busy. Times below are relative to the target poll.

| Poll | Cases | OKI bytes | Observed dispatch minus prediction (Z80 clocks) |
| --- | ---: | ---: | --- |
| 101 | 144 | 2208 | 0 |
| 102 | 144 | 2208 | 0 |
| 103 | 144 | 2208 | 0, +5 or +17 |

All 6624 bytes matched in order. At poll 103 with three FM tracks the
CPU had caught up. The preceding interval was 7189 clocks (prediction
7217). In 16 accepted requests the five replacement writes moved
together by +5 clocks for idle mask $5 or +17 for $F. The probe permits
a single common shift of at most one 42-clock idle pass only after
recovery. It still requires exact intervals and exact in-flight writes.
Priority and subsequent loop ownership checks are unchanged.

The timer grid retains lateness from earlier scans. If dispatch itself
lands on a music tick, include the update overhead and work on earlier
tracks before Stop, plus the neighbouring track before retry. For six
FM releases at poll 101, mask $5, this adds 158 clocks before V1 and
3308 before V4 compared with ordinary track visits. The worklet uses
queued update costs when available and otherwise estimates waiting
costs. Tests cover each recovery phase at 44.1 and 48 kHz. Fresh FM
attacks with inherited load and repeated requests remain unverified.

### SF2CE second attack with inherited load

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-inherited-attack`.
Keep the same four synthetic loop launches. After seven three-tick
notes, all eight FM tracks execute TOGGLE_TABLE at poll 100. Their
next two-tick attack starts at poll 108 before the CPU has caught up.
The first interval was 70407 clocks, versus 66911 when the loop
prediction omitted the toggle. The difference is 8 × 437 clocks,
consistent with the earlier independent control measurements.
The remaining intervals were 7211, 6641, 7211, 11569, 6641, 7211 and
6641 clocks. All eight intervals matched in every capture.

Use 671, 597, 538 and 437 bytes for returning samples and 2048 for
busy slots. Verify all four busy bits through poll 107 and the exact
idle mask at 108. Relative to poll 108:

* Group stop ($F2), 28 placements across 11 idle masks. All 332
  bytes matched. All 28 stops were one clock later than predicted.
  For all four returning and injection on V1 retry, V4 triggered at
  +52825 and +60811. The driver wrote $78 at +71210.
* One-shot ($29), 24 cases using masks $5 and $F, all target slots
  and priorities 2, 3 and 10. All 368 bytes matched including times
  through dispatch. For priority 10 targeting V4 with all returning,
  stop, start and retry occurred at +75875, +76035 and +77362.

The worklet now retains timing for a fresh overloaded attack even
when it starts late. The four-return V4 replacement test runs at
44100 and 48000 Hz. This checks one new command per capture, not
a second request arriving before the first finishes dispatching.

### SF2CE two requests during four-loop return

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-joint-effects`.
Use the four idle slots at poll 100 with 3–8 simultaneous FM attacks.
Inject $29 (sample 9, V4, priority 10) at V1 retry select. Inject $2A
(sample 10, V1 or V4, priority 2, 3, 9, 10 or 11) at V2, V3 or V4
retry select. Both samples are 63 bytes. Check that the Z80 actually
reads each request at $0044 and compare every OKI write from poll
100 up to but excluding poll 104, including automatic loop returns.

| Second read | Cases | Bytes matching in value, order and Z80 clocks |
| --- | ---: | ---: |
| Before poll 101 | 80 | 1840 |
| After poll 101 | 100 | 2400 |

With three FM tracks the reads at +13862 and +28201 both preceded
dispatch. An accepted V1 request ran first despite arriving second.
At priority 11 the V1 and V4 stops were at +34350 and +39120.
On V4 alone, priority 9 left sample 9 selected, whereas priority 10
or 11 selected only sample 10. Moving the second request to V3 retry
moved its read to +42526. Both priority-10 starts now occurred,
at +37780 and +52908. A later latch can still delay the first
effect by 115 clocks if its writes have not completed.

The timing offsets in sf2ceJointEffects are empirical for these
paths. For separate passes the first dispatch poll was 524 clocks
before the group-stop reference. The first start added 324 clocks
to an ordinary scan, before timer service corrections. The worklet
tests at 44100 and 48000 Hz check the first four loop pairs and the
subsequent stops, starts and retries at sample resolution.

This does not cover two requests before the first read, a third
request, other initial target slots, or later loop restoration.

### SF2CE two requests before one latch read

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-before-read`.
Use the paired-request fixture above, but write $29 on the V1
trigger ($06E1, +1092 clocks) and $2A on its retry select ($06F6,
+9020). Check the first $0044 read of $F008 after the initial write,
including reads of unrelated values. In all 60 runs it returned $2A.
No read returned $29. With three FM tracks the read was at +13862.

The first V4 priority-10 request never reached the driver. The second
request competed with the original priority-3 loop on V1 or V4.
Priority 2 left both loops alone, priority 3 removed the target loop
and 9, 10 or 11 interrupted it with the saved loop retained in the
model. In particular a priority-9 V4 request started sample 10 even
though the host had just requested priority 10 for that same slot.
There was only one 115-clock change in latch handling.

All 1200 OKI bytes through poll 103 matched in value, order and clock:
16 return bytes in every run and five additional bytes in 48 accepted
runs. The 44.1/48 kHz tests check output commands and host ownership
after the worklet report. The synchronous API return and host trace
still describe the submitted request before audio-clock arbitration.
The capture window does not establish later restoration times. Other
initial targets, exact read/write coincidences and three requests
before dispatch remain unverified.

### SF2CE two and three requests across V1–V4

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-effect-burst`.
At poll 100 use eight simultaneous FM attacks and four returning
priority-3 loops. Host commands $29, $2A and $2B select synthetic
samples 9, 10 and 11 respectively. The probe checks the host write
times, values seen by the Z80 at $0044, and all OKI bus writes up to
but excluding poll 104. Times are Z80 clocks relative to poll 100.

| Requests | Cases | Bytes matching in order, value and time |
| --- | ---: | ---: |
| Two separate reads, all ordered V1–V4 pairs | 16 | 396 |
| Three separate reads, all ordered V1–V4 triples | 64 | 1764 |
| Three writes before one read | 48 | 928 |

For separate reads, send priority 10 on successive retry selects
(+9020, +26087, +43724). All commands reached the driver before
dispatch. For each slot the last request won. The driver processed
winning slots in ascending order. For V3, V1, V2 the sample starts
were 10 at +73571, 11 at +75415 and 9 at +77259. V1 three times
started only sample 11 at +73415.

The measured timing model adds 1176 clocks per additional request
and 52 per slot preceding each requested slot, including superseded
requests. In the dispatch pass each preceding slot adds 1444 clocks
plus neighbouring track work. Each earlier winning slot adds 324.
Timer service is applied separately. These are fitted costs for this
fixture, not an instruction-by-instruction Z80 timing proof.

For one read send at +1092, +9020 and +9046. Start on each possible
slot, send the second to the next slot cyclically, then target any
slot at priority 2, 3 or 9. Only $2B reached the driver. Its priority
was compared with the loop's 3, even on a slot previously targeted
at priority 10. No earlier effect started when priority 2 lost.

The AudioWorklet regression replays all 128 cases at 44100 and 48000 Hz
and checks the last ticket's ownership correction for the one-read
cases. Mixed read windows, unequal priorities on three separate reads
and later restoration timing remain outside this matrix.

### SF2CE mixed priorities and read windows

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-mixed-burst`.
Use the same eight FM tracks, four priority-3 loops and three
one-shots ($29, $2A, $2B, samples 9, 10, 11). Starting on each of
V1–V4, let A be the starting slot and B and C the next two cyclic
slots. Test AAA, AAB, ABA, ABB and ABC with priorities (10,9,11),
(10,11,9) and (9,10,11). All host times are relative to poll 100.

| Host writes (Z80 clocks) | Commands read in order, ignoring repeats | Cases | Matching OKI bytes |
| --- | --- | ---: | ---: |
| 9020, 26087, 43724 | $29, $2A, $2B | 60 | 1560 |
| 1092, 9020, 26087 | $2A, $2B | 60 | 1440 |
| 9020, 26087, 26113 | $29, $2B | 60 | 1440 |

The Z80 compares only requests that survive until a latch read.
A lower priority on an already requested slot loses, but still
consumes time. Its measured contribution was 148 clocks less than
an accepted request at the same slot. An overwritten request has
no separate lookup cost. The worklet corrects speculative host
ownership using the winners from all surviving reads.

For three V1 requests with priorities 10, 11 and 9, separate reads
selected sample 10 and stopped V1 at +73107. Overwriting the first
request still selected sample 10, with Stop at +71931. Overwriting
the second selected sample 9 at the same earlier Stop time.

All 4440 bytes matched in value, order and timing through poll 103.
At 44100 and 48000 Hz the worklet tests check the corresponding
frame positions and the last host ticket's slot owners. This matrix
does not establish restoration timing after sample end, requests
tied with the saved loop's priority, or exact latch-edge behaviour.

### SF2CE loop restoration after mixed bursts

Rechecking the same 180 saved MAME traces through poll 110 adds
1248 bytes to the 4440 above. To repeat with local ROMs, use
`python3 scripts/probe_cps1_hoot.py <roms> --oki-mixed-burst`.
The model charges latch dispatch to poll 100 and the accepted
starts to the following scan. It carries timer debt across scans
and includes FM releases at poll 104.

For these runs poll 100 shared a measured time of 0.902865867030539160 s.
Count OKI ticks as floor((that time + elapsed Z80 clocks / 3579545)
× 7575). Each 63-byte effect ends 126 ticks after its first trigger.
The retry does not restart a busy voice. All busy masks matched.
The driver restored 180 loops at poll 109 and 132 at poll 110,
each on its first idle scan. Both select/start pairs per restoration
matched in byte order, write PC and timing relative to that scan.

Absolute scan times have two exceptions. Poll 103 was 570 clocks
early in eight runs, consistent with a timer service crossing the
read. Poll 104 was aligned again. Poll 110 differed by −2 to +34
clocks. The checker allows one 42-clock idle pass there and uses
the measured scan time for the subsequent write comparison.

The worklet runs the chip at 1 MHz / 132 without seeding the MAME
phase. In 31 of 180 runs at 44100 Hz and 26 at 48000 Hz, V3 ended
close enough to the poll 109 read to change its return by one scan.
Tests constrain this discrepancy to one chip tick plus one output
frame around sample end and check all writes against the actual
busy mask. Other sample lengths and starting phases remain unverified.

### SF2CE effect length and OKI phase

Run `python3 scripts/probe_cps1_hoot.py <roms> --oki-burst-lengths`.
For each size from 61 through 67 bytes, rotate three distinct targets
through V1–V4 with priorities 10, 9, 11 and separate latch reads.
All 28 MAME runs passed the preceding scan and relative timing checks
(43 bytes each, 1204 total, including the 63-byte controls).

The worklet covers all 180 patterns per size at 44100 and 48000 Hz.
At initial phase zero the following counts differ from the anchored
MAME **prediction** at scan 109. Each difference moved one voice
by one scan. Only the 28 cases above were run in MAME for this sweep.

| Bytes | Voice | 44100 Hz | 48000 Hz |
| --- | --- | ---: | ---: |
| 61 | V4 | 7 | 7 |
| 62 | — | 0 | 0 |
| 63 | V3 | 31 | 26 |
| 64 | — | 0 | 0 |
| 65 | V2 | 0 | 3 |
| 66 | V1 | 8 | 10 |
| 67 | — | 0 | 0 |

The four rotations also run at initial phases 1/4, 1/2 and 3/4
of a tick. Across 2688 worklet runs the busy bit agreed with
counting elapsed chip ticks between the rounded trigger frame and
the actual scan frame. For each frame f use
`floor(phase + f * 1000000 / (132 * outputRate))` and subtract
the two counts. The sample ends at two ticks per byte.
Changing length moves the boundary between slots, so a fixed V3
correction would be inappropriate. Loop writes follow actual idle
bits, including timer service when a late V4 write crosses it.
The initial phase of arbitrary song playback remains unknown.

### Divider phase during score playback

Run `node --test docs/synth-cps1/oki-loop.test.mjs`. The bass-and-drums
test uses the bundled score, demonstration ROM, 4.25 driver Play API,
sequence clock, queue and OKI processor. Host callbacks run ahead of
rendering in this test. The processor renders 128-frame blocks at
44100 and 48000 Hz. This isolates audio timing from browser scheduling.

At both rates all eight starts per run matched the divider remainder
`(frames * 1000000 % (132 * rate)) / (132 * rate)`. Count frames since
the last regular ROM load or explicit Stop, including silent frames
before Play and the 50 ms scheduling lead. Add the rounded score offset
(512 ms per hit) and, in this prequeued test without busy feedback, the rounded
160-clock Stop-to-start delay after hit one (two frames here). Three runs per rate covered 48 starts.

- Scheduled END lets the divider continue through silence.
- Explicit Stop clears phase when received. Waiting a block before
  reusing the same bank shifts the next start by 128 rendered frames.
- Pausing the processor after frame 4096 for 37 blocks froze phase.
  After shifting queued events on resume and excluding the silent
  blocks, the entire 4.2 s OKI output matched uninterrupted playback
  sample for sample on the left channel (the chip emits dual mono).

This determines phase given the reset and render frames. It does not
establish the reset frame from a score alone, browser message latency,
or absolute alignment with the Z80 driver in MAME.

### Browser delivery and busy feedback

Run `node scripts/check_cps1_score_phase.mjs`. Chromium opens the Synth,
selects bass-and-drums and Driver slots, then pauses between hits two
and three. The test server instruments only its copy of the processor.
The page samples AudioContext time at postMessage. The processor records
currentFrame on receipt and adds the within-block render offset at
startVoice. Delivery is the difference between two render-clock readings.
Zero means the same reported frame, not zero wall-clock latency.

In a paired run, normal delivery took 0 frames at 44100 Hz and 0–256 at
48000 Hz. The smallest remaining lead was 1847 and 2144 frames respectively.
These are observations, not latency guarantees. The processor paused for
9600 and 10496 frames, matching the requested schedule shifts in that run.

| Voice reports to the panel | Starts at target | Starts two frames later | Stop commands |
| --- | ---: | ---: | ---: |
| Normal | 16 | 0 | 0 |
| Suppressed by the test | 2 | 14 | 14 |

With reports, the preceding drum had already finished by the next hit.
Suppressing only the voice reports left the driver slot marked busy. It
sent Stop before each subsequent trigger. The 160 Z80 clocks round to two
frames at both rates, reproducing the prequeued test. All 32 divider
phases matched the rendered frame count since reset. These measurements
end at chip start. They exclude DAC and device latency and do not test
pausing between a command's arrival and its scheduled start.

### Pause before a queued drum

The same browser script clicks Pause on receipt of the OKI worklet's
acknowledgement for hits 1, 3 and 8, then clicks Resume after 180 ms.
At 44100 and 48000 Hz all six pauses crossed the original target with
one batch pending. No voice started during a pause. The chip's frame
count stayed constant. The pending target moved once by the shared
score shift and each drum started once at the new frame. All 16 starts
in these two plays were on schedule. In a separate run per rate, Stop
during the first pause emptied the queue and no voice started through
160 ms after Stop.

The processor's frozen interval and the host's shift can differ. For
hit 3 at 48000 Hz one run froze 8704 frames and shifted 8448. Another
run at 44100 Hz froze 7808 and shifted 8064. The difference changes
the number of active divider frames before the hit, even with zero
error against the shifted score target. The worklet test also injects
−256, 0 and +128 frames of shift relative to a fixed freeze. These
values are examples, not bounds. Whether FM and OKI freeze on the
same render quantum requires a paired measurement.

### Paired FM and OKI pause boundaries

Run `node scripts/check_cps1_score_phase.mjs` with Chromium. The test
server wraps both processors and captures AudioWorklet currentFrame
at the first frozen block and the first running block. Each node's
render counter stays fixed on the first frozen block and advances by
the block length on return. Resume keeps the previous counter value.
Stop releases the pause and resets the OKI epoch, so its counter
starts again at zero.

At each of 44100 and 48000 Hz we checked three queued pauses, one
pause followed by Stop, one between hits and one with OKI feedback
suppressed. All 24 paired boundaries had zero FM minus OKI frames.
In one 48000 Hz run both nodes froze for 8448 frames while the page
shifted the score by 8704. The 256-frame difference belonged to the
shared score shift. Neither node resumed ahead of the other.

This comparison measures processing boundaries in a shared context.
It does not establish identical audible attack times or rule out
separate port deliveries under other loads.

### First attacks after Resume under UI load

Run `node scripts/check_cps1_score_phase.mjs --stalls`. Immediately after
Resume for drum hits 1, 3 and 8, the page blocks its own thread for
90 or 320 ms. The worklets keep rendering. Timestamp YM2151 register
$08 Key On writes within the block and compare the first and third
bass notes of each bar to OKI startVoice. The test requires all
three resumed pairs to occur inside the measured stalls.

Across four plays, all 48 bass attacks arrived and all 32 paired
attacks had zero frame difference, including the 12 resumed pairs.
All OKI starts met their scheduled targets. Original score timing
is a separate check. Subtract the explicit pause shifts, the first
target and the rounded 512 ms per drum interval from each start.

| UI block | Rate | Hit 1 drift | Hits 2–8 drift |
| --- | --- | ---: | ---: |
| 90 ms | 44100 Hz | 0 | 0 |
| 90 ms | 48000 Hz | 0 | 0 |
| 320 ms | 44100 Hz | 0 | 4881–4882 frames (111 ms) |
| 320 ms | 48000 Hz | 0 | 5792 frames (121 ms) |

These are measurements from one Chromium run. When a page callback
misses a deadline, sequenceClock moves the unsent part of the score
forward to retain spacing. The longer first gap persisted as a
shared time offset. Later stalls did not accumulate the same delay
in this run. This test covers chip commands, not DAC output or a
stalled audio thread.

### FM gate duration after Resume

Run `node scripts/check_cps1_score_phase.mjs --stalls`. For each FM1
attack in bass-and-drums, pair the YM2151 register $08 Key On with
the first following Key Off. Ignore repeated Key Off writes until
the next attack. Measure the difference in FM render counters and
cross-check against elapsed context frames minus frozen blocks.
The unstalled score holds the key for 176 ms (11 updates of 16 ms).
This interval excludes the chip's release tail.

| Page stall | Rate | First gate in frames | Remaining 11 gates in frames |
| --- | --- | ---: | ---: |
| 90 ms | 44100 Hz | 7762 | 7761–7762 |
| 90 ms | 48000 Hz | 8448 | 8448 |
| 320 ms | 44100 Hz | 12899 | 7761–7762 |
| 320 ms | 48000 Hz | 13984 | 8448 |

All 96 measured edges landed on their FM queue deadlines. At 320 ms
the first attack was queued before the stall. Its release was still
unsent when the page blocked, so the scheduler moved the release
and subsequent events together. The first gate lasted 292.5 ms at
44100 Hz and 291.3 ms at 48000 Hz in this run. Later gates retained
their duration despite the shifted song. The next drum moved by
5138 and 5536 frames respectively. Exact delays depend on the run.

The sequenceClock unit test isolates a late release submission at
both rates using a fixed 50 ms lead and a 256-frame scheduling reserve.
It checks the gate crossing the stall and the following intact gate.

### FM release scheduled with Key On

The previous 320 ms measurements describe playback before the fix.
The Sequencer panel and Code playback now attach a release delay to a
timed Key On when the driver's gate counter reaches zero strictly
before the next possible instruction fetch on **any** track. The
calculation uses the current fractional carry and 16 ms updates.
A tempo write or a tie could otherwise invalidate the prediction.
Manual stepping, zero waits, stopped tempo and unresolved timing
continue to use the normal driver writes. The hint stays out of the
logical score trace.

The FM worklet measures from the batch origin, including for staggered
operators on separate channels. A normal Key Off at the deadline takes
precedence. If the page is late, the worklet sends the first Key Off
and skips its late duplicate. Later driver repeats remain intact.
Pause freezes the countdown. A replacement key command cancels that
channel's pending release. Stop clears pending releases and duplicate
tracking. This is a browser playback safeguard, not a new CPS1 opcode.

Repeat `node scripts/check_cps1_score_phase.mjs --stalls`. In the
post-fix run all 48 gates lasted 176 ms within one output frame.
At 320 ms the first gate used the fallback at both rates (7762 frames
at 44100 Hz and 8448 at 48000 Hz). All 32 paired FM and OKI attacks
remained aligned. The shared delay of later notes after a long stall
remains. This test does not establish timing across a possible tempo
change or for an attack that the host has not yet sent.

### Rest recovery after UI stalls

Run `node scripts/check_cps1_score_phase.mjs --stalls` in addition to
the normal browser phase check. The browser subtracts deliberate pause
shifts from rendered OKI attacks, then compares against the first target
plus 512 ms per drum hit. The previous clock retained the whole late
offset for subsequent bars. With recovery, these were the measured
offsets in output frames for the 320 ms stalls in bass-and-drums.seq.

| Hz | Bar 1 | Bar 2 | Bar 3 | Bar 4 |
| --- | --- | --- | --- | --- |
| 44100 | 0, 5010 | 0, 4651 | 0, 0 | 0, 0 |
| 48000 | 0, 5792 | 0, 5024 | 0, 0 | 0, 0 |

The amount of host delay varies. At both rates with 90 and 320 ms
stalls, all 32 FM/OKI pairs started on the same frame and all 48 FM
gates stayed within one frame of 176 ms. The next downbeat after each
common rest returned to the pause-adjusted clock within one frame.

This is a playback policy for the panel and Code. It shortens a shared
rest before a fresh FM attack only when no FM key remains down, the
driver reports idle OKI slots and no effect owns a slot. A rest with a
pending tie is excluded. Key Off does not imply a silent release tail.
The clock retains at least 16 ms of a longer scheduling gap and the
usual two render quanta for delivery. Drift can persist on shorter
rests, continuous lines, OKI-only songs or without driver feedback.
Manual stepping and register traces keep their original score times.

### OKI-only recovery between samples

Run `node scripts/check_cps1_score_phase.mjs --drums`. Keep the OKI1
part of bass-and-drums.seq at TEMPO 48, then remove REST and use TEMPO
24 to keep the same 512 ms attack spacing. Block the UI for 720 ms
after resuming the first queued hit. Subtract the pause shift and
compare chip starts with the original clock. Before the change the
44.1 kHz REST case retained 7599–7600 frames of delay through hit 8.

| Hz | REST | Hit 2 delay (frames) | Hits 3–8 delay (frames) |
| --- | --- | --- | --- |
| 44100 | yes | 7856 | 0 |
| 44100 | no | 7344 | 0 |
| 48000 | yes | 8352 | 0 |
| 48000 | no | 8096 | 0 |

The second hit was already overdue. All 32 hits played in order with
no Stop commands. The browser check also verifies the divider phase.
The Code test covers missing, stale and nonzero busy reports.

This scheduling policy applies to live 4.25 driver playback with only
OKI tracks. A fresh sample select may recover time when all slots are
idle and no effect owns a voice. No sample is cut to create that gap.
The 2.00 driver separates Stop and start across updates and is excluded.
Mixed scores still use the FM rest rule above.

### Early OKI stops and FM gaps without REST

Run `node scripts/check_cps1_score_phase.mjs --gaps`. In Chromium,
block the UI for 620 ms on the first rendered attack of six consecutive
notes at TEMPO 24 (512 ms spacing). Measure the chip command frames,
relative to the first attack. Before recovery the 44.1 kHz 2.00 run
retained 5935–5936 frames of delay on hits 2–6.

| Driver and track | Hz | Delay in output frames, hits 1–6 |
| --- | --- | --- |
| 2.00 OKI1 | 44100 | 0, 5936, 0, -1, -1, 0 |
| 2.00 OKI1 | 48000 | 0, 6560, 0, 0, 0, 0 |
| 4.25 FM1 | 44100 | 0, 14147, 7797, 1446, 0, 0 |
| 4.25 FM1 | 48000 | 0, 15520, 8608, 1696, 0, 0 |

The host delay varies. All 12 Stop bytes reached the OKI chip one
16 ms update before their starts within one output frame. The clock
can recover on the Stop batch only after feedback for the latest
ticket confirms all voices idle, with no effect or deferred start.
The deferred start itself never requests recovery.

FM-only playback can use gaps between Key Off and the next attack
without an explicit REST. At GATE 128 all 12 gates measured 176 ms
within one frame. Repeated releases reduce the available gap, so
several attacks may be needed. The clock cannot recover during a
held key, including sustained legato. Release tails may overlap
sooner. Mixed scores still require a shared rest. These are host
scheduling checks, not measurements of Z80 execution.

### Mixed attacks without REST

Run `node scripts/check_cps1_score_phase.mjs --mixed`. The panel plays
seven FM1 and OKI1 attacks 512 ms apart at TEMPO 24 with no REST.
Block the UI for 620 ms on the first OKI start (2.00) or FM attack
(4.25). Compare the rendered key edges, OKI Stop bytes and sample
starts to the first FM attack. Before this change 2.00 at 44.1 kHz
retained 20753–20754 frames of delay through the last attack.

| Driver | Hz | FM attack delay in output frames |
| --- | --- | --- |
| 2.00 | 44100 | 0, 14147, 7797, 1446, 0, 0, 0 |
| 4.25 | 44100 | 0, 14147, 7797, 1446, 0, 0, 0 |
| 2.00 | 48000 | 0, 16032, 9120, 2208, 0, 0, 0 |
| 4.25 | 48000 | 0, 15520, 8608, 1696, 0, 0, 0 |

The delay depends on host scheduling. All 28 FM gates lasted 176 ms
within one frame. All 14 early Stops coincided with FM Key On, followed
by the sample 16 ms later within one frame. All 14 later-driver samples
started on the FM frame. The regression requires recovery within one
frame by attack six.

Both playback paths allow recovery at an attack when no FM key remains
held, the latest OKI report is idle, no effect owns a slot and there is
no pending tie or deferred start. The panel can otherwise run ahead of
the worklet and repeatedly see a busy voice. With more than 160 ms of
lead and no intermediate update or active effect, it rechecks pending
OKI feedback every 16 ms while retaining the original deadline. These
are browser scheduling choices. The Code worker measurements
are reported below. The measured
times apply to the panel. With overlapping gates or continuous sample
playback, the clock can still remain late.

### Mixed attacks from Code

Run `node scripts/check_cps1_score_phase.mjs --code` in addition to
`--mixed`. Code runs the same seven-note pattern through
`cps1.sequence.create(...).play()` in driver mode. At 44.1 kHz before
the fix, 2.00 stayed 20369–20370 frames late and 4.25 sent six extra
Stop bytes. The worker could keep advancing while the UI was unable
to forward OKI status.

The worker now queries the host for render lead before a possible
fetch when waiting on OKI feedback. Both paths recheck after 16 ms
if lead exceeds 160 ms. They retain the original deadline and skip
this check for pending driver updates, deferred starts and active
effects. Unit tests cover a stale reply across Pause/Resume, rejection
after Stop and failure during playback.

| Driver | Hz | FM attack delay in frames after a 620 ms UI stall |
| --- | --- | --- |
| 2.00 | 44100 | 0, 14147, 7797, 1446, 0, 0, 0 |
| 4.25 | 44100 | 0, 13507, 7157, 806, 0, 0, 0 |
| 2.00 | 48000 | 0, 15520, 8608, 1696, 0, 0, 0 |
| 4.25 | 48000 | 0, 14752, 7840, 928, 0, 0, 0 |

All four unstalled controls had zero drift. Across all eight cases,
56 FM gates matched 176 ms within one frame. Each 2.00 Stop coincided
with FM Key On and its sample started 16 ms later within one frame.
All 4.25 samples started on the FM frame without Stop. This measures
Chromium UI stalls, not a blocked worker or audio device.

### Tied pitches across UI stalls

Run `node scripts/check_cps1_score_phase.mjs --ties` for the panel and
append `--code` for the worker. Each path covers 2.00 and 4.25, 44100
and 48000 Hz, with and without a 620 ms UI stall. Use the mixed test's
seven beats. Tie the first four FM notes at octave 3, repeating 13,
then moving to 17 with BEND 64 and 20 with BEND 0. The last three
notes are separate attacks on 13.

In 16 runs the worklet wrote all 112 FM1 KC/KF pairs in order
(62/0, 62/0, 68/64, 72/0, then 62/0 three times per run). Each pair
shared a render frame. Only beats 1, 5, 6 and 7 triggered Key On. The
first release followed pitch 4 by 176 ms, and the three subsequent
gates also lasted 176 ms within one frame. The probe counts release
edges, ignoring repeated Key Off writes after release.

All unstalled controls had zero drift. The delay first observed on
beat 2 persisted through beat 4 within one frame. Beat 5 recovered
fully except for a 160-frame remainder on the 48 kHz 2.00 panel run.
All runs recovered by beat 6. A longer tie with no gap can remain late.
The test compares pitch frames against all 112 OKI starts, allowing
one frame for the 2.00 16 ms offset. It checks browser delivery, not
hardware timing.

An initial stalled 4.25 Code run at 44100 Hz sent one unexpected
Stop. When the requested score time has passed, the UI now asks the
OKI worklet to report current state before answering the worker. The
acknowledgement follows that report on the same port. If no reply
arrives within 32 ms playback uses the last known state. The test
observed no extra Stop after the change. A unit test checks report
order and preservation of an already queued sample.

### Portamento during a blocked UI

Run `node scripts/check_cps1_score_phase.mjs --glide` and repeat with
`--code`. FM1 ties pitches 13, 19 and 13 at octave 3, TEMPO 24 and
PORTAMENTO 24. Each ramp changes pitch by 48 fractional units every
16 ms. The next NOTE replaces update 32. Four further notes at 13
include the end of the tie. OKI1 plays on every beat. The stalled case
blocks the UI for 320 ms on the first rising step (KF 48).

Before the fix the 2.00 panel run at 44100 Hz retained the right pitch
values but missed their deadlines by up to 11752 frames (266.5 ms).
Across both paths, two driver versions, two output rates and both load
conditions, all 1104 KC/KF pairs matched the expected values and order.
The maximum error from the first attack was one frame at 44100 Hz and
zero at 48000 Hz. Each stalled run required at least 16 pitch changes
inside the measured UI block. The 2.00 Stop/start spacing, 4.25
simultaneous starts and FM release edges also passed.

The initial test queued only live legato slides continuing a tie. The
planner uses the existing integer slide model on a copy, stopping at
completion, 64 steps or before any track's next fetch. The worklet
uses its pausable FM frame counter. Scheduled steps still appear in
the logical trace but are not sent twice. Tests cover another track's
TEMPO boundary, manual stepping, Pause, pitch replacement and Stop.
This does not cover a stall crossing the next instruction fetch, an
untied attack, or an audio thread stall. The timing measurements concern
browser playback, not a comparison against new Z80 traces.

### Untied Portamento and delayed fetches

Run `node scripts/check_cps1_score_phase.mjs --attacks` for separate
attacks and `--glide` for ties. Repeat both with `--code`. Each run
crosses driver profiles 2.00 and 4.25, 44100 and 48000 Hz, and UI
blocks of 0, 320 and 620 ms. The score uses seven notes 512 ms apart,
including ascending and descending slides. Each run checks 12 cases.

Without prequeued steps, untied slides missed updates during the
320 ms block. Queuing pitch alone allowed catch-up to cut the ramp
short. The live player now reserves the last pitch pair plus one
16 ms update before reclaiming a gap. Within a ramp the worklet
issues Key Off before KC/KF on the same update, including repeated
releases from the gate counter. The score trace retains those writes.
The FM1 unit fixture checks 31 pitch pairs and 12 releases (steps
11 through 22) without duplicate host delivery.

Across 48 Chromium cases, all 69 KC/KF pairs per case matched in value
and order. With 0 or 320 ms blocking, timing stayed within one output
frame of the score relative to the first attack. A 620 ms block crossed
the next fetch. The third note arrived late, but the steps within each
slide stayed within one frame relative to that slide's onset. All cases
were back on the score grid by note six. The measured FM gate duration
was 176 ms. OKI starts followed the corresponding FM pitch by 16 ms in
2.00 and coincided in 4.25 (one frame tolerance).

This checks browser scheduling. It does not establish Z80 timing or
cover an audio thread stall. No instruction is predicted across a fetch.

### Continuous OKI retriggers across a UI stall

Run `node scripts/check_cps1_score_phase.mjs --busy` and repeat with
`--code`. The single OKI1 track at TEMPO 96 retriggers the bundled
900-byte kick (237.6 ms) every 128 ms for eight hits, rests for five
note lengths, then plays four more. Block the UI for 0, 160 or 320 ms
on the first rendered start. The probe samples the chip's V1 busy bit
immediately before every Stop and records the actual start frames.

| Profile | Stop count for 0 / 160 / 320 ms | Stop to start |
| --- | --- | --- |
| 2.00 | 12 / 12 / 12 | 16 ms within one frame |
| 4.25 | 10 / 10 / 9 | 160 clocks, two frames at both rates |

The short stall leaves hit one busy when hit two replaces it. With
the long stall the kick ends before hit two, so 4.25 omits that Stop.
2.00 still sends it with V1 idle. For 4.25 subtract the two-frame
dispatch cost only on busy retriggers when comparing score positions.

In Chromium at 44100 and 48000 Hz, all 24 cases produced 12 starts.
Hits two through eight kept their relative timing within one frame
even when hit two was late. The first hit after the rest returned to
the original grid within one frame. The player does not shorten
active samples to erase accumulated lateness. An uninterrupted run
without an idle gap may remain late. This test checks browser delivery,
not Z80 execution or contention with effects on other voices.

### Alternating OKI voices across a UI stall

Run `node scripts/check_cps1_score_phase.mjs --alternating` and repeat
with `--code`. Compare with `--busy` on both paths. Use the same
12 hits, output rates, UI blocks and driver versions as above. Alternate
OKI1 and OKI2 every 128 ms, so each voice has 256 ms to finish a
237.6 ms kick. Both tracks rest together after hit eight.

The probe checks the chip's active mask immediately before each start.
The previous kick is still active except at the start of each group
and on hit two after the 320 ms block. The 160 ms block keeps the
first kick active through hit two. The test distinguishes a trigger's
second byte from a Stop and checks each Stop's target and delay.

After subtracting the measured driver dispatch interval, hits two to
eight retained their spacing within one output frame. The delay did
not grow during alternation. The first hit after the common rest and
the following three returned to the original grid within one frame.
This does not demonstrate recovery while either voice remains active.

All 288 starts across 24 alternating cases reached the expected voice.
Before the audio-thread correction, 2.00 sent 12 Stops per case. Version 4.25 sent eight
without a stall or with a 160 ms stall, and seven with a 320 ms stall.
All Stops targeted an already idle voice. The test verifies
their timing and destination without requiring a fixed count. The
[Z80 natural-end experiment](#sf2ce-stop-decision-at-natural-end)
established that status is sampled earlier. Browser feedback and the
Z80 poll can occur at different times. The following comparison checks this score against SF2CE.

### SF2CE alternating Stop decisions

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-alternating425`
with the private SF2CE sound program and MAME 0.289. The browser and
bus probes assemble the same original rhythm from `scripts/cps1_oki_rhythm.mjs`.
The reference uses generated constant ADPCM bytes for phrase 11. No
browser stall is injected into MAME. The two attacks on a given slot
are 16 driver updates apart within each group.

| Phrase bytes | Decisions | Stops at $06BD | OKI bytes including retries |
| --- | --- | --- | --- |
| 900 | 12 | 0 | 48 |
| 1024 | 12 | 8 | 56 |

Both captures matched the offline dispatcher in update number, byte
value and order without passing it the reference busy bits. Removing
the observer reads preserved all writes and timestamps. The driver
polled at $05D9, stored at $05DD and used the cached bit at $06B4.
The 1024-byte control stopped the target at updates 16, 24, 32, 40,
48, 56, 120 and 128. The other voice continued playing.

For 900 bytes, the live host could still see an earlier busy report
when scheduling ahead. The worklet now drops a redundant Stop and
its 160-clock delay for a single scheduled 4.25 BGM restart when the
target has naturally ended at least 16 ms earlier. It retains the retry.
The guard uses rendered frames, the OKI divider phase and nibble count.
One update is a conservative browser policy. Exact Z80 poll timing near
expiry, multiple starts in one batch and effect arbitration are outside
this correction. Host messages may still contain the provisional Stop.

After the change, all 12 browser 4.25 alternating cases sent zero Stops
at the chip. All 12 early-driver cases retained 12 Stops. The 24 same-slot
cases also passed. In the earlier no-feedback bass-and-drums control,
seven provisional Stops still arrive at the worklet but no longer delay
the starts. The 1024-byte comparison above covers MAME and offline replay.

### Alternating natural ends

Use the SF2CE 4.25 setup above with `--oki-alternating-edge425` to
repeat the full sweep with an observer-free control at every length.
The original measurement used MAME 0.289 with 935–981 bytes inclusive,
one byte per step. All 47 Stop position lists matched the dispatcher.
For the six lengths below we also compared the command stream with and
without the observer, and checked each write against offline replay.

| Bytes | Driver updates with Stop | Total OKI writes |
| --- | --- | --- |
| 939 | none | 48 |
| 940 | 16 | 49 |
| 967 | 16 | 49 |
| 968 | 16, 24, 40, 56, 128 | 53 |
| 969 | 16, 24, 40, 56, 120, 128 | 54 |
| 970 | 16, 24, 32, 40, 48, 56, 120, 128 | 56 |

The elapsed time from the first trigger to the next V1 poll was
247.992 ms. Later same-voice intervals were about 255.28–255.83 ms.
The first trigger includes song setup. Counting nominal 256 ms note
intervals alone misses the early Stop at 940 bytes.

The model fits the observed poll times to a 4 × 14336 Z80-clock grid
per update with a startup offset of −25970 clocks and a 42-clock idle
loop. The phase was 24 at update 8. It advanced by 8 after an attack,
10 with Stop, or 30 after a common rest. Poll to first trigger took
3868 clocks at startup and 1762 or 3683 for V1 or V2 thereafter,
plus 44 with Stop. Project each timestamp separately onto MAME's
7575 Hz divider with initial fraction 0.73563. Compare elapsed nibbles
against twice the previous sample length.

Run `node scripts/check_cps1_score_phase.mjs --alternating-edge` for
Code playback at 44100 and 48000 Hz. All 12 cases matched the Stop
positions and retained all 144 starts. The ROM-free bus probe test
checks all 47 lengths. This fit applies to the measured two-track
startup at TEMPO 96 with alternating three-tick notes and rests through
update 128. Other layouts retain their existing behavior. The 16 ms
worklet safeguard remains for late delivery. Other start phases,
FM workloads and physical boards have not been verified here.

### Alternating OKI tempo and FM load

Run `python3 -B scripts/probe_cps1_hoot.py /path/to/roms --oki-alternating-load425`
with the private SF2CE sound program and MAME 0.289. Use the same
two alternating OKI tracks as above. Add 0, 1, 2 or 8 FM tracks starting
at FM1 with the demo instrument, GATE 192, three-tick notes on every
hit and the same five rests. The tempo change occurs on hit five in OKI1.
Each cell gives the number of Stops in twelve hits.

| TEMPO | Bytes | No FM | FM1 | FM1–2 | FM1–8 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 64 | 1440 | 1 | 1 | 5 | 5 |
| 64 | 1450 | 1 | 5 | 5 | 5 |
| 96 | 955 | 1 | 1 | 5 | 5 |
| 96 | 960 | 1 | 5 | 5 | 5 |
| 96 | 969 | 6 | 6 | 6 | 6 |
| 128 | 715 | 1 | 1 | 5 | 5 |
| 128 | 725 | 5 | 5 | 5 | 5 |
| 96 to 128 | 725 | 2 | 2 | 2 | 2 |
| 96 to 128 | 835 | 4 | 4 | 5 | 5 |

All 1866 OKI bytes (432 first pairs, 432 retries, 138 Stops)
matched by value, order and driver update across 36 captures.
The probe also checked the cached status at each decision and the
overlapping voice at each trigger. This comparison does not assert
cycle-exact placement of every byte within an update.

FM1 and FM2 execute before OKI2. The measured idle-target latency
from poll to OKI2 trigger was 3683 clocks without FM, 11130 with FM1
and 19147 with two or eight FM channels. The latter increment fits
two 7447-clock attacks and one 570-clock timer service. A tempo write
added 904 clocks to the OKI1 path. The startup poll shifted by 114
clocks per FM track. The dispatcher uses the measured 42-clock loop
residues for consecutive notes, entry into rest, continuing rests and
resumption. The initial phase and residues are fitted to this capture
setup. The next section extends this to sparse FM and different gates.
Other tempo changes remain unverified. Unrecognized patterns fall back to normal busy
feedback. The previous 16 ms late-delivery guard remains in place.

Run `node scripts/check_cps1_score_phase.mjs --alternating-load` for
six representative Code scores at both 44100 and 48000 Hz. All 144
starts reached the correct voice, with the expected Stop positions
and score spacing within one output frame after dispatch adjustment.
The ROM-free bus probe test covers all 36 rows and FM combinations.

### Alternating OKI with sparse FM and mixed gates

Run `python3 scripts/probe_cps1_hoot.py /path/to/roms --oki-alternating-sparse425`
with the local SF2CE set. The 4.25 Z80 driver ran the generated alternating
score at TEMPO 96 in MAME. Each FM track attacks on every hit and shares
the five rests. All 38 cases matched the dispatcher in update number,
command order and value (456 attacks, 120 Stops, 1944 command bytes).
The probe also checked the saved busy bit and overlap at the first trigger.

| FM tracks | Gate | Sample bytes | Stop counts in size order |
| --- | --- | --- | --- |
| 1 or 2 alone, 1+8, 2+7 | 192 | 955, 965 | 1, 5 |
| 8 alone, 3+8 | 192 | 955, 965 | 1, 1 |
| 1+2 | 192 | 955, 965 | 5, 5 |
| 1+2 | 64, 128 or 64+128 | 951, 952 | 1, 5 |
| 1+2 | 255 | 951, 952 | 5, 5 |
| 1+2 | 128+192 or 192+128 | 951, 952 | 4, 5 |
| 1+8 | same six Gate combinations | 959, 960 | 1, 5 |

One Stop occurs at update 16. Five occur at 16, 24, 40, 56 and 128.
The four-Stop case omits update 24. With Gate 192 the idle-target
poll-to-OKI2 trigger interval was 3683 clocks for FM3+8, 11130 for
FM1+8 or FM2+7 and 19147 for FM1+2. Only FM1 and FM2 contribute
before OKI2. For FM1+8, changing FM1 to Gate 64 or 128 gave 10937
clocks and Gate 255 gave 11166. Both tracks still affect the 42-clock
poll residue. The phase profiles in dispatch.js are empirical. Other
placements of one or two Gate 192 tracks use the same ordering rule
by inference. Mixed gates are limited to the measured pairs and layouts.
The following experiment varies rests on the same three-tick grid.

The ROM-free bus probe test repeats all 38 command comparisons.
`node scripts/check_cps1_score_phase.mjs --alternating-sparse` checked
six scores at 44100 and 48000 Hz in Chromium. All 144 starts matched
the expected slot and overlap, Stop masks and positions matched, and
spacing after dispatch adjustment stayed within one output frame.

### Independent FM rests between alternating OKI attacks

Run `python3 scripts/probe_cps1_hoot.py /path/to/roms --oki-alternating-independent425`
with the local SF2CE set. Keep the alternating OKI score at TEMPO 96
and GATE 192 on FM1+2 or FM1+8. Each digit in the generated pattern
selects which FM tracks attack on that three-tick beat (0 neither,
1 first, 2 second, 3 both). FM can continue through the five OKI rests.

With a short 400-byte phrase, six patterns per layout gave the following
poll-to-OKI2 trigger intervals in Z80 clocks for an idle target.

| FM1 state with FM8 behind OKI2 | Clocks |
| --- | ---: |
| Rest after rest | 4376 |
| Rest after attack | 4622 |
| Attack after rest | 10884 |
| Attack after attack | 11130 |

Subtracting the 3683-clock baseline gives 693 clocks for a rest and
7201 for an attack. A preceding attack adds 246 for Key Off. FM1+2
contribute both costs plus a 570-clock timer service when both attack.
FM8 contributes only to the next poll phase. The measured initial
residue is (26 + 25 × current FM attacks) modulo 42. Subsequent
increments start at 12 for an OKI attack or 34 for an OKI rest,
add 25 per current FM attack and subtract 6 per preceding FM attack.
A Stop still adds 44 clocks. These fits apply to this capture setup.

Eight patterns across both layouts and 951, 960 and 968 bytes gave
48 cases. MAME and the dispatcher agreed on update, order and value
for all 2459 command bytes (576 starts, 155 Stops). For example,
alternating the two FM tracks throughout at 960 bytes produced Stops
at updates 16, 24, 40, 56 and 128 with FM1+2, but only 16 and 128
with FM1+8. The ROM-free bus test checks all 48 sequences.

`node scripts/check_cps1_score_phase.mjs --alternating-independent`
checked six cases at 44100 and 48000 Hz in Chromium. All 144 starts
matched slot, overlap and Stop placement within one output frame after
dispatch adjustment. The next experiment shifts both FM tracks. Independent rests
with other gates and arbitrary tempo changes remain unverified.

### FM attacks between alternating OKI beats

Run `python3 scripts/probe_cps1_hoot.py /path/to/roms --oki-alternating-offset425`
with the local SF2CE set. The generated FM tracks use TOGGLE_TABLE,
REST 1 or REST 2, then TOGGLE_TABLE to resume three-tick notes.
The first FM event falls at tick 2 or 4, then repeats every three ticks.
Tick 4 is one tick after the second OKI beat. Both FM tracks use
GATE 192 and the score uses TEMPO 96.

With a 400-byte phrase, six mask/offset combinations per layout gave
the following idle-target intervals from the saved poll to OKI2.
Only FM1 and FM2 are visited before OKI2. A waiting track adds 317
clocks to the 3683-clock baseline. An attack on the preceding FM
event adds another 59 clocks for offset 2 or 244 for offset 4.

| FM tracks | Initial rest | Both resting | Both playing |
| --- | ---: | ---: | ---: |
| FM1+2 | 2 | 4317 | 4435 |
| FM1+2 | 4 | 4317 | 4805 |
| FM1+8 | 2 | 4000 | 4059 |
| FM1+8 | 4 | 4000 | 4244 |

The empirical poll residue modulo 42 starts at 28 or 40 respectively.
Add 12 for each subsequent OKI attack or 34 for an OKI rest, plus
44 per Stop. For each intervening FM event, let C and P count current
and previous attacks across both tracks. Offset 2 adds 15C − 21P.
Offset 4 adds 12P − 18C and subtracts 8 once at the first FM event.
These measurements cover matching offsets only.

Four FM masks across two layouts, two offsets and three sample lengths
gave 48 comparisons. All 2483 command bytes (576 starts, 179 Stops)
matched MAME in value, order and update. At 966 bytes the usual Stop
was at update 16. With FM1+2 and offset 4, pattern 33333333000003333
also stopped at 40 and 56, and 01230123012301230 also stopped at 56.
At 967 and 968 bytes every case stopped at 16, 24, 40, 56 and 128.
The ROM-free bus tests repeat all 48 comparisons.

`node scripts/check_cps1_score_phase.mjs --alternating-offset` ran
six scores at 44100 and 48000 Hz in Chromium. All 144 starts matched
the expected voice, overlap and Stop positions. Adjusted spacing
stayed within one output frame. The next comparison checks clock positions and different FM start times.

### Independent FM start times

Run `python3 scripts/probe_cps1_hoot.py /path/to/roms --oki-alternating-staggered425`
with the local SF2CE set. The same generated rhythms now have initial
FM rests of 2 and 4 ticks in both orders. Each track then advances
every three ticks and retains its gate while the other track runs.
TEMPO is 96 and both GATE values are 192.

The initial poll residue before the intervening FM work is 40 plus
15 per two-tick rest, modulo 42. Each four-tick track contributes
17 on its first return to the normal table (34 modulo 42 is −8 for
two such tracks). Apply the preceding section's attack and release
terms separately to each track. Each active track before OKI2 adds
59 or 244 clocks according to its own rest length. FM8 changes the
poll residue but runs after OKI2.

For FM1+2 with 966 bytes and pattern 31203120213120312, the observed
Z80 clocks relative to the first cached busy read were:

| Initial rests | Update 24 trigger | Update 40 poll | Update 40 Stop | Update 40 trigger |
| --- | ---: | ---: | --- | ---: |
| 2, 4 | 1354413 | 2267591 | No | 2271967 |
| 4, 2 | 1354719 | 2267591 | Yes | 2272011 |

Moving the previous trigger 306 clocks later changed the saved busy
bit at the same poll. Stop then added 44 clocks. The ROM-free bus
test checks these timestamps and all 48 command sequences.

The new 48 cases matched MAME in value, order and update for 2483
command bytes including 179 Stops. Both this sweep and the previous
`--oki-alternating-offset425` sweep now compare the cached read
and first trigger ($06E1) against elapsed MAME time rounded to
3579545 Hz clocks. All 1152 pairs across 96 cases matched. This
does not check the exact cycle of the retry ($06FB) or every write.
`node scripts/check_cps1_score_phase.mjs --alternating-staggered`
checked six scores at 44100 and 48000 Hz. All 144 starts matched
voice, overlap and Stop placement with adjusted spacing within one
frame. A track on the OKI beat paired with a shifted track remains
untested.

### Upper control tables in 3.50, 5.00 and 5.02

Run `python3 -B scripts/probe_cps1_opcodes.py /path/to/roms` with the
local msword, qtono2j and megaman ZIP sets. The script checks audio
program SHA-1 against installed MAME (tested with 0.289). The short
qtono2j dump matches after padding the unused half with $FF. See the
[pinned ROM catalogue](../REFERENCES.md#driver-and-score-format).
No ROM data, depth tables or game scores are included.

| Set and version string | Audio CPU SHA-1 after normalization | Dispatch | Table | Targets from $18 in order |
| --- | --- | --- | --- | --- |
| msword 3.50 | a6b4fc2b9595d1a49f2b93581f107b68d484d156 | D20 | D24 | F68 F6C F73 |
| qtono2j 5.00 | 18a0b9fd3a1eb4d1364b0e8601cd49a9574406c8 | A61 | A6E | AAE AAE D8B DB4 AAE DCA DD2 AAE |
| megaman 5.02 | d1441d880f98034645cb4fcecd7bb746bde638af | A6B | A78 | AB8 AB8 DA1 DC8 AB8 DDE DE6 AB8 |

Addresses are hexadecimal. MAME unidasm inspection identified 27
little-endian targets in msword. The first handler starts at D5A,
exactly where entry $1B would be. Both fetch paths at 73A and C3F
dispatch controls through D20. Out-of-table values were never executed.
The two 5.x tables each contain 32 entries.

The probe runs an original interrupt-disabled test harness in a temporary
audio program image. It calls the original dispatch entry with A set to
the opcode and an isolated IX track. Each operand (00, 01, 36, FF) is
followed by a synthetic packed REST. In 3.50 the handler returns after
one operand. In 5.x the dispatcher also fetches that next event before
returning. MAME reports expected checksum warnings for the temporary
test image and empty non-audio regions. All 12 + 32 + 32 pointer and
RAM comparisons passed. This tests isolated handlers, not a booted game.

- In 3.50, $18 advances the pointer, $19 stores IX+14 (read by the
  level calculation at 919), and $1A writes 127 minus the operand
  modulo 256 to D045 with D030 bit 0 set. See the later 3.50 tests below for both master paths and operator levels.
- In both 5.x programs, $18, $19, $1C and $1F share a single skip
  target. $1A writes the high byte of the product of the wrapped
  odd multiplier (2 × operand + 1) and the base level to D031 in
  the tested enabled mode (D005=1, base level 127).
- $1B doubles the operand in an eight-bit register. The pair at
  DEE (5.00) or E02 (5.02) plus that offset goes to IX+24 then
  IX+23. $1D sets IX+21. $1E clears bit 0 of IX+20 and ORs the
  full operand, so C3 followed by 36 yields F6. Inspection at EEE
  and F02 shows phase accumulation in IX+22 and quadrant changes
  on carry. The 5.00 pitch path uses both depth bytes at F61.
  These are software controls. The pitch comparison below covers FM waits.
  Master gain and revision-specific patch loading remain unverified.

The editor tests cover byte round trips, skipped operands, reset,
version-specific completion, and the live Tracks display in Chromium.

### Software vibrato in 5.00 and 5.02

Run `python3 -B scripts/probe_cps1_vibrato.py /path/to/roms` with the
same local archives and MAME setup as the upper-control probe. The harness
calls the Z80 FM1 update entry ($0673 or $067D) once per numbered update.
A Lua tap observes $F000/$F001. Compare the ordered register and value
pairs, including both low KF bits, to PlaybackClock on the same synthetic
sequence. Both local depth tables also matched the integer fit in
`vibratoDepth` at all 128 indices. The fit describes measured values,
not the historical table generation method.

| Tempo word | Updates per program | Matched KC/KF writes in qtono2j | Matched KC/KF writes in megaman |
| --- | ---: | ---: | ---: |
| 32 | 240 | 474 | 474 |
| 96 | 80 | 154 | 154 |
| 128 | 60 | 114 | 114 |
| 256 | 30 | 54 | 54 |

- NOTE and REST fetches replace the phase step. While waiting, add the
  rate to the phase byte. Carry adds $40 to the flags modulo 256.
  Bit 6 reflects the phase around 255. Multiply that magnitude by the
  depth, truncate by 256, then negate if bit 7 is set. Add to the base
  pitch in 1/256 semitones. Zero phase and zero depth together suppress
  the wait write. The chip receives KC then KF, without a hardware LFO write.
- With bit 0 set, the tested attacks reset phase and clear both quadrant
  bits. A rest preserves the pitch base. Further pitch writes during a
  rest do not trigger a key. The test also covers free running phase,
  depth aliasing, zero depth and a stopped phase with high flags set.
- This checks update indices, not interrupt spacing or bus cycle timing.
  The preview retains the existing 16 ms clock and demo patch restrictions.
  Ties, slides, bend, pitches outside the preview range, hardware LFO
  patches and masked channels are outside this comparison.

### Magic Sword 3.50 attack levels

Run `python3 -B scripts/probe_cps1_levels350.py /path/to/roms` from the
repository root with the same local msword archive and MAME setup as
the upper-control probe. No game patches or songs are required as test inputs.

The Z80 loads the FM track bias with 127 at $025F. INSTR uses a stride
of 40 bytes at $0DC8. The harness enters at $0DDF with IY already
pointing to a synthetic record. It dispatches VOL, MASTER_VOL and
TL_BIAS through $0D20 with D030 bit 0 set, then enters NOTE at $080D
with a supplied KC and KF zero. Lua taps both YM ports. The comparison
covers register order and data, not cycle timing, note-to-KC mapping,
bank lookup, effect mode, ties or hardware LFO patches.

All 3,760 writes matched across algorithms 0–7. Each record produced
22 setup writes followed by 64 attacks of seven writes each (four TL,
KC, KF, Key On). The sweep visits each even KC from 0 to 126 including
synthetic key codes. All 256 bias bytes occur twice across the eight
records. This is a combined sweep, not a Cartesian product.

- $19 latches a byte at IX+14. At $0919 the driver uses bits 2–6.
  For position p below 16 the contribution is 16 + floor((15−p) × w / 8).
  Otherwise it is 15 − floor((p−16) × w / 8). Here w is bits 4–6
  of the last byte of each TL triple. Even zero weight leaves a one-unit
  change at the midpoint. Reusing a common baseline failed 768 writes.
- $093F uses KC shifted right by one and the scale byte's high bit to
  select rising or falling response. The low nibble scales that response.
  The implementation fits the measured curves with integer rounding.
- $0870 adds the track and master attenuations only for carriers.
  In register order the first carrier algorithms are 7, 5, 4 and 0.
  Both carrier and modulator TL saturate at 127.

### Magic Sword 3.50 master volume

Run `python3 -B scripts/probe_cps1_master350.py /path/to/roms` using the
local msword program identified above. This corrects the earlier mode
label. D030 bit 0 **set** is the priority effect path. Bit 0 **clear**
is music. The earlier 512-attack test exercised effects.

- The header read at $016B selects D300 for zero, D200 for a nonzero
  accepted priority below 128. The scheduler at $063E visits D200 first
  with an odd counter, then D300 with an even counter.
- For operand M the handler at $0F73 computes (127 − M) modulo 256.
  Effects store this byte at D045. Music adds 127 minus the program's
  base level at $1001 (123 here), saturating at 127 in D04B. Thus
  master 127 gives attenuation 0 and 4 respectively. The music fade
  offset at D03D is zero in this test.
- Two synthetic headers, priorities 0 and 1, initialize both contexts
  in the same run. Select FM1 algorithm 7 explicitly and enter the
  attack handler with KC 62, KF 0. Exercise the initial level and all
  256 master operands in each context. At each $60 write compare the
  selected latch and TL with an assembled score, and check that the
  other latch retains its preceding value. All 514 observations matched.
- The preview models one header at a time. The PRIORITY directive writes
  the existing header byte. It does not implement concurrent playback,
  priority arbitration, fades, OKI attenuation or interrupt timing.
  The four-unit music offset is specific to this program.

### Magic Sword 3.50 OKI starts

Run `python3 -B scripts/probe_cps1_oki350.py /path/to/roms` with the local
msword archive identified above. Enter the OKI fetch at $0C3C using
synthetic MASTER_VOL, VOL, INSTR 1 and NOTE commands. Inject the context,
slot and ownership bits, flush at $0BBD and alternate the queue readers
$04EA and $04DD until drained. A Lua tap collects every write to $F002.
The comparison uses the assembler, playback clock and Driver slots dispatch.

| Input | Cases |
| --- | ---: |
| All master bytes at VOL 8 in both contexts, rotating slots | 512 |
| Four slots at VOL 0, 1, 7, 8, 9, 10 and 255 in both contexts | 14 |
| Four slots at VOL 8 with all 16 ownership masks in both contexts | 32 |

All 558 batches matched, including 307 silent batches and 1,611 bytes
in the remaining batches. Music skips slots claimed in D020. Priority
effects bypass that test. With D03E zero, use bits 2–5 of the selected
[master latch](#magic-sword-350-master-volume). Add 8 minus VOL modulo
256. A result above 8 does not queue a stop or a start. For example,
VOL 9 plus a music offset of 1 wraps to zero. Valid slots contribute to
one stop mask shifted left three, followed by two identical select/start
pairs per slot in ascending order. The low nibble is attenuation.

This tests a drained queue and injected ownership, not live arbitration,
fade changes, interrupt spacing or sample-end timing. The preview sends
the bytes together at the score boundary. The UI plays one context at a
time. Missing sample entries remain filtered by the audition bank.

### Magic Sword 3.50 direct effects

Run `python3 -B scripts/probe_cps1_priority350.py /path/to/roms` with
the local msword program identified above. Each case submits original
$80 or $81 effect descriptors via $016B and a scripted music NOTE or
REST. Invoke the complete OKI scan at $0B5D with D022 busy bits supplied
before each scan. Record D050 (ownership), the pending flag, current and
saved priorities at D440 + 16 × slot index and writes to $F002 after
draining the queue. Compare against the JS slot scan and score dispatch.

All four slots matched individually for 22 scans and 65 command bytes
each (88 scans and 260 bytes). No game audio assets are needed.

- $02B2 accepts a request at equal or higher priority. Even a priority
  zero one-shot holds the slot while busy. A lower one-shot is ignored.
- A priority 4 loop interrupted by an 8 one-shot survives a request
  for a 3 loop. A 6 loop replaces that saved 4 without interrupting 8.
  A later 6 one-shot clears the saved 6.
- $0CD5 checks the busy snapshot. When idle with no saved loop it
  clears ownership before music runs. A coincident music NOTE starts
  immediately. A REST stays silent and skipped notes are never replayed.
  With a saved loop, ownership persists. One scan restores its priority
  and marks it pending, the following scan issues Stop and two start pairs.

The probe controls busy transitions, not their wall-clock timing. The
browser uses worklet reports and requests another scan after 16 ms if
an idle chip stops reporting. This is preview scheduling, not measured
IRQ spacing. Chromium tests exercise actual sample completion and loop
restart through both Trigger and Code. Simultaneous priority song
arbitration (D036/D037), cross-slot queue timing and host Stop timing
are outside this comparison.

### Magic Sword 3.50 FM pitch

Run `python3 -B scripts/probe_cps1_pitch350.py /path/to/roms` from the
repository root with the local msword set and the MAME setup used above.
The probe installs synthetic notes and a full-mask patch, calls the
original FM handler at $068D with IX=$D300 and records YM2151 writes
at $F000/$F001. The JS side preloads the same patch via INSTR and runs
FM1 through PlaybackClock. Compare the ordered triples of update index,
register ($28 KC, $30 KF or $08 key) and byte. The first attack is update
zero. The harness supplies the fractional tempo accumulator at $D046,
with no IRQ or other track running.

| Tempo | Tie, gate, bend and REST | Range and interrupted glide |
| --- | ---: | ---: |
| 32 | 108 | 264 |
| 96 | 72 | 118 |
| 128 | 72 | 96 |
| 256 | 56 | 64 |

All 850 writes matched. At tempo 128 two additional runs with patch
transpose −1 and +1 matched 30 writes each. The zeroed track tests gate
factor 0 and the first series sets 192. This does not establish every
song loader's initial gate setting.

- BEND is signed in 1/256 semitone units. The driver writes the full
  fractional byte, including the two bits the chip ignores. With OCTAVE 8
  and NOTE 2 at zero bend the bus KC is $3E, distinct from SF2CE's $3A.
- A tie suppresses gate release and the following attack. Pitch writes
  continue. A REST skips the slide on the fetch update.
- PORTAMENTO compares the integer parts of the bent targets. A change
  within one semitone bucket takes effect immediately. A new glide starts
  at the preceding target even if playback has yet to reach it.
- Each waiting update moves twice the rate. An exact upward landing ends
  the glide. An exact downward landing writes the destination again on
  the next waiting update.

[Regression tests](../fm-note.test.mjs) also exercise all 256 bend bytes
without a ROM. The Z80 comparison samples bends and excludes absolute IRQ
spacing, instrument loading, operator levels and interactions with effects.

### FM gates and slides in 5.00 and 5.02

Run `python3 -B scripts/probe_cps1_pitch5.py /path/to/roms` from the
repository root. The [program hashes](#upper-control-tables-in-350-500-and-502)
identify qtono2j and megaman. The harness reuses the vibrato probe, sets
FM1's operator mask to $78, and calls $0673 or $067D with a zeroed track
and fixed tempo. Each of three original ten-event phrases ends with a
guard REST. Compare through that REST fetch, including any gate expiry
on its update. The guard keeps END cleanup outside the comparison.

Ordered YM2151 writes per program, matching update index, register and
value for KC, KF and Key On/Off ($28, $30, $08):

| Tempo word | Tie, gate, bend, REST | Range and interrupted slide | Rate wrap and vibrato |
| --- | ---: | ---: | ---: |
| 32 | 66 | 180 | 307 |
| 96 | 66 | 84 | 115 |
| 100 | 66 | 82 | 111 |
| 128 | 66 | 72 | 91 |
| 256 | 54 | 54 | 55 |

Both drivers matched all 1,469 writes each. The following addresses
refer to 5.00. See [ROM-free tests](../fm-note.test.mjs).

- $067C and $0982 use a 16-bit wait in 1/256 ticks, including the
  previous wait's remainder. Gate starts at floor(wait × factor / 256).
  A nonzero gate fires once when subtraction reaches or crosses zero.
  Zero disables automatic release. The preview starts from the cleared
  harness state. Song-loader defaults remain unverified.
- $08F6 and $096B suppress attack and phase reset on incoming tie.
  Outgoing tie clears the gate. A REST preserves the pending tie.
- $07CE adds signed BEND before clamping the unsigned high byte to 95.
  Negative underflow also clamps high. The low byte survives intact.
- $0CD0 doubles the rate modulo 256. $07EB starts from the previous
  target only if its high byte is nonzero and changes. $0F01 steps
  until the target is reached or crossed in either direction. $0F9F
  adds software vibrato after the step and emits one KC/KF pair.
- These comparisons isolate unmasked FM1 with a synthetic key mask.
  They do not measure IRQ spacing, concurrent slots, hardware LFO,
  extreme vibrato outside the KC table, or the driver's END sequence.

### FM instruments and levels in 5.00 and 5.02

Run `python3 -B scripts/probe_cps1_fm5.py /path/to/roms` from the repository
root. [Program identifiers](#upper-control-tables-in-350-500-and-502)
and [ROM-free tests](../fm5-table.test.mjs). The probe checks the audio
ROM hash before replacing the instrument area at $1000 in a temporary
copy with eight synthetic records. A cleared BGM track at $D228 uses
an unmasked slot, tempo $0300, no fade and full song gain. The gain
byte is **$D019** in qtono2j and **$D01B** in megaman. Setting $D019
alone in megaman left $D01B at zero and muted carriers after MASTER_VOL.
The harness seeds $D031 with 254, the result of the full-scale loader
multiply. It calls the FM handler at $0673 or $067D once per three-tick
note. The comparator runs the same notes through Cps1Score and dispatch.

| Ordered ($F000 address, $F001 value) pairs by update | qtono2j | megaman |
| --- | ---: | ---: |
| FM1, eight algorithms, LFO on/off and tied notes | 880 | 880 |
| FM8, same sequence | 880 | 880 |
| FM4, all 256 VOL operands | 2,330 | 2,330 |
| FM4, all 256 MASTER_VOL operands | 2,330 | 2,330 |

All 12,840 pairs matched. Each sweep uses algorithm 7 and a fixed fourth
slot. The following handler addresses are for qtono2j.

- $0B40 indexes 32-byte records. Byte 0 supplies the operator key bits.
  A nonzero rate at +1 writes $18, then +3 and +4 to $19 in order,
  +5 to $1B and +6 to PMS/AMS. With zero rate only PMS/AMS is cleared.
  +7 supplies the entire route, feedback and algorithm byte. +8 through
  +27 are five groups of four in bus order for $40, $80, $A0, $C0 and
  $E0. INSTR stores the last four bytes as TL but does not emit them.
- $0B0F stores zero or (VOL + 1) modulo 256 in BGM mode. $0D8B sets
  shared gain to floor(((2 × (MASTER_VOL & 127)) + 1) × song gain / 256).
  Preview assumes song gain 255. $0829 takes the high byte of the stored
  volume times shared gain and XORs it with 127 to obtain attenuation.
  The BGM initialization at $039B clears the track, including VOL.
- $0C63 marks fixed slots by algorithm. In register order the first
  carrier is slot 4 for algorithms 0–3, slot 3 for 4, slot 2 for 5–6,
  and slot 1 for 7. Bit 7 of a stored TL also forces a fixed level.
  Fixed slots output the low seven bits. Other slots add attenuation
  and saturate at 127.
- NOTE emits all four levels, KC and KF. For a hardware LFO attack,
  $08FC writes the reset bit from +2 to $01 then clears $01 before
  Key On. Incoming tie skips reset and Key On but still updates TL.

The comparison excludes loader timing, host fades, concurrent BGM and
effects, cross-channel LFO interactions and bus cycle spacing. The
operator masks were valid multiples of eight. Other flag bits in +2
and malformed key masks remain unverified.

### OKI music slots in 5.00 and 5.02

Run `python3 -B scripts/probe_cps1_oki5.py /path/to/roms` from the project
root with local MAME and the [identified programs](#upper-control-tables-in-350-500-and-502).
The harness calls the original track and status routines in temporary
copies of qtono2j ($0673, $0143) and megaman ($067D, $0150). It supplies
busy bits on reads of $F002 and compares each write there by scan index,
order and byte against the score, dispatcher and OkiPoll5. All 128 IDs
are available in the probe. Song gain is 255 and $D031 starts at 254.

| Synthetic input | Scans per program | Matching bytes per program |
| --- | ---: | ---: |
| Four simultaneous requests and busy retriggers | 16 | 22 |
| ID zero, octave wrap, tie across rest, pitch controls and missing acknowledgement | 6 | 11 |
| VOL 0–255 at initial master | 256 | 512 |
| MASTER_VOL 0–255 with VOL 8 | 256 | 512 |
| Total | 534 | 1,057 |

Both programs matched all 2,114 bytes combined. Each slot has eight
bytes at $D180 + 8 × index. The scan visits OKI1 through OKI4 and issues
at most one stop or start pair. A pending request on a busy slot sends
`8 << index` and waits for another scan. An idle slot gets the start
pair. Busy on the following scan confirms playback and lets the scan
continue to the next slot. Missing confirmation causes a stop and retry.
Once confirmed, a clear busy bit frees the slot. A very short sample
can repeatedly miss confirmation. Stop clears pending preview requests.

For BGM, use the [FM gain arithmetic](#fm-instruments-and-levels-in-500-and-502).
The start bytes are `$80 | phrase` and `($10 << index) | ((8 - level) & 255)`
with zero-based index and level equal to the high byte of stored VOL
times shared gain. VOL 0 still starts with attenuation 8. Values above
the usual 0–8 range can set extra voice bits through subtraction wrap.

In qtono2j the IRQ at $0038 increments $D000. Every eighth increment
advances $D003 for the track update at $01DE. The loop at $0138 checks
$D000 for polling. Preview uses eight [Timer B intervals](#timer-b-and-irq-cadence-in-500-and-502) per update.
[ROM-free tests](../oki5.test.mjs) cover the preview boundary where
polling precedes a simultaneous NOTE. The probe controls status and
call order. Actual IRQ spacing, natural sample end timing, bank changes,
host fades, song loading and concurrent effect priority remain open.

### Direct OKI effect priority in 5.00 and 5.02

Run `python3 -B scripts/probe_cps1_effects5.py /path/to/roms` with the
[same local programs](#upper-control-tables-in-350-500-and-502).
The probe invokes the direct command reader ($0295/$02A4), the four
effect/BGM track pairs ($01FC/$0209) and the status scan ($0143/$0150)
in qtono2j/megaman respectively. Temporary copies return after the
track loop and scan. The harness supplies synthetic records, fresh
BGM notes and scripted busy bits. Each program matched 100 snapshots
(slot phase, effect owner and priority) and 92 ordered $F002 bytes
against [OkiPoll5](oki-audition.js). Each of the four voices ran the
same 25 scans separately.

- The tested record is flags, phrase, second OKI command byte and
  unsigned priority. $80 plays once. $81 requests another start after
  a confirmed sample finishes. The reader sets bit 7 of the phrase.
  The preview accepts a single voice bit in the second command byte.
- A direct effect replaces BGM even at priority zero. Against 128,
  priority 127 loses, 128 replaces and 255 replaces. A busy replacement
  sends Stop before restarting. BGM requests during ownership are
  discarded. Track code checks $D006 before writing the slot.
- When status clears, the next track pass clears the owner at
  $D480 + 80 × index and priority at +$25. A priority-zero request
  before that pass still loses to 255. The BGM NOTE on that pass can
  start. A repeating effect keeps the slot pending and blocks BGM.

[ROM-free tests](../oki5.test.mjs) exercise the same transitions.
Use `requestEffect(record)` for a direct command, `updateTracks()` once
before the music pass, `request()` for a music NOTE and `scan(busy)`
for a status scan. This is a low-level comparison API. The [Sequencer and Code](README.md#trigger-an-effect-over-5x-music)
send direct records to the audio worklet. Integration tests cover
priority rejection, pause, selective stop, BGM recovery, natural
completion and scheduled END on the preview chip. The preview checks
for released owners before a music request and every eight scans
during rests. Stop effects and END cleanup are preview policies. Host command queue
timing, simultaneous effect songs, other repeat values and malformed
voice masks remain unverified.

### Host fades in 5.00 and 5.02

Run `python3 -B scripts/probe_cps1_fade5.py /path/to/roms` with the
[identified local programs](#upper-control-tables-in-350-500-and-502).
The harness drives the command reader at $025A in qtono2j (command
at $D100, speed at $D140) and $0267 in megaman (adjacent bytes at
$D100–$D101). It calls the host update at $01BB/$01C8 and returns
before the music pass in temporary copies. It then runs FM1 and OKI1
with synthetic notes, all eight algorithms, full song gain, VOL 127
and 8 respectively. The probe supplies idle OKI status and clears the
slot after each scan. Each program matched the following ordered results.

| Observation | Per program |
| --- | ---: |
| Phase and direction snapshots | 16 |
| YM2151 register writes | 464 |
| MSM6295 command bytes | 22 |

The IRQ handler at $0038 increments the host counter $D002 twice per
eight interrupts (positions 2 and 6), and $D003 once. Preview uses four Timer B intervals per host update. It advances to the score frame time on each step.
The probe controls update counts directly. Absolute timing, interactive
command arrival between frames and concurrent effect songs remain open.

- $F8 starts at 0 and $F9 at 65535 when inactive. While active, changing
  speed or direction preserves both phase bytes at $D034. The signed
  direction latch at $D036 is 1 or $FF. The word at $D032 contains
  speed or its 16-bit negation.
- Fade-in overflow clears the latch and phase. Fade-out underflow clears
  phase and retains $FF. At speed zero, $F8 holds and $F9 takes the
  underflow path on the next update. No chip writes occurred in the
  isolated host handlers.
- On NOTE, gain is the high phase byte. A variable FM TL becomes
  `127 - (((127 - TL) * gain) >> 8)`. Fixed slots keep their TL.
  Multiply the [OKI music level](#oki-music-slots-in-500-and-502)
  by gain and keep the high byte. Zero suppresses a new OKI request
  during fade. Bypass when inactive (displayed as 256/256).

[ROM-free tests](../fade5.test.mjs) cover both Code profiles, zero speed,
phase reversal, overflow, fixed TL, skipped starts and reset.

### Paired OKI music and effect sequences in 5.00 and 5.02

Run `python3 -B scripts/probe_cps1_song5.py /path/to/roms` with the
[identified programs](#upper-control-tables-in-350-500-and-502).
The harness calls the priority song loader at $0300/$030F, then the
[paired track and status passes](#direct-oki-effect-priority-in-500-and-502).
It seeds a music pointer at $7100 and an effect image at $7000.
The effect base occupies $D016 in qtono2j and $D018 in megaman.
The test sets the effective music increment at $D028 to $0300 and
the effect increment at $D022 to $0200. Busy status is scripted.

Each voice runs separately for 12 updates. Compare the two PC low
bytes (within their respective pages), effect priority and slot phase
after each scan as well as the ordered $F002 bytes. Each program
matched 48 snapshots and 68 bytes across its four voices.

- At update 1, priority 6 starts an effect. Priority 5 at update 2
  leaves it running. Priority 6 at update 3 restarts it.
- At update 5 the effect enters REST and keeps ownership. The music
  PC advances throughout. The next effect NOTE arrives at update 6
  with the previous wait overshoot carried forward. Effect VOL 6
  and 8 yield attenuation 2 and 0 respectively.
- At update 8 effect END clears priority before music is processed.
  The same-pass music request replaces the pending stop. With Busy
  high the scan sends Stop. At update 9 the new music NOTE replaces
  the pending pair before the idle scan.

[Regression tests](../effect-song5.test.mjs) also cover per-slot
selection, explicit stop, a direct effect replacing a sequence and
bounded preparation. Live preview advances the effect tracks once
per eight status scans and uses 32 as a fallback increment on a new
poller. Set TEMPO explicitly. The comparison uses one controlled scan
per update and does not measure host arrival phase or absolute IRQ
timing. Simultaneous FM effect tracks, shared global changes across
songs, banked tracks and priority interactions across multiple games
beyond these two programs remain open.

### Paired FM music and effect sequences in 5.00 and 5.02

Run `python3 -B scripts/probe_cps1_fmsong5.py /path/to/roms` from
the repository root with local qtono2j and megaman sets. See the
[identified programs](#upper-control-tables-in-350-500-and-502) and
[paired OKI probe](#paired-oki-music-and-effect-sequences-in-500-and-502).
The harness supplies original test tracks and three synthetic patches.
It invokes the priority loader at $0300 / $030F and the twelve-slot
pass at $01FC / $0209 respectively under MAME.

For each of FM1–8 separately, compare twelve passes with music tempo
$0300, effect tempo $0200 and music gain 254. Pass numbers start at 0.
Priority 6 takes the channel on pass 1. Priority 5 fails to replace it
on pass 2. Equal priority restarts it on pass 3. The music selects
instrument 2 on pass 4 during the interruption. The effect retains
ownership through its rest and attacks again on pass 6. END on pass 8
coincides with a music rest. Music attacks on pass 9.

Accepted loads and END clear PMS/AMS, set all four TL values to 127
and SL/RR bytes to 255, then key all operators on and off. END also
writes the latest music patch (22 writes here). TL and Key On for the
music follow on its next attack. Effect levels use VOL directly for
the tested values 60 and 100.

All 16 cases matched the ordered 173 YM2151 writes per case and all
12 snapshots per case (priority, low bytes of both track PCs and saved
music instrument). The ROM-free regression is in
[fm-effects5.test.mjs](../fm-effects5.test.mjs). The browser uses
eight Timer B intervals per update and an initial effect tempo of 32 until TEMPO. This
comparison checks per-pass order with injected tempos. IRQ phase,
cycle spacing, simultaneous effects on both chips, shared LFO changes
and interrupting a glide remain unverified.

### Mixed priority effects in 5.00 and 5.02

Run `python3 -B scripts/probe_cps1_fmsong5.py /path/to/roms --mixed`
with the same two programs as the [paired FM test](#paired-fm-music-and-effect-sequences-in-500-and-502).
Each FM channel is paired with OKI1–4 cyclically. A synthetic mixed
effect interrupts FM music. The harness calls the OKI scanner once
after each twelve-slot pass with the selected busy bit set on passes
1, 3, 5, 8 and 10. The priority challenges follow the FM test.

The OKI track sets the effect tempo at $D022 to 256 on pass 1.
After the equal-priority restart on pass 3, FM changes it to 512
on pass 6. OKI uses that value during the same pass and changes it
to 768 on pass 7. FM sees the new tempo on the next pass.
All 16 cases matched 2,752 ordered FM writes, 128 OKI bytes,
192 FM snapshots and 192 tempo reads in total.

Each worklet advances the other chip's event countdowns for tempo
only. The probe checks logical passes. The browser uses eight Timer B intervals per pass and polls OKI independently. Cross-worklet alignment, IRQ timing and the effect of targeted host stops on the original driver remain unverified.

### Overlapping priority sequences in 5.00 and 5.02

Run `python3 -B scripts/probe_cps1_fmsong5.py /path/to/roms --overlap`.
This extends the [mixed probe](#mixed-priority-effects-in-500-and-502)
with two more pointer tables sharing the same base and a read of the
OKI track priority and low byte of the PC after every pass.

| Pass | New sequence | Result | Effect tempo after pass |
| --- | --- | --- | --- |
| 1 | Mixed P6 | Both start | 256 |
| 2 | FM P7 | FM replaces P6, OKI continues | 384 |
| 3 | Mixed P6 | Only OKI restarts | 256 |
| 4 | OKI P5 | Rejected, TEMPO 512 skipped | 256 |
| 5 | Mixed P5 | Neither slot restarts | 256 |
| 6 | OKI P7 | OKI replaces P6, FM continues | 512 |
| 10–11 | None | FM ends first, then OKI | 512 |

For each driver, eight FM channels were paired cyclically with the
four OKI voices. Across 16 runs all 2,608 YM2151 writes, 192 OKI bytes,
192 FM state snapshots, 192 OKI snapshots and 192 tempo reads matched.
The Z80 test drives the loader before the track pass. Browser triggers
are asynchronous. A direct OKI sample request has a different lifetime
from an OKI sequence and is outside this comparison.

### Direct OKI interruption of a mixed sequence

Run `python3 -B scripts/probe_cps1_fmsong5.py /path/to/roms --direct`.
The [overlap harness](#overlapping-priority-sequences-in-500-and-502)
calls the direct request entry at $0295 (5.00) or $02A4 (5.02) before
the track pass. The OKI scanner runs once after each pass, with the
selected busy bit set on passes 1, 3, 5, 7 and 10.

| Pass | Observation |
| --- | --- |
| 1–2 | A mixed P6 effect starts at tempo 256. A direct P5 request fails to interrupt it. |
| 4–5 | FM sets 512. Direct P6 replaces the resting OKI sequence, cancelling its pending TEMPO 768. |
| 6–7 | The P5 OKI sequence cannot take the slot. The direct start is acknowledged busy. FM continues at 512. |
| 8–9 | The scanner observes idle on pass 8. Priority remains 6 until the track pass at 9. |
| 10 | An OKI-only P4 sequence takes the released slot and sets 384. |

Across eight FM/OKI pairs per driver, 2,224 FM writes, 144 OKI bytes,
192 FM snapshots, 192 OKI snapshots and 192 tempo reads matched MAME.
The ROM-free checks in [fm-effects5.test.mjs](../fm-effects5.test.mjs)
also cover stale notifications after replacement. In the browser the
OKI processor reports retirement to the FM processor through the host.
The test prescribes busy transitions and checks logical passes. Delivery
latency at the exact boundary of an audio block remains unmeasured.

### Timer B and IRQ cadence in 5.00 and 5.02

Run `python3 -B scripts/probe_cps1_irq5.py /path/to/roms` with qtono2j
and megaman. MAME 0.289 boots the SHA-1 checked audio CPU image with
its original vectors and initialization. Other ROM regions are blank.
A host write sends command 1 on frame 15. The probe observes bus writes
and RAM counters for one benchmark second. It uses emulated machine time
converted to 3,579,545 Hz cycles. No audio program or score bytes are exported.

Both programs wrote $F9 to YM2151 register $12 and $3A to $14. The
[vendored ymfm timer calculation](../../../third_party/tetorica-soundchip-native/vendor/ymfm/ymfm_fm.ipp)
and [OPM constants](../../../third_party/tetorica-soundchip-native/vendor/ymfm/ymfm_opm.h)
give (256 − 249) × 16 × 32 × 2 = 7,168 clocks per Timer B overflow.
The writes at PC $0057, $006A and $0060 increment $D000, $D002 and
$D003 respectively. Each game yielded 496, 124 and 62 such writes.

| Counter | Nominal cycles | qtono2j min / mean / max | megaman min / mean / max |
| --- | ---: | --- | --- |
| IRQ | 7168 | 7035 / 7167.74 / 7244 | 7088 / 7167.98 / 7239 |
| Host | 28672 | 28538 / 28670.98 / 28752 | 28591 / 28671.42 / 28679 |
| Track | 57344 | 57334 / 57343.90 / 57354 | 57337 / 57344.02 / 57353 |

YM address and data writes were 41 cycles apart for 905 and 92
non-acknowledgement pairs respectively and all 992 acknowledgements.
qtono2j issued 423 OKI bytes including 142 select/start pairs 26 cycles
apart. megaman issued no OKI command in this window.

The [5.x clock](timer5.js) uses the nominal period for music, effects,
fade progression, OKI polling and offline export. A track pass takes
16.019913 ms. Playback counts whole passes before converting to time.
The IRQ counter is distinct from the main loop servicing it. The loop
wrote $D001 only 403 and 494 times respectively. The preview does not
yet predict polls skipped under load, per-instruction latency or separate
FM address/data bus transactions. See the OKI timing results below.

### OKI command spacing and delayed scans in 5.00 and 5.02

Run `python3 -B scripts/probe_cps1_oki5.py /path/to/roms` for the
[controlled slot cases](#oki-music-slots-in-500-and-502). Each program
produced 524 select/start pairs across the four voices. All 1,048 pairs
were separated by 26 clocks (about 7.26 µs at 3,579,545 Hz).

The 5.x worklet, CLI and trace export use the same two deadlines.
Only the select consumes a poll. The start byte is scheduled from the
unrounded select time. At 44.1 kHz the first two pairs of the
[regression test](../oki5.test.mjs) land on samples 88/89 and 177/177.
Tests also cover a pause, epoch reset and stop between the bytes.

Run `python3 -B scripts/probe_cps1_irq5.py /path/to/roms` for the stock
audio CPU experiment described above. Differences between successive
$D001 writes, modulo 256, matched the intervening $D000 increments.
The driver consumed multiple elapsed interrupts in a single poll.

| IRQ increments per poll | 1 | 2 | 3 | 4 | 5 | 10 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| qtono2j | 355 | 16 | 26 | 4 | 1 | 1 |
| megaman | 493 | 1 | 0 | 0 | 0 | 0 |

In qtono2j, with blank sample ROM and only OKI1 issuing commands,
the measured offsets from $D001 were 152 clocks to select, 178 to
start and 156 to stop after missing acknowledgement. Replaying the
observed poll times and pending slot requests with those offsets
matched all 423 bytes and their cycle positions. This checks the
command logic given the service times. It does not predict those times
from the score. The megaman window contained no OKI writes. Regular Timer B polling remains the fallback outside the startup case below. The OKI1 offsets are specific to this probe.

### FM load before OKI1 in 5.00 and 5.02

Run `python3 -B scripts/probe_cps1_load5.py /path/to/roms` from the repo
root with local qtono2j and megaman audio programs and MAME 0.289.
The probe supplies synthetic tracks and a 32-byte FM record. It resets
track state at the $D003 decrement and measures to the first $F002 sample
select with Timer B interrupts enabled. Blank samples make later commands
unsuitable for measuring normal retriggers.

Each program has two sets of six groups with FM1 through FMn (1–8) and
OKI1 VOL 8, NOTE 2. Zero-FM controls are excluded. Algorithm 7 groups
cover NOTE alone, VOL, INSTR + VOL, INSTR, a mix of those four, and
OCTAVE + INSTR + VOL. Algorithm 4 groups cover TEMPO, OCTAVE, GATE,
INSTR + VOL, INSTR, and INSTR + OCTAVE + GATE before NOTE.

| Driver | 1 FM | 4 FM | 8 FM | Worst absolute error across 96 cases |
| --- | ---: | ---: | ---: | ---: |
| 5.00 | 13202 | 39052 | 73426 | 390 clocks |
| 5.02 | 13261 | 39357 | 74027 | 518 clocks |

The middle columns are measured Z80 clocks for algorithm 7 INSTR + VOL
+ NOTE. The [model](timer5.js) adds fitted instruction costs to a 4661
clock baseline and estimates interrupt overhead per 7168 clocks. The
mixed group differed by at most 41 and 61 clocks respectively. This is
a calibration check on synthetic workloads. The probe fails above 716
clocks (0.2 ms). These costs are estimates, not instruction cycle counts.

Driver playback and trace replay apply the estimate only on the initial
pass with idle polling. The follow-up below extends this to busy retriggers. Both keep the 26-clock command gap and resume on
the Timer B grid. The grid phase after an overrun is provisional. This
does not model delays to FM writes, overlapping effects, arbitrary later passes,
or differences due to operand values and prior driver state.

### Concurrent OKI starts and retriggers in 5.x

Run `python3 -B scripts/probe_cps1_retrigger5.py /path/to/roms` from the
repository root with the same local audio programs as the startup probe.
MAME runs the original Z80 loop and Timer B interrupts. Lua supplies busy
bits immediately after a start and clears them on stop, so samples cannot
finish naturally. The second note comes from normal track advancement,
without resetting the track or forcing another fetch.

For each version, use 1–8 consecutive FM tracks, 1–4 consecutive OKI
tracks, and either plain FM notes or algorithm 7 INSTR + VOL before
each note. At TEMPO 256 the second attack occurs three updates later.
Measure from the $D003 decrement of each attack pass to its first $F002
write. Compare all command bytes against the JS score, dispatch and poll
logic. Each busy slot gets a stop before its next select/start pair.

| Driver | Ordered bytes matched | Max first select error | Max first stop error | Max other byte error |
| --- | ---: | ---: | ---: | ---: |
| 5.00 | 800/800 | 497 | 240 | 16739 |
| 5.02 | 800/800 | 354 | 340 | 16791 |

Errors are Z80 clocks at 3,579,545 Hz. The script checks the first
select and first stop against a 716-clock tolerance. These numbers precede the delayed second poll correction below.
The worst discrepancy (4.69 ms) occurred with seven FM tracks.

The fitted cost per additional OKI track was 1563 clocks at startup
and 1514 on the second attack before IRQ overhead. The later estimate
requires acknowledged music slots with no pending bus byte or effect
owner. Regular polling originally resumed after the first command. Further attacks
with the same instruction shape use the same estimate. Different tempos,
longer runs, natural sample ends and CPU backlog across passes remain
unverified. [ROM-free tests](../oki5.test.mjs) exercise trace export and
CLI replay with a synthetic kit.

### Pending track update after an OKI overrun

Repeat the concurrent test above with the same 128 synthetic cases.
The probe now logs interrupt increments ($D000), poll acknowledgements
($D001) and track updates ($D003). With 6–8 FM tracks reloading algorithm
7, eight or more IRQs elapsed before the first poll. A second track pass
then ran between the first and second polls. In 42 cases that second poll
sent a command (OKI2 select at startup or OKI1 select after a stop).
A single voice starting from idle only needed a busy acknowledgement.

The fitted wait cost in Z80 clocks is 3314 + 606 per FM track + 368 per
additional OKI track + one interrupt allowance. Add 332 clocks from stop
to select or 523 from select to select for the bus and pass boundaries.
The estimate is applied once, then polling returns to the original Timer B
grid. This assumes the notes last through the pending update. Calibration
used TEMPO 256 and three-tick notes. Other tempos and longer holds are
extrapolations.

| Version | Delayed selects | Max delayed select error | Max error across all bytes |
| --- | ---: | ---: | ---: |
| 5.00 | 21 | 283 clocks | 10000 clocks |
| 5.02 | 21 | 384 clocks | 9923 clocks |

All 1600 command bytes still match in order. The probe checks delayed
selects within 716 clocks and all later writes within 1.5 IRQ periods
(10752 clocks). The latter is a regression bound. The largest residual
occurs on a plain eight-FM attack where the first poll precedes the
update boundary. Whether the next scan runs before or after the track
pass depends on IRQ phase. That ordering remains unmodeled.

### IRQ phase at OKI poll boundaries

Run `python3 -B scripts/probe_cps1_retrigger5.py /path/to/roms` from the
repository root. The probe repeats the same 128 cases one track update
later, keeping the bytecode, bank and controlled busy policy identical.
For each attack it checks the eighth and sixteenth IRQs. It uses only
main-loop reads (SP $D800) and snapshots the phase at the $D000 increment,
before inspecting the next $D001 acknowledgement or $D003 decrement.

In these runs, if the main loop had sampled $D000 equal to $D001 and
had yet to read $D003, the track update ran first. Otherwise the OKI
poll ran first. A counter read alone misclassified two 5.00 boundaries
with six FM tracks. In both, an earlier interrupt still awaited service.
The equality check accounts for those cases.

| Driver | Track first | Poll first | Pairs changing order | Max wait cost error |
| --- | ---: | ---: | ---: | ---: |
| 5.00 | 330 | 182 | 80 | 334 clocks |
| 5.02 | 324 | 188 | 56 | 393 clocks |

For the 136 pairs that changed order, subtract IRQ-to-poll latency in
the poll-first run from the track-first run. Compare the result with
`waitPassClocks5` using a 716-clock tolerance. The error includes any
additional interrupt cost. With seven FM tracks and four busy OKI slots
in 5.00 the two delays were 9114 and 204 clocks (difference 2.49 ms).
The [ROM-free regression](../oki5.test.mjs) checks four paired delays.

These measurements explain why a score cannot determine every write
time. All 3200 command bytes across both starts agreed in value and
order. The 2.79 ms maximum write-time error remains in score-only
playback. The probe observes the Z80 phase, which the browser does not
have. No constant delay is added at these ambiguous boundaries.

### Branch reads in 3.50, 5.00 and 5.02

Run `python3 -B scripts/probe_cps1_branches.py /path/to/roms` at the
repository root. The [probe](../../../scripts/probe_cps1_branches.py) uses
the local msword, qtono2j and megaman audio images checked by the existing MAME
harness. In 5.x it calls the track step at $0673 or $067D with synthetic FM1
and OKI1 streams, tempo 256 and interrupts disabled. Each timed note spans
three updates. A read tap records stream addresses and each snapshot
checks PC (IX+2/3), flags (+6) and counters (+$1C through +$1F).

For Magic Sword (3.50) the probe relocates the same branch destinations
to absolute addresses. FM1 at $068D advances in three calls per note.
OKI1 at $0C3C enters the fetch path directly, bypassing its wait.
Here the stream PC is little-endian at IX+0, flags are at +2 and
counters are at +$1C through +$1F. Both tracks use isolated scratch RAM.

Each slot matched 100 snapshots and 393 reads in 3.50 or 385 reads in
5.00 and 5.02, totaling 600 snapshots and 2326 reads. The final 30 cases per combination cover all four slots,
counts 0, 1, 2 and 255, forward offsets +1 and +256, negative jumps,
counter reuse at another PC, break with flag $08, and GOTO in both
directions. Counts 0 and 255 are bounded to the first four notes.

- LOOP reads a count and a big-endian destination, absolute in 3.50
  and relative to the instruction end in 5.x. An empty slot loads the operand and branches even for
  zero. A nonzero slot decrements its own byte, ignoring the new count.
  Reaching zero skips both displacement reads.
- When the counter differs from one, LOOP_BREAK reads the opcode and
  flag in 3.50 but only the opcode in 5.x.
  At one it clears the slot, reads the flag and both displacement bytes
  and branches. GOTO is absolute in 3.50 and relative to the end of its three-byte instruction in 5.x.
- In 5.x at $7000, `0E 02 00 01` targets $7005. A backward branch to its own
  opcode is `0E 02 FF FC`. A clear high bit does not shorten the instruction.

These are control-flow and RAM comparisons. They do not measure chip
write timing, bank crossings or a complete 255-count repetition.

## Packed note flags in 5.00 and 5.02

Run `python3 -B scripts/probe_cps1_octave5.py /path/to/roms` with the local
qtono2j and megaman sets and the [MAME capture harness](../../../scripts/probe_cps1_opcodes.py).
The [probe](../../../scripts/probe_cps1_octave5.py) clears scratch track and
voice RAM for each short synthetic stream, calls the original event handler
and runs the OKI scan with idle status for OKI1. It compares IX+$06 (flags),
IX+$04 (integer wait) and ordered YM2151 $28/$30/$08 or MSM6295 command
writes with instruction stepping in Cps1Score.

Each driver and slot runs 640 cases at volume 8.

- Sweep every byte x in TOGGLE_OCTAVE then OCTAVE x, and OCTAVE 5 then
  NOTE_STATE x. Both end with NOTE 13, 2. The results agree with masking
  old flags by $F8 and $97 respectively before ORing the full operand.
- Compare NOTE 13 and REST at all seven selectors under four duration modes,
  both via NOTE_STATE and via the corresponding $00/$02 switches (112 cases).
- Toggle the octave once and twice at each octave 0–7 (16 cases).

All 2,560 cases matched after correcting the combined flag mode. With bits
4 and 5 both set, selector 2 waited 60 ticks where the preview used 9.
Both chips gave the same waits for notes and rests.

| Flags masked by $30 | Wait for selectors 1–7 | Remaining duration bits |
| --- | --- | --- |
| $00 | 3, 6, 12, 24, 48, 96, 192 | $00 |
| $10 | 0, 9, 18, 36, 72, 144, 0 | $00 |
| $20 | 2, 4, 8, 16, 32, 64, 128 | $20 |
| $30 | 36, 60, 84, 36, 60, 84, 108 | $20 |

Table 3 is a local label for the observed $30 behavior. Whether the driver
authors intended this combination is unknown. These snapshots do not measure
IRQ spacing, the next fetch after zero wait, or busy OKI arbitration.

## Zero waits in 5.00 and 5.02

Run `python3 -B scripts/probe_cps1_zero5.py /path/to/roms` with the same
local sets as the [packed flags probe](#packed-note-flags-in-500-and-502).
The [synthetic harness](../../../scripts/probe_cps1_zero5.py) runs the music
pass from $01E7 (5.00) or $01F4 (5.02) through the last OKI track.
Compare the effective increment at $D028, the update index and address of
every stream byte read, and ordered YM2151 KC, KF and key writes or MSM6295
commands.
OKI status is forced idle with one explicit scan per update on both sides.
This exercises retries but does not reproduce full IRQ polling cadence.

NEXT_TABLE with the standard base table and selector 1 or 7 gives zero
ticks. The next event is fetched one update later. FM1 retains its key
mask ($78 here). The local 8.8 countdown skips subtraction when exactly
zero on entry. A negative remainder carries through the following fetch.
At tempo 100, a three-tick note followed by two zero events leaves waits
$FFE0 and $FF7C on updates 8 and 9. The next three-tick note starts on
update 10 with $0218 left. The following fetch is on update 16.

| Raw tempo | Timed fetch updates in the comparison stream |
| --- | --- |
| 100 | 0, 1, 9, 10, 17, 18, 19, 25, 32, 33, 34, 40, 48 |
| 128 | 0, 1, 7, 8, 14, 15, 16, 22, 28, 29, 30, 36, 42 |
| 256 | 0, 1, 4, 5, 8, 9, 10, 13, 16, 17, 18, 21, 24 |
| 400 | 0, 1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13 |

All 16 comparisons matched across both drivers and FM1 or OKI1 in
isolation (368 byte reads including 208 timed fetches, 216 FM writes and 444 OKI bytes). The
[clock tests](../audition-clock.test.mjs) also run both slots together
with an unaffected FM2 in live and single-instruction modes. This mixed
case is a regression test. Raw score stepping still uses logical ticks.
Extreme counter wrap remains unverified.

### Music tempo across zero waits

The same probe runs FM1 and OKI1 together for 40 updates starting at raw
tempo 100. One slot plays a three-tick note, a zero NOTE and zero REST,
two three-tick notes and a guard REST. The other plays consecutive
three-tick notes. Swap the roles and repeat for both drivers.

The music TEMPO command writes $D024. Each pass computes $D028 from
$D024 plus $D026 before visiting the tracks. The adjustment at $D026
is zero in this probe. Entering directly at the track loop ($01FC or
$0209) bypasses that computation and leaves an obsolete increment.
Both slots use the new value starting on the next pass, including when
FM1 changes TEMPO before OKI1 runs. Fractional waits carry through.

| TEMPO writes by update | First six timed fetches on the changing track |
| --- | --- |
| 8 → 192 | 0, 8, 9, 10, 12, 16 |
| 9 → 64 | 0, 8, 9, 10, 19, 31 |
| 10 → 400 | 0, 8, 9, 10, 12, 14 |
| 8 → 400, 9 → 64, 10 → 128 | 0, 8, 9, 10, 13, 19 |

All 16 paired comparisons matched across 640 pass increments, 452 stream
byte reads and 1,246 chip writes. The clock tests check both tracks in
live and single-instruction modes without ROMs. These observations cover
music only. Effect tempo uses a separate field at $D022.

### Music tempo adjustment FA

Run `python3 -B scripts/probe_cps1_adjust5.py /path/to/roms` and
`python3 -B scripts/probe_cps1_zero5.py /path/to/roms` using the same
local 5.00 and 5.02 drivers as above. The [host probe](../../../scripts/probe_cps1_adjust5.py)
feeds $FA and an unsigned byte through the queue at $D100. It calls
$025A in qtono2j or $0267 in megaman before each music pass. The command
uses a separate argument area at $D140 in qtono2j and the adjacent byte
in megaman. These are host queue commands, separate from the sequence
byte stream.

For each argument x from 0 to 255, then 0 again, compare the offset
at $D026 and the effective increment latched at $D028 against PlaybackClock.
The base at $D024 is $FF80 to exercise 16-bit wrap. All 514 pairs matched.

- The offset is replaced by floor(873 × x / 256). It ranges from 0 to 869.
- Music adds the offset to the current raw TEMPO modulo 65536.
  For example $FA 13 (decimal argument) adds 44. TEMPO 100 becomes 144.
- Changing the base with $05 leaves the adjustment in place. Sending
  $FA with argument 0 clears the adjustment.

The [paired track probe](../../../scripts/probe_cps1_zero5.py) also sends
1, 13 or 255 before the three-change sequence above. All 12 adjusted
runs matched 480 increments, 408 stream reads and 966 chip writes.
With argument 255 the initial effective increment is 969, greater than
a three-tick note (768 units). A slot still fetches only one timed
event per update. This also applies to the companion track without
zero waits. The [regression tests](../tempo-adjust5.test.mjs) cover
both stepping modes. The sweep verifies wrap at the increment latch,
not playback at every wrapped value. See [live delivery](#live-host-tempo-adjustment) for changes during a pass.

### Live host tempo adjustment

Run `python3 -B scripts/probe_cps1_live_adjust5.py /path/to/roms` with
qtono2j and megaman. The [probe](../../../scripts/probe_cps1_live_adjust5.py)
leaves the original reset vector, timer interrupts, queue service and
music loop running. It supplies two synthetic streams at $7000 and $7040
and initializes the FM1 and OKI1 music slots in RAM. Pass 0 is the first
pass with both streams. The host is simulated by inserting command pairs
at the queue write pointer. No host handler is called directly.

| Queue insertion | Argument | First pass using the new offset |
| --- | --- | --- |
| Pass 3, FM1 copies the increment to $D020 | 13 | 4 |
| Pass 5, music increment latched at $D028 | 255 | 6 |
| Pass 9, music increment latched at $D028 | 0 | 10 |

At pass 3, OKI1 still copies the old increment even though its slot
follows FM1. Both slots see the replacement on pass 4. At raw tempo
100 both fetch notes on passes 0, 6, 7, 8, 9, 10, 11, 19 and 26 through
pass 32. At raw tempo 0 both fetch on 0, 6, 7, 8 and 9. Clearing the
offset leaves the next note pending for the rest of that window.

For each driver the [Code playback clock](audition-clock.js) comparison
matched 158 records at raw 100 and 138 at raw 0. These include 33 music
increments per run, copies to both slots, queue insertions, offset writes,
stream byte reads and YM2151 KC/KF/key writes. The comparison uses pass
numbers. It excludes CPU cycle offsets, OKI busy status and command bus
timing, multiple pending host commands and browser scheduling latency.

## Host bursts in 5.00 and 5.02

Run from the repository root with local qtono2j and megaman archives and MAME.

```sh
python3 -B scripts/probe_cps1_host_burst5.py "$ROM_DIR"
node --test scripts/cps1_host_burst5.test.mjs
```

The probe supplies synthetic port values and a private scratch table of original
effect records to the Z80 driver. It observes ring cursor writes, dequeued bytes
and music state every eight Timer B interrupts. The offline JS predictor
uses the Synth tempo, fade and effect priority implementations. All 16 runs
matched through IRQ 528, including 1,072 music snapshots. No 68000 game
logic, real sample completion or busy music tracks were simulated here.

- 5.00 accepts changes of the command byte at $F008, ignoring $FF. 5.02
  latches the first non-$FF command at $F00A and commits it on return to $FF.
  Holding the input active for FA/13, FA/255, F9/127 before idle delivered
  FA/13 and F9/127 on 5.00, only FA/13 on 5.02.
- With one idle IRQ after each command, the host loop consumed one pair at
  IRQ 2, 6, 10 and so on. For FA arguments 13, 255, 0 at offsets 0 through 7
  after the previous music pass, the next raw increment (base 100) was
  969/969/144/144/144/144/100/100 on 5.00 and
  969/144/144/144/144/100/100/100 on 5.02.
- The same eight blocks included F9/127, F8/255, F9/0, F8/1. Fade phase
  and direction matched after advancing once per host poll, including empty
  polls. With OKI status held at 15, each voice received priorities
  128, 127, 128, 255. The lower request left the previous selection intact.
- Starting on IRQ 1 at twice the drain rate, bursts of 125 through 130
  yielded 125, 126, 63, 64, 65 and 66 reads respectively. At 127 the write
  cursor caught the read cursor. Entries 64 through 127 went unread.
  This threshold depends on timing and starting occupancy.

The live Code API applies calls directly. Port handshakes and ring loss are
only modeled in the test. Reopen this investigation if adding a raw host
input API or if a song trace demonstrates a playback difference.
