# Atari Lynx Mikey in VGM Analyzer

The BSD-3-Clause implementation in [mikey_playback.js](../vgm_analyzer/mikey_playback.js)
runs four audio channels per chip. VGM 1.72 clock offset 0xE4 supplies the
master clock. Command 0x40 takes a register and a value. Clock bit 30
indicates two chips and register bit 7 selects the second. Older files
retain the reserved three-byte skip. A clock alone does not enable a part.

The native frame interval is 16 clocks (1 µs at 16 MHz). Between independent
timer underflows the signed outputs hold. System timers 1, 3, 5, 7 can
feed audio timers 0–3 in sequence. A linked channel consumes the prior
independent borrow on the next service cycle. Feedback selects taps in a
12-bit shift register. Integration saturates to signed eight-bit output.
Mute affects the mix while timers continue. SoundChip shows the register
model at the playback position, including after a backwards seek.

## Verification

Run from the repository root:

```sh
node --test docs/vgm_analyzer/mikey.test.mjs
node scripts/check_mikey_browser.mjs
```

For the reference hashes, run the register lists in the test on a reset
libvgm Mikey at 16 MHz, native rate 1 MHz, with no resampling. Each pair
writes the register immediately except [-1, n], which renders n stereo
frames. Append a final 4096 frames. Hash the interleaved signed decimal
L,R samples joined with commas (no spaces or final newline) with SHA-256.
Multiply Analyzer float samples by 32768 before comparison. All nine
cases matched, including counter changes, timer links, stereo, noise,
one-shot, direct output and integration. The browser check uses a local
diagnostic VGM with muted output and tests solo/restore and monitor rows.
No game data or reference emulator is shipped.

## Local VGM audit (2026-12-24)

Blue Lightning (1), Klax (1), Lemmings (19), Malibu Bikini Volleyball (12)
and S.T.U.N. Runner (7) supplied 40 single-chip VGM 1.72 tracks at 16 MHz.
One pass to end per track yielded 153,075,720 VGM samples and 4,902,422
Mikey writes. For each file, the monitor matched sequential state on all
four channels at end and reproduced its early snapshot after rewind.
The first eight seconds (or less for short tracks) produced nonzero PCM
with no clipping or warnings. Chromium and WebKit loaded each ZIP in the
packaged Analyzer and verified output, solo/restore and live monitor
activity on its first track with the browser destination muted.

For the full Native vs libvgm comparison, reset both cores per file.
For each wait, run up to floor(cumulative VGM samples × 1000000 / 44100)
in chunks of at most 4096 frames. Apply each register write in stream
order between waits. Compare both channels before resampling, using
Native float × 32768 against the reference integer. Across 3,471,104,739
stereo frames, zero frames differed. Both sides used the same VGM parser.
This verifies chip output for those inputs, not independent file decoding
or the browser's final sample-rate conversion.

```sh
node scripts/check_mikey_library.mjs DIRECTORY [path/to/mikey_wasm.js]
node scripts/check_mikey_browser.mjs EXTRACTED_ANALYZER_DIRECTORY DIRECTORY
```

DIRECTORY contains only the local Mikey ZIPs. The optional WASM argument
enables a JS vs WASM stereo comparison for the first second per file. All 40 million stereo frames matched.

Hardware timing remains unverified. CPU interrupts
and analog filtering are outside the model. The tests do not establish
sub-frame borrow timing or every control-B status side effect.

## References

- Lynx documentation on [audio](https://www.monlynx.de/lynx/lynx7.html),
  [timers](https://www.monlynx.de/lynx/lynx8.html) and
  [registers](https://www.monlynx.de/lynx/hardware.html).
- libvgm revision faa326bbf6818a435eddf328ca1f9e5cc34d1a42,
  [Mikey by laoo, C port by Valley Bell](https://github.com/ValleyBell/libvgm/blob/faa326bbf6818a435eddf328ca1f9e5cc34d1a42/emu/cores/mikey.c)
  (MIT, comparison only), [header](https://github.com/ValleyBell/libvgm/blob/faa326bbf6818a435eddf328ca1f9e5cc34d1a42/player/vgmplayer.cpp)
  and [command routing](https://github.com/ValleyBell/libvgm/blob/faa326bbf6818a435eddf328ca1f9e5cc34d1a42/player/vgmplayer_cmdhandler.cpp).
