# Research log · Sonic 2 final (Mega Drive)

Reviewed 2026-12-28. These are research references. No driver binaries, songs,
sample banks, extracted tables or code from these repositories ship here.
GitHub reported no SPDX license for these three repositories at review time.
Treat permissions as unconfirmed. New work here is BSD-3-Clause.

* Valley Bell and contributors, [SMPS rip conventions](https://github.com/sonicretro/smps-rips/blob/d7a49cb91932c99db013b880639f9d9eecb287a5/README.md).
  Extensions can be remapped. An optional four-hex-digit filename suffix gives the load address.
  [Driver metadata](https://github.com/sonicretro/smps-rips/tree/d7a49cb91932c99db013b880639f9d9eecb287a5/Z80/Sonic%20The%20Hedgehog%202)
  includes DefDrv.txt (Beta 4–8 and final), DefCFlag.txt (Beta 5–8 and final),
  Pointers.txt (banking, compression and revisions), config.ini (file associations).
  The directory listing has 31 top-level .sm2 names, three with a 1380 suffix.
  This is a filename survey, not playback verification.
* Sonic Retro contributors, [Z80 disassembly](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm).
  See lines 760–810, 850–864, 1153–1164 (events), 1808–2000 (header),
  2868–3002 (dispatch), cfClearPush and cfStopSpecialFM4 (unused commands),
  cfJumpTo through cfOpF9 (absolute pointers and residual register writes).
  Check conditional fixes before treating comments as evidence for retail behavior.
* Valley Bell, [SMPSPlay documentation](https://github.com/ValleyBell/SMPSPlay/blob/3753f04e604a5b2ab8e989067d67a5140e5a9f64/Readme.txt).
  Configurable high-level player, not a reference Z80 execution trace.
* Existing Tetorica [Square GB](../synth-square-gb-sd/) separates driver and analyzer.
  [FM2612](../synth/) shares the [YM2612 wrapper](../js/ym2612.js). Archive parsing
  reuses the local VGM Analyzer reader and CRC32.

Timing follow-up · [retail update and TempoWait](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L544-L619),
[duration storage](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L929-L957),
[initial accumulator](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L1802-L1824)
and [divider and tempo commands](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L3168-L3228).
The silent trace models duration changes only, with FixDriverBugs disabled.


## Header editor checks

The [editor](header_editor.js) uses the [music header parser](driver.js)
and the [clock](clock.js) described above. The displayed tick rate assumes
constant tempo at 60 updates/s. The [synthetic tests](header_editor.test.mjs)
check that the clock receives edited settings and that Source survives ZIP
reopening. For 31 locally supplied SM2 files, each editable field was moved
one step and restored individually. All 644 changes altered exactly one byte
and restored the original Hex text. This checks edit isolation and reversibility,
not Z80 playback equivalence.

## FM observations · Sonic Retro retail profile

- [Note update](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L821-L929)
- [Gate and software modulation](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L952-L1046)
- [Frequency write order](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L1089-L1115)
- [Pitch calibration](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L1384-L1409)
- [Pan and detune](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L3024-L3055)
- [Volume, hold, fill and transposition](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L3172-L3238)
- [Instrument loading](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L3300-L3456)
- [Modulation setup](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L3467-L3509)

Tetorica's [note names](driver.js) label the encoded event before
transposition. C0 for $81 is an editor convention. See [the parser](instructions.js)
and [round-trip tests](instructions.test.mjs). The [FM](fm.js) and [PSG](psg.js)
drivers use different pitch tables and offsets. A valid event byte alone
does not guarantee an in-range period after transposition.

Local check on Z80Drv_0925_Final.bin · Compare the 96 pitchWord results
against little-endian words starting at file offset 0x534. All 96 matched.
The formula uses a 7,670,454 Hz chip clock, divider 144 and rounded F-numbers.
This verifies the table only. Modulation phase, gate edges, TL overflow and
register ordering still need a matched Z80 capture.

## PSG observations · 0925 final

- [Hold, note fill and modulation](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L953-L1046)
- [Period table](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L1053-L1075)
- [Track update, pitch, envelope hold and mute](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L1122-L1381)
- [PSG volume delta](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L3241-L3246)
- [Noise and envelope selection](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L3602-L3625)
- [Envelope pointer order](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L3724-L3735)

Local input Z80Drv_0925_Final.bin (4,872 bytes, CRC32 75FB2442).
Read 70 little-endian period words from 0x359, including a final zero.
At 0x1029 read 13 little-endian envelope offsets in ID order. Compare each
stream through its first 0x80 with the corresponding LST_ENV entry in
PSG.lst (one-byte entry count, then length-prefixed name and data).
All 13 matched. ID 5 points to 0x108C and ID 6 to 0x107D, so physical
address order would swap them. The retail terminator stops further writes.
Only local tables are read. The driver code is never executed or distributed.
Playback uses the existing [Sega PSG wrapper](../js/segapsg.js).
Register timing and relative chip levels still need reference comparison.

## DAC observations · 0925 final

- [Rate calculation](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L310-L315)
- [Queued drum start](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L492-L534)
- [DPCM accumulator and DAC loop](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L645-L733)
- [Saved drum and duration](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L759-L815)
- [FM6 ownership](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L1882-L1939)
- [Sample mapping](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L3869-L3929)

Read the 16 delta bytes at 0x1B3 from the same checked local driver.
At 0x1233 seven four-byte entries hold a pointer and little-endian length.
All seven lengths matched the retail DAC files. At 0x124F the 17 pairs
(sample ID, delay) matched all rows of the local DefDrum.txt. Only the
user's sample data and tables are used at runtime.

Each byte advances an unsigned 8-bit accumulator twice, high nibble first,
starting at 128 per hit. Stream the results through YM2612 register $2A
with $2B enabled. The disassembly estimates 295 cycles per pair at delay 1
plus 26 per extra delay count. The local DAC.ini gives 288 base cycles.
The timed Z80 capture below supersedes the initial 295-cycle estimate.

## Local Z80 comparison

* Andre Weissflog, [chips/Z80](https://github.com/floooh/chips/blob/0949766ad765c7e1303d6539300f95d6515a2294/chips/z80.h)
  (zlib/libpng license, external test-only header). The [bus harness](../../scripts/smps_z80_reference.c)
  runs a user-supplied final driver (4,872 bytes, CRC32 75fb2442).
  The [comparison script](../../scripts/check_smps_reference.mjs) reports
  the first mismatching interrupt by file and category.
* Sonic Retro, [command queue](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L420),
  [FM event processing](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L820),
  [PSG processing](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L1080)
  and [volume processing](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L3172).

After two warm-up frames enqueue one ID ($81–$9F) at $1B89 per fresh run.
Use the driver's ID table at $11F5 to select bank and file. For compressed
entries check RAM at $1380 on the second accepted interrupt. The harness
asserts INT for 160 of every 59,659 cycles. It models bank writes but no
YM busy time or bus stalls. Loading may skip pulses. Use accepted interrupts
as the comparison clock, without inferring exact wall-clock timing.

Observed corrections in the final profile

* HOLD suppresses FM key-off but still sends key-on. Pitch starts at base
  plus detune before the next modulation update. A non-held rest resets
  the note-fill counter.
* E6 skips immediate FM TL refresh if the resulting volume has bit 7 set.
  Before VOICE the TL pointer and mask can both be zero. Read those four
  bytes from the validated local driver only when available.
* E6 also changes PSG volume. Extending a PSG rest with a duration alone
  does not send another mute. Held PSG notes write base pitch plus detune
  before modulation.

## DAC timing

2026-12-28 · [Reproduction and results](README.md#optional-local-z80-comparison).
The local bus harness counts z80_tick calls and marks reads of the sample
ID byte in the 17-entry table at $124F. This separates hits independently
of the JS clock, including adjacent repetitions of the same ID. A new lookup
starts a fresh comparison against the decoded local sample. Initialization
writes before the first lookup are excluded. Trigger order and IRQ numbers
are compared separately against the SM2 track.

For adjacent $2A writes in the same hit without an intervening IRQ, subtract
13 × (delay − 1) cycles from the observed interval. The residual was always
144 cycles, giving 288 per pair at delay 1. This agrees with the local
DAC.ini. For intervals crossing an IRQ, report the excess over the same
formula separately. Onset is measured from the accepted IRQ to the first
sample write, not from host playback or the analog output. Loading can
span multiple interrupt pulses. No fixed delay has been inferred from
these extrema. CPU timing here is specific to the simplified bus above.

## Estimating DAC stalls

2026-12-28 · [Renderer](dac.js) · [Clock](clock.js) · [Local check](../../scripts/check_smps_reference.mjs)

The Z80 can only feed the DAC while it is free to do so. Model the delay
once per accepted interrupt, keeping any unfinished inter-byte interval.
A new drum resets that interval. Neither case advances the sample during
the estimated pause. This affects DAC scheduling only.

To reproduce the calibration, use the local comparison above with 1,200
interrupts per entry. Use odd command IDs ($81, $83, …, $9F) to fit
ordinary least squares with an intercept. For every hit after IRQ 1 use
cycles from IRQ acceptance to first write. For every continued hit crossing
an IRQ use the excess over the uninterrupted interval. Exclude startup
from the onset fit because decompression can span many pulses.

Record the following predictors at the end of the corresponding JS update

* No tempo carry, active FM and PSG track counts, FM and PSG counts with
  an event this update, FM tracks with modulation enabled, keyed PSG
  tracks using an envelope.
* YM and PSG write counts during advance (exclude DAC streaming), DAC
  track event flag, new hit flag and the delay byte for a new hit or zero.

The rounded coefficients in estimateDACPause are empirical costs, not
instruction timings. Evaluate using 7,200 interrupts with even command IDs
held out. The check reports sums of absolute errors and observation counts
for each partition. It also renders a zero-stall control with identical
frame lengths and compares both sample counts to each transmitted hit,
including partial hits and startup. Across all 11,671 hits the total
absolute discrepancy dropped from 863,905 to 38,506 bytes. Remaining
errors include varying opcode costs and sample-grid rounding. Recalibrate
before using this approximation for another driver or timing profile.

## Shared FM6 and DAC output

2026-12-28 · [Z80 harness](../../scripts/smps_z80_reference.c) ·
[Comparison](../../scripts/check_smps_reference.mjs) ·
[Clock](clock.js) · [Synthetic cases](dac.test.mjs)

Use the same final revision and local inputs as the [IRQ comparison](README.md#optional-local-z80-comparison).
Collect port 0 $28 for channel code 6, port 0 $2B and port 1 channel
registers $32 through $B6 at stride four in one ordered list. Map JS
initialization to the first accepted IRQ. Keep $2A separate because
sample timing is approximate. This subset overlaps other trace counts.

* Startup keys off FM6 and fills its 24 operator registers with $FF.
  The six-FM case disables DAC before the second key-off. The DAC case
  repeats key-off, writes $FF to the four TL registers, routes both
  outputs and enables DAC. The player also centers $2A before enabling
  output. That centering is local initialization outside the comparison.
* Ordinary END did not switch modes in the observed runs. Command $98
  instead executed RESTORE at accepted IRQ 211. The isolated run wrote
  $00 to $2B. It still wrote 133 bytes to $2A afterward within that IRQ.
  Disconnecting the DAC from the output does not cancel those transfers.
* For each other command, queue it 40 nominal frames before $98 in a
  fresh process. Ignore the prelude and compare every $2B write through
  RESTORE. All 29 DAC predecessors restored $80. The six-FM predecessor
  ($9D) restored $00. The clock accepts a previousDAC flag for this
  boundary. These paired runs check only mode, not restored voices,
  subsequent song progress, or arbitration with effects.

## Combined bus order

2026-12-28 · [Clock](clock.js) · [Z80 harness](../../scripts/smps_z80_reference.c)
· [Comparison script](../../scripts/check_smps_reference.mjs) · [Reproduction](README.md#optional-local-z80-comparison)

For each of the 31 entries, retain the incoming order of all YM2612
data writes except DAC samples ($2A), interleaved with raw PSG bytes.
Use the selected register on the corresponding YM port. Do not sort,
deduplicate, mask unused bits or drop writes to unused operator addresses.
Compare startup plus the first update as IRQ 1, then compare the remaining
updates separately, stopping at END, RESTORE or IRQ 7,200. The combined
count equals 382,342 YM writes plus 217,453 PSG bytes.

The first six key-offs alternate FM channel banks by code (2,6,1,5,0,4).
Each register $30–$8F receives $FF on port 0 then port 1, including
unused addresses. Four PSG attenuation latches follow. After the FM6/DAC
selection there are six more key-offs. The last uses code zero when
FM6 is unassigned. The next three PSG bytes are $9F/$BF/$DF with three
tracks and $1F/$1F/$1F with none. Only zero and three PSG tracks occurred.
For synthetic one- and two-track headers the clock assumes missing slots
use the same zero latch. These cases still need an independent reference.

This compares logical data writes at interrupt resolution. It does not
test address-only bus transactions or the cycle of each write.

## FM voice editor

The [field map](voice.js) follows the 25-byte record consumed by
[commandFM and levels](fm.js) and the instrument loading reference above.
The GUI reuses Tetorica's [number controls](../synth/synth_controls.js)
and [operator envelope guides](../synth/synth_operator_envelope.js).
The graph is an editing aid. SMPS track attenuation still applies at playback.

Local round trip · For every fm/ file returned by createProject, toggle
bit zero of each decoded field and restore the initial value. Compare
all 25 bytes after each restoration. 7,686 comparisons passed across 31
files. [Synthetic checks](voice.test.mjs) also verify reserved bits and
distinct OP2 and OP3 YM2612 writes.

## PSG envelope editor

See the pinned PSG update and envelope links above. The [editor](psg_editor.js)
shares the [playback attenuation calculation](psg.js). Timing labels assume
the [60 Hz music update](clock.js), including frames without a tempo carry.
The preview assumes a constant track base and uninterrupted gate.

Local check · Read the 13 envelopes with readPSG from the 0925 driver.
Toggle the low bit of each delta and restore it through the editor. Compare
the entire parsed envelope after each restoration. All 421 checks passed.
One envelope includes a delta of 16, so editing must preserve values beyond
the visible attenuation range. [Synthetic tests](psg_editor.test.mjs) cover
byte wrap, clipping, hold and the resulting PSG writes.

## DAC sample editor

See the DAC research above. [Sample view](dac_editor.js) uses the same
[dacCycles](dac.js) interval as playback. Nominal rate is 3,579,545 divided
by the cycle count. [Solo audition](audio.js) calls initDAC, triggerDAC
and renderDAC without the music update. It omits estimated IRQ pauses.
The waveform depicts decoded PCM before chip output or volume scaling.

Local check · Read the final driver and seven user-supplied samples with
readDAC. Reset YM2612 WASM before each startDrum, render through completion,
and compare every $2A data write after the initialization byte to the PCM.
All 67,732 bytes matched across 17 drum assignments. Both output channels
varied for every drum. This checks the preview against decoded data, not
cycle timing against hardware. [Synthetic tests](dac_editor.test.mjs)
cover delays 1, 16 and 255, assignment isolation and draft validation.

## Track removal checks

This is an editor operation. The [control flow walker](instructions.js)
visits both loop edges, call targets and continuations. The [assembler](source.js)
relocates the remaining entries, branches and local voice bank.
[Regression tests](source.test.mjs) include shared entry labels, fall-through,
reusing a slot, draft protection and reopening a ZIP.

For each of 31 local SM2 files, start from the original separately for the
last FM and last PSG track when present. Compare each surviving track by
numbering reachable instructions in traversal order. Compare non-address
bytes, branch target indices, and fall-through indices except after RETURN,
RESTORE, END and JUMP. Compare the local FM bank byte for byte. All 61
removals passed across 487 remaining tracks. This verifies structure only.
Removing a track may remove global commands or change chip write timing.

## Sound effects · Sonic 2 final

Sonic Retro Z80 disassembly, same pinned revision and license caveat as above.
[Slot tables](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L747-L758),
[priority](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L1502-L1538),
[effect setup](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L2192-L2326),
[track end](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L3514-L3595).
[Pointer list](https://github.com/sonicretro/smps-rips/blob/d7a49cb91932c99db013b880639f9d9eecb287a5/Z80/Sonic%20The%20Hedgehog%202/Pointers.txt)
gives the retail ROM table offset.

The first four bytes are the little-endian FM bank pointer, duration divider
and channel count. Each six-byte record gives playback control ($80 in this
set), hardware selector, little-endian PC, signed transpose and attenuation.
$02/$04/$05 select FM3/4/5. $80/$A0/$C0 select PSG1/2/3. The driver also
maps $E0 to the PSG3 slot. It did not occur in these headers.

The [parser](sfx.js) estimates the first local payload address from pointers
within one payload length of the highest track PC, including an earlier
nonzero voice pointer. This assumes the highest entry is local and the
payload has no leading padding. A1 has a voice before code. EC references
two earlier PSG entries. Nine FM effects point to other files for voices.
PSG-only effects may have unused nonzero voice pointers.

Run locally from the repository root with your own inputs:

    node scripts/check_smps_sfx.mjs /path/to/SFX_Final /path/to/final-rom.zip

The optional second argument accepts a raw 1 MiB image or single-file ZIP.
For IDs $A0–$F0, compare the estimated base against the little-endian word
at $FEE91 + 2 × (ID − $A0), then compare all file bytes at $F0000 + base.
All 81 matched. The static walker found a reachable END for each of 118
entries (FM3/4/5 = 5/20/60, PSG1/2/3 = 2/4/27). This does not prove every
execution terminates. No reference data is bundled.

Accepted effects mark
the corresponding BGM slots overridden. At normal effect END the driver
marks the music track resting, clears its override and restores FM voice
settings or the saved PSG3 noise setting where applicable. Do not assume
immediate retrigger of the interrupted note. The silent inspector steps
individual tracks independently of the live player.

### Single-request playback

Rebuild the Z80 helper from `scripts/smps_z80_reference.c`, then run

    node scripts/check_smps_sfx.mjs /path/to/SFX_Final /path/to/final-rom.zip /path/to/helper

Keep the final driver and music folders beside SFX_Final. Each test starts
BGM $81 afresh and injects one request ($A0–$F0) at IRQ 30. The helper
records the dispatched table entry. From IRQ 30 through 600 inclusive,
81/81 dispatches matched, all effects ended, and 193,001 YM2612 (excluding
DAC data $2A) and PSG writes matched by interrupt, port, register, value
and order. This does not establish CPU cycle timing or audio equivalence.

Pinned Sonic Retro driver observations

- [Update order](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L411-L494).
  FM3–5 and PSG1–3 effects advance after music, even without a music tempo carry.
- [PSG index](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L1175-L1208).
  $A2, $B6 and $EE reach beyond the usual 70 entries. Live playback reads
  through index 79 from the supplied driver. Reopen the driver if a saved
  project only contains the standard pitch table.
- [Special requests](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L2116-L2175).
  With both files available, $B5 alternates starting at $CE. See the repeat tests below for subsequent requests.
- [Effect voice pointer](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L3270-L3304).
  FM effects use their own voice source during takeover.


### Repeated and overlapping effects

Rebuild the same helper and append `--overlap` to the single-request command.
On BGM $81 the 81 singles plus 249 additional cases matched dispatch and
841,250 writes total through IRQ 600. All effects ended. For every ID the
test repeats it, sends it after $EC, and sends $DA after it (IRQ 30 and 32).
Three 14-request runs use $B5, $DA and $E0 at five-interrupt intervals.
Three more pairs bracket the $E0 timeout at 59, 60 and 61 interrupts.

- [Request comparison](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L1497-L1545)
  uses one priority across all slots. Equal rank passes. A priority with
  bit 7 set does not replace the stored rank. The app reads the
  [priority bytes](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L3716-L3722)
  from the user's final driver at $0FD8. They are not saved in project ZIPs.
- [Ending an effect track](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L3527-L3540)
  clears priority even if another effect slot remains active.
- $B5 alternates $CE and $B5. $DA skips every second accepted request.
  $E0 raises transpose by one per repeat up to 11, resetting after 60
  interrupts since the last accepted request. See special requests above
  and the [transpose adjustment](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L2297-L2309).

### Multiple host requests

The [interrupt handler](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L420-L429)
checks three bytes at $1B89–$1B8B before music updates. The
[queue scan](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L1496-L1550)
skips empty slots and consumes the first SFX request even if priority
rejects it. Higher numbered slots stay pending. The host can overwrite
a pending byte or refill slot 0 before slot 2 runs. Assigning clicks to
free slots and warning when full are Tetorica UI choices.

Rebuild the helper and run

    node scripts/check_smps_sfx.mjs /path/to/SFX_Final /path/to/final-rom.zip /path/to/helper --overlap --queue

The helper accepts pairs of (ID + 256 × slot, IRQ). Port 6 records pending
nonzero bytes before host writes. Port 5 records actual dispatch. Compare
both streams and chip writes. For each of 81 IDs, test three occupied slots,
slots 1 and 2 with a hole, and slot 0 refill with slot 2 replacement.

With BGM $81, all 573 cases (330 previous plus 243 queue cases) matched
through IRQ 600, including 1,481,990 chip writes under the same exclusions.
All effects finished. This covers SFX requests during ordinary music.
Music changes, special commands and the 1-up restore path are separate cases.

### Music changes and 1UP

Rebuild the reference helper and add `--switch` to the queue command above.
Port 7 records the 1UP and fade flags and the six active SFX track bits.
Port 8 records global SFX priority. Observations are taken at IRQ entry,
before injecting host requests. Use the final driver with fixes disabled
when reading the [memory layout](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L176-L223).

- Start $81 and trigger $EC on IRQ 27. At IRQ 30 request each music ID
  $81–$9F in slot 0 alongside $DA and $A0 in slots 1 and 2.
  All 31 changes stopped active effects and cleared priority. The 30
  ordinary loads kept slot 1 for IRQ 31 and dropped slot 2.
  See [music startup](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L1667-L1725)
  and [queue preservation](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L2580-L2624).
- Repeat $98 with each of 81 IDs in slot 1. The jingle consumed the
  pending slot 1 silently. RESTORE on its 211th update (IRQ 240) brought
  back both saved requests. IRQs 241 and 242 consumed them silently.
  The $A0 probes at IRQs 80, 260 and 360 did not dispatch. IRQ 361 did.
  See the [SFX gate](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L2116-L2122),
  [restore](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L3086-L3159)
  and [fade counter](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L2724-L2746).

Both sweeps matched pending bytes and dispatch interrupts. The host model
tests only effect state across transitions. It does not verify the resumed
BGM audio, its track positions or the volume ramp. The browser identifies
the jingle from the final driver index and rip filename, so renamed files
or project ZIPs without the driver may not be recognized.

## Resuming music after 1UP

Run the [resume checker](../../scripts/check_smps_restore.mjs) from the
repository root with the rebuilt helper, final folder and local ROM.

    for irq in 2 30 100 180; do
      node scripts/check_smps_restore.mjs /path/to/final-folder /path/to/final-rom.zip /path/to/helper "$irq"
    done

For each non-jingle command, inject $98 at the requested interrupt.
Compare from RESTORE (request + 210) through request + 360 inclusive.
The checker requires identical (IRQ, port, register, value) order, excluding
YM2612 DAC sample data ($2A). It includes $2B output mode.

| Request IRQ | Playing | Already ended | Matching writes |
| --- | ---: | ---: | ---: |
| 2 | 30 | 0 | 38,723 |
| 30 | 30 | 0 | 38,654 |
| 100 | 30 | 0 | 39,436 |
| 180 | 29 | 1 | 39,232 |

All 119 playing cases matched. The held duration in $91 after interrupting
at IRQ 100 exposed a PSG envelope index lag. The driver reads envelope
data before suppressing volume writes on resting tracks. See
[PSG volume processing](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L1265-L1328).

[RESTORE](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L3086-L3164)
marks active tracks resting, reloads FM voices, mutes PSG and adds 40
attenuation units. The [fade](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L2724-L2791)
removes one unit on the first resumed update and every third update
thereafter. Drum triggers are suppressed until the fade clears.

### Repeated 1UP and DAC continuity

    for gap in 0 1 210 211 212 213 240 329 330 331; do
      node scripts/check_smps_restore.mjs /path/to/final-folder /path/to/final-rom.zip /path/to/helper 30 "$gap"
    done

Gap zero is the single-request control. Other values inject another $98
that many interrupts after the first. The [backup guard](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L1671-L1725)
keeps the first saved tracks while the jingle is playing. During fade-in
the [music reset](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L2580-L2625)
and RESTORE retain the remaining attenuation and fade delay separately.
The previous fade advances before the request. Gaps 211, 212 and 213
leave 2, 1 and 0 updates before the usual 121-update fade schedule.

Across 30 backgrounds and nine repeat timings, 351,490 non-sample writes
matched in order and IRQ from the final RESTORE through 150 updates later.
The separate $2A comparison runs the player at 53,267 Hz with a silent chip
sink. From 30 interrupts before the final RESTORE to 120 after (exclusive),
all 5,994 bytes of the last drum matched in order in each case. The driver
keeps writing even if $2B switches back to FM6. That does not imply the
drum remains audible on FM6. At the boundary the remaining byte count
differed by up to 11. IRQ cost is estimated. These checks do not establish
cycle accuracy, edited jingle timing or the full pre-RESTORE write order.

### DAC timing across RESTORE

2026-12-28 · [Clock](clock.js) · [Cycle estimates](dac.js) ·
[Renderer](audio.js) · [Local comparison](../../scripts/check_smps_restore.mjs)

Repeat the four single-request runs and nine nonzero gaps above. The
comparison now counts $2A writes per accepted IRQ and checks elapsed
periods during the tail. At 53,267 Hz the 119 single and 270 repeated
interruptions retained the same ordered DAC bytes and non-sample writes.

| Maximum absolute error in sample writes | Single | Repeat |
| --- | ---: | ---: |
| Remaining at entry to RESTORE | 4 | 4 |
| Writes during that IRQ alone | 1 | 5 |
| Cumulative position at any IRQ in the final drum | 29 | 22 |

Previously the first metric reached 11. Measuring only that boundary hid
a much larger error. The early return in advance skipped the stall during
the restore IRQ itself, allowing up to 150 extra writes in that IRQ at
request 30. Use the excess interval method from [DAC stalls](#estimating-dac-stalls).
With only the jingle DAC track waiting, stalls were about 2,160 cycles
with tempo carry and 2,450 without. At request 30, restoring four, five
or six active FM voices took roughly 39.6k, 47.4k or 54.6k cycles.
Estimate 9,600 fixed plus 7,500 per active FM and 110 per active PSG.
Ordinary fade steps add roughly 2,000 cycles to the usual fit.

For request 2, commands $81 and $8A had gaps of 119,325 and 119,322
cycles between accepted IRQs following the first resumed update. The
corresponding DAC stalls were 67,456 and 61,188 cycles. Count a gap over
1.5 times the 59,659-cycle pulse period as a missed pulse in the trace.
The renderer allows one extra period for an over-budget active DAC fade
update. For dense loads (150+ FM writes), the empirical estimate uses
355 cycles per FM write plus 400 per PSG write. These are aggregate
weights calibrated on the same cases, not device access costs. The
threshold and weights are provisional. There is no general model for
missed interrupts during loading or arbitrary edited songs.

## Sonic 1 retail · structural comparison (2026-12-29)

* Valley Bell and contributors, smps-rips d7a49cb91932c99db013b880639f9d9eecb287a5.
  Compare DefDrv.txt, DefCFlag.txt and config.ini in
  [Sonic 1](https://github.com/sonicretro/smps-rips/tree/d7a49cb91932c99db013b880639f9d9eecb287a5/68k/Sonic%20The%20Hedgehog)
  and [Sonic 2](https://github.com/sonicretro/smps-rips/tree/d7a49cb91932c99db013b880639f9d9eecb287a5/Z80/Sonic%20The%20Hedgehog%202).
* Sonic Retro contributors, s1disasm AS, [tempo delay](https://github.com/sonicretro/s1disasm/blob/8fb2443cb65388f7db07bd476db2fae8114a2a78/s1.sounddriver.asm#L1478-L1490),
  [special commands](https://github.com/sonicretro/s1disasm/blob/8fb2443cb65388f7db07bd476db2fae8114a2a78/s1.sounddriver.asm#L2175-L2193)
  and [relative branches](https://github.com/sonicretro/s1disasm/blob/8fb2443cb65388f7db07bd476db2fae8114a2a78/s1.sounddriver.asm#L2475-L2505).
  Research only. Redistribution rights unconfirmed. No external driver code or game assets included.

24 of 26 command definitions ($E0–$F9) share a category and byte length.
This does not establish equivalent execution. Sonic 1 $ED clears the push flag
(one byte), $EE stops special FM4. Only command length and track termination
are modeled here. The Sonic 2 profile consumes two and one bytes respectively.
Sonic 1 uses big-endian song-relative header offsets and signed branches based
on the last displacement byte. Sonic 2 uses absolute little-endian Z80 pointers.
Sonic 1 periodically delays track durations on timeout. Sonic 2 uses addition
and carry. The metadata also distinguishes modulation and instrument layout.
The nominal FM and PSG frequency table names match.

Run from the repository root with your local retail directory (excludes Proto):

    node scripts/check_smps_sonic1.mjs "/path/to/68k/Sonic The Hedgehog"

19 SMP files, 170 track descriptors. Static traversal per track found 90 jumps,
179 loops and 288 calls (shared addresses counted per track). Stepping reached
88 terminations including restore and 82 repeated PC/stack/loop-counter states.
These counts concern control flow only. No timing, audio or register comparison.

## Sonic 1 FM preview

Sonic Retro contributors, s1disasm AS (revision above). Follow the
[timeout before command dispatch](https://github.com/sonicretro/s1disasm/blob/8fb2443cb65388f7db07bd476db2fae8114a2a78/s1.sounddriver.asm#L163-L209),
[song setup](https://github.com/sonicretro/s1disasm/blob/8fb2443cb65388f7db07bd476db2fae8114a2a78/s1.sounddriver.asm#L764-L776)
and [tempo command](https://github.com/sonicretro/s1disasm/blob/8fb2443cb65388f7db07bd476db2fae8114a2a78/s1.sounddriver.asm#L2150-L2153).
The load call returns before track processing. Starting with frame one,
the driver decrements an unsigned byte. At zero, reload and cancel the
duration decrement. Zero periods wrap over 256 frames. EA resets both values.
[Held FM frames](https://github.com/sonicretro/s1disasm/blob/8fb2443cb65388f7db07bd476db2fae8114a2a78/s1.sounddriver.asm#L349-L361)
still update modulation and gate while durations are delayed.

[Voice loader, masks and register tables](https://github.com/sonicretro/s1disasm/blob/8fb2443cb65388f7db07bd476db2fae8114a2a78/s1.sounddriver.asm#L2221-L2356).
Preserve 25-byte records. Write each group at offsets 0,8,4,12, including TL,
then pan. Algorithm 4 attenuates the second and fourth stored TL bytes.
Subsequent volume changes update carriers only and skip byte overflow.

The local checker above now also runs each song until end/restore or 7200
nominal frames, whichever comes first. 19 files yielded 83,535 updates,
272 algorithm writes and 16,863 FM key-on writes including held events.
Every file issued key-ons. Synthetic tests exercise stereo WASM output.
See the [68000 comparison](#sonic-1-retail-68000-comparison) for coverage.
Startup writes, fades, PAL timing and SFX remain unverified. Standalone .smp files advance PSG and DAC tracks silently.

## Sonic 1 PSG and DAC

Local retail layout from [smps-rips metadata](https://github.com/sonicretro/smps-rips/tree/d7a49cb91932c99db013b880639f9d9eecb287a5/68k/Sonic%20The%20Hedgehog).
PSG.lst has a seven-byte LST_ENV signature, nine records and big-endian
lengths including the final $80 hold. Compare
[PSG update order](https://github.com/sonicretro/s1disasm/blob/8fb2443cb65388f7db07bd476db2fae8114a2a78/s1.sounddriver.asm#L1816-L1912)
and [tuning](https://github.com/sonicretro/s1disasm/blob/8fb2443cb65388f7db07bd476db2fae8114a2a78/s1.sounddriver.asm#L2050-L2063).
Dividers use rounded 3579545 / (32 × Hz) except index 69, zero in the tested ROM. The masked index can exceed
the 70 listed periods. SMP lacks the adjacent machine code read there.
See [adjacent reads](#sonic-1-adjacent-psg-reads) for the supported retail indices.

Pointers.txt describes the little-endian Z80 table at $D6. Only the
7110-byte retail image (CRC32 92ADFE73) is accepted as a fallback data
source. No binary executes. DAC.ini gives 301 base cycles plus 26 per
additional delay unit per two samples. The [measured intervals](#sonic-1-z80-dac-intervals) alternate.
Sonic 2 music IRQ stalls do not apply. DefDrum.txt maps $88–$8B to the third
sample with four delays. Keep the last speed for $83 per player as in
[DAC dispatch](https://github.com/sonicretro/s1disasm/blob/8fb2443cb65388f7db07bd476db2fae8114a2a78/s1.sounddriver.asm#L280-L325).
No PCM logo playback or prototype support.

Before modeling adjacent reads, the local checker produced 101,142 PSG writes
(including startup), 10,040,478 streamed DAC bytes at a synthetic 44.1 kHz
output rate and 31 skipped PSG pitches across 19 songs. The checker counts
writes with a silent sink and a 7200-frame cap per song. These are coverage
figures, not reference audio or register matches.

## Sonic 1 Project editing (2026-12-29)

Using the [same local retail input](#sonic-1-retail--structural-comparison-2026-12-29),
run the checker above to disassemble each song into labelled Source,
assemble it, export a Project ZIP in memory, reopen it and run the clock
on the restored project. All 19 original SMP byte arrays matched after
both assembly and ZIP import. The aggregate write counts above were unchanged.
Eight files had one additional byte after the complete 25-byte FM records.
Its purpose is unknown. Keep it verbatim after the last voice, including
when adding or removing a voice. Save it as trailingByte in the Sonic 1
manifest (tetorica-smps-sonic1-1).

Header offsets are unsigned big-endian. For CALL, JUMP and LOOP subtract
the file offset of the displacement's second byte from the target offset.
Reject results outside −32768…32767. Synthetic tests in sonic1.test.mjs
exercise forward and backward relocation, fixed-address editing, adding a
track, separate OP2/OP3 writes, and preservation of the extra byte.
Browser tests use generated data only. No original material is distributed.
This checks internal consistency, not independent hardware accuracy.

### Sonic 1 folder projects

Run `node scripts/check_smps_sonic1.mjs "<retail folder>"` from the repository
root with the [local retail layout](#sonic-1-retail--structural-comparison-2026-12-29).
All 19 SMP files matched byte for byte after one in-memory collection ZIP
round trip. The collection format `tetorica-smps-sonic1-game-1` stores the
optional trailing byte per song and the PSG/DAC banks once. This layout
is an editor choice. The check also verifies the selected song and excludes
DAC assignments from FM6 songs. PSG coverage was extended below.

## Sonic 1 regular effects

Sonic Retro contributors, s1disasm AS, revision
`8fb2443cb65388f7db07bd476db2fae8114a2a78`. Consulted the disassembly
for behavior only. No driver code or game effects are bundled.

- [Dispatch and channel assignments](https://github.com/sonicretro/s1disasm/blob/8fb2443cb65388f7db07bd476db2fae8114a2a78/s1.sounddriver.asm#L977-L1112).
  The standalone import convention places one regular header at offset zero.
  Read a big-endian voice offset, divider byte and track count. Each six-byte
  entry has control (supported subset $80), slot, big-endian track offset,
  signed transpose and attenuation. Both offsets use the effect header as
  origin. Require local tracks before the voice bank. Zero voice offset
  permits tracks without VOICE. The .sfx suffix is an app convention.
- [Update order](https://github.com/sonicretro/s1disasm/blob/8fb2443cb65388f7db07bd476db2fae8114a2a78/s1.sounddriver.asm#L235-L258)
  and [track end](https://github.com/sonicretro/s1disasm/blob/8fb2443cb65388f7db07bd476db2fae8114a2a78/s1.sounddriver.asm#L2489-L2566).
  Ordinary effects use FM3–5 and PSG1–3. Noise shares PSG3. Music advances
  under the override. Each finished effect track releases its own slot.

The local retail folder had no standalone .sfx files. Run
`node --test docs/synth-smps/sonic1.test.mjs` for generated two-track
fixtures, separate address spaces, slot release, branch and ZIP checks.
The FM3 test sound uses the project's synthetic FM probe. The browser test
checks import, stepping, preview and collection scope.

For the Japanese ROM, build the helper below and run:

```sh
node scripts/check_smps_sonic1_sfx.mjs "<retail SMP folder>" "<single ROM zip>" /tmp/smps68k
```

The browser and checker share [the extraction code](sonic1_sfx_rom.js).
Run `SMPS_SONIC1_ROM="<single ROM zip>" node scripts/check_smps_browser.mjs`
to exercise import, Project ZIP recovery and FM4 takeover with a synthetic song
in Chromium and WebKit. The optional input stays local.

The checker reads 48 regular effects in memory from the pointer table at
$78B44. The special pointer at $78C04 bounds the last regular effect and starts $D0.
One request enters $FFF00A before each scheduled update. Each trial compares
360 frames of ordered YM2612 and PSG writes, including empty frames.

- IDs $81, $82 and $86 each received every single effect at frame 30.
- $81 also received every ordered pair on frames 30 and 31. The other
  two tracks used all pairs of $A0, $A1, $AA, $AE and $BF.
- Each track received separate $A7 and $B5 repeat tests at 30, 31, 80 and 170.

All 2,504 regular trials matched (4,217,944 writes including music). This checks
frame boundaries, values and order, excluding within-frame timing, PCM
output, multiple requests within one frame and the special $D0 path.

- [Priorities](https://github.com/sonicretro/s1disasm/blob/8fb2443cb65388f7db07bd476db2fae8114a2a78/s1.sounddriver.asm#L123-L139) and [queue](https://github.com/sonicretro/s1disasm/blob/8fb2443cb65388f7db07bd476db2fae8114a2a78/s1.sounddriver.asm#L637-L672).
  $A0 passes without replacing priority. $BF uses $7F, $AA uses $68,
  $AE/$B1/$B3/$C0 use $60 and the rest use $70. Equal priority can replace.
  See dispatch above for ring alternation and [CLEAR PUSH](https://github.com/sonicretro/s1disasm/blob/8fb2443cb65388f7db07bd476db2fae8114a2a78/s1.sounddriver.asm#L2282).
- [FM level updates](https://github.com/sonicretro/s1disasm/blob/8fb2443cb65388f7db07bd476db2fae8114a2a78/s1.sounddriver.asm#L2383-L2436) use a different pointer after voice
  load. For regular SFX voice zero with cleared RAM, the carrier calculation
  uses offsets 21–24 from address zero. Only that case is modeled.
- [FM pitch](https://github.com/sonicretro/s1disasm/blob/8fb2443cb65388f7db07bd476db2fae8114a2a78/s1.sounddriver.asm#L397-L407) index 96 reads $532D beyond the table.
  [PSG pitch](https://github.com/sonicretro/s1disasm/blob/8fb2443cb65388f7db07bd476db2fae8114a2a78/s1.sounddriver.asm#L1859-L1887) indices 73 and 79 yield ten-bit values
  763 and 0. [Raw PSG volume](https://github.com/sonicretro/s1disasm/blob/8fb2443cb65388f7db07bd476db2fae8114a2a78/s1.sounddriver.asm#L1924-L1987) without an envelope adds
  $10 after combining latch and volume, allowing byte wraparound.

## Sonic 1 special FM4 effect

Use the regular checker above with `--special` to run just these comparisons.
The Japanese ROM has one special effect ($D0), one FM4 track and one FM
voice. The [special dispatcher](https://github.com/sonicretro/s1disasm/blob/8fb2443cb65388f7db07bd476db2fae8114a2a78/s1.sounddriver.asm#L1113-L1194) reserves FM4 and PSG3,
but this effect has no special PSG track. If a regular PSG3 effect is active
at dispatch the driver emits $1F and $3F from the final header channel
byte ($04). These are raw data writes, not a second special track.

[Update order](https://github.com/sonicretro/s1disasm/blob/8fb2443cb65388f7db07bd476db2fae8114a2a78/s1.sounddriver.asm#L235-L268) is music, regular effects, then special.
A regular FM4 effect masks special writes without freezing its duration.
[Regular end](https://github.com/sonicretro/s1disasm/blob/8fb2443cb65388f7db07bd476db2fae8114a2a78/s1.sounddriver.asm#L2490-L2566) restores the special voice if still active.
[Special end](https://github.com/sonicretro/s1disasm/blob/8fb2443cb65388f7db07bd476db2fae8114a2a78/s1.sounddriver.asm#L2287-L2308) restores music only when regular FM4 is free.
The global pointer used by [regular voice-zero TL updates](https://github.com/sonicretro/s1disasm/blob/8fb2443cb65388f7db07bd476db2fae8114a2a78/s1.sounddriver.asm#L2383-L2436)
aliases the special voice pointer. The latter persists after $EE.

On each of the three music IDs, request $D0 at frame 30 alone, twice
(30 and 31), with each regular effect at frame 31, 128 or 160, and in
reverse order at 30 and 31. All 582 trials matched (1,199,248 writes).
Combined with regular trials, 3,086 cases matched across 5,417,192 writes.
No claim of compatibility for arbitrary special PSG tracks or other ROMs.

## Sonic 1 adjacent PSG reads

The retail layout in Sonic Retro's s1disasm AS revision
`8fb2443cb65388f7db07bd476db2fae8114a2a78` places the 70-word
[period table and command dispatcher](https://github.com/sonicretro/s1disasm/blob/8fb2443cb65388f7db07bd476db2fae8114a2a78/s1.sounddriver.asm#L2056-L2130)
next to each other. [Note lookup and output](https://github.com/sonicretro/s1disasm/blob/8fb2443cb65388f7db07bd476db2fae8114a2a78/s1.sounddriver.asm#L1844-L1912)
use a seven-bit index, so a transposed note can read beyond the table.
Duration-only events reuse the previous frequency. Read a big-endian word
at $729CE + 2 × index. All five observed words have a clear sign bit.
Only the low ten bits affect the emitted tone after adding detune and
modulation. Zero here is a divider code and still produces both writes.

| Index | Address | Source of value | Divider before detune | Triggers |
|---|---|---|---:|---:|
| 70 | $72A5A | First instruction of CoordFlag | 69 | 16 |
| 75 | $72A64 | First word of E0 branch | 0 | 3 |
| 125 | $72AC8 | First word of F9 branch | 0 | 4 |
| 126 | $72ACA | F9 relative displacement | 922 | 4 |
| 127 | $72ACC | First instruction of cfPanningAMSFMS | 540 | 4 |

For 126 subtract $72ACA from the [F9 handler address $72E64](https://github.com/sonicretro/s1disasm/blob/8fb2443cb65388f7db07bd476db2fae8114a2a78/s1.sounddriver.asm#L2619-L2626).
Checked the inferred instruction encodings and branch destinations with
[Capstone 5.0.6](https://pypi.org/project/capstone/5.0.6/) in M68K 000 mode
as a one-off development check. No decoder dependency or driver binary
is shipped. This is a static derivation for this layout only. A different
build may move the handler. The later 68000 comparison below covers these triggers.

Run `node scripts/check_smps_sonic1.mjs "<retail folder>" --check-retail`
with PSG.lst. In 83,535 frames across 19 files, 03 and 11 used PSG3
noise (19 triggers), 05 and 11 used PSG1 (12 triggers). Counts include
two duration reuses at index 75. Skipped triggers fell from 31 to zero,
and PSG writes rose to 101,394 including initialization and volume updates.
The optional check locks these counts for this corpus. Unobserved indices
outside the normal table still mute and increment the skipped count.

## Sonic 1 modulation and key timing

Sonic Retro contributors, s1disasm AS, retail path. See
[FM event dispatch and modulation](https://github.com/sonicretro/s1disasm/blob/8fb2443cb65388f7db07bd476db2fae8114a2a78/s1.sounddriver.asm#L349-L551),
[FM key control](https://github.com/sonicretro/s1disasm/blob/8fb2443cb65388f7db07bd476db2fae8114a2a78/s1.sounddriver.asm#L1668-L1698),
[PSG update and volume](https://github.com/sonicretro/s1disasm/blob/8fb2443cb65388f7db07bd476db2fae8114a2a78/s1.sounddriver.asm#L1813-L1987)
and [F0 setup](https://github.com/sonicretro/s1disasm/blob/8fb2443cb65388f7db07bd476db2fae8114a2a78/s1.sounddriver.asm#L2471-L2487).

- A duration alone reuses the stored frequency. Detune applies at output.
  Hold skips FM key-off and counter reload, but the note still writes key-on.
  Explicit F0 clears the accumulated offset even on a held row.
- A normal rest reloads enabled modulation. The gate expiry frame skips the
  modulation step. Further frames can write FM pitch without a new key-on.
  PSG advances modulation and the envelope cursor but suppresses output at rest.
- Run `node --test docs/synth-smps/sonic1.test.mjs` for synthetic frame
  traces. The retail check above counts one pitch update per A0–A2 write
  across both ports. The corrected clock yields 70,922 pitch updates, including
  19,367 during key-off outside event frames. Key-off does not imply silence
  during release. The independent comparison below counts both pitch bytes.

## Sonic 1 retail 68000 comparison

Local-only test using the existing [Musashi CPU core](../../third_party/atari-audio/src/external/Musashi/m68k.h)
by Karl Stenerud, as adapted in atari-audio. It runs the original routine
from a user-supplied Japanese 512 KiB ROM (CRC32 AFE05EEE). No game data
is bundled. From the repository root with a C++17 compiler, zlib and unzip:

```sh
D=third_party/atari-audio/src/external/Musashi
c++ -std=c++17 -O2 -I"$D" scripts/smps_68k_reference.cpp "$D/m68k.cpp" "$D/m68kcpu.cpp" "$D/m68kops.cpp" -lz -o /tmp/smps68k
node scripts/check_smps_68k.mjs "<retail SMP folder>" "<single ROM zip>" /tmp/smps68k
```

Each ID $81–$93 starts with cleared RAM and a request at $FFF009.
Call UpdateMusic at $71B4C once for loading, then once per frame. Compare
all YM2612 port/register/value and PSG writes in order, including frames
without writes, up to 7,200 frames per song or the standalone player's end.
The checker verifies each SMP occurs in the ROM. No resynchronization.
Bus and DAC status always report ready. This measures frame timing only,
excluding initialization, Z80 DAC streaming, previous BGM, SFX and PAL.

Observed 83,535 frames with zero mismatches across 292,826 writes
(41,736 key, 141,844 frequency, 7,985 other YM2612 and 101,261 PSG).
The structural checker also counts startup writes. Its key-on count
excludes key-offs.

Three details explain timing and register differences beyond the PSG
divider correction. The [loader returns early](https://github.com/sonicretro/s1disasm/blob/8fb2443cb65388f7db07bd476db2fae8114a2a78/s1.sounddriver.asm#L937-L962),
so the first track update already decrements tempo. The
[DAC call path](https://github.com/sonicretro/s1disasm/blob/8fb2443cb65388f7db07bd476db2fae8114a2a78/s1.sounddriver.asm#L203-L220)
has one fewer return address than FM. [F2](https://github.com/sonicretro/s1disasm/blob/8fb2443cb65388f7db07bd476db2fae8114a2a78/s1.sounddriver.asm#L2489-L2564)
therefore ends that entire update on DAC. Finally the
[E4 DAC mode write](https://github.com/sonicretro/s1disasm/blob/8fb2443cb65388f7db07bd476db2fae8114a2a78/s1.sounddriver.asm#L2166-L2184)
is conditional on a bug fix absent from this ROM.

## Sonic 1 Z80 DAC intervals

The [local test helper](../../scripts/smps_sonic1_z80.c) uses Andre Weissflog's
[chips Z80](https://github.com/floooh/chips/blob/0949766ad765c7e1303d6539300f95d6515a2294/chips/z80.h)
(zlib/libpng license, test only). It runs the supplied 7,110-byte Z80Drv.bin
(CRC32 92ADFE73) in isolated RAM. The [68000 dispatch](https://github.com/sonicretro/s1disasm/blob/8fb2443cb65388f7db07bd476db2fae8114a2a78/s1.sounddriver.asm#L306-L345)
selects a sample via $1FFF and retunes $83 via $EA for $88–$8B.
The helper records YM2612 $2A bus writes in a pipe. No sample bytes
or driver binaries are stored in the test suite.

From the repository root with zlib and the pinned external header:

```sh
cc -O2 -I"<directory containing z80.h>" scripts/smps_sonic1_z80.c -lz -o /tmp/smps1z
node scripts/check_smps_sonic1_dac.mjs "<retail SMP folder>" /tmp/smps1z
```

| Event | Writes | High to low nibble (cycles) | Low to next high (cycles) |
| --- | ---: | ---: | ---: |
| $81 | 1700 | 398 | 475 |
| $82 | 3808 | 112 | 189 |
| $83 | 8236 | 450 | 527 |
| $88 | 8236 | 333 | 410 |
| $89 | 8236 | 372 | 449 |
| $8A | 8236 | 463 | 540 |
| $8B | 8236 | 476 | 553 |

The second interval is 77 cycles longer. Around the existing mean this
gives offsets of −38.5 and +38.5 cycles. Measured from the request, all 46,688
writes matched in time and value at Z80 cycle resolution. At 44.1 and
48 kHz each write landed on the first output sample at or after the
reference cycle, including across 257-sample chunks.

### Sonic 1 DAC request timing

The [comparison script](../../scripts/check_smps_sonic1_dac.mjs) also runs
184 two-request probes at cycle resolution. Each probe compares all writes
through 3,500 cycles after the second request without shifting either trace.

- 21 idle phases (first request at cycles 10,000–10,020). The first write
  takes 410–430 cycles. Idle polls occur at cycle 5 modulo 21 relative to
  the helper's reset. The browser uses that phase at the sequence origin.
- 147 playing cases (7 × 7 drum pairs at three offsets). A request 153
  cycles before the next high nibble replaces it with a new high nibble
  292 cycles later than originally scheduled. One cycle later misses the
  check and both original nibbles play. For $82 requested at 10,000,
  a second request at +559 yields the replacement at +1,004. At +560 it
  arrives at +1,305.
- Four early writes to the mailbox ($81 then $82 at +1, +2, +29, +30).
  The first replaces the request, the middle two are cleared during
  dispatch, and the last takes effect after the first byte.
- Twelve end cases ($81 and $82). The final check can still dispatch a
  request. The first idle poll follows 75 cycles later, then every 21.

All 184 probes matched. These timings start at the RAM write. They do
not measure the 68000 instruction offset within a frame, Z80 stalls
during bus ownership changes, the real boot phase or analog output.

### Sonic 1 68000 bus requests

Rebuild the [68000 helper](../../scripts/smps_68k_reference.cpp) and run
the [same comparison](#sonic-1-retail-68000-comparison). The checker now
runs a second pass with `--bus`. It sums the cycles returned by
[Musashi Execute](../../third_party/atari-audio/src/external/Musashi/m68k.cpp)
for one instruction at a time. Timestamps are instruction completion offsets
from UpdateMusic entry, in **68000 cycles**, not Z80 cycles. The helper
records $A11100 (bus request), $A01FFF (DAC mailbox) and $A000EA (speed).
The driver-side [dispatch](https://github.com/sonicretro/s1disasm/blob/8fb2443cb65388f7db07bd476db2fae8114a2a78/s1.sounddriver.asm#L306-L345)
and [DAC return path](https://github.com/sonicretro/s1disasm/blob/8fb2443cb65388f7db07bd476db2fae8114a2a78/s1.sounddriver.asm#L203-L220)
are useful for interpreting the trace.

| Measurement | Count | Min | Median | P95 | Max |
| --- | ---: | ---: | ---: | ---: | ---: |
| Bus request to release | 83,526 | 1,118 | 3,432 | 6,868 | 57,452 |
| Entry to DAC mailbox write | 4,040 | 568 | 620 | 860 | 1,126 |
| Mailbox write to release | 4,040 | 1,442 | 7,118 | 11,338 | 56,470 |

Quantiles use sorted index floor(count × fraction). All 83,535 calls
asserted the request at cycle 20. Nine returned via DAC F2 without clearing
it inside the routine. They have no measured duration and are excluded from
the first row. The JS player matched every request frame, sample ID and
all 392 speed changes. The remaining work after a mailbox write varies
substantially, so the idle polling delay alone cannot predict DAC onset.

Bus grants and YM readiness are immediate in this model. The helper does
not execute the caller or Z80 concurrently. These are requested intervals,
not measured hardware stalls. The browser uses the variable estimate below.

### Sonic 1 isolated Z80 holds

Build both helpers above, then run the optional timing comparison:

```sh
node scripts/check_smps_68k.mjs "<retail SMP folder>" "<single ROM zip>" /tmp/smps68k 7200 /tmp/smps1z
```

The [checker](../../scripts/check_smps_68k.mjs) maps each 68000 offset
to the first Z80 clock at or after it, using ceil(offset × 7 / 15).
See MAME's [NTSC 68000](https://github.com/mamedev/mame/blob/master/src/mame/sega/megadriv.cpp#L710)
and [Z80](https://github.com/mamedev/mame/blob/master/src/mame/sega/megadriv.cpp#L796)
clock divisors. Each independent test places UpdateMusic entry at Z80
cycle 10,500. The [Z80 helper](../../scripts/smps_sonic1_z80.c) skips ticks
from 10,510 inclusive to release exclusive. RAM remains writable during
the hold. Each control uses identical inputs with no skipped ticks.

| Extra Z80 cycles to next $2A write | Windows | Min | Median | P95 | Max |
| --- | ---: | ---: | ---: | ---: | ---: |
| Idle, inject $82 at the observed mailbox offset | 4,040 | 687 | 3,324 | 5,298 | 26,349 |
| Playing $81 from cycle 10,000, no new request | 83,526 | 522 | 1,601 | 3,205 | 26,811 |

The first case includes the change in idle poll phase. The second puts
each hold between the first two writes, delaying the second by exactly
the skipped cycles. The nine open intervals have no assumed release.
All 3,140 distinct probes including controls matched the JS renderer's
next write with the measured pause supplied explicitly. Repeated windows
count toward the quantiles. The two rows are separate experiments, not
additive delays or a continuous song trace. Real grant timing, CPU phase
and other bus users remain unmeasured.

### Sonic 1 browser DAC pause

The [music clock](clock.js) counts commands ($E0 and above), FM voice
loads ($EF), and chip writes. [estimateSonic1Hold](dac.js) combines these
with per-track state after each update. The renderer holds the previous
DAC value or freezes the idle poll phase for that interval. The original
Sonic 2 IRQ estimate and standalone drum preview are unchanged.

Coefficients are a least-squares fit in 68000 cycles using closed windows
from IDs $81–$8C, one row per frame, including a constant term. Each
additive term in the function is one feature (FM key-on subtracts 335
from the 457 event term). Coefficients were rounded to integers before
conversion to Z80 cycles. They describe correlated costs, not instruction
timings. IDs $8D–$93 were excluded from fitting but inspected during
model selection. No song-specific timings are shipped.

Run the [68000 comparison](#sonic-1-retail-68000-comparison) to report
absolute errors per file against round((release − assertion) × 7 / 15).

| Frames | Count | Median | P95 | Max (Z80 cycles) |
| --- | ---: | ---: | ---: | ---: |
| All closed intervals | 83,526 | 22 | 101 | 1,652 |
| Seven comparison songs | 16,894 | 15 | 88 | 1,427 |
| DAC request frames across all songs | 4,040 | 65 | 242 | 1,427 |

This checks the pause duration only. The renderer places the pause at
the frame boundary, without the first 20 cycles before assertion. It
does not simulate arbitration, concurrent instruction timing or an
sub-frame release after DAC F2. The one-frame cap is a rendering guard.

## Sonic 1 startup, VBlank and 1UP

Rebuild the [68000 helper](#sonic-1-retail-68000-comparison) and run
the [transition checker](../../scripts/check_smps_sonic1_transitions.mjs)
with the same local Japanese ROM (CRC32 AFE05EEE) and numbered SMP files.
See also the annotated [driver dispatch](https://github.com/sonicretro/s1disasm/blob/8fb2443cb65388f7db07bd476db2fae8114a2a78/s1.sounddriver.asm#L149-L198)
and [restore handler](https://github.com/sonicretro/s1disasm/blob/8fb2443cb65388f7db07bd476db2fae8114a2a78/s1.sounddriver.asm#L2166-L2226).

```sh
node scripts/check_smps_sonic1_transitions.mjs "<retail SMP folder>" "<single ROM zip>" /tmp/smps68k
```

- Startup here begins with a music request in cleared RAM. It excludes
  console boot. The 68000 silences 24 operator TLs across both ports.
  Loading a DAC song gives 49 writes. The comparison separately checks
  and excludes the renderer’s two DAC priming writes ($2A and $2B).
- For IDs $81–$93, enter vector $78 with $FFF62A = 6 and follow it
  through RTE. With $FFFFF8 bit 6 clear (7,200 updates per entry) or
  set (360 updates), each interrupt calls $71B4C once. Writes match
  direct calls at equal update counts. The flag adds 17,940 emulated
  68000 cycles before entry. No extra music tick was observed here.
  This does not establish timing for a PAL release or other callers.
  Browser playback still uses nominal 60 Hz.
- On load and nine DAC END ($F2) returns the bus remains requested
  through RTE. The next tested interrupt releases it before UpdateMusic.
  Model a full-frame Z80 hold on cue load and DAC END while YM/PSG run.
  Forcing one or two additional busy reads at $A11100 shifts subsequent
  timestamps by 30 or 60 CPU cycles (282,446 comparisons). This measures
  polling cost. Actual grant latency and concurrent DAC sample timing
  during restore remain unmeasured.
- Request $88 at offsets 1, 5, 13, 30, 60 and 103 in each of the other
  18 songs. The tempo countdown advances before saving the tracks.
  The load consumes one update. Restoration starts at offset +211
  without an extra $2B write. Check through the fade or song end.
  All 108 cases plus standalone cue startup matched in order and by
  update (51,446 comparisons, 197,789 YM/PSG writes). This is a
  register comparison, not a waveform or cycle-exact hardware test.

## Sonic 3 retail header survey

The local [smps-rips retail directory](https://github.com/sonicretro/smps-rips/tree/d7a49cb91932c99db013b880639f9d9eecb287a5/Z80/Sonic%20The%20Hedgehog%203)
at d7a49cb91932c99db013b880639f9d9eecb287a5 was used for structural checks only.
See [file naming](https://github.com/sonicretro/smps-rips/blob/d7a49cb91932c99db013b880639f9d9eecb287a5/README.md),
[Pointers.txt](https://github.com/sonicretro/smps-rips/blob/d7a49cb91932c99db013b880639f9d9eecb287a5/Z80/Sonic%20The%20Hedgehog%203/Pointers.txt)
and [config.ini](https://github.com/sonicretro/smps-rips/blob/d7a49cb91932c99db013b880639f9d9eecb287a5/Z80/Sonic%20The%20Hedgehog%203/config.ini).
No rip assets or driver code are included.

Run `node scripts/check_smps_sonic3_headers.mjs "<retail Sonic 3 folder>"`
on the local folder with original filenames and .org companions. The checker
reuses only the little-endian track header reader. It does not execute music.

- All 50 retail .s3k files have in-file track starts. 39 FM pointers address
  the song itself and 11 point at $17D8. The separate 875-byte bank matches
  the driver at that offset (35 slots at 25 bytes each).
- 11 names specify a base explicitly. With those overrides, 49 bases match
  the pointer list at $161A. For ID $0D the raw .org header points before
  its own $9345 start. The regular .s3k preserves the header and suffix
  but inserts 630 bytes in between. Its inferred base is $90CF.
- Keep private and global voice references distinct. Check DefCFlag.txt
  (including $EF), Modulat.lst, PSG.lst and DAC.ini before enabling playback.
  Prototype files and Sonic & Knuckles are outside this check.

## Sonic 3 retail commands, voices and modulation

This is an analysis module, not yet a playback profile. The survey above
and the following checks use the same local snapshot. Compare the rip's
[Sonic 2 flags](https://github.com/sonicretro/smps-rips/blob/d7a49cb91932c99db013b880639f9d9eecb287a5/Z80/Sonic%20The%20Hedgehog%202/DefCFlag.txt)
with the [Sonic 3 flags](https://github.com/sonicretro/smps-rips/blob/d7a49cb91932c99db013b880639f9d9eecb287a5/Z80/Sonic%20The%20Hedgehog%203/DefCFlag.txt)
and [driver definitions](https://github.com/sonicretro/smps-rips/blob/d7a49cb91932c99db013b880639f9d9eecb287a5/Z80/Sonic%20The%20Hedgehog%203/DefDrv.txt).
The definition files are labeled Sonic & Knuckles. Treat their names as
hints. The probes below use the retail Sonic 3 Z80Drv.bin (7,168 bytes,
CRC32 60294DC3), not the prototype or Z80Drv_extractmod.bin.
No game binary is a build dependency.

### Command differences

Lengths include the command. These are decoding rules, not claims that
each handler's hardware side effects have been reproduced. The retail
dispatch tables start at $0BDF and $0C1F.

| Byte | Sonic 2 | Sonic 3 | Length in Sonic 3 |
| --- | --- | --- | --- |
| E0, E1 | Pan, detune | Pan, detune | 2 |
| E2, E3 | Communication, return | Fade request, mute and end | 2, 1 |
| E4, E5 | Restore, divider | Absolute and paired levels | 2, 3 |
| E6, E7, E8 | FM level, hold, fill | FM level, hold, scaled fill | 2, 1, 2 |
| E9, EA, EB | Transpose, tempo, divider | Rev, DAC, loop exit | 1, 2, 4 |
| EC, ED, EE | PSG level, unused, unused | PSG level, set transpose, YM write | 2, 2, 3 |
| EF | FM voice | Voice or two-argument selection | 2 or 3 |
| F0, F1 | Modulation, enable | Modulation, paired envelope | 5, 3 |
| F2, F3 | End, PSG noise | End, PSG noise | 1, 2 |
| F4, F5 | Disable modulation, PSG envelope | Modulation envelope, PSG envelope | 2, 2 |
| F6–F8 | Jump, loop, call | Same little-endian target layout | 3, 5, 3 |
| F9 | Sound off | Return | 1 |
| FA–FC | — | Clear modulation bit 7, add transpose, continuous SFX | 1, 2, 3 |
| FD–FF | — | Raw frequency mode, special FM3, meta | 2, 5, variable |

FF subcommands 00–07 use 3, 3, 3, 5 + payload length, 3, 6, 4 and 2
bytes respectively. Other subcommands are rejected. RAW mode decoding,
special FM3 and SFX handling need separate execution tests.

### Local checks

Use the same test-only [chips Z80 header](https://github.com/floooh/chips/blob/0949766ad765c7e1303d6539300f95d6515a2294/chips/z80.h)
as the Sonic 1 tests. The helper reads the local image from stdin.

```sh
cc -O2 -I"<directory containing z80.h>" scripts/smps_sonic3_probe.c -lz -o /tmp/s3check
node scripts/check_smps_sonic3_headers.mjs "<retail Sonic 3 folder>"
node scripts/check_smps_sonic3.mjs "<retail Sonic 3 folder>" /tmp/s3check
```

- [Static traversal](../../scripts/check_smps_sonic3.mjs) marks each
  address and raw mode once per track. Both branch paths and call
  continuations count, even when not taken at runtime. 50 files yielded
  59,902 rows and 21 distinct command bytes. No song playback is implied.
- 991 FM selections include 357 shared and 634 with a local base.
  One of the latter (ID $20, FM4, voice 45) points to $A8E5, within ID
  $21 in the same bank according to $0B48. The [isolated FM test](#sonic-3-isolated-fm-updates)
  reaches this address twice. The intent remains unknown. Never
  default to voice 0. The checker provides the explicit bank resolver.
- [Z80 probes](../../scripts/smps_sonic3_probe.c) enter $0D10 and stop at
  $04B6 before YM programming. All 128 low indices and 128 high-bit
  selections with a synthetic song header gave base + 25 × index.
  The high-bit form reads a second byte selecting a song from $161A
  without switching banks here. No such FM form appeared in this scan.
- F1 selects the first argument on PSG and second on FM. F4 sets one
  index. FA clears bit 7, so it does not clear an ordinary envelope ID.
  The first two Modulat.lst labels are swapped relative to the pointer
  order. Use IDs 1–8 from $130E. The scan encountered 1, 2, 4, 6, 7, 8.
- Enter $03C6 with base pitch $0400 for up to 128 calls per envelope.
  [The independent stepper](sonic3.js) matched 569 return values including
  skipped writes. Signed offsets are added to the base, with 16-bit wrap.
  $81 and $83 suppress the write. $82 and $84 take their argument from
  low Z80 RAM at index + 1, **not** the following table byte. Two synthetic
  probes separate these values. Some jumps therefore read beyond the
  extracted envelope. Without the matching memory image the stepper
  stops with an error. Live RAM changes and full note timing remain open.

### Sonic 3 isolated FM updates

[FM stepper](sonic3_fm.js) · [Comparison](../../scripts/check_smps_sonic3_fm.mjs) ·
[Reference harness](../../scripts/smps_sonic3_fm.c) ·
[Pointer notes](https://github.com/sonicretro/smps-rips/blob/d7a49cb91932c99db013b880639f9d9eecb287a5/Z80/Sonic%20The%20Hedgehog%203/Pointers.txt) ·
[Test-only chips Z80 header](https://github.com/floooh/chips/blob/0949766ad765c7e1303d6539300f95d6515a2294/chips/z80.h)

Use a local retail folder and place the pinned header in /tmp.

```sh
cc -O2 -I/tmp scripts/smps_sonic3_fm.c -lz -o /tmp/s3fm
node scripts/check_smps_sonic3_fm.mjs "$SONIC3_FOLDER" /tmp/s3fm
```

- Run Z80Drv.bin (CRC32 60294DC3) at $01E6 with one synthetic track
  block at $1C70, wait 1 and pan $C0. Retain RAM across calls. Overlay
  the current file last in its reconstructed bank to handle overlapping
  extracts. Reject missing or ambiguous external voice spans in JS.
- Compare through stop or 7,200 calls per track. All 251 FM tracks
  across 50 files matched for 1,540,867 updates, 2,423,149 ordered
  YM2612 writes (port, register, value), 3,948 voice addresses at
  $04B6, and next PC or stop after each update. ID $20 FM4 fetched
  $A8E5 twice in this mapping. This does not establish musical intent.
- IDs $07 and $08 FM1 exposed a REST followed by HOLD difference.
  Without HOLD, the event clears speed and the low bend byte. REST
  skips the modulation restart at $039B. HOLD keeps the resulting state.
  A synthetic regression covers the first held and next fresh attack.
- Scope is FM update calls. Global tempo and fade requests have no host
  here. CPU cycle spacing, other tracks, SFX, live bank switches, DAC
  and PSG remain outside this comparison. No driver or song is bundled.

### Sonic 3 isolated PSG updates

Reuse the [FM harness and pinned Z80 dependency](#sonic-3-isolated-fm-updates).
Rebuild the helper and add the optional final argument:

```sh
node scripts/check_smps_sonic3_fm.mjs "$SONIC3_FOLDER" /tmp/s3fm psg
```

The reference enters $01E6 with IX at $1D60 and the six bytes of one
PSG header copied into track offsets 3–8, as at $066F. Bit 7 of the
channel selector dispatches to $0F9C. The JS [stepper](sonic3_fm.js)
shares duration, branch and pitch modulation logic with FM. It reads the
period table at $0A88 and the 39 envelope pointers at $1387 from the
user's driver. No extracted table is shipped.

- Compared 50 files, 150 tracks, 590,267 calls and 1,551,231 ordered
  writes to $7F11, including 33 bytes with high nibble $E (noise
  control). Every call matched on bytes and next PC or stop, through
  track end or 7,200 calls. This measures driver updates, not wall time.
- $F3 silences PSG3 before changing noise mode. A nonzero argument
  redirects attenuation to noise while period writes still target tone.
  Zero silences noise and restores tone routing. REST can leave period
  updates running without a level write.
- At $1012, envelope $81 holds the previous level and $83 issues mute.
  The loop path at $102C uses low memory indexed by cursor + 1.
  [Synthetic tests](sonic3.test.mjs) distinguish hold, mute and noise routing.
- Isolated calls omit cross-track conflicts, hardware mixing and real
  scheduling. These results do not establish full-song playback support.

### Sonic 3 isolated DAC requests and sample timing

Use the [pinned Z80 header and retail folder](#sonic-3-isolated-fm-updates).
[Pointer notes](https://github.com/sonicretro/smps-rips/blob/d7a49cb91932c99db013b880639f9d9eecb287a5/Z80/Sonic%20The%20Hedgehog%203/Pointers.txt)
identify the drum pointer table at $8000. No extracted samples are required.

```sh
cc -O2 -I/tmp scripts/smps_sonic3_fm.c -lz -o /tmp/s3fm
node scripts/check_smps_sonic3_fm.mjs "$SONIC3_FOLDER" /tmp/s3fm dac
cc -O2 -I/tmp scripts/smps_sonic3_dac.c -lz -o /tmp/s3dac
node scripts/check_smps_sonic3_dac.mjs "$SONIC3_FOLDER" /tmp/s3dac
```

- [Track comparison](../../scripts/check_smps_sonic3_fm.mjs) enters
  $0B7A with IX at $1C40. Across 50 DAC tracks (stop or 7,200 calls),
  312,265 updates matched on PC or stop, 50,489 YM writes and 25,074
  ordered requests to $1C30. Duration alone repeats the last drum.
  REST skips the request. The usual hit keys off FM6 and clears $27
  before sending the low seven bits of the drum byte.
- [Sample harness](../../scripts/smps_sonic3_dac.c) starts at $1072
  with request 1 pending and synthetic pointers to 16 bytes. High
  nibbles ascend and low nibbles descend to exercise every delta in
  both positions. With initial level 128, nibble $8 adds $80 modulo
  256. [All 256 rates](../../scripts/check_smps_sonic3_dac.mjs) matched
  [the JS model](sonic3_dac.js) for all 8,704 register, value and
  cycle triples including DAC enable and disable.
- Count from the poll fetch as cycle zero. Let n be the unsigned
  delay byte, with zero meaning 256. Enable at 91, first high nibble
  at 460 + 13n, low after 97 + 13n, next high after 174 + 13n.
  Disable 161 cycles after the last low nibble. These intervals
  exclude interrupts, bus stalls, bank switching and overlapping
  requests. The two harnesses do not measure latency between a
  sequence tick and the actual poll.

### Sonic 3 DAC interrupts and retriggers

Rebuild and run the [DAC comparison above](#sonic-3-isolated-dac-requests-and-sample-timing).
The [reference harness](../../scripts/smps_sonic3_dac.c) asserts INT before
the selected Z80 cycle, holds through acknowledgement and executes the
retail IM1 handler at $0038. One fixture has no tracks enabled. The other
has a synthetic DAC track requesting a one-byte replacement. Writes to
$6000 consume CPU time but the synthetic bank remains mapped.

- Measured 2,427 and 3,328 cycles respectively from the interrupted
  instruction boundary to resumed fetch. These are fixture costs only.
  The [model](sonic3_dac.js) takes the cost from its caller. The handler
  leaves B at 1, shortening any remaining DJNZ wait.
- The [checker](../../scripts/check_smps_sonic3_dac.mjs) compares cycle,
  register and value for $2A and $2B only. All 1,108 cases matched,
  including every assertion cycle from 353 to 740 for rate 4, and
  boundary probes at rates 1, 20 and 0. Each reference run checks one
  acknowledgement and an empty request latch at DAC disable.
- At rate 4 the first low nibble is written at 661. An interrupt asserted
  at 670 can replace the next byte. At 671 the read at $10D9 completes
  before service, so one more old byte plays. On the final byte the
  pending replacement can instead be cleared by sample completion.
- Scope is one IRQ from cycle 353 through 60 cycles past the last low
  nibble. Startup, late shutdown, repeated interrupts, real bank changes
  and handler costs with active FM and PSG tracks remain open.

### Sonic 3 combined music updates

Use the [retail folder and pinned Z80 header](#sonic-3-isolated-fm-updates).
[Reference harness](../../scripts/smps_sonic3_fm.c) ·
[Comparison](../../scripts/check_smps_sonic3_fm.mjs) ·
[Shared clock](sonic3_clock.js)

```sh
cc -O2 -I/tmp scripts/smps_sonic3_fm.c -lz -o /tmp/s3fm
node scripts/check_smps_sonic3_fm.mjs "$SONIC3_FOLDER" /tmp/s3fm all
```

- Load the header via $060E with HL and IY pointing to it and the FM
  table pointer installed. Run $0038 with retained RAM, fresh CPU
  registers, a fixed music bank, no external commands or SFX. Compare
  all nine active flags, active PCs and waits, tempo, accumulator,
  host request, voice addresses and ordered chip writes and DAC requests.
- $09B1 adds tempo to the accumulator. Carry increments all nine waits
  before the update. Waiting channels still run per-frame processing.
  $018F visits DAC first, then eight slots. PSG starts at $1D60,
  overwriting the extra FM header in ID $2B.
- DAC END unwinds past the remaining tracks in that pass. This accounts
  for differences in IDs $25, $27, $29, $2B, $31 and $32. ID $2A asks
  to restore previous music ($1C16 = $FF). Compare through that request
  (196 updates), without executing a restore from an empty backup.
- 49 × 7,200 + 196 = 352,996 updates. All matched, including 2,415,634
  YM writes, 1,549,358 PSG writes, 3,275 voice fetches and 21,584 DAC
  requests. The foreground DAC sample loop is outside these counts.
- Adding 13 cycles for IM1 entry to the handler body gave a maximum
  of 70,762 cycles. 16 passes exceeded a nominal 59,659-cycle interval
  (3.579545 MHz / 60). This is a scheduling diagnostic. The harness
  does not establish dropped hardware interrupts, bank contention,
  audible timing or foreground sample output between interrupts.

### Sonic 3 foreground DAC across music interrupts

Repeat the [combined check](#sonic-3-combined-music-updates) with a rebuilt
[Z80 harness](../../scripts/smps_sonic3_fm.c). Its [checker](../../scripts/check_smps_sonic3_fm.mjs)
also tests the [DAC model](sonic3_dac.js) against continuous CPU execution.

- Take RAM immediately before update zero of each song and before every
  over-budget pass. Five of the 16 long passes occur at zero, giving
  61 distinct windows. Restart the foreground at $1072 with sample 1.
  All IDs point to the same 1,024 synthetic bytes at rate 4. This tests
  timing and restart behavior, not sample identity.
- Assert INT at cycle 1,000 and every 59,659 cycles for four edges.
  Hold until acknowledged, omitting edges inside an active handler.
  This fixture policy skipped 16 edges. It does not establish whether
  hardware drops, queues or delays such requests. Bank selection is
  simulated by mapping music during IM1 and test data otherwise.
- Use the separate combined check's measured handler costs and the JS
  clock's requests. Compare foreground $2A/$2B writes before cycle
  239,636. All 54,736 cycles/registers/values matched across 228
  serviced interrupts including 48 requests. No absolute boot phase,
  real bus contention or full-song continuous output was tested.
- The model takes absolute assertion cycles for serviced interrupts.
  It conservatively requires a gap of at least 1,024 cycles after the
  preceding assertion plus cost. This guard excludes closely spaced
  interrupts during replacement startup and is not a driver constant.

### Sonic 3 DAC startup and overrun probes

Rebuild both the [isolated DAC](#sonic-3-isolated-dac-requests-and-sample-timing)
and [combined music](#sonic-3-combined-music-updates) helpers. The existing
[DPCM checker](../../scripts/check_smps_sonic3_dac.mjs) and
[combined checker](../../scripts/check_smps_sonic3_fm.mjs) include these tests.

- Relative to the first poll fetch, INT assertions at 0–130 can replace
  the initial ID. At 131–141 the replacement is lost between reading the
  ID at $1088 and setting the busy bit at $108A. At 142–352 the next
  request takes effect after one byte, except for the pointer hazard below.
  335 assertion positions × two request states × rates 1, 4, 20 and 0
  gave 2,680 exact write comparisons. This assumes the initial CPU
  state of the isolated helper, including disabled interrupts.
- In 40 additional rate-4 probes (181–200 with and without a request),
  the first external read outside the synthetic track was $8000 at
  181 and 200, $8200 at 182–188 and $8100 at 189–199. The model has
  decoded sample bytes only and explicitly rejects these 18 positions.
  The incorrect addresses depend on the probe mapping and CPU state.
- Compare the same 16 long passes with first INT at 520, during the
  low-nibble wait, then three edges spaced 59,659 cycles apart. Dropping
  busy edges gave 13,296 foreground writes. Holding INT until acknowledged
  gave 12,442. All times and values matched the respective reference
  runs. Timing changed in every pair. The model accepts an explicit
  held edge in this phase only. Neither fixture determines the console's
  interrupt pulse width, or how often these phases occur on hardware.

### Sonic 3 retail folder binding

The [folder reader](sonic3_folder.js) accepts relative path and File or
Uint8Array pairs from the [retail folder](#sonic-3-retail-header-survey).
The [combined comparison](#sonic-3-combined-music-updates) now uses this
reader. Only root songs and the named DAC subdirectory are consulted.

- Parse the filename's first two hexadecimal digits as ID $01–$32.
  The music map adds $80. The low nibble at driver offset $0B48 + ID
  minus one selects the bank. A voice crossing file boundaries must
  resolve uniquely in that bank. The shared table contains 35 voices.
- DAC.ini sections $81–$C4 map to latch requests $01–$44. In the local
  set 68 rates/paths reference 47 distinct files. Each file is read once.
  The rate belongs to the request, even when multiple requests share bytes.
- The 50-song check matched 352,996 updates. All 21,584 DAC requests
  resolved. This verifies reference availability and ordering. The
  foreground comparison still uses synthetic data. Actual DAC playback,
  project editing and ZIP persistence are not covered by this test.

### Sonic 3 browser preview

The [preview](sonic3_player.js) uses the [retail folder reader](#sonic-3-retail-folder-binding)
and [combined music clock](#sonic-3-combined-music-updates). A DAC request
starts a new uninterrupted sample at the frame boundary. Within the
sample, Z80 cycle offsets are rounded up to the next output sample.
This is an audition policy. It omits interrupt costs and the Z80 latch
race on replacement. A restore request halts playback without a backup.

Reproduce from the repository root with your own retail directory:

```sh
node scripts/check_smps_sonic3_preview.mjs "$folder"
SMPS_SONIC3_FOLDER="$folder" node scripts/check_smps_browser.mjs
```

The local WASM check produced nonzero, finite stereo output for 50/50
songs over the first 300 frames or until halt (14,769 frames total,
1,708,645 DAC data writes). This checks the output path, not waveform
equivalence. Chromium and WebKit loaded all 50 entries, stepped a frame,
played, paused, resumed and stopped the first song, switched to the
second, opened DAC.ini and returned to the editable demo.

### Sonic 3 fixed-size edits

The [editor](sonic3_edit.js) uses the [retail header survey](#sonic-3-retail-header-survey)
and [combined clock](#sonic-3-combined-music-updates). Initial tick rate
is 60 × (256 − tempo) / 256 because carry delays the track countdown.
In-song tempo writes can change this later. Apply temporarily binds the
candidate to the original bank and ID for a bounded playback check.
This does not validate all branches or other songs referencing its bytes.

The two [preview checks](#sonic-3-browser-preview) also cover editing.
All 50 local songs accepted a change to the low tempo bit and restored
byte-for-byte. Chromium and WebKit rejected a short draft, kept a tempo
edit across song selection, exported bytes matching the edited hex,
played the applied version and restored the original.

### Sonic 3 track source

The [track editor](instructions.js) uses the [Sonic 3 decoder](sonic3.js)
and the [retail header survey](#sonic-3-retail-header-survey). Addresses
are absolute. LOOP EXIT has a counter and a little-endian destination.
RETURN ends a subroutine at $F9. LEVEL at $E4 continues execution.
The mnemonic for a meta command includes its subcommand implicitly.
A VOICE selector with bit 7 set takes an extra music ID.

The [local preview check](../../scripts/check_smps_sonic3_preview.mjs)
reassembled every track independently and compared the entire file.
All 451 header entries in 50 local files matched, including shared code.
This count includes header entries that can share a playback slot.
The [browser check](../../scripts/check_smps_browser.mjs) exercised an
invalid draft across song switches, a pitch change across track switches,
a tempo change, binary export, playback and restoration in Chromium and
WebKit. Exact conversion does not establish runtime support for every
command. No automatic relocation is attempted.

### Sonic 3 Project ZIP

[Project ZIP](sonic3_zip.js) is a Tetorica format. Version 1 stores the active
music ID and per-ID applied hex, pending hex and selected track source in
`smps-sonic3.json`. Only inputs read by the [folder loader](sonic3_folder.js)
go under `original/`. The loader rebuilds all applied bank spans before
running playback checks. Unfinished drafts stay outside the playback data.

Run `SMPS_SONIC3_FOLDER="<retail folder>" node scripts/check_smps_browser.mjs`
from the repository root. The 50-song test edits one song, leaves a syntax
error in another, rejects a malformed manifest, reopens the saved project
and checks the active song, draft, applied bytes and original bytes.

### Sonic 3 in-place relocation

The [Source layout pass](sonic3_layout.js) is an editor feature. It uses
the [decoder](sonic3.js) and [retail folder mapping](sonic3_folder.js).
The + and - prefixes are local editing syntax. The pass walks all tracks,
maps shared rows once, rewrites header pointers and absolute branch operands
($EB, $F6, $F7, $F8, $FC), then checks reachable instruction boundaries.
It treats unreachable $F2 bytes between rows or at the end of the sequence
as reusable space. This is an assumption about extracted files, not proof
that every such byte is padding in a ROM. Other gaps remain fixed.

Run `node scripts/check_smps_sonic3_preview.mjs "<retail folder>"`.
Inserting a two-byte rest before the first listed FM1 row succeeded in
32 of 50 files and restoring each original recovered all bytes. 16 files
had insufficient space in the edited region and two had reachable code
at or beyond the local voice pointer. Those edits were rejected. This
checks one insertion per file and the normal bounded Apply probe, not
whole-song equivalence or rewriting a ROM.

### Sonic 3 sound editing

The [sound model](sonic3_sounds.js) builds on the
[FM register comparison](#sonic-3-isolated-fm-updates),
[PSG pointer survey](#sonic-3-isolated-psg-updates) and
[DAC timing probes](#sonic-3-isolated-dac-requests-and-sample-timing).
The [editor](sonic3_sound_view.js) auditions a synthetic event through
the [track stepper](sonic3_fm.js). FM updates use HOLD during a sustained
key. Bytes 21–24 retain bit 7 as the per-operator track attenuation flag.
The DAC preview reuses [frame rendering](sonic3_player.js).

For the accepted retail driver CRC32 60294DC3, the 39 little-endian
pointers at $1387 lead to editable attenuation runs within $13D5–$1619.
Stop editing at the first byte with bit 7 set. Preserve control flow,
including the $F0 byte in entry 11. Original assets remain untouched in
the ZIP. Applied and draft values are saved separately by sound ID.

Of the local 50-file set, 11 use the shared bank and 39 use local FM.
The [boundary scan](#sonic-3-local-fm-boundaries-and-shared-modulation)
excludes reachable instructions and incomplete records.
Same-bank external VOICE references open the owning song when needed.

Run `node --test docs/synth-smps/sonic3_sounds.test.mjs` for synthetic
register and draft checks. The [Project ZIP test](#sonic-3-project-zip)
also exercises FM and PSG editing, opening sounds from Source, local
versus shared changes, DAC preview and restoring shared edits.

### Sonic 3 local FM boundaries and shared modulation

Using the same user-provided retail files as the
[header survey](#sonic-3-retail-header-survey), scan each track to the
end of the file with [reachable](instructions.js). Cap the local FM
span at the first reachable instruction intersecting or following the
table and the shortest same-bank extraction with the same FM pointer.
Count complete 25-byte records only.

- $8D has code at offset +173 from the table. $8E contains the same
  first 125 table bytes and ends there. Expose five records when both
  files are loaded. The two extracted files retain independent edits.
- $B2 has code at +100, allowing four records. Neither observation
  establishes that data between the records and code can be relocated.

Run `node scripts/check_smps_sonic3_preview.mjs "<retail folder>"`.
This checks all 50 songs, changes one TL bit in the last exposed record
of both files and checks Apply and Restore byte for byte.

The [modulation editor](sonic3_sound_view.js) uses the driver pointers
described in [the command survey](#sonic-3-retail-commands-voices-and-modulation).
For CRC32 60294DC3 the eight spans occupy $131E through $1386.
$01 begins one byte after $02 and ends at the same address. Validate
Modulat.lst against the imported image, then use views into a working
copy so both the [runtime](sonic3.js) and ZIP restore see the alias.
Only offsets before the first $80–$84 control are editable. The plot
shows stored offsets before loop processing, rather than a pitch trace.
The browser check changes $01, checks $02 and reopens the ZIP.

### Sonic 3 drum assignments

The local retail DAC.ini contains 68 request IDs referencing 47 distinct
files. The [assignment editor](sonic3_drum_edit.js) changes one request
at a time. Its project records store the original source request, the
delay byte, and, only for source 0, a private raw DPCM payload. This is
a Tetorica project convention. Original DAC.ini and sample files stay
unchanged. Applying replaces the request object to invalidate the
[decoded stream cache](sonic3_player.js).

From the [uninterrupted sample timing probes](#sonic-3-isolated-dac-requests-and-sample-timing),
a pair of writes takes 271 + 26 × delay Z80 cycles. Rate 0 means 256.
The UI estimates the average frequency as twice the Z80 clock divided
by the pair cost and includes 447 additional cycles in the duration.
The preview uses individual write times from [the stepper](sonic3_dac.js).
Interrupt delays remain outside this estimate.

Run `node --test docs/synth-smps/sonic3_drum_edit.test.mjs` to check
shared samples, cache invalidation, custom payload validation and draft
restoration. The [browser check](#sonic-3-project-zip) also imports a
synthetic three-byte sample, saves a pending rate change and verifies
Discard and Restore after reopening.

### Sonic 3 SFX requests

[smps-rips retail pointer notes](https://github.com/sonicretro/smps-rips/blob/d7a49cb91932c99db013b880639f9d9eecb287a5/Z80/Sonic%20The%20Hedgehog%203/Pointers.txt)
locate the Z80 driver at ROM $E6000 and the SFX list at $E767E.
The supplied folder contains pointers but lacks the mapped effect data.
Local Japanese retail image checks use CRC32 60294DC3 for the 7168-byte
driver and 9AFBFD54 for the 32 KiB bank at $F8000. No game assets included.

The dispatch comparisons before Z80 $0505 bound requests to $33–$DF.
Index the little-endian list at $167E by request minus $33. Bank addresses
map to ROM by adding $F0000. A header holds a voice pointer, divider and
track count. Each six-byte track holds flags, channel, little-endian PC,
transpose and attenuation. 173 entries point to 169 unique headers.
137/28/6/2 entries specify 1/2/3/4 tracks respectively (219 total).
The last five IDs share a header.

Local check using the test-only [chips z80.h](https://github.com/floooh/chips/blob/0949766ad765c7e1303d6539300f95d6515a2294/chips/z80.h)
(zlib license), from the repository root:

```sh
cc -O2 -I/tmp scripts/smps_sonic3_sfx.c -lz -o /tmp/s3fx
unzip -p "$SMPS_SONIC3_ROM" | /tmp/s3fx
SMPS_SONIC3_FOLDER="$folder" SMPS_SONIC3_ROM="$SMPS_SONIC3_ROM" node scripts/check_smps_browser.mjs
```

Set SMPS_SONIC3_ROM to a single-image ZIP and folder to the retail rip directory.
The probe enters $0699 with the request in A and checks slot RAM at $0680.
All 219 initializations matched plus one alternate. With $1C28 initially
zero, $33 selects entry $34 (FM5). With it set to one, $33 selects
$33 (FM4). The UI shows table entries before this toggle. This isolated
test checks the copied bytes and voice pointer, not subsequent register
writes, the first opcode's execution, repeated requests or BGM restoration.

### Sonic 3 effect playback

Using the same [retail image and Z80 harness](#sonic-3-sfx-requests),
rebuild the probe and run from the repository root:

```sh
node scripts/check_smps_sonic3_sfx.mjs "$folder" "$SMPS_SONIC3_ROM" /tmp/s3fx
```

The probe enters the loader at $0699 with a fresh state for each ID
($1C28 set to select $33 directly), then enters IM1 at $0038 until
all effect slots stop. The independent JS interpreter matched 36,466
ordered YM2612 and PSG writes across 173 entries, grouped by loader
and interrupt. This isolated test enters the loader directly before the first
update. This comparison checks frame boundaries, not cycles within a frame.
It uses the original unedited folder tables. No reference traces are shipped.

A second run sets up an active FM4 slot with a 100-frame wait and global
voice zero. For $33, all 38 frames matched including the final key-off,
instrument reload and frequency writes without another key-on. Music
counters advance while the affected track's output is suppressed.

### Sonic 3 overlapping effects

Rebuild and run the same [Z80 probe and JS checker](#sonic-3-effect-playback).
The probe dispatches two requests directly at $0699, keeping the same RAM.
It checks the stack pointer at $0680 because the FM3 timer reset can
reach the same address inside a nested call. Every IM1 update compares
the ordered register writes and active SFX slots ($1DF0, stride $30).

- First requests $33, $35, $36, $39, $3B, $42, $53, $AB and $BC
  followed by each of 173 requests, plus every ID followed by itself.
  At delays of 1, 3 and 12 interrupts all 5,190 runs matched. The repeat
  sweep intentionally overlaps the first sweep. This is a sample of pairs.
- Slots run in FM3–5 then PSG1–3 order. A new track occupies its own
  slot. Unaffected tracks keep their counters. Reusing the FM3 slot
  writes zero to YM $27 before loading. The $33 toggle starts with
  RAM $1C28 set to one as in the single-entry test.
- The continuation latch at $1C25–26 and count at $1C31 allow a repeated
  $BC–$DF to take $FC once per track. $AB preserves the REV counter
  at $1C27 for $E9. This sweep uses pairs.
- A separate synthetic PSG3 music slot at $1DC0 used noise $E5 and a
  200-frame wait. After $42, the driver rewrote the BGM noise register
  before its pitch and level. The full write trace matched.

### Sonic 3 host requests

Rebuild and run the [same checker](#sonic-3-effect-playback). Two additional
modes enter IM1 at $0038 with requests in RAM instead of calling $0699
directly. Each case starts with cleared work RAM and $1C28 = 1.

- In normal playback the driver updates existing effects first. At $0130
  it checks the host state. $09C7 copies $1C0A–0C to $1C05–07 and clears
  the inputs. Three calls to $04DF consume those bytes in address order
  before the music update. Zero has no effect. New slots first tick on the
  following interrupt. Within a batch a PSG load can silence the previous
  PSG slot via IX ($0780 area, $104D). No numeric SFX priority sort was
  needed to match these runs.
- `--host` tries [$33, x, $35], [x, 0, $35], [0, $36, x] and [x, x, x]
  for x = $33–DF. All 692 cases cleared the latches and matched per-frame
  slot masks and ordered YM/PSG writes through release.
- `--change` places a synthetic FM4 VOICE and note at $8000 in a private
  in-memory bank, selects global voice zero initially, and requests $33.
  All 35 replacement voices at waits 2, 37, 38 and 39 matched (140 cases).
  Counting dispatch as frame 1, FM4 returns on frame 39. Earlier changes
  are silent until that frame and restore the new voice. At wait 39 the
  old voice is restored first, then music loads the new one in that frame.

The eight-entry UI backlog is a browser convenience. These tests start at
the Z80 latches and do not model 68000 arbitration, special $1C16 states,
or bus timing. They use a fresh CPU per interrupt with persistent RAM.

### Sonic 3 consecutive requests and PSG3 takeover

Run the [Z80 checker](#sonic-3-effect-playback) with the same local inputs.
Both modes use the [host entry](#sonic-3-host-requests), retain RAM across
interrupts and compare ordered chip writes and active slot masks every frame.

- `--chain` fills three successive interrupts with [x] / [x] / [x],
  [$36,$33,x] / [x,$42,$33] / [$35,x], or [$BC,x] / [$AB,x] / [x,$BC,$AB].
  All 519 cases (x = $33–DF) matched through release. This covers the Z80
  latches, independently of the browser's eight-entry pending limit.
- `--noise-change` seeds PSG3 at $1DC0, requests $42 on frame 1 and
  supplies a synthetic $F3 mode change followed by a held note at $8000.
  Initial and target modes each cover tone ($00) and $E0–E7. Varying
  the wait from 1 through release frame 22 gives 1,782 matching cases.
  Even during takeover, $F3 writes $DF then the mode ($FF for tone).
  Pitch and level remain suppressed. Release restores the latest nonzero
  noise mode before music updates. On frame 22 itself the old mode is
  restored first. The original preview incorrectly suppressed both $F3
  writes. The register comparison does not measure analog output.

### Sonic 3 special host states

Rebuild and run the [local Z80 checker](#sonic-3-effect-playback).
The helper's `--special` mode first sends music request $2A through IM1
and checks $1C16 = $29 at $05BE, just after the loader stores it.
The folder key for this track is $AA (see `sonic3Music`).

For each of $29 and $FF in $1C16, vary the first host byte over $00–FF
and put $33 and $DF in the other two latches. Stop at $0187 before the
restore call. Reject entry to $04DF and compare all three latches with
the JS decision. All 512 cases matched.

- $29 (1UP) clears the second and third bytes. It keeps the first only
  below $32 except $2A. This discards every SFX ID ($33–DF). A retained
  music request is not played during this scan.
- $FF leaves all three intact. This is a single scan before restoring
  backed-up tracks. The standalone player still ends at the restore
  request. It has no previous song to resume.

These checks cover Z80 RAM after host writes.
They do not establish which commands the game normally sends during 1UP.

### Sonic 3 music restore

The same local SFX checker runs the retail driver (CRC32 60294dc3)
through IM1 at $0038. The probe's --oneup mode writes a background
request ($01–32 excluding $2A) at frame zero and $2A to $1C0A at
frame 60, 120 or 180. Map the music window using $1C3E. Compare
331 interrupts starting with the second request. All 49 × 3 cases
matched for ordered YM port/register/value writes, PSG bytes, DAC
requests ($1C30), tempo ($1C24), phase ($1C13) and fade count ($1C29).
The foreground DAC loop and CPU cycle offsets are outside this check.

The unedited cue runs for 196 updates. On the next interrupt the
restored song uses its saved tempo but keeps the updated cue phase.
Reprogram FM voices with 64 extra attenuation units and remove one
every two updates. DAC requests and ordinary PSG output are suppressed
during the fade. PSG mode and end writes can still reach the chip.
Track END ($0D69) leaves the stored event pointer in place. Restoring
even stopped slots matters because their byte waits can wrap or reach
END again. This test compares observable writes, not every RAM byte.
No other host commands were sent during these runs.

### Sonic 3 effects across 1UP

Extend the [local host probe](#sonic-3-music-restore) with an optional
absolute effect frame and decimal SFX ID after the background ID and
cue frame. Follow the serial bank writes at $6000 to read both music
and effects in one interrupt. In addition to the previous comparisons,
check the first host latch and seven active effect flags every update.

With background $01 and 1UP at frame 120, all 173 requests matched at
each relative offset below (1,211 runs). Each run sends one effect.

- −1 starts the effect before interruption. Active slots update once
  more before the 1UP loader clears them.
- +195 drops the request. At +196 the restore scan keeps it in $1C0A.
  It dispatches at +197, the same frame as a fresh request at +197.
- +323, +324 and +325 straddle the end of the fade. A PSG effect ending
  early releases its music slot before the fade ends. The final fade
  step can likewise release the slot while the effect still runs.

At the host scan ($0130), IX normally points to $1F40, which now
contains backed-up PSG2 data. Intermediate fade steps leave IX at
$1D60 (PSG1), the last at $1C40 (DAC). This changes the initial mute
write via $104D. The music loader clears the $1C28 toggle, so $33
starts on FM5. Restoring active FM3 after an effect writes $0F to YM
$27 before reprogramming the voice ($0D69 end path).

Another 60 runs matched on backgrounds 2, 10, 15, 33 and 49 (decimal)
with $33, $36, $42 and $BC at offsets +196, +198 and +325. Comparisons
end at +330. They do not cover the entire tail of late effects,
multiple overlapping requests during a fade or foreground DAC timing.

### Sonic & Knuckles retail

Local comparison, 2026-12-29. Valley Bell and contributors, sonicretro/smps-rips
at d7a49cb91932c99db013b880639f9d9eecb287a5,
[driver pointers and standalone DAC coverage](https://github.com/sonicretro/smps-rips/blob/d7a49cb91932c99db013b880639f9d9eecb287a5/Z80/Sonic%20%26%20Knuckles/Pointers.txt)
and [command definitions](https://github.com/sonicretro/smps-rips/blob/d7a49cb91932c99db013b880639f9d9eecb287a5/Z80/Sonic%20%26%20Knuckles/DefCFlag.txt).
Research only. No redistribution of rip data.

- The 7,168-byte final driver has CRC32 A64B864D. Music banks start at
  $0B65. Keep the full bank byte. Music pointers start at $1618. Pitch
  tables start at $0AA5 (PSG) and $0B4D (FM), both $1D later than Sonic 3.
  Empty DAC.ini sections are holes. Available notes are $81–9B and $B2–B3.
- $ED replaces the transpose byte with the operand minus $40, wrapping
  at eight bits. $FB adds to the current byte. The $ED handlers are
  $0D1B here and $0CFD in Sonic 3. Song $33 exercises the replacement.
- The [local harness](../../scripts/smps_sonic3_fm.c) enters the header
  loader at $061E, then IM1 at $0038 and observes FM voice fetches at
  $04B9. Run from the repository root with the same local z80.h used
  in the [Sonic 3 comparison](#sonic-3-combined-music-updates).

```sh
cc -O2 -I/tmp scripts/smps_sonic3_fm.c -lz -o /tmp/skfm
node scripts/check_smps_sonic3_fm.mjs "$SMPS_KNUCKLES_FOLDER" /tmp/skfm all
node scripts/check_smps_sonic3_preview.mjs "$SMPS_KNUCKLES_FOLDER"
SMPS_KNUCKLES_FOLDER="$SMPS_KNUCKLES_FOLDER" node scripts/check_smps_browser.mjs
```

All 29 songs matched for up to 7,200 updates each, ending early on a
restore request. Across 201,820 updates the ordered comparison covered
1,365,326 YM writes, 727,879 PSG writes, 12,349 DAC requests and 1,488
voice fetches, plus track PCs, waits and tempo state. Three handlers
exceeded 59,659 cycles. The following test covers foreground DAC timing separately. For later tests see [SFX](#knuckles-sfx-requests) and [lock-on](#sonic-3--knuckles-lock-on).

All 262 track listings reassembled byte-for-byte. Adding a rest at FM1
succeeded in 21 songs and hit the size guard in eight. All 29 produced
nonzero output within 300 frames. Chromium and WebKit exercised import,
playback, 1UP triggering and ZIP reopening. No original audio is stored.

### Knuckles DAC timing

2026-12-29. Use the same local driver and z80.h as above. Rebuild both
helpers. Only generated DPCM bytes enter the foreground tests.

```sh
cc -O2 -I/tmp scripts/smps_sonic3_dac.c -lz -o /tmp/skdac
node scripts/check_smps_sonic3_dac.mjs "$SMPS_KNUCKLES_FOLDER" /tmp/skdac
cc -O2 -I/tmp scripts/smps_sonic3_fm.c -lz -o /tmp/skfm
node scripts/check_smps_sonic3_fm.mjs "$SMPS_KNUCKLES_FOLDER" /tmp/skfm all
```

The [isolated probe](../../scripts/smps_sonic3_dac.c) enters the request
poll at $109A. All 256 rate values matched [the DAC model](sonic3_dac.js)
across 8,704 timestamped YM writes. At rate 4 the first data write at
cycle 512 moved to 2,959 with an idle interrupt at zero and 3,860 with
a replacement request. The resulting costs of 2,447 and 3,348 cycles
are specific to these fixtures. Both exceed the Sonic 3 costs by 20.
The [checker](../../scripts/check_smps_sonic3_dac.mjs) passed 2,680 startup
cases and 1,108 interrupt/retrigger cases. The 40 pointer probes check
only the first bank read. Full output at cycles 182–199 remains unresolved.

The [combined test](../../scripts/check_smps_sonic3_fm.mjs) measured
three updates beyond the 59,659-cycle interval, including IM1 entry.

| Music ID | Zero-based update | Cycles |
| --- | ---: | ---: |
| $27 | 0 | 62,598 |
| $33 | 5,943 | 60,227 |
| $33 | 6,835 | 59,780 |

Starting with all 29 first updates and the two later overruns gave
31 windows. With the first edge at 1,000 cycles and busy edges dropped,
28,786 writes matched in time and value, including 24 retriggers.
Repeating the three overruns with the first edge at cycle 520 produced
2,560 writes when dropping busy edges and 2,421 when holding INT until
acknowledged. Both matched the corresponding model. All three windows
changed. This does not determine the console's interrupt policy.
[Browser playback](sonic3_player.js) still uses uninterrupted sample timing.

### Knuckles SFX requests

The [Knuckles pointer notes](https://github.com/sonicretro/smps-rips/blob/d7a49cb91932c99db013b880639f9d9eecb287a5/Z80/Sonic%20%26%20Knuckles/Pointers.txt)
and [Sonic 3 notes](https://github.com/sonicretro/smps-rips/blob/d7a49cb91932c99db013b880639f9d9eecb287a5/Z80/Sonic%20The%20Hedgehog%203/Pointers.txt)
identify the driver layouts. The 346 bytes at Z80 $167E–$17D7 match
exactly between the local retail drivers. The standalone Knuckles
effect data has not been compared. Matching pointers alone cannot establish
that the two games use identical sounds.

The [local comparison](../../scripts/check_smps_sonic3_sfx.mjs) places
the local Knuckles songs in banks $1C and $1D by checking each base
against the pointer list at $1618. It copies only the user's Sonic 3
effect bank into $F8000–$FFFFF (CRC32 9AFBFD54). The Knuckles driver
(CRC32 A64B864D) follows the 2 MiB buffer on stdin so the Sonic 3
driver location at $E6000 cannot overwrite Knuckles music. No ROM is saved.
Build the [probe](../../scripts/smps_sonic3_sfx.c) with z80.h and run

```sh
cc -O2 -I/tmp scripts/smps_sonic3_sfx.c -lz -o /tmp/skfx
node scripts/check_smps_sonic3_sfx.mjs "$SMPS_KNUCKLES_FOLDER" "$SMPS_SONIC3_ROM" /tmp/skfx
```

Use a single-image ZIP for the second argument. Direct loading at $06A9
matched 36,466 FM/PSG writes for 173 entries, plus 5,190 ordered pair
cases. FM4 restoration, 140 voice changes and 1,782 PSG noise cases passed.

The host scan at $04E2 routes $DC through $0552 to the music loader
at $05DB. The probe observed $32 in A and on the stack, the zero-based
index for song 33 Staff Roll. The SFX list and host queue therefore
exclude $DC for Knuckles. The other 172 IDs passed 688 host batches
and 516 chained cases. Sonic 3 retains all 173.

### Knuckles 1UP

Run the [SFX comparison above](#knuckles-sfx-requests) with the complete
retail folder. The [Z80 probe](../../scripts/smps_sonic3_sfx.c) checks
1UP entry at $05CC and the host scan at $0183. All 512 latch cases for
commands $29 and $FF matched the [Sonic 3 behavior](#sonic-3-special-host-states).

With the 1UP request at update zero, $1C16 changed to $29 immediately,
$FF at +219 and zero at +220. The [player](sonic3_clock.js) follows the
sequence restore request. Only the comparison asserts the original timing.
The 128-update fade ends at +348. Sonic 3 restores at +196 and finishes
the fade at +324.

- All 28 non-1UP songs, including Staff Roll via $DC, passed interruptions
  at updates 60, 120 and 180. Each comparison covered 355 updates from
  interruption, including FM and PSG writes, DAC requests, tempo, phase,
  effect mask, first latch and fade counter.
- On music $09, all 172 SFX requests passed at offsets −1, 219, 220,
  221, 347, 348 and 349 (1,204 cases). The +219 request is dropped.
  At +220 the latch waits one update. At +221 effects start immediately.
- Five more backgrounds ($0A, $0F, $1F, $2C, $33) passed four effects
  at three offsets each. The [synthetic tests](sonic3.test.mjs) exercise
  the same restore boundaries without requiring game files.

These are interrupt-level comparisons with the Sonic 3 effect bank.
They do not measure foreground DAC timing or establish standalone bank identity.

### Sonic 3 & Knuckles lock-on

2026-12-30. Local retail folders and pointer notes by Valley Bell and
contributors in sonicretro/smps-rips at d7a49cb91932c99db013b880639f9d9eecb287a5
([Sonic 3](https://github.com/sonicretro/smps-rips/blob/d7a49cb91932c99db013b880639f9d9eecb287a5/Z80/Sonic%20The%20Hedgehog%203/Pointers.txt),
[Knuckles](https://github.com/sonicretro/smps-rips/blob/d7a49cb91932c99db013b880639f9d9eecb287a5/Z80/Sonic%20%26%20Knuckles/Pointers.txt)).
Only the resolver and synthetic tests ship with the app. Supply both data sets locally.

- Use the final Knuckles driver and shared tables. For $01–$33 read
  bank bytes at $0B65 and little-endian addresses at $1618. Bit 6
  selects Sonic 3 ($59–5B here, low nibble plus $50). Of 51 requests,
  21 select Sonic 3 and 30 select Knuckles. $18 and $2E both point to
  $1D:$CBB1. The editor exposes one copy. For $0D the standalone rip
  starts at the inferred $90CF instead of $9345 to accommodate a shared
  span of 630 bytes. This layout still needs independent verification.
- For DAC index i = 1–68 read the Knuckles bank at $00D6+i. Check remote
  banks against Sonic 3 at $00DC+i plus $40. $81–9B and $B2–B3 use SK,
  $9C–B1 and $B4–C4 use S3. Prefix paths to isolate same-name sample edits.
  The two local shared FM tables and modulation lists matched. PSG data
  comes from the active Knuckles driver.
- Build the [probe](#sonic--knuckles-retail) as above. Run from repository root.

```sh
node scripts/check_smps_sonic3_fm.mjs "$SMPS_KNUCKLES_FOLDER" /tmp/skfm all "$SMPS_SONIC3_FOLDER"
node scripts/check_smps_sonic3_preview.mjs "$SMPS_KNUCKLES_FOLDER" "$SMPS_SONIC3_FOLDER"
SMPS_KNUCKLES_FOLDER="$SMPS_KNUCKLES_FOLDER" SMPS_SONIC3_FOLDER="$SMPS_SONIC3_FOLDER" node scripts/check_smps_browser.mjs
```

The Z80 comparison passed for 353,020 updates across 50 unique headers
(up to 7,200 each), 2,428,678 YM writes, 1,633,839 PSG writes, 3,157
voice loads and 21,973 DAC requests. The probe overlays the current rip
on its reconstructed bank and enters the header loader directly. Both
sides use the same inferred mapping. This checks driver execution only.
16 updates exceeded 59,659 cycles. Real cartridge selection, DAC stall
timing and the lock-on SFX bank remain unverified.

The 451 tracks passed editing checks. All 50 songs produced nonzero WASM
output. The resizing probe succeeded for 33 songs and rejected 16 for
capacity and one for overlap. Chromium and WebKit passed combined import,
playback and restoring the selected song and source draft from ZIP v2.
Standalone projects continue to use v1.

### Lock-on 1UP restoration

2026-12-30. Use the same [retail folders](#sonic-3--knuckles-lock-on)
and local Japanese Sonic 3 ZIP as the [SFX check](#knuckles-sfx-requests).
The optional fourth argument enables the combined test.

```sh
cc -O2 -I/tmp scripts/smps_sonic3_sfx.c -lz -o /tmp/skfx
node scripts/check_smps_sonic3_sfx.mjs "$SMPS_KNUCKLES_FOLDER" "$SMPS_SONIC3_ROM" /tmp/skfx "$SMPS_SONIC3_FOLDER"
```

The reference Z80 selects banks through $6000. Pages $59–5B read
Sonic 3 ROM pages $19–1B directly, including the original $0D header.
The JS side uses the folder rips. Knuckles pages still come from the
reconstructed folder and SFX from the Sonic 3 bank. No combined ROM
or physical interrupt timing was tested.

All 50 background requests (including alias $2E, excluding cue $2A)
passed at updates 60, 120 and 180. Each comparison covers 355 updates
from interruption through return and fade. The same effect boundary
tests passed 1,204 cases plus 60 additional combinations. The isolated
DAC checks for both drivers passed all 256 rates, 2,680 startup cases,
1,108 interrupt/retrigger cases and 40 startup pointer checks per driver.
These synthetic DAC timings do not establish uninterrupted DAC playback
during heavy music updates in the browser.
