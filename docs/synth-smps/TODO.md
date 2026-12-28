# SMPS roadmap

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
  Previous DAC mode verified for 30 preceding songs. Restoring the previous
  sequence position, voices and fade remains open.
  All 599,795 non-sample writes matched in combined YM2612/PSG order.
  Cycle-level timing and $2A interleaving remain separate research tasks.
- M5 · Fixed-size sequence and FM editing, PSG envelopes, DAC mappings,
  per-song drafts, audition and SM2 export implemented. Round trip checked
  for 31 local entries. Next, save and reopen project edits including PSG
  and DAC without packaging the original driver. Mnemonic editing and
  relocation remain open.
- M6 · Parse SFX headers separately and verify BGM channel takeover and restoration.
- M7 · JavaScript instruments, keyboard and original project templates.
