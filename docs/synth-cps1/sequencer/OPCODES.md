# CPS1 V2 opcode survey

The baseline is the [pinned VGMTrans V2 decoder and its tables](../REFERENCES.md). Operand lengths exclude the opcode. A range covers every byte in the range. These are decoder observations for the revisions listed in the [design](README.md). See [audio ROM comparisons](VERIFICATION.md#audio-rom-comparison) for measured exceptions to the decoder-only evidence. Mnemonics are working editor names.

| Hex | Operand bytes | Reader interpretation and state | Chip question for capture |
| --- | --- | --- | --- |
| 00 | 0 | Toggle duration-table bit 5. | Changes later event spacing. |
| 01 | 0 | Toggle tie bit 6. | 2.00, [3.50](VERIFICATION.md#magic-sword-350-fm-pitch) and 4.25 FM suppress gate expiry and the next attack. [OKI](VERIFICATION.md#oki-control-instructions) suppresses retrigger across rests. 1941 consumes tie on NOTE, SF2CE retains it. [Instrument changes during ties](VERIFICATION.md#instrument-changes-during-ties). [Measurements](VERIFICATION.md#driver-pitch-probes). [5.x](VERIFICATION.md#fm-gates-and-slides-in-500-and-502) Pending tie also skips vibrato phase reset. |
| 02 | 0 | Set bit 4 for one duration-table lookup. | Changes next event spacing. |
| 03 | 0 | Toggle the +24 semitone flag (bit 3). | [5.00/5.02](VERIFICATION.md#packed-note-flags-in-500-and-502) FM pitch and OKI phrase selection measured. SF2CE OKI skips this toggle. |
| 04 | 1 | Merge operand with note state after masking old state with 97 hex. | In 5.00/5.02 the full operand is ORed in, including octave and tie bits. |
| 05 | 2 | Big-endian ticks per iteration, interpreted with eight fractional bits. | [1941 and SF2CE](VERIFICATION.md#tempo-during-held-notes) write the shared increment low byte first and clear the fractional phase even when reissuing the same tempo. [5.00/5.02 music](VERIFICATION.md#music-tempo-across-zero-waits) uses the new increment on the next pass across both chips, retaining fractional waits. [Host $FA](VERIFICATION.md#music-tempo-adjustment-fa) adds a separate offset to the music increment. The last [slot to write](VERIFICATION.md#simultaneous-tempo-writes) sets the next increment. IRQ cadence remains open. |
| 06 | 1 | Set gate factor for subsequent notes. [3.50 timing](VERIFICATION.md#magic-sword-350-fm-pitch). | 2.00 and 4.25 FM [initialize to zero](VERIFICATION.md#initial-fm-gate-factor) and send repeated Key Off writes around zero. [Timing and carry](VERIFICATION.md#fm-gate-updates). No timed OKI stop in 1941 or SF2CE. [5.x](VERIFICATION.md#fm-gates-and-slides-in-500-and-502) Scale the fractional wait. Zero disables timed release. |
| 07 | 1 | Track volume. [3.50 OKI](VERIFICATION.md#magic-sword-350-oki-starts) combines wrapped 8 minus VOL with a master nibble. Results above 8 suppress the entire request. [1941 OKI](VERIFICATION.md#1941-oki-volume-and-start-delay) ORs the entire wrapped byte (8 minus VOL) with the selected voice bit. | [V2.00 FM](VERIFICATION.md#1941-fm-records) rewrites all four TL registers immediately. 3.50 and 4.25 FM audition store VOL and emits levels on NOTE. [Observed timing](VERIFICATION.md#note-levels). [Observed writes and provisional formula](VERIFICATION.md#v425-track-volume-audition). [SF2CE OKI](VERIFICATION.md#sf2ce-oki-volume) uses a shared offset and skips results outside 0–8 in Driver slots mode. [5.x FM](VERIFICATION.md#fm-instruments-and-levels-in-500-and-502) stores VOL for carrier attenuation on the next NOTE. |
| 08 | 1 | Instrument index. V2.00 FM uses a 32-byte record with key bits at +0. 3.50 and 4.25 FM use 40 bytes with signed transpose at +0. | [Hardware LFO and phase reset](VERIFICATION.md#hardware-lfo-on-instrument-load), including [other held channels](VERIFICATION.md#shared-lfo-during-ties) and [SF2CE reset timing](VERIFICATION.md#sf2ce-phase-reset-during-a-held-note) and [multiple reset requests](VERIFICATION.md#multiple-phase-resets-in-one-update). [V2.00 INSTR order and levels](VERIFICATION.md#1941-fm-records). Verify other revisions separately. [5.x FM](VERIFICATION.md#fm-instruments-and-levels-in-500-and-502) uses 32 bytes with TL at +28–31, written at NOTE. |
| 09 | 1 | 2.00, [3.50](VERIFICATION.md#magic-sword-350-fm-pitch) and 4.25 FM store (operand × 12) modulo 256 separately from note flags. 5.00/5.02 FM and OKI use (flags AND $F8) OR operand. | 1941 OKI stores octave × 12 separately, SF2CE OKI skips it. |
| 0A | 1 | Global transpose, signed. | Combined with track transpose before [driver-specific FM range handling](VERIFICATION.md#fm-pitch-range). |
| 0B | 1 | Signed track transpose. FM normalizes the target before selecting glide direction. | 1941 OKI stores $0B–0D, SF2CE OKI skips them. [No phrase change](VERIFICATION.md#oki-control-instructions). |
| 0C | 1 | Signed pitch offset in 1/256 semitone units. | 2.00, [3.50](VERIFICATION.md#magic-sword-350-fm-pitch) and 4.25 FM latch until NOTE and write all eight KF bits. SF2CE uses the [attack KC for TL scaling](VERIFICATION.md#attack-tl-at-pitch-boundaries), including the starting pitch of a glide. [5.x](VERIFICATION.md#fm-gates-and-slides-in-500-and-502) Clamp the high byte after signed addition. |
| 0D | 1 | Unsigned portamento rate. | 2.00, [3.50](VERIFICATION.md#magic-sword-350-fm-pitch) and 4.25 FM move 2 × rate units per [waiting driver update](VERIFICATION.md#fm-tie-and-glide-timing). [1941 continues below the destination](VERIFICATION.md#glide-tempo-and-lower-boundary). 3.50 and SF2CE clamp to it. [5.x](VERIFICATION.md#fm-gates-and-slides-in-500-and-502) Double modulo 256 and stop on exact landing in either direction. |
| 0E–11 | 3 | Four loop-counter slots. Count byte then destination. 2.00 clears and exits on equality, otherwise increments modulo 256 and jumps. 3.50, 4.25, 5.00 and 5.02 load and jump at zero, otherwise decrement and jump if still nonzero. | [FM1 and OKI1 trace](VERIFICATION.md#original-loop-counters). [3.50 and 5.x branch reads](VERIFICATION.md#branch-reads-in-350-500-and-502). |
| 12–15 | 3 | For corresponding slot at count 1, clear slot, merge first operand into note state as in 04, and jump using next two bytes. Otherwise skip operands. | Tests raw counter 1, reached on the first return in 2.00. Branch and clear measured on all five profiles. An untaken break reads the flag through 4.25 and skips it in 5.x. [Flag merge verified](VERIFICATION.md#original-loop-break-flags) on FM1 and OKI1. [FM bit 7](VERIFICATION.md#loop_break-fm-key-writes) suppresses the immediate attack, bit 6 ties into the following note. |
| 16 | 2 | Unconditional jump. | Compare cycle length and event order at loop boundary. |
| 17 | 0 | End track. | Measure key release and remaining OKI playback. |
| 18 | 1 | PAN byte | [1941 FM](VERIFICATION.md#fm-pan-on-two-drivers) writes (previous & $3F) OR operand immediately. 3.50, SF2CE and 5.x consume the byte without changing routing. All 256 values tested on both sets. 1941 OKI1–4 write FM1–4 KC using an independent latch. SF2CE OKI skips PAN. |
| 19 | 1 | 1941 SKIP_BYTE consumes one literal. [SF2CE TL_BIAS](VERIFICATION.md#sf2ce-operator-level-bias) stores the FM operand for NOTE, while OKI consumes it. [3.50](VERIFICATION.md#magic-sword-350-attack-levels) applies the bias at NOTE to all four slots. 5.x skips one byte. | [1941 FM1 and OKI1](VERIFICATION.md#1941-opcode-table-boundary) matched controls for all 256 values, excluding timers. |
| 1A | 1 | Reader updates sequence master volume. [3.50](VERIFICATION.md#magic-sword-350-master-volume) uses separate music and effect offsets on carriers at NOTE. | [SF2CE](VERIFICATION.md#sf2ce-oki-volume) changes the shared offset for subsequent OKI starts in slot order. [FM attacks](VERIFICATION.md#sf2ce-fm-master-volume) apply the shared level to carrier TL. Outside the 1941 dispatch table. [5.x FM](VERIFICATION.md#fm-instruments-and-levels-in-500-and-502) scales shared BGM gain for subsequent notes. |
| 1B | 1 in 5.x | VIB_DEPTH loads a two-byte depth using the low seven bits. | Software pitch modulation. [FM wait updates](VERIFICATION.md#software-vibrato-in-500-and-502) write KC then KF. |
| 1C | 1 in 5.x | SKIP_1C advances the data pointer. | No tremolo action in either tested 5.x handler. |
| 1D | 1 in 5.x | VIB_RATE stores the phase increment at IX+$21. | No direct chip write. |
| 1E | 1 in 5.x | VIB_FLAGS updates IX+$20 with (old AND $FE) OR operand. | Bit 0 resets phase and quadrant on the tested FM retriggers. |
| 1F | 1 in 5.x | SKIP_1F advances the data pointer. | No direct chip write. |
| 20–FF | 0 | Upper three bits select duration (1–7); low five select rest (0) or note (1–31). | FM pitch/key events; OKI sample start and stop depend on revision and driver. |

**5.00 and 5.02 OKI music.** NOTE selects
`(noteCode - 1 + octaveOffset) & 127`, including phrase zero. INSTR
does not select the sample. Incoming tie (flag bit 7) suppresses the
request. NOTE then copies bit 6 into bit 7 even after suppression.
REST preserves the tie. The tested gate and pitch controls did not
alter the observed sample commands. VOL and MASTER_VOL determine
the second start byte. See [busy polling and volume sweeps](VERIFICATION.md#oki-music-slots-in-500-and-502).

In 1941 (2.00) $1A–$1F and in Magic Sword (3.50) and SF2CE (4.25) $1B–$1F have **no established operand length**.
These values lie outside the measured tables. See the [Z80 handler checks](VERIFICATION.md#upper-control-tables-in-350-500-and-502). Linear disassembly emits the opcode alone as DB. Execution and
reachable-image inspection stop at its address.

In the [banked branch experiments](VERIFICATION.md#banked-branches), 1941 and SF2CE fetch the opcode and count or flag byte on every $0E and $12 visit. If the branch falls through, they add two to the resulting PC without fetching the destination. GOTO and taken branches read each target byte separately. After reading $C000 the next sequential byte is at $8001 for 1941 and $C001 for SF2CE. This distinction also applies within an address word.

For loop destinations through 4.25, the reader takes a two-byte big-endian absolute address. The reference reader has a one-byte backward form. [5.00/5.02 Z80 measurements](VERIFICATION.md#branch-reads-in-350-500-and-502) show that LOOP, LOOP_BREAK and GOTO all use a signed big-endian two-byte displacement, including forward destinations. Relative offsets are based at the end of the instruction.

In [5.00/5.02](VERIFICATION.md#packed-note-flags-in-500-and-502) bits 4 and 5 together select table 3 for one event (36, 60, 84, 36, 60, 84, 108 ticks). Otherwise the duration lookup consumes bit 4 first (table 2); otherwise bit 5 selects table 0 when set, table 1 when clear. For selector 3 the corresponding waits are 18, 8 and 12 ticks respectively. The decoder computes the gate product as the high byte of duration times gate factor, and adjusts duration for MIDI note export. For [SF2CE zero waits](VERIFICATION.md#sf2ce-alternate-duration-tables), NEXT_TABLE selectors 1 and 7 produce a second OKI1 attack one driver update later in the measured sequence. The 4.25 playback clock defers the next fetch after a zero NOTE or REST by one update. The following FM NOTE writes a zero key mask in the tested cases. [5.00/5.02 zero waits](VERIFICATION.md#zero-waits-in-500-and-502) defer the next fetch by one update and retain the FM key mask. For OKI in 5.00/5.02 the reader derives the program from note code plus octave offset minus one. Its exported constant MIDI pitch is a representation choice.

Bytes 20–23 enter the packed event path before the control-opcode switch, despite duplicate case labels in the upstream source. Unknown operands should remain visible as raw bytes; execution of unverified opcodes should report revision, PC and bytes.

### Modulation candidates $1B–$1E in unmeasured revisions

[Register survey and PCM comparisons](VERIFICATION.md#fm-modulation-survey) show hardware PM/AM configurations in some packs and repeated pitch or level writes in others. Sequence opcode numbers and YM register addresses are separate namespaces. No correspondence between these four operands and specific registers has been established. Preserve raw operands and the unknown-opcode stop.

[Held pitch prediction](VERIFICATION.md#held-pitch-prediction) compares candidate software waveforms across KC changes. Triangle-like motion alone cannot identify the instruction or its operand scale.

[Held TL prediction](VERIFICATION.md#held-tl-prediction) found repeated carrier levels with irregular time gaps. Keep automated tremolo attribution unresolved.

### Pitch bend and portamento candidates $0C–$0D

[Held pitch ramps](VERIFICATION.md#held-pitch-ramps) include constant signed increments spanning KC boundaries. The VGM survey cannot disambiguate these commands or establish whether either operand controls the rate. The [controlled Z80 experiments](VERIFICATION.md#driver-pitch-probes) separate these effects.

### Tie and portamento $01 / $0D

[Key command survey](VERIFICATION.md#pitch-ramps-across-key-commands) found pitch changes both with and without a release. A held key mask cannot establish a tied note boundary or an active portamento rate.

[Landing and release measurements](VERIFICATION.md#landing-and-release-during-pitch-ramps) support testing attack KF retention and continued pitch writes after Key Off. The $0D rate conversion and its interaction with $01 remain unresolved.

[Attack pitch inheritance](VERIFICATION.md#attack-pitch-inheritance) documents an offset change across one ramp even though no KC/KF write preceded the new attack after release. The cause remains unresolved.

### INSTR register order

The V4.25 table preview writes route, then four slots per parameter group in the order DT1/MUL, KS/AR, AM/D1R, DT2/D2R, D1L/RR and finally TL. [Register comparisons and tuning controls](VERIFICATION.md#instrument-programming-order-and-attack-kf) support this relative order. Timing, skipped writes and instrument-specific fine tuning remain unverified.

[Spacing across missing addresses](VERIFICATION.md#missing-patch-writes-and-spacing) supports retaining register positions in timing experiments. Capture gaps do not establish a driver-side write cache or a universal per-write delay.
