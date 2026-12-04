# Analyzer console music inputs

SID, SPC, Saturn SSF/miniSSF, PSF1/miniPSF and SCSP/VSU VGM/VGZ use the main playlist, transport, Master and Effect controls. The folder picker keeps relative library paths and lists the playable songs. Large playlists display 100 tracks per page. SID has an inline subtune selector, and SPC has the BRR explorer and Note-ish views.

## Verified

- PAL single-SID PSID/RSID v2 uses the SID Player machine, built-in IRQ environment and declared/default model. The header selects the initial subtune. Choosing another subtune stops the previous machine and prepares the new selection for Play. Browser checks cover the 6581 PSID, RSID IRQ and 8580 Preview PSID paths. Files requiring external C64 ROMs need the standalone SID Player.

- SID startup shows file reading, engine loading and subtune initialization beside Play. CH1–3 mute independently before the SID filter. The oscillators and envelopes keep running through mute. Volume-register sample playback and filter tails can remain audible with all three voices muted. Master feeds the Analyzer Effect chain in the SID AudioContext.
- Run `node --test docs/vgm_analyzer/sid_mixer.test.mjs` to compare unmuted fixture output with each original engine and exercise all three voices. The packaged browser test also checks mute, Effect gain and bypass at the destination.

- SSF and miniSSF execute the existing Synth sound-board core. PSF1 and miniPSF use the existing Play! HLE machine and MAME SPU. Libraries are resolved by their respective Synth loaders.
- The main monitor exposes 32 SCSP slot mutes, 24 PS1 SPU voice mutes and six VSU channel mutes. SCSP gates direct output and the DSP send, PS1 gates voice mix volume, and VSU uses the hardware renderer's channel mask. Existing DSP/reverb tails decay normally. The player uses the Analyzer Effect controls and saved settings. Mutes take effect as scheduled audio buffers drain.
- SCSP buttons show the 32 KYONB register bits sampled at PCM block boundaries. SSF reads the running sound board in its Worker. VGM reads the running slot registers. Indicators follow the consumed audio position including pause and seek. Mute is independent. Release tails and DSP output can continue after Key Off.
- The browser check uses original executable songs, verifies nonzero PCM for both standalone and library-backed files, and exercises pause, resume and stop. Its VGM fixtures exercise the SCSP renderer and VSU AudioWorklet. Run `node scripts/check_analyzer_console_songs.mjs release/itch_vgm_analyzer_console-test` after packaging with `sh scripts/package_itch_vgm_analyzer.sh console-test`. Extra file arguments exercise a local SSF/PSF set without copying the music into the distribution.
- YM2610 and YM2610B each expose FM, SSG, ADPCM-A and ADPCM-B source volume and mute. Integration tests render each source in isolation through the native engine. Master and chip strips reach 480%, individual YM2608 and YM2610 source gains reach 380%.
- The main Position sliders seek SCSP/VSU VGM, SSF/miniSSF and PSF1/miniPSF during playback or while paused. VSU restores a checkpoint. SCSP and PSF rebuild a separate machine before committing the new position. SSF runs this fast-forward on its Worker. Untimed PSFs show the 30-minute seek limit and continue playing until Stop or a track change.
- Console WAV export runs a separate renderer from frame zero at 44,100 Hz. It snapshots physical CH mutes and Master, bypasses the Analyzer Effect, honors finite track lengths and fades, and bounds untimed PSFs by the selected seconds. The packaged browser check downloads WAVs and compares PCM at full/half Master, with all channels muted and with one physical channel enabled.
- SNES SPC regression checks cover 8-voice monitoring, mute, raw and voice-configured BRR preview and returning to VGM.

## HES

- Standalone HES lists all 256 subtunes. M3U entries supply order, names and optional timings. Untimed playback and the live HuC6280 monitor continue until stopped.
- SoundChip can retain the last six Wave RAM changes on each channel and inspect their timestamps. Both HES and VGM use the same monitor.
- Local checks used HE93003, HECD4010 and KMCD3005. Test recordings and song lists stay outside the repository.
- M3U timing follows the [NEZplug extended playlist format](https://github.com/BouKiCHi/nezplay/blob/master/in_nez.txt). A loop length, a loop start with a trailing hyphen, or a lone hyphen for a whole-track loop extends driver playback. The count includes the first loop (default 2, zero continues until stopped). A missing first-pass duration stays untimed. Fade is applied once after finite playback.
- Follow-up candidates include CD ADPCM and a user-selectable capture length.

## Chip Mixer audit (2026-12-04)

The following inventory covers the strips created by the browser Analyzer for VGM playback. GYM, S98 and traced HES use the corresponding VGM chip configuration. The rows describe the factory gain used when the listener has no saved volume for the strip.

| Factory gain source | Chips |
| --- | --- |
| Analyzer reference measurement | QSound, T6W28, YMZ280B, X1-010, C352, C140, C219, K053260, K054539, RF5C68, Sega PCM, SCC/SCC+, MSM5205, OKIM6295, YM3438, YMF278B |
| Shared listening level | Sega PSG, AY-3-8910, NES APU, Game Boy DMG, HuC6280. The first three also have Analyzer measurements. |
| Shared calibrated chip level | YM2612, YM2203, YM2608, YM2610(B), YM2151 and its YM2164 variant, YM2413, YM3526, YM3812, Y8950, YMF262, RF5C164, PWM, OKIM6258, WonderSwan, POKEY |

- [x] Check factory levels for every supported second-chip strip. Dual POKEY now starts both chips at 41% while keeping independent saved gain, pan and mute. Regression coverage is in `vgm_analyzer/mixer_defaults.test.mjs` under `docs/`.
- [x] Check T6W28 and YMZ280B track changes in the browser with real files. At factory settings the controls showed 46% and 26%. Set them to 67% and 78% during playback, then opened a second track per chip and verified its attached engine gain. Mixer Reset restored YMZ280B to 26% and the next T6W28 load to 46%. Music files remain outside the repository.
- [x] QSound uses a single 0.259664 gain (26% on the slider). A centered 440 Hz PCM sine at volume 0x4000 with zero echo send peaks at 0.128818 after the Mixer. The centered factory ADPCM pulse peaks at 0.059032 alone and 0.185758 with the sine. The combined samples match the sum of the isolated captures. During playback of two Street Fighter Alpha VGZ tracks the 67% override persisted across the track change and Reset restored 26%.
- [x] Nintendo DS has a dedicated strip for 2SF and mini2SF. The centered CH1 PCM16 sine in the ARM7 reference fixture gives a factory gain of 0.519520 at 48 kHz. Playback and WAV share the strip volume, stereo balance and mute. Verified independent Master and CH mute and retained volume across two Chrono Trigger mini2SF files.
- [x] SPC uses an SNES Mixer strip. The original shared 440 Hz BRR reference rendered at 32 kHz has a unity half peak-to-peak amplitude of 0.8550415. The Analyzer PCM target gives 0.150657 gain (15% displayed). The shared preset is 0.131825. Full-track stereo WAV uses an independent emulator and snapshots voice mutes, Mixer, Master and tag fade. Verified a one-voice export, live/export gain ratios, settings across two GD Leen SPC tracks and Mixer Reset.
- [x] SID uses one model-specific strip per loaded file. A single unfiltered 440 Hz triangle at full sustain and volume measured through the 48 kHz Analyzer cores gives gains of 1.113317 (6581) and 0.768532 (8580 Preview). The strip follows all three voices and the chip filter. Gain at 50%, final-output mute, model switching and Reset were checked in Chromium, including Zyron.sid. A synthetic 6581 volume-write probe with all voices muted produced only a near-zero residual; audible digitized playback under voice mute remains unverified.
- [x] Virtual Boy VSU has a stereo Mixer for playback and WAV export. A single centered A4 sine gives a factory gain of 1.1571 (116% displayed). Browser checks covered isolated left and right voices, all voices muted, 50% gain on live and exported audio, track changes between two Bound High! VGZ files and Mixer Reset.
- [x] SCSP VGM, SSF and miniSSF share the SCSP Mixer settings. A centered, full-scale 440 Hz PCM16 sine on slot 1 produced a peak of 4221 in both WAV channels with the shared 0.128826 gain (13% displayed). Browser checks covered live and exported stereo, half gain, hard pan, chip mute, slot mute and settings across format changes.
- [x] PSF1 and miniPSF share the PS1 SPU Mixer default of 0.129331 (13% displayed). Live playback compensates the preview headroom once. Offline WAV uses the core PCM directly. Browser checks with original standalone and library-backed songs verified one isolated voice, half gain, hard pan, mute and a two-second tag fade. WAV amplitude midway through the fade was within 0.1 percentage points of 50% in both formats.

## Next work

- Evaluate periodic SSF machine checkpoints if long, CPU-heavy songs approach the reconstruction deadline.
- PS1 live voice registers and selected-voice dry audition are available in SoundChip for PSF1/miniPSF. Leaving the panel restores the track mix. The monitor uses Synth voice PCM independently of WAV export.
- Evaluate a passive per-slot envelope API for the SCSP cores if release-phase levels are needed.
- NTSC NSF v1 now runs INIT/PLAY through the existing chips/m6502 CPU with decimal arithmetic disabled. Playback, register analysis, DPCM sample memory, Mixer and 5 channel mutes use the NES APU path. M3U rows provide titles and durations. Untimed rows run continuously with a five-second static analysis preview. CPU reads of $4015 approximate enable bits. IRQ-driven drivers, DMA stalls, PAL and expansion audio remain outside this subset.
- NSFe reads INFO/DATA/BANK/RATE and embedded plst/tlbl/time/fade for the same NTSC APU playback path. Unknown durations remain untimed. See https://www.nesdev.org/wiki/NSFe.
- GBS v1: subroutine playback with four DMG channels, relative RST vectors, ROM bank switching, VBlank / timer PLAY and M3U metadata. CPU/APU writes are grouped by callback; no interrupt service, HALT/STOP, LCD timing or exact APU readback. Compare long captures against reference audio.
- GBA ROM-boot GSF and miniGSF play through a dedicated SkyEmu worker. Import the library alongside the songs or open their ZIP. Ace Combat Advance lists nine songs. ROM boot enables CPU IRQ dispatch so VBlank can refill the audio buffer. The IRQ regression cartridge starts a 440 Hz tone only inside its VBlank handler. Play/Ch independently mutes the four PSG voices and Direct Sound A/B. SoundChip shows six stereo peak levels and optional 100 ms Direct Sound A/B FIFO waveforms before mute, aligned to the playing or paused audio position. The GBA Mixer retains gain, stereo balance and mute across tracks. Its default gain of 0.519456 uses a centered 440 Hz signed PCM8 sine on Direct Sound A. Multiboot is unsupported.
- Evaluate SAP (Atari). Each needs a music-driver execution environment. Compare its generated PCM with a reference and determine which register/voice observations can be exposed. Game_Music_Emu provides reference implementations for these formats.
- Evaluate MIDI + DX7 SysEx as a paired input for FM21290. Track program/patch selection and distinguish MIDI events from register writes synthesized by Tetorica.

Reference: [Game_Music_Emu](https://github.com/libgme/game-music-emu).
