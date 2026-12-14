# YM2151 mixer calibration for X and CPS1 Synth

## Keyboard comparison

The target was a factory keyboard level between FM2608 and FM2612 on both a single note and a chord. Each Synth used a fresh Chromium profile, its factory FM voice and default mixer. The same onscreen keyboard mapping played C4 and then C3/E3/G3/C4 for approximately 430 ms. A stereo Web Audio tap immediately before the destination measured RMS across both channels and the largest absolute sample. These are digital amplitudes relative to full scale (1.0). They depend on the selected voice and envelope. They do not measure speaker loudness.

| Synth | C4 RMS | C4 peak | Chord RMS | Chord peak |
|---|---:|---:|---:|---:|
| FM2612 | 0.0492 | 0.1104 | 0.0984 | 0.3969 |
| FM2608 | 0.0177 | 0.0473 | 0.0357 | 0.1682 |
| CPS1 YM2151 | 0.0303 | 0.0628 | 0.0689 | 0.2200 |
| X YM2151 | 0.0295 | 0.0627 | 0.0610 | 0.2342 |

CPS1 previously measured 0.0088 RMS on C4 at its original 100% FM / 85% Master. X measured 0.0218 at the trial setting of 220% FM / 100% Master. Both apps now start at 88% FM, 32% ADPCM and 100% Master, with a 0–480% range for each control. To bring keyboard playing up without amplifying recorded songs, the built-in algorithm 4 voice uses TL register values 38/26/32/17 (previously 38/26/46/31, in register order). VGM playback uses the song's own register writes.

## Recorded music

The table gives the maximum absolute stereo sample produced by the app's song worklet at 48 kHz. It covers the first 30 seconds of each VGM or the end of the track, whichever came first. X used its YM2151/MSM6258 playback engines. CPS1 used its YM2151/MSM6295 worklet's two stereo outputs, summed with the same linear bus gains as the app. Master is 100% throughout. The first two comparisons use 80% ADPCM. The last column gives the factory mix at 88% FM and 32% ADPCM, equivalent to scaling both comparison buses at 220% FM and 80% ADPCM by 0.4. The factory peak across these excerpts was 0.960. Other tracks, later passages and manual boosts may exceed full scale.

| Platform / soundtrack | Track | Seconds | 220% FM, 100% Master | 400% FM, 100% Master | 88% FM, 32% ADPCM |
|---|---|---:|---:|---:|---:|
| X / Akumajo Dracula | 02 Black Mass (Opening).vgz | 30.0 | 1.478 | 2.688 | 0.591 |
| X / Akumajo Dracula | 05 Vampire Killer (Stage 1).vgz | 30.0 | 1.165 | 2.086 | 0.466 |
| X / Akumajo Dracula | 06 Creatures in The Depth (Boss).vgz | 30.0 | 1.872 | 3.296 | 0.749 |
| X / Arcus Odyssey | 01 Opening Theme.vgz | 30.0 | 2.200 | 4.000 | 0.880 |
| X / Arcus Odyssey | 04 Intro Scene.vgz | 30.0 | 2.400 | 4.200 | 0.960 |
| X / Arcus Odyssey | 06 Act 1-1 - Shrine Grounds.vgz | 30.0 | 2.358 | 4.158 | 0.943 |
| X / Asuka 120% Burning Fest. | 02 Title.vgz | 12.2 | 1.273 | 2.204 | 0.509 |
| X / Asuka 120% Burning Fest. | 07 Asuka Stage.vgz | 30.0 | 1.534 | 2.666 | 0.613 |
| X / Asuka 120% Burning Fest. | 09 Torami Stage.vgz | 30.0 | 1.776 | 3.125 | 0.711 |
| CPS1 / Final Fight | 03 Character Select, Name Entry.vgz | 19.7 | 0.880 | 1.262 | 0.352 |
| CPS1 / Final Fight | 05 Round 1 - Slum 1, Round 3, Round 6-1.vgz | 30.0 | 1.402 | 2.171 | 0.561 |
| CPS1 / Final Fight | 12 Round 4 - Industrial Area 1.vgz | 30.0 | 1.212 | 2.094 | 0.485 |
| CPS1 / Street Fighter II - The World Warrior | 05 Japan (Ryu) I.vgz | 30.0 | 1.697 | 2.639 | 0.679 |
| CPS1 / Street Fighter II - The World Warrior | 08 Brazil (Blanka) I.vgz | 30.0 | 1.908 | 2.893 | 0.763 |
| CPS1 / Street Fighter II - The World Warrior | 10 U.S.A. (Guile) I.vgz | 30.0 | 1.669 | 2.292 | 0.668 |
| CPS1 / Street Fighter II - Champion Edition | 05 Japan (Ryu) I.vgz | 30.0 | 1.602 | 2.424 | 0.641 |
| CPS1 / Street Fighter II - Champion Edition | 08 Brazil (Blanka) I.vgz | 30.0 | 1.804 | 2.697 | 0.722 |
| CPS1 / Street Fighter II - Champion Edition | 10 U.S.A. (Guile) I.vgz | 30.0 | 1.645 | 2.116 | 0.658 |
