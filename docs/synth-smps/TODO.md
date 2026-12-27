# SMPS roadmap

- M1 · Documented Sonic 2 final header and event sizes. Other drivers need separate profiles.
- M2 · SM2 and ZIP import, disassembly and control-flow stepping implemented.
  31 local retail files passed structural checks. Independent base verification pending.
- M3 · Track monitor and YM2612 audition implemented. Next connect PSG tone, noise
  and envelopes, then DAC sample playback from local user data. Keep driver logic separate from UI.
- M4 · Compare time-stamped writes against an authorized local reference run.
  Record revision and timing assumptions. Check loops and hardware DAC separately.
- M5 · Edit sequences, FM voices, PSG envelopes, DAC associations in independent project files.
- M6 · Parse SFX headers separately and verify BGM channel takeover and restoration.
- M7 · JavaScript instruments, keyboard and original project templates.
