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
  [FM2612](../synth/) is the future audio backend reference. Archive parsing
  reuses the local VGM Analyzer reader and CRC32.

Timing follow-up · [retail update and TempoWait](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L544-L619),
[duration storage](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L929-L957),
[initial accumulator](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L1802-L1824)
and [divider and tempo commands](https://github.com/sonicretro/s2disasm/blob/3195c1bca23bfd39e9772182f1c8277bbf077ef3/s2.sounddriver.asm#L3168-L3228).
The monitor models duration changes only, with FixDriverBugs disabled.
