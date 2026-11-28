# tetorica-fm2612

## 1. Try the Playground

Open the Playground and press **Run** to hear the starter score. Play the keyboard, change a voice while listening, or edit a JavaScript live loop and apply it during playback. Use the same sound-chip APIs in a browser app or render PCM offline with Node.js 22+. [Open the Playground](https://kyorohiro.github.io/hello_ymfm_wasm/playground/index.html) · [Runnable examples](https://github.com/kyorohiro/tetorica-fm2612-examples)

Install with `npm install tetorica-fm2612`. **The full package includes two LGPL audio cores.** For a deployment that omits them, see section 8.

## 2. Systems and devices

These are audio capabilities. Some instruments have a standalone API and some also have a Playground client.

| System or device | What you can try |
| --- | --- |
| Mega Drive / Genesis, Master System, Game Gear | FM, PSG tone and noise, Game Gear stereo |
| Mega-CD / Sega CD, 32X | RF5C164 sample playback and PWM |
| NES / Famicom Disk System, Game Boy, WonderSwan | Pulse, wave, noise and device-specific sample channels |
| PC Engine / CD-ROM² | Wavetable voices, ADPCM and CD audio |
| Neo Geo, PC-98, MSX and MSX-AUDIO | FM, SSG, SCC and sample playback, depending on the chip |
| Atari 8-bit, Commodore 64 | POKEY and dual POKEY, SID 6581 and PAL 8580 Preview |
| Super NES, PlayStation, Saturn | BRR voices and SPC songs, PS1 SPU sample voices, experimental SCSP slots and DSP |
| Yamaha DX7, arcade and PC FM boards | Six-operator FM instruments, OPM, OPL and related chips |

## 3. Sound chips

| Family | Included chips and engines |
| --- | --- |
| OPN / OPM | YM2203, YM2608, YM2610 / YM2610B, YM2612, YM3438, YMF276, YMF288, YM2151 |
| OPLL / OPL | YM2413, YM3526, YM3812, Y8950, YMF262, YMF278B |
| DX7 | FM21290 register model, MSFA DX7 engine |
| PSG, wavetable and console APUs | AY-3-8910, Sega PSG, K051649 (SCC), NES APU + FDS, Game Boy APU, HuC6280, WonderSwan, POKEY, SID |
| PCM, ADPCM and DSP | RF5C164, Sega PCM, OKIM6258, OKIM6295, MSM5205, 32X PWM, SPC700 / S-DSP, PS1 SPU, SCSP |

The installed package includes `soundchip.md`, `RUNTIME.md`, TypeScript declarations and `runtime-manifest.json` for API and module lookup. [Detailed API examples from the previous guide](https://github.com/kyorohiro/hello_ymfm_wasm/blob/be2cebbedb52327e8ee2f8e629145c730ebbb318/packages/fm2612/README.md)

## 4. Low-level API · write a Sega PSG tone

In a Node.js ES module, program tone channel 1 and render a quarter second of stereo PCM. The first two writes set its period to 254 (about 440 Hz). The last write sets attenuation.

```js
import {createSoundChip} from 'tetorica-fm2612';

const psg = await createSoundChip('segapsg');
try {
  psg.write(0x8e);
  psg.write(0x0f);
  psg.write(0x94);
  const {left, right} = psg.generateStereo(Math.floor(psg.sampleRate() / 4));
  console.log(left.length, right.length);
} finally {
  psg.dispose();
}
```

## 5. High-level API · play a YM2612 preset

This Node.js example sets a sine voice on CH1, holds a note, then renders its release. Both examples return PCM arrays for playback or WAV export.

```js
import {createSoundChip} from 'tetorica-fm2612';
import {YM2612Synth, YM2612DirectTransport} from 'tetorica-fm2612/ym2612synth.js';
import {FM_PRESETS} from 'tetorica-fm2612/megasynth-fm-presets.js';

const chip = await createSoundChip('ym2612');
try {
  const output = new YM2612DirectTransport(chip);
  const synth = new YM2612Synth({transport: output});
  synth.setPreset(0, FM_PRESETS.sine);
  synth.noteOn(0, 4, 553);
  const held = output.generateStereo(Math.floor(chip.sampleRate() / 2));
  synth.noteOff(0);
  const tail = output.generateStereo(Math.floor(chip.sampleRate() / 4));
  console.log(held.left.length, tail.left.length);
} finally {
  chip.dispose();
}
```

## 6. Tetorica license

Tetorica's original runtime code is available under BSD-3-Clause. Retain the applicable copyright notices, conditions and disclaimer when redistributing. The package includes the Tetorica notice in `sources/LICENSE.tetorica`. Bundled components carry their own licenses below.

## 7. Third-party licenses

| Component in the npm package | License | Where to find the notices |
| --- | --- | --- |
| ymfm (default Yamaha FM backend) | BSD-3-Clause | `LICENSE`, `sources/LICENSE` |
| MAME adaptations for AY, Game Boy, HuC6280, WonderSwan, SCC, OKI, RF5C164, Sega PCM, 32X PWM, PS1 SPU and SCSP | BSD-3-Clause | `licenses/mame-*/` |
| libvgm-derived POKEY and MSM5205 | BSD-3-Clause | `licenses/libvgm-pokey/`, `licenses/libvgm-msm5205/` |
| JSNES and fixNES FDS | Apache-2.0 and MIT, respectively | `licenses/jsnes/`, `licenses/fixnes-fds/`, `licenses/tetorica-nes/` |
| Google MSFA and its DX7 WASM adapter | Apache-2.0 | `msfa_dx7/LICENSE`, `msfa_dx7/THIRD_PARTY_NOTICES.md` |
| chips/m6581 and sidera 8580 Preview | zlib and MIT, respectively | `licenses/chips-m6581/`, `sources/SID8580.md` and its Rust/toolchain notices |
| Nuked-OPN2 (alternative YM2612 backend) | **LGPL-2.1-or-later** | `licenses/nuked-opn2/`, `sources/Nuked-OPN2.md` |
| snes_spc (SPC playback and SNES BRR instrument rendering) | **LGPL-2.1-or-later** | `licenses/snes-spc/`, `sources/SNES-SPC.md` |

The installed `THIRD_PARTY_LICENSES.txt` indexes component notices and source kits. The bundled synthetic OPNA rhythm data has its own BSD-3-Clause notice in `assets/opna-rhythm/LICENSE`.

## 8. Ship without the two LGPL audio cores

For YM2612 use the default ymfm backend. Leave the Nuked-OPN2 option and the SPC/SNES rendering features disabled. The loaders instantiate WASM on demand. In your **deployment output**, omit these two binaries:

- `generated/nuked_opn2_wasm.wasm`
- `generated/spc_wasm.wasm`

Other chips can still load their own WASM. Some shared Worklets import the JavaScript loaders statically, so keep the loader modules when those Worklets are used. Check the final bundle for renamed or inlined copies if your bundler processes WASM.

If you distribute source or copy the entire npm directory, it also contains the LGPL implementations in `sources/third_party/nuked-opn2/` and `sources/third_party/snes-spc/`. Package only the runtime files and notices for the components you actually ship. Installing the full npm tarball always installs those sources and binaries. If you distribute either core, its license, corresponding source and rebuild instructions are listed in section 7.

## 9. Release history

- **0.2.49** — Reorganized the npm guide and documented how to exclude the two LGPL cores from a deployment. Same runtime as 0.2.48.
- **0.2.48** — Web Audio Playground shares one FM21290 instrument between the `dx7` and `fm21290` names.
- **0.2.47** — Added FM21290 register access and offline rendering, plus live envelope edits in the bundled DX7 engine.
- **0.2.46** — Added timed register operations for Game Boy and SID.

[Earlier releases and detailed notes](https://github.com/kyorohiro/hello_ymfm_wasm/blob/be2cebbedb52327e8ee2f8e629145c730ebbb318/packages/fm2612/README.md#release-notes)
