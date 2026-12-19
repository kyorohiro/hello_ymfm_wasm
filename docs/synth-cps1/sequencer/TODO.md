# Sequencer work list

## What can ship in the preview

The interpreter executes score bytes. The audition translates a subset of those events into chip writes. Neither a passing synthetic test nor an ordered VGM match proves the original driver used that translation. The [opcode inventory](OPCODES.md) and [verification log](VERIFICATION.md) record the evidence separately.

| Area | Keep enabled | Boundary |
| --- | --- | --- |
| Score and editor | Monaco text editor, assembled hex and disassembly, fetched events, loops, waits, tempo carry, tick and instruction stepping, state and traces | Mapped binary input via JS and the Sequencer panel. Single address window only. Tick scheduling and counter edge cases are preview conventions. |
| FM table | V4.25 grouped parameter batches, four TL writes per attack, signed instrument transpose and slot mask | Preserve full batches. No inferred write cache, delay or fine tuning from instrument identity. |
| FM playback | Plain notes, positive gate expiry, 1941 and SF2CE FM PAN, carrier volume and bend | OKI PAN and variable-tempo releases need more measurements. The volume and bend arithmetic is provisional. |
| OKI | Revision-dependent phrase selection, explicit audition voice and attenuation, start and stop controls | [2.00](README.md#1941-200-driver-slots) and [4.25](README.md#sf2ce-425-driver-slots) driver slots are opt-in. Original IRQ timing and bank switching remain open. |
| Diagnostics | Slot and operator labels decoded by address in bus order, chip monitors and original demos | Register traces describe dispatched preview events. [View and package checks](VERIFICATION.md#event-view-and-package-checks) |

## Interpreter coverage

The [one-step inventory](../track.test.mjs) checks 256 leading bytes for each of 2.00, 3.50, 4.25, 5.00 and 5.02. Run `node --test docs/synth-cps1/track.test.mjs` from the repository root. Each test starts from reset with representative operands. The counts describe execution paths, not verified sound effects.

| Leading bytes per profile | Track behavior | Playback limits |
| --- | --- | --- |
| 224 packed events ($20–FF) | 217 NOTE and 7 REST encodings update wait and gate | FM and OKI interpret pitch and gate differently. |
| 27 controls in 4.25 ($00–1A), 26 elsewhere ($00–18 plus $19 in 2.00 or $1A otherwise) | Execute a control or store its operands | Tie and portamento playback applies to 2.00 and 4.25 FM. 2.00 skips a literal. [4.25 TL_BIAS](VERIFICATION.md#sf2ce-operator-level-bias) affects FM NOTE levels. 4.25 applies MASTER_VOL to FM carriers and Driver slots OKI starts. |
| 5 unsupported in 4.25 ($1B–1F), 6 elsewhere ($1A–1F in 2.00, $19 and $1B–1F otherwise) | Disassembly preserves raw bytes. Execution faults at the original PC without changing track state. | Keep tentative vibrato, tremolo and LFO names out of playback until identified. |

Evidence levels are separate. [VGM observations](VERIFICATION.md) establish emitted register sequences. [Synthetic Z80 programs](VERIFICATION.md#external-mame-bus-capture) check the comparison tools and selected chip behavior. No original driver revision has a matched score, RAM and chip trace yet. The eleven synthetic fixtures do not close the six driver experiments below.

## Next work without a game ROM

Work in this order. Each item should include a test and a short example using an original score.

- [x] **1. Explain silent events in the editor.** Show the difference between an operand update, a proposed register write and a dispatched write. Cover MASTER_VOL, tied notes, nonzero PORTAMENTO, an FM note without an initialized patch and an empty OKI phrase. Compare the event view with the write monitor and Code trace. [Results](VERIFICATION.md#track-inspection-and-dispatch)
- [x] **2. Expose decoded track state.** Add a compact optional view for the selected track. Show octave, tie and duration flags, gate factor, transposes, bend, portamento, raw volume, pan and master operand. Distinguish unset from zero. Demonstrate changes across Step instruction, Step tick and Reset. [Example](README.md#inspect-a-track-and-its-writes)
- [x] **3. [Inspect binary scores in Sequencer](README.md#inspect-a-sequence-binary).** Reuse the JS mapped-image loader and bounded disassembler. Select revision, base and header address. Link the current PC to hex and disassembly even before playback. Preserve text drafts and handle shared track pointers, invalid targets and unknown bytes without running imported data automatically.
- [x] **4. [Export reproducible comparisons](README.md#export-a-sequence-and-register-trace).** Save the assembled original score and a trace with revision, addresses, bank fingerprints and timing settings. Round-trip the demo through the offline comparison tools. Exclude imported bank contents from the trace.
- [x] **5. Recheck the complete user path.** Run the [browser checks](../../../scripts/check_cps1_synth.mjs) and package checks after editor changes. Exercise Files, cassette, pause, step, resume, Stop and switching to Code.

For each driver experiment, an existing private trace can substitute for running the original locally if it identifies the revision and includes the necessary inputs and observations. Keep ROMs, samples and full commercial traces outside the repository.

## Next driver captures

The [external MAME capture path](VERIFICATION.md#external-mame-bus-capture) passed an original Z80 fixture. Continue the [two audio ROM captures](VERIFICATION.md#audio-rom-comparison). [TL timing measured](VERIFICATION.md#note-levels). Examine the repeated OKI writes on 4.25 and trace IX-relative RAM counters on both builds. Follow the [capture procedure](VERIFICATION.md#reference-verification) and retain a baseline with one FM note, one OKI request and one loop. Record the score PC as well as the Z80 PC, raw operands, update boundaries and ordered writes. Change one input at a time. Do not extend one revision's result to another without a matching trace.

| Priority | Experiment | Evidence needed to change playback |
| --- | --- | --- |
| 1 | $08 INSTR followed by the same record, then a different one | Record address, prior channel state, every YM address/data pair and busy waits. Distinguish unchanged writes from capture omissions and check KF at the next attack. |
| 2 | $01 tie off/on with same and changed notes, then $0D zero/nonzero in both directions | Log target and current pitch, gate, KC/KF and key masks through release. Include fractional endpoints and the first update after Key Off. |
| 3 | $05 tempo, $06 gate, packed events, loops and END | Measure IRQ and accumulator carry, gate zero/underflow, simultaneous ready tracks, loop count zero and final release. |
| 4 | $07 volume, $0C bend, $18 pan, $1A master outside 2.00 | Compare carrier and modulator TL, pitch borrow and effect on held notes. Separate FM and OKI. |
| 5 | $19 and $1B–$1F in 3.50 and 5.x | Identify the handler and state changes before assigning semantics. Correlate hardware LFO registers and AM enables with repeated KC/KF and TL writes. |
| 6 | Overlap BGM and effects, then repeat a busy phrase | Capture logical owner, status reads, stop/start bytes, attenuation and board bank latches while voices remain active. |

The pitch, modulation, spacing and OKI allocation surveys are offline experiments. Keep unresolved commands guarded. A new model needs a driver-linked prediction and an independent trace to test it.

## Implementation and evidence ledger

| Work | Evidence | Implementation | Verification |
| --- | --- | --- | --- |
| Inventory V2 revisions, opcode boundaries and pointer encodings | [Decoder survey](OPCODES.md) | Documented | Source checked |
| Extract a local VGM reference window | [Champion Edition observation](VERIFICATION.md) | CLI available | 51 ordered writes independently checked |
| Compare ordered VGM writes with V4.25 audition output | [Encoding probes and timing survey](VERIFICATION.md#v425-ordered-comparison-harness) | Offline CLI for source or mapped bytes | FM order matches, timing differs. OKI pair matches, wider window differs. Same-song ROM comparison pending |
| Record the standard CPS1 audio bus | [MAME 0.289 synthetic run](VERIFICATION.md#external-mame-bus-capture) | Lua taps, bus importer and ordered comparison | 161 accesses, 80 matched writes, 38 samples timing difference. [Timer B fixture](VERIFICATION.md#timer-b-and-score-reads-in-fixed-rom) verified four vector visits and five score reads. [Score PCs observed on two builds](VERIFICATION.md#audio-rom-comparison). RAM and IRQ comparison pending |
| Compare Wait, Gate and Tempo | [MAME work RAM procedure](VERIFICATION.md#work-ram-and-track-counters) | Configurable post-tick store and vector spacing | Synthetic FM1 matched 10 ticks over 16 vector visits. Identify actual field addresses and tick boundary per driver revision |
| Compare track order, next PC and LOOP counters | [Two-track Z80 fixture](VERIFICATION.md#track-order-and-loop-counters) | Per-track RAM markers and optional loop slots 0–3 | Synthetic FM1 and FM2 matched 13 ticks. Original driver order, zero counts and LOOP_BREAK pending |
| SF2CE shared MASTER_VOL on FM attacks | [Original Z80 comparison](VERIFICATION.md#sf2ce-fm-master-volume) | Carrier TL in slot order | 19 cases, 41,616 matched writes. See the tie and fade measurements below. |
| SF2CE tied levels | [Z80 comparison](VERIFICATION.md#sf2ce-levels-through-ties) | Existing NOTE path | 4,680 writes matched across three master writers. |
| SF2CE $F8 and $F9 | [Latch measurements](VERIFICATION.md#sf2ce-sound-latch-fades) | Code snapshot helper | 2,810 states and 3,762 writes matched. See the playback tests below. |
| SF2CE fade changes | [MAME and effect loop](VERIFICATION.md#sf2ce-fade-direction-and-effects) | Code song.fade and [Sequencer controls](VERIFICATION.md#sequencer-fade-controls) | 7 changes, 1,967 snapshots. See matrix below. |
| SF2CE fade matrix | [Eight algorithms and two looping effects](VERIFICATION.md#sf2ce-fade-matrix) | Driver slots sensitivity reset before INSTR | 6,569 music and 32 effect writes matched. See [modulated fade runs](VERIFICATION.md#hardware-lfo-on-instrument-load). |
| 1941 and SF2CE initial FM gate | [Omitted GATE](VERIFICATION.md#initial-fm-gate-factor) | Reset factor to zero | 18 runs and 1,472 key writes matched. Other revisions unverified. |
| Compare VOL, PAN, MASTER_VOL, routing and TL | [Synthetic FM1 volume trace](VERIFICATION.md#volume-pan-and-master-operand) | Track operands and ordered level writes | 13 ticks, 9 selected writes, 1024 Node volume cases |
| Compare BEND, PORTAMENTO and ordered KC/KF/key writes | [Synthetic pitch trace](VERIFICATION.md#bend-and-portamento-preview-at-an-octave-boundary) | Per-tick register comparison and operand latches | 22 ticks, 19 writes and separate Node checks for 256 bend values. Original slide arithmetic and timing remain open |
| FM gate updates at seven fixed tempos | [1941 and SF2CE](VERIFICATION.md#fm-gate-updates) | 544 key writes per driver matched by update | Playback and trace export use the same clock. Test overloaded IRQs |
| TEMPO during held FM notes | [1941 and SF2CE](VERIFICATION.md#tempo-during-held-notes) | 676 key writes and 140 phase resets per driver | See simultaneous writes below |
| Simultaneous TEMPO writes | [1941 and SF2CE](VERIFICATION.md#simultaneous-tempo-writes) | 202 tempo/reset triplets and 535 key writes per driver | See simultaneous attacks below |
| Simultaneous FM and OKI attacks | [1941 and SF2CE](VERIFICATION.md#simultaneous-fm-and-oki-attacks) | 1,188 YM data and 552 OKI command writes in 12 runs. FM retrigger order implemented. 4.25 retry order shared with the Synth. 2.00 delayed starts shared with the Synth | See the busy-state experiment below |
| OKI retries and natural ends | [1941 and SF2CE](VERIFICATION.md#oki-retries-on-busy-and-idle-voices) | 24 cases with matched uninstrumented controls. 18 of 144 SF2CE retries found an idle target | [1941 end timing resolved for MAME](VERIFICATION.md#oki-short-phrase-end-timing). See the SF2CE boundary sweep below |
| SF2CE stop at natural end | [Saved status at $D022](VERIFICATION.md#sf2ce-stop-decision-at-natural-end) | 240 retriggers matched the saved bit in 30 cases with paired controls | See effect ownership below |
| SF2CE BGM and one-shot effects | [Slot mask at $D050](VERIFICATION.md#sf2ce-bgm-and-effect-ownership) | Type $80 before and during BGM notes on all four voices | See the priority sweep below |
| SF2CE effect priorities | [Types $80 and $81](VERIFICATION.md#sf2ce-effect-priorities-and-restarts) | 48 collisions with active priority 3 and incoming 1, 3 or 5 | See extended tests below |
| SF2CE priority zero, three effects and explicit stop | [35 paired runs](VERIFICATION.md#sf2ce-priority-zero-cancellation-and-three-effects) | V3/V4 retained priority after individual stops. Verified equal and lower follow-ups | See song changes below |
| SF2CE stops and song changes | [40 paired trials](VERIFICATION.md#sf2ce-stops-during-bgm-and-song-changes) | $F7 preserved effects. Starting song 2 kept V3/V4 priority after individual stops | See multiple effect owners below |
| SF2CE multiple effect owners | [39 paired trials](VERIFICATION.md#sf2ce-stops-with-multiple-effect-owners) | All 11 masks with two or more owners. FM continues with all four OKI voices occupied | See one-shot boundaries below |
| SF2CE one-shot boundaries | [48 paired trials](VERIFICATION.md#sf2ce-stop-decisions-near-a-one-shot-end) | Code helper okiStop425 matches stop bytes using $D050. Twelve idle slots at write time were still assigned at the ownership read | Model ownership updates and polling in an opt-in 4.25 playback path |
| Compare Tie, Gate and YM key writes | [Synthetic FM1 key trace](VERIFICATION.md#gate-rounding-and-tie-preview) | Compare $08 writes per tick alongside RAM | 28 ticks and 19 key writes matched the audition policy. Original tie transitions and zero gate handling pending |
| Check zero count, nested loops and LOOP_BREAK | [Synthetic branch trace](VERIFICATION.md#zero-count-nested-loops-and-conditional-exit) | Optional noteFlags and four loop counters | 39 ticks and 26 opcode fetches in MAME, five interpreter profiles tested in Node. Original driver pending |
| Select first ROM revision and capture FM, OKI and one loop | [Procedure](VERIFICATION.md) | Pending | Awaiting local reference |
| Decode bounded track slices and display addresses and branch targets | [Opcode survey](OPCODES.md) | Reader and CLI available | [Synthetic opcode, revision and truncation tests](../disassembler.test.mjs) |
| Assemble score text with address context | Single-track source and explicit loop widths | Assembler and CLI available | [Round-trip and label tests](../assembler.test.mjs) |
| Assemble multiple TRACK sections into a song header and track bodies | Revision-specific pointers | Song assembler, CLI and [original duet](duet.seq) | [Expected bytes and execution across five revisions](../song-assembler.test.mjs) |
| Step one track: PC, waits, gate product, operand latches, counted loops, breaks and jumps | Decoder semantics | [Track interpreter](track.js) | [Synthetic execution tests](../track.test.mjs); original driver comparison pending |
| Load a song header from mapped bytes and initialize its track slots | [Pinned sequence reader](../REFERENCES.md) | Binary score loader | [Five revision, shared-code and invalid-header tests](../song-header.test.mjs); original ROM trace pending |
| Step ready FM and OKI slots on shared score ticks | Header slot order selected for inspection | [Score runner](score.js) | [Coincident events, independent ends and faults](../score.test.mjs) |
| Play, pause/resume and tempo carry | Pinned VGMTrans conversion, 62.5 Hz audition | Browser transport and integer audition clock | Synthetic tempo change and duet Play/Step comparison; IRQ timing and driver update order await trace |
| Show KC/KF/Key On for plain FM notes at their source line | Neutral instrument assumptions; one VGM excerpt | Register-client preview | [Three ordered writes compared](VERIFICATION.md#fm-note-register-preview); timing pending |
| Trace positive FM gate expiry to originating NOTE and tick | Logical gate counter; captured Key Off encoding | Score API and source-linked UI | Repeat, simultaneous expiry and reset tested; Z80 release tick pending |
| Audition instrument 0 and plain FM notes while stepping | Original demo patch | Dedicated YM2151 on FM bus | Browser checks pitch/key command order, gate release and reset silence |
| Load V4.25 FM table and switch instruments | Pinned reader and SF2 extractor | Score API and table picker | [Original two-voice PCM comparison](VERIFICATION.md#v425-fm-instrument-table); original driver trace pending |
| Match FM programming order and test attack KF | [292 files and SF2 subset](VERIFICATION.md#instrument-programming-order-and-attack-kf) | Grouped V4.25 preview with TL on NOTE | All eight channels and atomic PCM tested. Investigate fine offsets and tie behavior |
| Measure missing addresses and patch write spacing | [SF2 gap predictions and repeat suppression](VERIFICATION.md#missing-patch-writes-and-spacing) | Offline timing and replay controls | Log Z80 writes and busy waits before applying a timing policy |
| Apply V4.25 slot mask on FM notes | Instrument reader and chip encoding | Score preview and audition | All masks on FM8, isolated ymfm slots and partial-mask VGM observation; original driver association pending |
| OKI PAN, pitch, gate and tie | 1941 and SF2CE Z80 | KC side effect, pending ties and per-driver latches | [5,132 writes and 642 snapshots](VERIFICATION.md#oki-control-instructions). [Ties during effect ownership](VERIFICATION.md#oki-tie-during-effect-ownership) verified for 20 cases. [1941 interactive effects](VERIFICATION.md#1941-interactive-effects) verified for 10 command streams. [Isolated loop timing](VERIFICATION.md#1941-oki-loop-restart-timing) measured for 7,518 restarts. [Concurrent OKI music and effects](VERIFICATION.md#1941-concurrent-oki-loop-timing) checked for 17,066 restarts. [FM load](VERIFICATION.md#1941-fm-load-and-oki-polling) compared across 28 runs. [Browser loop timing](VERIFICATION.md#1941-browser-loop-timing) measured for steady loops. [Priority handoff](VERIFICATION.md#1941-browser-effect-handoff) moved to the audio clock. One status boundary and load-dependent scheduling remain open |
| FM PAN across all 256 operands | 1941 and SF2CE Z80 | Immediate route vs no output change | [36,112 ordered writes](VERIFICATION.md#fm-pan-on-two-drivers) |
| Audition V4.25 FM track volume on carriers | Algorithm 4/7 held-note VGM windows and extractor operand | VOL latch and attack levels | [SF2CE NOTE levels](VERIFICATION.md#note-levels). Investigate upper scale bits |
| V2.00 FM instrument loading, VOL and PAN | 1941 Stage 1 and synthetic tests | Implemented for mapped 32-byte tables | [Verified windows](VERIFICATION.md#1941-fm-records). Check LFO restart, key policies, MASTER_VOL and further revisions |
| 2.00 and 4.25 FM BEND, tie and portamento | [Driver pitch probes](VERIFICATION.md#driver-pitch-probes) | Implemented and checked on 96 tracks | Check combined bend and glide, rests, long downward slides, Key Off and IRQ timing |
| Measure signed pitch ramps and KF timing | [292 files and differential replay](VERIFICATION.md#held-pitch-ramps) | Offline integer and fractional models | Trace isolated $0C and $0D with target pitch and tie state |
| Compare key commands during pitch ramps | [251 runs and two re-attack comparisons](VERIFICATION.md#pitch-ramps-across-key-commands) | Offline key mask and endpoint analysis | Capture same and changed notes with tie and rate independently varied |
| Test pitch landing and release tails | [88 endpoints, 74 releases, three PCM comparisons](VERIFICATION.md#landing-and-release-during-pitch-ramps) | Offline attack KF and freeze controls | Trace target, bend and pitch accumulator through Key Off |
| Check the exceptional landing across instrument programming | [187 attack ramps and two PCM controls](VERIFICATION.md#attack-pitch-inheritance) | Gate-based KC and KF analysis | Capture score commands for the CH8 offset change |
| Separate hardware PM/AM from held pitch and level writes | [178 VGZ files and five PCM comparisons](VERIFICATION.md#fm-modulation-survey) | Survey and differential playback tools | Register effects confirmed in ymfm. Opcode mapping, waveform arithmetic and update phase pending Z80 traces |
| Predict held KC/KF changes | [671 windows](VERIFICATION.md#held-pitch-prediction) | Offline triangle, sine and linear comparisons | Capture driver PC and operands to resolve phase width and rounding |
| Distinguish repeated TL changes from tremolo | [292 files and two PCM comparisons](VERIFICATION.md#held-tl-prediction) | Offline carrier and modulator survey | Check volume commands and hardware AM alongside driver PC |
| Instrument hardware LFO | [1941 and SF2CE](VERIFICATION.md#hardware-lfo-on-instrument-load) | Shared PM/AM, channel sensitivity, SF2CE reset, monitor and example banks | 13,920 ordered YM writes plus two modulated fade runs. |
| Connect remaining FM modulation | [Hardware and software candidates](OPCODES.md) | Software modulation and unverified opcodes remain open | Capture 5 above |
| Inspect OKI phrase and first command byte | Revision-specific decoder and instrument record mapping | Score API, example and optional 4.25 table import | [Five revision tests](../oki-phrase.test.mjs) and browser table replacement |
| Step an OKI note through a dedicated audition chip | Original bank, explicit voice and attenuation | Step trace, PCM mixer bus, selected voice stop | Two simultaneous voices, isolated stop and browser audio checked |
| Select a Files sample bank for Step | Raw phrase table ranges | Separate Sequencer sample bank selector | Same command pair, different rendered samples; empty phrase in browser |
| Classify stops and duplicate requests per OKI slot | [178-file replay](VERIFICATION.md#oki-voice-replay-and-duplicate-requests) | Survey CLI with filtered control renderer | PCM and busy masks match. All 30 idle-to-idle requests point to zero start and stop addresses in the VGM images |
| Test fixed phrase slots, all 24 idle-slot orders and busy replacement | [Slot survey](VERIFICATION.md#oki-slot-selection) | Replay allocation counters | No exact fixed order. Trace logical track ownership and pre-stop mask on Z80 |
| Compare previous phrase slot with idle priority | [Four stop windows](VERIFICATION.md#previous-phrase-slot-versus-idle-priority) | Replay observer | Both predictions have counterexamples. Logical track identity remains unresolved |
| Compare MSM6295 slot status with MAME | [Two synthetic phrases](VERIFICATION.md#msm6295-status-replay-against-mame) | Replay local bus and sample image | 22 reads matched including two busy requests, independent stops, natural end and restart. Chip behavior only |
| Compare MSM6295 PCM, attenuation and competing requests | [MAME WAV and Tetorica replay](VERIFICATION.md#msm6295-attenuation-and-competing-requests) | 16 levels and four background/effect trials | Relative RMS and correlation checked. Original driver priority and absolute board gain pending |
| Distinguish MSM6295 pin 7, Z80 program and sample banks | [Pin and bank trials](VERIFICATION.md#msm6295-pin-7-and-z80-program-bank) | Both divider transitions, program bank control and VGM renderer test | 204 status reads matched on synthetic sf2ce. Other board mappings and driver policy pending |
| Connect OKI driver volume, start/stop, retrigger and allocation | SF2CE ownership and priority measured | [4.25 preview](VERIFICATION.md#driver-slots-in-the-preview) | Retry pairs and cached stop decisions implemented. [2.00 starts and VOL](VERIFICATION.md#1941-oki-volume-and-start-delay) and [4.25 BGM volume](VERIFICATION.md#sf2ce-oki-volume) implemented. [4.25 effect loops](VERIFICATION.md#sf2ce-browser-loop-timing) run on the audio clock. [First effect and BGM retries](VERIFICATION.md#sf2ce-initial-and-music-retry-timing) and adjacent idle and [busy BGM starts](VERIFICATION.md#sf2ce-stop-before-bgm-restart) use measured gaps. [Absent and waiting slots](VERIFICATION.md#sf2ce-skipped-oki-slots) measured. [REST, Tie and effect conflicts](VERIFICATION.md#sf2ce-active-oki-tracks) measured separately. [Mixed commands and timer phase](VERIFICATION.md#sf2ce-mixed-commands-and-timer-phase) calibrated. [Startup phase](VERIFICATION.md#sf2ce-startup-phase) reduces the original 55 early offsets to one. [Polling between attacks](VERIFICATION.md#sf2ce-polling-between-attacks) matches all 4123 offsets including the previous six differences. Check other tempos, FM paths and board bank writes |
| Expose create/load, bank/track setup, transport, reset, instruction/update step, state and trace to JavaScript | [Code API](README.md#javascript-in-code) | Track builder, binary and Files loader, tables, transport, tick and [instruction stepping](README.md#step-instruction), trace implemented | [Trace replay and cancellation](../sequence-code.test.mjs), browser Code and Monaco checks |
| Add Sequencer mode, editable duet and tick trace with source lines | Assembler PC mapping | Browser editor and trace available | Browser step and mode-switch tests |
| Show per-track PC, wait, gate and active loop counters after each tick | Interpreter snapshots | Track tab | Browser checks cover a waiting tick, loop, track end and reset |
| Inspect assembled song bytes and fetched instructions | Assembler image and decoder | Addressed hex viewer and per-event bytes | Browser checks compare duet bytes at the FM1 entry and distinguish gate expiry |
| Add chip monitors and write monitor | Dispatched FM writes and renderer OKI snapshots | Monitor tabs and source-linked history | [Browser playback, pause and step](VERIFICATION.md#sequencer-monitors) |
| Monaco language support | Assembler syntax and selected tables | Highlighting, parameter help, scoped completions and first error | [Completion tests](../sequence-language.test.mjs) and browser checks |
| Edit sequences in Files and round-trip Cassette | UTF-8 .seq source | Project tree, picker, drafts and three original scores | Browser edits and archive round-trip, assembler tests |
| Package the original demo scores | Three original .seq files | Web ZIP assembled locally | [Package check](VERIFICATION.md#event-view-and-package-checks). Publication is separate |

Track unresolved commands individually as observations arrive. Record hardware or ROM confirmation separately from passing a synthetic test.
