# Sequencer work list

| Work | Evidence | Implementation | Verification |
| --- | --- | --- | --- |
| Inventory V2 revisions, opcode boundaries and pointer encodings | [Decoder survey](OPCODES.md) | Documented | Source checked |
| Extract a local VGM reference window | [Champion Edition observation](VERIFICATION.md) | CLI available | 51 ordered writes independently checked |
| Select first ROM revision and capture FM, OKI and one loop | [Procedure](VERIFICATION.md) | Pending | Awaiting local reference |
| Build bounded bytecode reader, disassembler and text assembler with address context | Operand widths surveyed | Pending | Round-trip each opcode, branch and truncated input |
| Implement track PC, waits, gates, tempo carry, loops and update ordering | Decoder semantics partly known | Pending | Unit cases plus multi-track loop trace |
| Connect FM patch, KC/KF, carrier TL, key events and modulation | Exact update arithmetic open | Pending | Compare ordered YM writes and timestamps |
| Connect OKI instrument/sample bank, volume, start/stop, retrigger and allocation | Version-specific sample mapping surveyed | Pending | Compare command pairs, busy voices, SFX conflicts and board bank writes |
| Expose create/load, bank/track setup, transport, reset, instruction/update step, state and trace to JavaScript | API design | Pending | Pause/resume/reset and trace replay |
| Add Synth / Sequencer / Code, editor, track/chip monitors, disassembly, hex and write monitor | UI design | Pending | Follow executed bytes to writes during playback and step |
| Ship original demo and independent BSD-3-Clause implementation | Original phrase sketched | Pending | Run bundled demo and check package contents |

Track unresolved commands individually as observations arrive. Record hardware or ROM confirmation separately from passing a synthetic test.
