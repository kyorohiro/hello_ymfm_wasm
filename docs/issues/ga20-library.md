# Irem GA20 in VGM Analyzer

## Implementation and reference

The JavaScript implementation is BSD-3-Clause. Behaviour was checked against
[MAME iremga20.cpp, d0f1c15](https://github.com/mamedev/mame/blob/d0f1c15a0f6df2dd51a754cb46e6175b7079c8f2/src/devices/sound/iremga20.cpp)
by Acho A. Tang, R. Belmont and Valley Bell (BSD-3-Clause).
No emulator runtime or game data is required by the implementation.

The VGM 1.71 header clock at 0xE0, BF register writes and 93 ROM blocks
were observed in the local corpus. The routing also handles a second chip,
tested with synthetic data only. A ROM block by itself does not activate
a Mixer strip. Select GA20 in the chip monitor. Shift-click a channel
to solo it or restore the previous mute selection.

Four voices read unsigned PCM8, centered on 128. A zero byte ends playback.
A write with control bit 1 set latches the start address in 16-byte units
and restarts the counter at 256. The counter decrements at clock/4 and
advances the address when it reaches the rate register. Volume maps to
floor(256 × value / (value + 10)). Mute keeps position advancing.
Both outputs carry the same mix. Register pair 2/3 appears as Address 2.
Its hardware purpose, other control bits and stereo behaviour are uncertain.
No loop is inferred. The instrument view uses the first trigger rate for
each start address per ROM revision. Missing terminators or gaps prevent
WAV export. The 1 MiB ROM limit follows the 20-bit address range.

## Local checks

Run these from the repository root with the directory containing the ZIPs.

    node --test docs/vgm_analyzer/ga20.test.mjs
    node scripts/check_ga20_library.mjs "$DIR"
    node scripts/check_ga20_library.mjs "$DIR" --isolated
    sh scripts/package_itch_vgm_analyzer.sh ga20-check
    node scripts/check_ga20_browser.mjs "$DIR" release/itch_vgm_analyzer_ga20-check

- 11 archives, 175 tracks. 118 YM2151 + GA20, 7 GA20 only, 50 YM2151 only.
  41 of the FM-only logs include an unused GA20 ROM.
- Full command scans found 475 sample entries across tracks, all with
  contiguous data up to a terminator. This counts uses across files, not
  globally unique sounds.
- First 8 seconds or less of each mix produced nonzero PCM16 with no
  full-scale values or renderer warnings. Isolating GA20 gave nonzero
  output in all 125 applicable files. This check covers one second from
  first sample use, extended to 12 seconds for an initial zero volume.
  Air Assault track 12 first produced GA20 output at about 7.67 s.
- Chromium and WebKit checked the packaged Analyzer with Hill Climber,
  Hook and Mystic Riders. Checks cover output, channel controls, solo
  restore, overview, sample display, WAV container and FM-only handling.
  The ZIP playlist test follows Hill Climber tracks 03 through 06 by
  automatic advance and checks that only one parser URL was loaded.
- Hill Climber 04 and 05 both declare 3,579,545 Hz. Simulating a stale
  unversioned parser without GA20 clock support reproduced an invalid
  zero clock during monitor initialization. The Analyzer import map now
  resolves both parser imports to the same versioned module. This is a
  confirmed failure mode, though the original browser cache was unavailable.
- [Mixer reference](analyzer_arcade_levels_10.json) uses a calibrated
  test signal. GA20 gain 0.540439 leaves other strip defaults unchanged.

These checks do not establish bit accuracy against an arcade board or
full-duration playback equivalence.
