# HES input

A standalone HES contributes 256 numbered playlist entries. A companion M3U supplies named entries in their listed order. Only the selected entry runs. Untimed subtunes execute continuously from their driver state until Stop or a track change. The live HuC6280 monitor follows the running track; static analyses inspect a five-second preview. Choose a finite duration for WAV export. Timed entries use the M3U duration plus any fade and advance through the playlist. CD audio, CD ADPCM and M3U loop timing are unsupported.

CPU, MMU/timer/IRQ bus and HES container parsing in huc6280.js, bus.js and hes-file.js come from [hes-js at 9b9d20c](https://github.com/digital-sound-antiques/hes-js/tree/9b9d20c/src), copyright 2026 Mitsutaka Okazaki. They were transpiled to JavaScript. The bus routes PSG writes to Tetorica and allows additional RAM banks. The [ISC license](LICENSE.md) accompanies the files. The register capture and worker adapter are Tetorica code under BSD-3-Clause. The resulting trace plays through the existing Analyzer HuC6280 engine. Commercial HES files and accompanying playlists are not distributed.

The HES host schedules periodic VBlank events. Explicit VDC CR writes control
VBlank IRQ enable, and reading status clears the pending VBlank. Files without
CR setup keep automatic acknowledgment on handler entry. Display power-on
timing is not emulated. See the [MAME startup probes](https://github.com/kyorohiro/hello_ymfm_wasm/blob/main/docs/synth-huc6280/REFERENCES.md).
