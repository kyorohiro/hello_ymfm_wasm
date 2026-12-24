# MultiPCM library check

Run `node scripts/check_multipcm_library.mjs DIRECTORY` on local ZIP files.
Each JSON line describes a track or import error. The script uses the
Analyzer ZIP reader, scans sample use through the end command and renders
the first eight seconds (or the full shorter track) at default levels.
Counts include separate uses across files and chips. No input or audio is
stored in this repository.

## 2026-12-24

| Pack | Tracks | Sample entries |
|---|---:|---:|
| Daytona USA | 45 | 876 |
| Desert Tank | 15 | 177 |
| Hard Dunk | 16 | 222 |
| OutRunners | 47 | 577 |
| Stadium Cross | 13 | 107 |
| Title Fight | 9 | 66 |
| Virtua Cop | 17 | 255 |
| Virtua Fighter | 16 | 406 |
| Virtua Racing | 21 | 349 |
| Wing War | 25 | 427 |
| Total | 224 | 3462 |

OutRunners used B5 ports 11h and 12h without C3. Pre-Stage selected bank
6 for the low window, mapping logical 100000h to ROM 300000h. Before the
fix, 32 intros were silent and 471 sample entries lacked matching ROM data.
After the fix all 224 intros had nonzero output, with no renderer warnings
or full-scale PCM16 samples. All sample entries had ROM coverage. Chromium
and WebKit displayed 11 samples for Pre-Stage with WAV download enabled.

187 files used one chip and 37 used two. No YM3438 or packed 12-bit sample
was observed. These are covered by synthetic tests. This check establishes
coverage and signal presence only. It does not compare against a hardware
recording or validate the entire audio duration.

## Voice monitor

Select a channel under MultiPCM. Orange marks the loop start and cyan marks
the current frame. The cyan marker disappears when playback ends. Show all
waveforms uses the same markers on each channel.

The envelope stage and level (0–1023) follow the current position. The
second plot is a guide using the selected pitch and current AR, D1R, DL,
D2R, RR and key rate scaling. It runs a copy of the envelope through the
same core with a key-off at one second, ignoring sample end and later writes.
The LFO frequency reflects the core's integer phase increment. Vibrato and
tremolo show depth codes and separate phase positions, not cents or dB.

Run `node --test docs/vgm_analyzer/multipcm.test.mjs` for the 641-point
guide comparison and phase checks. Run `node scripts/check_multipcm_browser.mjs`
to check marker pixels and channel changes in Chromium and WebKit.
