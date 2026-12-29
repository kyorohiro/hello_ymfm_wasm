# SMPS roadmap

- **1.0 on hold** until the default template plays an original Sonic-style arrangement on first Play without imported assets.
- Sonic & Knuckles standalone · [29 songs tested](SOURCES.md#sonic--knuckles-retail). [Foreground DAC checked](SOURCES.md#knuckles-dac-timing) with synthetic samples under two interrupt policies. [SFX previews verified with a Sonic 3 bank](SOURCES.md#knuckles-sfx-requests). [1UP and BGM restoration checked](SOURCES.md#knuckles-1up) on all 28 backgrounds. Next compare the standalone Knuckles SFX bank when available. Hardware IRQ policy and browser DAC stalls remain open.
- Sonic 3 & Knuckles · [Combined project](SOURCES.md#sonic-3--knuckles-lock-on) tested with 50 songs and 68 DAC entries. [1UP restoration](SOURCES.md#lock-on-1up-restoration) passed all 50 background requests using Sonic 3 ROM pages and reconstructed Knuckles banks. Full lock-on ROM comparison remains open. SFX bank identity and physical timing remain open.

- M1 · Documented Sonic 2 final header and event sizes. Other drivers need separate profiles.
- M2 · SM2 and ZIP import, disassembly and control-flow stepping implemented.
  31 local retail files passed structural checks. All 31 bases verified against the local ROM or decompressed RAM.
- M3 · Track monitor, YM2612 and Sega PSG tone, noise and envelopes implemented.
  Local DAC samples, drum selection and YM2612 streaming implemented at nominal timing.
- M4 · Music register comparison complete for the tested window. Local Z80 comparison passed for 31 entries including repeated
  sections. See [counts and scope](README.md#optional-local-z80-comparison).
  Initial DAC mode, trigger IRQs, transmitted prefixes and uninterrupted
  pacing verified. Onset and IRQ stalls estimated and
  rendered hit lengths compared. ROM loading and exact stalls remain open.
  FM6 and DAC control order checked including startup, END and RESTORE.
  Previous DAC mode verified for 30 preceding songs. See M6 for previous
  sequence position, voice reload and fade verification.
  All 599,795 non-sample writes matched in combined YM2612/PSG order.
  Cycle-level timing and $2A interleaving remain separate research tasks.
- M5 · Fixed-size sequence and FM editing, PSG envelopes, DAC mappings,
  per-song drafts, audition, SM2 export and Project ZIP implemented.
  Fixed-size per-track mnemonic editing and ZIP drafts implemented.
  Checked byte round trips, reopen and rendering for 31 local entries
  covering 277 tracks. Source supports labels and variable-length edits.
  Source and Instructions accept note names. All 95 event codes round-trip
  on both FM and PSG. DAC keeps numeric drum codes.
  One-byte relocation passed stereo comparison over 173,258 frames.
  Added FM and PSG track creation, FM voice duplication and removal of
  unused trailing voices. Verified byte-identical duplicate/remove cycles
  for 31 local banks and PSG playback from a driver-only import in both browsers.
  FM Parameters and Hex share a draft. Verified all 42 field edits and
  reversals on 183 voices in 31 local files. Browser checks cover operator
  selection, envelope key edits, Hex switching and discard.
  PSG Envelope and Hex share edits. Tested drag, insert/delete, preview
  and playback in Chromium and WebKit. All 421 local steps round-trip.
  DAC Sample and Hex share mappings. Added waveform, solo audition,
  delay editing and new projects from driver plus samples. Checked 17
  drums against their decoded bytes and stereo output in YM2612 WASM.
  Header and Hex share tempo, divider, FM/PSG transpose and attenuation,
  and PSG envelope edits. Reversed 644 individual edits in 31 local files.
  Removed trailing FM and PSG tracks while preserving shared code.
  Checked 61 removals and 487 surviving track graphs across 31 local files.
  See [verification scope](SOURCES.md#track-removal-checks).
- M6 · SFX header parsing, cross-file entry resolution, BGM slot comparison
  and silent instruction stepping implemented. All 81 final files matched
  local ROM pointers and bytes. All 118 track graphs reach an END.
  Live takeover and restoration implemented. [Single-request checks](SOURCES.md#single-request-playback)
  matched all 81 effects over BGM $81. [Overlap checks](SOURCES.md#repeated-and-overlapping-effects)
  matched 330 cases including singles, priority, ring, Gloop and spin dash.
  [Queue checks](SOURCES.md#multiple-host-requests)
  matched 573 cases including pending requests and slot replacement.
  [Music changes](SOURCES.md#music-changes-and-1up)
  verified for SFX dispatch and queue contents. Standalone 1UP blocks SFX.
  [BGM resume and fade](SOURCES.md#resuming-music-after-1up) matched
  119 live interruptions. [Repeated 1UP](SOURCES.md#repeated-1up-and-dac-continuity)
  matched 270 cases including the final drum bytes. [DAC timing](SOURCES.md#dac-timing-across-restore)
  checked for 389 interruptions. At RESTORE the remaining sample count
  differs by up to four writes. Exact cycle timing remains open.
- [x] M7 · Original project templates with FM, PSG and DAC, including Project ZIP round trips.
- [x] M7 · Project keyboard with FM, PSG, MOD and DAC pads.
- [x] M7 · JavaScript instruments, live loops and per-project index.js.
- [x] M7 · Monaco JavaScript completion, bank paths, hover help and downloadable API declarations.
- [x] M7 · Separate Code and Keyboard register histories in Sound Chip.
  Checked live-loop playback with concurrent keyboard input, held notes
  across tabs, PSG release, DAC counting and Stop in Chromium and WebKit.

## Sonic 1 retail
- [x] [Read-only header, command and branch analysis](SOURCES.md#sonic-1-retail--structural-comparison-2026-12-29) for local SMP files.
- [x] Implement timeout, first frame, tempo reload and operator mapping in a separate FM preview.
- [x] Compare per-frame FM register writes with [68000 traces](SOURCES.md#sonic-1-retail-68000-comparison).
- [x] Preview retail PSG.lst and DAC samples from a local Sonic 1 folder.
- [x] Model the five [retail PSG indices](SOURCES.md#sonic-1-adjacent-psg-reads) used by 31 previously muted triggers.
- [x] Independently compare those tone writes against a matching 68000 trace.
- [x] Test [68000 modulation and key timing](SOURCES.md#sonic-1-modulation-and-key-timing) across holds, rests and gate expiry.
- [x] Verify FM operator order, modulation and PSG envelopes in the 19-song comparison window.
- [x] Compare [Z80 DAC values and intervals](SOURCES.md#sonic-1-z80-dac-intervals) for seven uninterrupted drum events.
- [x] Match [idle, retrigger and sample-end timing](SOURCES.md#sonic-1-dac-request-timing) in 184 isolated Z80 probes.
- [x] Measure [68000 bus request windows](SOURCES.md#sonic-1-68000-bus-requests) and compare DAC commands across all 19 entries.
- [x] Compare [isolated Z80 holds](SOURCES.md#sonic-1-isolated-z80-holds) with unpaused controls and the renderer across 3,140 distinct probes.
- [x] Apply a [variable DAC pause](SOURCES.md#sonic-1-browser-dac-pause) during Sonic 1 music playback and check errors per song.
- [x] Compare song load, VBlank region flags, simulated bus delays and [108 Sonic 1 interruptions](SOURCES.md#sonic-1-startup-vblank-and-1up).
- [ ] Measure actual bus arbitration on hardware and check other VBlank paths and PAL builds.
- [x] Edit a selected retail song, relocate 68000 branches and save SMP or a single-song Project ZIP.
- [x] Open retail songs together with shared PSG and DAC banks and restore the active song from ZIP.
- [x] Read standalone Sonic 1 regular effects, step commands, preview, overlay on music and preserve in Project ZIP (synthetic tests).
- [x] Compare regular SFX, priority and repeat rules with the Japanese 68000 driver. [2,504 cases](SOURCES.md#sonic-1-regular-effects).
- [x] Verify $D0 FM4 interruption, restoration and regular PSG3 interaction in [582 cases](SOURCES.md#sonic-1-special-fm4-effect). The tested ROM has no special PSG track.
- [x] Import 49 Sonic 1 effects from the verified Japanese ROM or ZIP, show slot ownership and reopen the bank from Project ZIP.

## Sonic 3 retail
- [x] Check [all 50 headers and shared FM bank](SOURCES.md#sonic-3-retail-header-survey).
- [x] Survey [command differences, FM references and modulation](SOURCES.md#sonic-3-retail-commands-voices-and-modulation) across the retail folder.
- [x] Verify ID $20 FM4 and compare [251 isolated FM tracks](SOURCES.md#sonic-3-isolated-fm-updates) with the retail Z80 update routine.
- [x] Compare [shared tempo, active track state and interleaved writes](SOURCES.md#sonic-3-combined-music-updates) in 50 songs.
- [x] Verify [music backup restoration](SOURCES.md#sonic-3-music-restore) and [music/SFX bank switches within IM1](SOURCES.md#sonic-3-effects-across-1up).
- [ ] Check foreground DAC bank access during SFX and music restore.
- [x] Compare [150 isolated PSG tracks](SOURCES.md#sonic-3-isolated-psg-updates) including period, volume envelopes and noise routing.
- [x] Compare [DAC requests and uninterrupted sample timing](SOURCES.md#sonic-3-isolated-dac-requests-and-sample-timing) across 50 tracks and 256 rates.
- [x] Match [1,108 isolated DAC interrupt and retrigger cases](SOURCES.md#sonic-3-dac-interrupts-and-retriggers).
- [x] Compare [61 foreground DAC windows](SOURCES.md#sonic-3-foreground-dac-across-music-interrupts) across repeated music interrupts including all 16 long passes.
- [x] Compare [DAC startup and held vs dropped interrupts](SOURCES.md#sonic-3-dac-startup-and-overrun-probes) in controlled probes.
- [ ] Verify hardware INT pulse timing, other held phases and DAC pointer hazards at cycles 182–199 before claiming cycle-accurate DAC playback.
- [x] Bind [retail folder assets](SOURCES.md#sonic-3-retail-folder-binding) to the combined clock and resolve DAC requests.
- [x] Connect Sonic 3 to the Project picker, Files and transport with explicit experimental DAC timing and restore limits.
- [x] Edit fixed-size S3K headers and hex drafts, apply, restore and export individual songs.
- [x] Edit [fixed-address track source](SOURCES.md#sonic-3-track-source) and verify lossless conversion for all 451 track entries.
- [x] [Insert, remove and replace instructions](SOURCES.md#sonic-3-in-place-relocation) within fixed bank spans.
- [ ] Investigate overlapping song spans and growth beyond the original file size.
- [x] Save and reopen multi-song drafts in [Project ZIP](SOURCES.md#sonic-3-project-zip).
- [x] [Edit shared and song-local FM, PSG attenuation steps and audition DAC](SOURCES.md#sonic-3-sound-editing) from Files and track Source.
- [x] Bound [local FM spans](SOURCES.md#sonic-3-local-fm-boundaries-and-shared-modulation) for $8D and $B2 without moving track data.
- [x] Plot and edit the eight shared modulation runs, preserving control bytes and the $01/$02 alias across ZIP saves.
- [x] [Replace Sonic 3 DAC samples and adjust playback rate](SOURCES.md#sonic-3-drum-assignments) by request ID, including Project ZIP round trips.
- [x] [Inspect SFX headers](SOURCES.md#sonic-3-sfx-requests) and compare all 173 request IDs with the Z80 loader.
- [x] [Audition 173 isolated effects and check FM4 restoration](SOURCES.md#sonic-3-effect-playback).
- [x] Compare [overlapping requests](SOURCES.md#sonic-3-overlapping-effects), continuation, repeated REV and PSG noise restoration.
- [x] Match [normal host SFX batches and FM4 voice changes during takeover](SOURCES.md#sonic-3-host-requests).
- [x] Compare [successive interrupt batches and PSG noise changes during takeover](SOURCES.md#sonic-3-consecutive-requests-and-psg3-takeover).
- [x] Verify [1UP and restore host scans](SOURCES.md#sonic-3-special-host-states) and suppress 1UP SFX.
- [x] Compare [1UP interruption, track backup and fade-in](SOURCES.md#sonic-3-music-restore) across 49 songs.
- [x] Compare [SFX at 1UP and fade boundaries](SOURCES.md#sonic-3-effects-across-1up).
