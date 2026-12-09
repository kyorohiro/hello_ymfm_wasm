# Tetorica GBA MP2K Synth

Extract the ZIP, run `python3 -m http.server 8000` in the extracted directory and open http://localhost:8000/. Play the factory Reed with the Keyboard. On a fresh cassette, open Sequencer beside Code to edit the MP2K commands in held-duet.json. Choose Apply track, then Preview to hear your changes. The two TIE commands start a chord. Move the first EOT to hear how long the upper note rings. Use ;; or # for comments. The Code tab runs JavaScript. Use Export cassette in the menu to keep your WAVs, instruments, score and scripts together.

## Source and notices

The editable MP2K renderer, sound controls, sequencer, shared Tetorica browser modules and factory examples are distributed under the project's [BSD 3-Clause license](LICENSE). The factory WAVs are generated locally by pcm-demo.mjs. icon.webp is the Tetorica application artwork.

Cassette ZIP handling uses fflate. Its [MIT license](playground/vendor/fflate-LICENSE) accompanies the module. The optional Monaco editor (Microsoft, MIT) loads version 0.52.2 from cdnjs. Offline, Code and the Sequencer command editor use built-in text editors. GSF playback uses the [SkyEmu GBA core and replacement BIOS](vgm_analyzer/gsf/NOTICES.txt) (MIT). DMG VGM playback uses the [MAME-derived Game Boy APU](licenses/gameboy-LICENSE) (BSD-3-Clause). Game data and Nintendo SDK code are outside the distribution.

## Scope

The renderer models observed MP2K PCM and PSG behavior. Reference comparisons use two GBA titles, Klonoa and Guilty Gear X Advance Edition. Their exact SDK revisions have not been identified. Track pitch modulation was verified under the tested conditions. Volume and pan modulation and delayed LFO onset still need an effective reference stimulus. The sequencer supports per-track command text and structured Tetorica scores. Cassette song files store both formats as JSON. Use Menu → Import → GSF / DMG VGM to add reference tracks locally. Select miniGSF files with their GSFLIB dependencies. Play starts the selected reference alongside the instrument. Output shows the mixed waveform or spectrum. Imports stay in this session and do not become editable MP2K scores.

The Mixer has separate GBA Direct Sound (FIFO A/B) and DMG APU levels for live playing and reference playback. Both range from 0 to 480%. Master controls their combined output. Open Sequencer beside Code to edit a score.

Open SoundChip to switch between GBA Direct Sound and DMG APU. During reference playback, DMG APU shows channel registers and GBA Direct Sound shows FIFO routing, timer selection and the sampled A/B outputs. In MP2K → PCM, GSF images with a recognized SoundInfo layout also show physical voices, envelope values, read rates and available owner-track controls. These playback readings do not overwrite cassette presets.

Setting → **Save PCM, kit and split edits to CH1–CH16 presets only** is on by default. Selecting a library sound auditions it. The first edit creates a channel preset under `presets/`, such as `ch1.json`. AUTO uses the track currently shown. The channel preset references the original sample and stores its edited settings, including changes to a WAV inside a kit or key split. Auto apply, Save and Discard act on the displayed edit target. To edit a library preset directly, turn protection off and select that preset. The protection preference is remembered in this browser.
