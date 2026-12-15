# Reference verification

Status: decoder survey only. No MAME/Z80 trace has been collected for this Sequencer.

1. Identify the local, lawfully supplied ROM set, board, driver revision, program/sample SHA-256, song ID and address base. Record the emulator build, clocks and start condition. Keep ROM contents and commercial music outside distribution.
2. In MAME record the Z80 IRQ boundaries, instruction PC and ordered bus writes with emulated timestamps. Resolve YM address/data pairs, raw OKI command bytes and each board-specific bank latch separately. Distinguish program banking from sample banking. Track PC and counters need driver RAM observations.
3. Select a short passage containing an FM note, OKI trigger and loop. Compare event counts, register addresses, values, ordering within each update and elapsed emulated time across updates. Record the time unit, alignment event and tolerance with the result. Report the first divergent update and neighboring writes.
4. Cross-check with VGM where available. VGM can establish chip-write order at the capture resolution. It cannot identify a track PC, an unlogged board latch or the cause of a write. Keep decoder-only, VGM and Z80 results distinguishable.
5. Publish reproducible tests with original fixture bytes, self-authored voices and samples. Record local reference observations, source revisions and mismatch summaries without bundling commercial assets.

For each result record the opcode and operands, starting state, revision, affected tracks/voices, expected and observed writes, timing difference, and a test or capture procedure. Shared timestamps must retain event order.
