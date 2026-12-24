#!/bin/sh

set -eu

ROOT_DIR=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
node "${ROOT_DIR}/scripts/runtime_artifact_profiles.mjs" analyzer --check
node "${ROOT_DIR}/scripts/generate_soundchip_mixer_presets.mjs" --check
node "${ROOT_DIR}/scripts/generate_analyzer_mixer_defaults.mjs" --check
RELEASE_DIR="${ROOT_DIR}/release"
VERSION="${1:-dev}"
STAGE_DIR="${RELEASE_DIR}/itch_vgm_analyzer_${VERSION}"
ZIP_PATH="${RELEASE_DIR}/hello_ymfm_wasm_${VERSION}_itch_vgm_analyzer.zip"

ANALYZER_DIR="${ROOT_DIR}/docs/vgm_analyzer"
DOCS_JS_DIR="${ROOT_DIR}/docs/js"
LICENSE_FILE="${ROOT_DIR}/LICENSE"

ANALYZER_FILES="
console_songs.js
ds_song.js
console_wav_worker.js
sid_song.js
console_vgm.js
spc_analyzer.js
spc_brr_candidates.js
spc_brr_preview.js
spc_noteish.js
spc_noteish_worker.js
snes_notes.js
snes_score.js
desktop_interface.js
tfi_extract.js
fm_snapshot.js
fm2612_voice_view.js
tfi_archive.js
stored_zip.js
continuous_driver.js
archive_import.js
zip_reader.js
analyzer_core.js
vgm_json.js
score_groups.js
score_group_ui.js
playback_core.js
playback_mixer.js
ym2608_source_mix.js
mixer_defaults.js
mixer_calibration_data.js
mixer_ui.js
audio_preferences.js
index.html
support.html
analyzer_theme.css
tfi_info.js
ay8910_monitor.js
opn_ssg_envelope.js
ym2413_monitor.js
ym2413_notes.js
ymf262_notes.js
opl_notes.js
scc_notes.js
scc_monitor.js
msx_notes.js
opl_monitor.js
opl3_fm_monitor.js
mgsdrv_mml.js
tfi_info.css
vgm_analyzer.js
noteish_dom.js
command_editor.js
sample_explorer.js
sample_core.js
gameboy_waves.js
gameboy_instruments.js
gameboy_voices.js
gameboy_voice_view.js
gameboy_wave_view.js
wonderswan_waves.js
wonderswan_wave_view.js
wonderswan_voice_samples.js
wonderswan_voice_render.js
wonderswan_voice_view.js
sample_render.js
ymf278b_samples.js
ymf278b_pcm_monitor.js
rf5c164_samples.js
segapcm_samples.js
segapcm_monitor.js
oki6258_samples.js
dac_samples.js
gym_file.js
mdx_import.js
mdx_worker.js
sample_window.js
ym2612_dac_monitor.js
pwm_samples.js
opn_adpcm_monitor.js
opn_adpcm_a_waves.js
opn_channel_mutes.js
psg_monitor.js
psg_volume_history.js
t6w28_monitor.js
t6w28_notes.js
pocket_dac_monitor.js
t6w28_playback.js
channel_level_history.js
gameboy_length.js
gameboy_sweep.js
gameboy_sweep_history.js
gameboy_envelope_history.js
rf5c164_monitor.js
source_mutes.js
msx_mutes.js
opm_monitor.js
oki6295_monitor.js
k054539_instruments.js
k053260_instruments.js
pcm_instrument_samples.js
c140_instruments.js
oki6295_instruments.js
sample_instruments.js
opm_export.js
opm_mml.js
mdx_export.js
opm_tfi.js
opm_info.js
sbi_export.js
sbi_ui.js
sbi_info.js
opm_notes.js
vgm_mml.js
vgm_notes.js
tone_notes.js
gameboy_notes.js
stream_monitor_cursor.js
wonderswan_monitor.js
msm5205_monitor.js
oki6258_monitor.js
register_readout.js
pwm_monitor.js
y8950_adpcm_monitor.js
huc6280_monitor.js
huc6280_instruments.js
huc6280_notes.js
wonderswan_notes.js
scsp_slot_view.js
vsu_voice_view.js
ds_voice_view.js
vsu_instruments.js
vsu_song_worker.js
vsu_song_timeline.js
nes_voice_view.js
qsound_monitor.js
qsound_instruments.js
qsound_preview.js
c140_playback.js
c219_playback.js
c352_playback.js
k054539_playback.js
ymz280b_instruments.js
ymz280b_monitor.js
x1_010_monitor.js
x1_010_instruments.js
x1_010_playback.js
ymz280b_playback.js
mikey_playback.js
mikey_monitor.js
k007232_playback.js
k007232_monitor.js
upd7759_wasm.js
upd7759_playback.js
upd7759_monitor.js
ga20_playback.js
ga20_monitor.js
multipcm_playback.js
multipcm_monitor.js
multipcm_instruments.js
multipcm_wasm.js
k053260_playback.js
pcm_monitor_cursor.js
k054539_monitor.js
k053260_monitor.js
c352_monitor.js
c140_monitor.js
rf5c68_monitor.js
rf5c68_playback.js
pokey_playback.js
pokey_notes.js
pokey_monitor.js
nes_notes.js
nes_frame_counters.js
fretboard.js
fretboard_all.js
vgm_midi.js
vgm_wav.js
vgm_lilypond.js
export_tempo.js
music_sheet.js
osmd.html
osmd_trial.js
vgm_musicxml.js
vgm_mml_music.js
note_timeline.js
note_timeline_view.js
note_timeline_worker.js
seek_playback.js
"

JS_FILES="
gameboy_wave_canvas.js
spc.js
spc_voice_edit.js
spc_file.js
spc_events.js
spc_performance.js
spc_pitch.js
snes_brr.js
spc_audio.js
spc-worklet.js
spc_resampler.js
msm5205audioengine.js
soundchip_mixer.js
soundchip_mixer_presets.js
playground_audio_endpoint.js
huc6280synth.js
soundchip_pitch.js
playground_chip_clock.js
playground_chip_inspector_state.js
playground_native_voice_inspector.js
playground_opn_inspector.js
playground_keyboard_channels.js
playground_gameboy.js
gameboysynth.js
gameboy_operations.js
gameboy_timed_client.js
gameboy_timed_state.js
ym2203synth.js
ym2608synth.js
ym2608_operations.js
ym2608_operation_state.js
ym2608_timed_client.js
ym2608_timed_state.js
ym2610bsynth.js
audio_decode.js
opn_runtime_synth.js
opn_ssg_retained.js
ssgsynth.js
adpcm_b_sample.js
adpcm_a_sample.js
y8950_adpcm_preview.js
playground_audition_guard.js
playground_performance_queue.js
playground_performance_processor.js
nesapu.js
nesapu_wasm.js
nesapusynth.js
soundchip.js
fm21290.js
fm21290_algorithms.js
soundchip_factory.js
soundchip_worklet.js
soundchip-output-worklet.js
ps1_vab.js
ps1synth.js
ps1_spu.js
ps1_parameters.js
sid_soundchip.js
sid.js
sid8580.js
chip_pcm_renderer.js
opn_variant.js
wav.js
ym3438.js
ymf276.js
ymf288.js
playground_pwm_audio.js
playground_pwm_worklet.js
pwm32x_playback.js
huc6280audioengine.js
wonderswan.js
wonderswanaudioengine.js
pokey.js
pokeysynth.js
pokeyaudioengine.js
okim6258audioengine.js
okim6258synth.js
qsoundpcm.js
okim6295audioengine.js
ym2610b.js
ym2610baudioengine.js
genesisaudioengine.js
pwm32x.js
pwm32x_wasm.js
rf5c164.js
rf5c164synth.js
rf5c164_pcm.js
rf5c164_notes.js
playground_rf5c164.js
playground_rf5c164_audio.js
rf5c164-worklet.js
opn_fm_vgm.js
opn_fm_synth.js
segapsg.js
tfi.js
vgi.js
vgm_file.js
s98_file.js
vgm-output-worklet.js
vgmplayer.js
ay8910.js
ay8910audioengine.js
k051649.js
k051649audioengine.js
segapcm.js
segapcmaudioengine.js
gameboyapu.js
gameboyapuaudioengine.js
nesapuaudioengine.js
fds_audio.js
multichipaudioengine.js
msxaudioengine.js
y8950.js
y8950audioengine.js
ymf278b.js
ymf278baudioengine.js
ym3526.js
ym3526audioengine.js
ym3812.js
ym3812audioengine.js
ymf262.js
ymf262audioengine.js
ym2151.js
ym2151synth.js
chip_worklet_transport.js
ym2151audioengine.js
ym2413.js
ym2413audioengine.js
ym2203.js
ym2203audioengine.js
ym2608.js
ym2608audioengine.js
ym2612.js
ym2612vgm.js
looper.js
megasynth-fm-presets.js
megasynth.js
megasynth_fx.js
playground_chip_port.js
playground_worker_chip.js
playground_worker_dac.js
native_fx.js
native_noise.js
native_sample.js
native_sample_processor.js
native_fx_rack.js
native_fx_graph.js
native_fx_engine.js
native-fx-worklet.js
custom_fx.js
megasynth_recording.js
pitch.js
segapsg_api.js
segapsgsynth.js
tetorica_audio_runtime.js
ym2612-worklet.js
ym2612synth.js
ym2612_operations.js
ym2612_operation_state.js
ym2612_timed_state.js
ym2612_timed_client.js
playground_soundchip_options.js
ym2612_timed_processor.js
ym2612_dac.js
"



NUKED_LICENSE_DIR="${ROOT_DIR}/third_party/nuked-opn2"
NUKED_LICENSE_FILES="
LICENSE
README.md
"

if [ ! -d "${ANALYZER_DIR}" ]; then
  echo "error: missing directory: ${ANALYZER_DIR}" >&2
  exit 1
fi

if [ ! -d "${DOCS_JS_DIR}" ]; then
  echo "error: missing directory: ${DOCS_JS_DIR}" >&2
  exit 1
fi


if [ ! -f "${LICENSE_FILE}" ]; then
  echo "error: missing file: ${LICENSE_FILE}" >&2
  exit 1
fi

if [ ! -d "${NUKED_LICENSE_DIR}" ]; then
  echo "error: missing directory: ${NUKED_LICENSE_DIR}" >&2
  exit 1
fi

node "${ROOT_DIR}/scripts/build_analyzer_support.mjs" --check
node "${ROOT_DIR}/scripts/build_analyzer_zip_reader.mjs" --check

mkdir -p "${RELEASE_DIR}"
rm -rf "${STAGE_DIR}"
rm -f "${ZIP_PATH}"
mkdir -p "${STAGE_DIR}/js" "${STAGE_DIR}/generated" "${STAGE_DIR}/licenses/nuked-opn2"

cp -R "${ANALYZER_DIR}/gsf" "${STAGE_DIR}/gsf"
cp -R "${ANALYZER_DIR}/gbs" "${STAGE_DIR}/gbs"
cp -R "${ANALYZER_DIR}/nsf" "${STAGE_DIR}/nsf"
cp "${ROOT_DIR}/third_party/chips-m6502/upstream/m6502.h" "${ROOT_DIR}/scripts/build_analyzer_nsf.sh" "${STAGE_DIR}/nsf/"
cp -R "${ANALYZER_DIR}/hes" "${STAGE_DIR}/hes"

for file in ${ANALYZER_FILES}; do
  src="${ANALYZER_DIR}/${file}"
  dst="${STAGE_DIR}/${file}"

  if [ ! -f "${src}" ]; then
    echo "error: missing analyzer file: ${src}" >&2
    exit 1
  fi

  cp "${src}" "${dst}"
done
perl -0pi -e 's#\s*<link rel="manifest" href="\.\./[^\"]+\.webmanifest">##g; s#\s*<link rel="icon" href="\.\./[^\"]+\.ico" sizes="any">##g; s#\s*<script src="\.\./sw-register\.js"></script>##g' "${STAGE_DIR}/index.html"

mkdir -p "${STAGE_DIR}/js/nes_apu_vendor"
cp "${DOCS_JS_DIR}/nes_apu_vendor/"*.js "${STAGE_DIR}/js/nes_apu_vendor/"
mkdir -p "${STAGE_DIR}/licenses/fixnes-fds"
cp "${ROOT_DIR}/third_party/fixnes-fds/"*.md "${ROOT_DIR}/third_party/fixnes-fds/LICENSE" "${STAGE_DIR}/licenses/fixnes-fds/"
mkdir -p "${STAGE_DIR}/licenses/jsnes"
cp "${ROOT_DIR}/third_party/jsnes/"* "${STAGE_DIR}/licenses/jsnes/"

for file in ${JS_FILES}; do
  src="${DOCS_JS_DIR}/${file}"
  dst="${STAGE_DIR}/js/${file}"

  if [ ! -f "${src}" ]; then
    echo "error: missing js file: ${src}" >&2
    exit 1
  fi

  cp "${src}" "${dst}"
done

mkdir -p "${STAGE_DIR}/playground" "${STAGE_DIR}/synth"
for file in playground_ym2151_voice_panel.js playground_tfi_editor.js playground_operator_tab.js playground_operator_visual.js playground_operator_keyboard.js playground_vgm_presets.js; do
  cp "${ROOT_DIR}/docs/playground/${file}" "${STAGE_DIR}/playground/${file}"
done
for file in synth_output_visualizer.js synth_controls.js synth_keyboard.js synth_envelope.js synth_operator_envelope.js synth_channel_overview.js; do
  cp "${ROOT_DIR}/docs/synth/${file}" "${STAGE_DIR}/synth/${file}"
done
perl -0pi -e 's#../playground/#./playground/#g; s#../js/#./js/#g; s#../generated/#./generated/#g' "${STAGE_DIR}/fm2612_voice_view.js" "${STAGE_DIR}/tfi_info.js" "${STAGE_DIR}/opm_info.js" "${STAGE_DIR}/sbi_info.js"

mkdir -p "${STAGE_DIR}/synth-ngp"
cp "${ROOT_DIR}/docs/synth-ngp/t6w28.js" "${ROOT_DIR}/docs/synth-ngp/stereo-scope.js" "${STAGE_DIR}/synth-ngp/"
perl -0pi -e 's#\.\./synth-ngp/#./synth-ngp/#g' "${STAGE_DIR}/pocket_dac_monitor.js" "${STAGE_DIR}/t6w28_notes.js" "${STAGE_DIR}/t6w28_monitor.js" "${STAGE_DIR}/t6w28_playback.js"
mkdir -p "${STAGE_DIR}/synth-huc6280"
cp "${ROOT_DIR}/docs/synth-huc6280/song_state.js" "${STAGE_DIR}/synth-huc6280/"
perl -0pi -e 's#\.\./js/#./js/#g; s#\.\./synth-huc6280/#./synth-huc6280/#g' "${STAGE_DIR}/huc6280_monitor.js" "${STAGE_DIR}/huc6280_instruments.js"
mkdir -p "${STAGE_DIR}/synth-2a03"
cp "${ROOT_DIR}/docs/synth-2a03/song_state.js" "${ROOT_DIR}/docs/synth-2a03/preset.js" "${STAGE_DIR}/synth-2a03/"
perl -0pi -e 's#\.\./js/#./js/#g; s#\.\./synth-2a03/#./synth-2a03/#g' "${STAGE_DIR}/nes_voice_view.js" "${STAGE_DIR}/nes_frame_counters.js"
mkdir -p "${STAGE_DIR}/synth-cps2"
cp "${ROOT_DIR}/docs/synth-cps2/bank-wave.js" "${STAGE_DIR}/synth-cps2/"
perl -0pi -e 's#\.\./js/#./js/#g; s#\.\./synth-cps2/#./synth-cps2/#g; s#\.\./synth-cps1/#./synth-cps1/#g' "${STAGE_DIR}/qsound_monitor.js"
mkdir -p "${STAGE_DIR}/synth-x-fm2151" "${STAGE_DIR}/synth-cps1"
for file in mdx.js mdx-encoder.js mdx-playback.js pcm8-mix.js lzx.js; do
  cp "${ROOT_DIR}/docs/synth-x-fm2151/${file}" "${STAGE_DIR}/synth-x-fm2151/"
done
cp "${ROOT_DIR}/docs/synth-cps1/opm.js" "${STAGE_DIR}/synth-cps1/"
perl -0pi -e 's#\.\./synth-x-fm2151/#./synth-x-fm2151/#g' "${STAGE_DIR}/mdx_import.js" "${STAGE_DIR}/mdx_worker.js"
cp "${ROOT_DIR}/docs/synth-cps1/song-samples.js" "${ROOT_DIR}/docs/synth-cps1/sample-view.js" "${STAGE_DIR}/synth-cps1/"
perl -0pi -e 's#\.\./js/#./js/#g; s#\.\./synth-cps1/#./synth-cps1/#g; s#\.\./generated/#./generated/#g' "${STAGE_DIR}/pwm_monitor.js" "${STAGE_DIR}/oki6258_monitor.js" "${STAGE_DIR}/opn_adpcm_a_waves.js" "${STAGE_DIR}/ymf278b_pcm_monitor.js" "${STAGE_DIR}/oki6295_monitor.js" "${STAGE_DIR}/k054539_instruments.js" "${STAGE_DIR}/pcm_instrument_samples.js" "${STAGE_DIR}/c140_instruments.js" "${STAGE_DIR}/oki6295_instruments.js" "${STAGE_DIR}/rf5c68_monitor.js" "${STAGE_DIR}/pcm_monitor_cursor.js" "${STAGE_DIR}/msm5205_monitor.js" "${STAGE_DIR}/y8950_adpcm_monitor.js" "${STAGE_DIR}/stream_monitor_cursor.js" "${STAGE_DIR}/c140_monitor.js" "${STAGE_DIR}/c352_monitor.js" "${STAGE_DIR}/k007232_monitor.js" "${STAGE_DIR}/ga20_monitor.js" "${STAGE_DIR}/multipcm_instruments.js" "${STAGE_DIR}/k053260_monitor.js" "${STAGE_DIR}/ymz280b_instruments.js" "${STAGE_DIR}/ymz280b_monitor.js" "${STAGE_DIR}/x1_010_monitor.js" "${STAGE_DIR}/k054539_monitor.js" "${STAGE_DIR}/segapcm_monitor.js"

# vgi.js is shared with the web runtime; docs/js/vgi.js is a source-tree
# re-export, while the standalone analyzer package needs the implementation.
cp "${ROOT_DIR}/tetorica_src/runtime/vgi.js" "${STAGE_DIR}/js/vgi.js"

node "${ROOT_DIR}/scripts/runtime_artifact_profiles.mjs" analyzer --copy "${STAGE_DIR}"


mkdir -p "${STAGE_DIR}/licenses/mame-huc6280"
cp "${ROOT_DIR}/third_party/mame-huc6280/LICENSE" "${ROOT_DIR}/third_party/mame-huc6280/README.md" "${STAGE_DIR}/licenses/mame-huc6280/"
mkdir -p "${STAGE_DIR}/licenses/mame-qsound"
cp "${ROOT_DIR}/third_party/mame-qsound/LICENSE" "${STAGE_DIR}/licenses/mame-qsound/"
mkdir -p "${STAGE_DIR}/licenses/mame-okim6295"
cp "${ROOT_DIR}/third_party/mame-okim6295/LICENSE" "${ROOT_DIR}/third_party/mame-okim6295/README.md" "${STAGE_DIR}/licenses/mame-okim6295/"
mkdir -p "${STAGE_DIR}/licenses/mame-okim6258"
cp "${ROOT_DIR}/third_party/mame-okim6258/LICENSE" "${ROOT_DIR}/third_party/mame-okim6258/README.md" "${STAGE_DIR}/licenses/mame-okim6258/"
mkdir -p "${STAGE_DIR}/licenses/libvgm-msm5205"
cp "${ROOT_DIR}/third_party/libvgm-msm5205/LICENSE" "${ROOT_DIR}/third_party/libvgm-msm5205/README.md" "${STAGE_DIR}/licenses/libvgm-msm5205/"

mkdir -p "${STAGE_DIR}/licenses/mame-ay8910"
cp "${ROOT_DIR}/third_party/mame-ay8910/LICENSE" "${ROOT_DIR}/third_party/mame-ay8910/README.md" "${STAGE_DIR}/licenses/mame-ay8910/"

cp "${LICENSE_FILE}" "${STAGE_DIR}/LICENSE"
mkdir -p "${STAGE_DIR}/licenses/mame-rf5c164"
cp "${ROOT_DIR}/third_party/mame-rf5c164/LICENSE" "${ROOT_DIR}/third_party/mame-rf5c164/README.md" "${STAGE_DIR}/licenses/mame-rf5c164/"

mkdir -p "${STAGE_DIR}/licenses/mame-k051649"
cp "${ROOT_DIR}/third_party/mame-k051649/LICENSE" "${ROOT_DIR}/third_party/mame-k051649/README.md" "${STAGE_DIR}/licenses/mame-k051649/"

mkdir -p "${STAGE_DIR}/licenses/mame-32x-pwm"
cp "${ROOT_DIR}/third_party/mame-32x-pwm/LICENSE" "${ROOT_DIR}/third_party/mame-32x-pwm/README.md" "${STAGE_DIR}/licenses/mame-32x-pwm/"

mkdir -p "${STAGE_DIR}/licenses/mame-segapcm"
cp "${ROOT_DIR}/third_party/mame-segapcm/LICENSE" "${ROOT_DIR}/third_party/mame-segapcm/README.md" "${STAGE_DIR}/licenses/mame-segapcm/"

mkdir -p "${STAGE_DIR}/licenses/mame-gameboy"
cp "${ROOT_DIR}/third_party/mame-gameboy/LICENSE" "${ROOT_DIR}/third_party/mame-gameboy/README.md" "${STAGE_DIR}/licenses/mame-gameboy/"

mkdir -p "${STAGE_DIR}/licenses/mame-wonderswan"
cp "${ROOT_DIR}/third_party/mame-wonderswan/LICENSE" "${ROOT_DIR}/third_party/mame-wonderswan/README.md" "${STAGE_DIR}/licenses/mame-wonderswan/"

node "${ROOT_DIR}/scripts/copy_nuked_sources.mjs" "${STAGE_DIR}"

node "${ROOT_DIR}/scripts/copy_spc_sources.mjs" "${STAGE_DIR}"
node "${ROOT_DIR}/scripts/copy_nes_sources.mjs" "${STAGE_DIR}"
node "${ROOT_DIR}/scripts/copy_pwm_sources.mjs" "${STAGE_DIR}"
node "${ROOT_DIR}/scripts/copy_segapsg_sources.mjs" "${STAGE_DIR}"
node "${ROOT_DIR}/scripts/copy_pokey_sources.mjs" "${STAGE_DIR}"
node "${ROOT_DIR}/scripts/copy_sid_sources.mjs" "${STAGE_DIR}"
node "${ROOT_DIR}/scripts/sid_model_artifacts.mjs" --copy-sources "${STAGE_DIR}"
# Keep the unmodified corresponding browser sources resolvable too. Their
# historical ../generated URLs differ from this application's js/ layout.
SID_SOURCE_DIR="${STAGE_DIR}/sources/sid/tetorica_src"
cp "${DOCS_JS_DIR}/sid8580.js" "${SID_SOURCE_DIR}/runtime/sid8580.js"
mkdir -p "${SID_SOURCE_DIR}/generated/sid" "${SID_SOURCE_DIR}/generated/sid8580-machine"
cp "${STAGE_DIR}/generated/sid/sid.wasm" "${STAGE_DIR}/generated/sid/sid-build.json" "${SID_SOURCE_DIR}/generated/sid/"
cp "${STAGE_DIR}/generated/sid8580-machine/sid8580-endpoint.wasm" "${STAGE_DIR}/generated/sid8580-machine/sid8580-machine-build.json" "${SID_SOURCE_DIR}/generated/sid8580-machine/"

# Common-factory VAB helpers import the readable SPU class and parameter tables.
# They do not instantiate its explicitly injected native module factory.
mkdir -p "${STAGE_DIR}/licenses/mame-ps1-spu"
cp "${ROOT_DIR}/third_party/tetorica-soundchip-native/vendor/mame-ps1-spu/LICENSE" "${STAGE_DIR}/licenses/mame-ps1-spu/"

cat > "${STAGE_DIR}/THIRD_PARTY_LICENSES.txt" <<EOF
NSF CPU: chips/m6502 by Andre Weissflog, zlib/libpng. See nsf/LICENSE-m6502.
HES CPU, bus and file reader: hes-js by Mitsutaka Okazaki, ISC. See hes/LICENSE.md and hes/README.md.
Sega PSG: original Tetorica implementation, BSD-3-Clause. See licenses/tetorica_sega_psg/ and sources/SegaPSG.md. Hardware reference: SMS Power! SN76489 documentation by Maxim and contributors.
NES APU: JSNES, Apache-2.0. See licenses/jsnes/ for authors and licenses.
FDS: fixNES-derived, MIT. See licenses/fixnes-fds/.
NES/FDS shared WASM port: Apache-2.0 and MIT. See licenses/tetorica-nes/ and sources/NES-FDS.md for source and rebuilding.
Game Boy Advance GSF: SkyEmu and Cult-of-GBA replacement BIOS (MIT). See gsf/NOTICES.txt.
Nintendo DS 2SF: SkyEmu. See synth-nitro-ds/generated/skyemu-2sf-notices.txt.
SNES SPC700 / S-DSP: snes_spc, LGPL-2.1-or-later. See licenses/snes-spc and sources/SNES-SPC.md for source and rebuilding.
C64 SID common-factory dependency: chips/m6581 6581 approximation (zlib) and MIT sidera 8580 Preview, with BSD-3-Clause Tetorica hosts. See licenses/chips-m6581/, sources/SID.md and sources/SID8580.md for matching WASMs, source kits, original licenses and toolchain notices. The main playlist runs PAL PSID/RSID v2 using the C64 machine. Additional machine sources and notices are in sources/sid-song-engines.zip.
PlayStation VAB / ADPCM JavaScript helpers: BSD-3-Clause Tetorica code. ADSR / reverb tables retain the BSD-3-Clause MAME attribution to pSXAuthor and R. Belmont; see licenses/mame-ps1-spu/LICENSE. No native SPU module is loaded by these helpers.
AY-3-8910 / YM2149: MAME adaptation, BSD-3-Clause. See licenses/mame-ay8910/.

HuC6280: MAME adaptation by Charles MacDonald, BSD-3-Clause. See licenses/mame-huc6280/.
OKIM6295: MAME/libvgm adaptation, BSD-3-Clause. See licenses/mame-okim6295/.
OKIM6258: MAME adaptation by Barry Rodewald, BSD-3-Clause. See licenses/mame-okim6258/.
MSM5205: libvgm ADPCM adaptation, BSD-3-Clause. See licenses/libvgm-msm5205/.

RF5C164: MAME adaptation, BSD-3-Clause. See licenses/mame-rf5c164/LICENSE and README.md.

C352: libvgm/MAME adaptation, copyright R. Belmont and superctr, BSD-3-Clause. See c352_playback.js.
C219: libvgm/MAME adaptation, copyright R. Belmont, superctr and Valley Bell, BSD-3-Clause. See c219_playback.js.
C140: libvgm/MAME adaptation, copyright R. Belmont, BSD-3-Clause. See c140_playback.js.
K054539: MAME adaptation by Olivier Galibert, BSD-3-Clause. See k054539_playback.js.
X1-010: MAME adaptation by Luca Elia and Manbow-J, BSD-3-Clause. See x1_010_playback.js.
YMZ280B: MAME adaptation by Aaron Giles, BSD-3-Clause. See the notice in ymz280b_playback.js.
MultiPCM: BSD-3-Clause, Miguel Angel Horna. See multipcm_wasm.js.
K053260: MAME adaptation by Ernesto Corvi and Alex W. Jackson, BSD-3-Clause. See the notice in k053260_playback.js.

K051649 (Konami SCC): MAME adaptation by Bryan McPhail, BSD-3-Clause. See licenses/mame-k051649/LICENSE and README.md.

Sega PCM (315-5218): MAME adaptation by Hiromitsu Shioya, Olivier Galibert, BSD-3-Clause. See licenses/mame-segapcm/LICENSE and README.md.

Game Boy APU (LR35902 DMG): MAME adaptation by Wilbert Pol, Anthony Kruize, BSD-3-Clause. See licenses/mame-gameboy/LICENSE and README.md.

WonderSwan: MAME adaptation, BSD-3-Clause. See licenses/mame-wonderswan/LICENSE and README.md.
Atari POKEY: libvgm/MAME BSD adaptation, BSD-3-Clause. See licenses/libvgm-pokey/ and sources/POKEY.md.

MAME 32X PWM adaptation: BSD-3-Clause. See licenses/mame-32x-pwm/.

This package includes two YM2612 engine options:

- Default engine: ymfm
  - Project: https://github.com/aaronsgiles/ymfm
  - License: BSD 3-Clause
  - Covered by: ./LICENSE

- Optional engine: Nuked-OPN2
  - Project: https://github.com/nukeykt/Nuked-OPN2
  - Vendored source in this repository: third_party/nuked-opn2/
  - License: GNU Lesser General Public License v2.1 or later (LGPL-2.1-or-later)
  - Included license files:
    - ./licenses/nuked-opn2/LICENSE
    - ./licenses/nuked-opn2/README.md
  - Corresponding source and rebuild recipe: ./sources/Nuked-OPN2.md

Select ymfm or Nuked-OPN2 under Setting → YM2612 engine. The default is ymfm.
An explicit ?engine=nuked or ?engine=ymfm selects the engine when opening the app.
EOF

mkdir -p "${STAGE_DIR}/vendor/osmd"
cp -R "${ROOT_DIR}/docs/vgm_analyzer/vendor/osmd/." "${STAGE_DIR}/vendor/osmd/"

python3 - "${STAGE_DIR}/index.html" "${VERSION}" <<'PYVERSION'
from html import escape
from pathlib import Path
import sys

page = Path(sys.argv[1])
text = page.read_text(encoding="utf-8")
marker = '<span id="analyzerVersion">Development</span>'
if text.count(marker) != 1:
    raise SystemExit("Analyzer version field missing or duplicated")
version = "Development" if sys.argv[2] == "dev" else escape(sys.argv[2])
page.write_text(text.replace(marker, f'<span id="analyzerVersion">{version}</span>'), encoding="utf-8")
PYVERSION

# Make the analyzer runnable from itch.io as a standalone app.
perl -0pi -e 's#\.\./synth/#./synth/#g' "${STAGE_DIR}/fm2612_voice_view.js"
perl -0pi -e 's#\.\./synth/synth_output_visualizer\.js#./synth/synth_output_visualizer.js#g' "${STAGE_DIR}/vgm_analyzer.js"
perl -0pi -e 's#<a class="link-button" href="\.\./index\.html">Back</a>##g' "${STAGE_DIR}/index.html"
perl -0pi -e "s#(['\"])\\.\\./js/#\$1./js/#g; s#(['\"])\\.\\./generated/#\$1./generated/#g" \
  "${STAGE_DIR}/tfi_extract.js" "${STAGE_DIR}/tfi_archive.js" "${STAGE_DIR}/index.html" "${STAGE_DIR}/analyzer_core.js" "${STAGE_DIR}/playback_core.js" "${STAGE_DIR}/playback_mixer.js" "${STAGE_DIR}/mixer_defaults.js" "${STAGE_DIR}/vgm_analyzer.js" "${STAGE_DIR}/spc_analyzer.js" "${STAGE_DIR}/spc_brr_candidates.js" "${STAGE_DIR}/spc_brr_preview.js" "${STAGE_DIR}/vgm_mml.js" \
  "${STAGE_DIR}/opm_tfi.js" "${STAGE_DIR}/opm_info.js" "${STAGE_DIR}/opm_export.js" "${STAGE_DIR}/opm_notes.js" "${STAGE_DIR}/vgm_notes.js" "${STAGE_DIR}/tone_notes.js" "${STAGE_DIR}/gameboy_notes.js" "${STAGE_DIR}/gameboy_instruments.js" "${STAGE_DIR}/huc6280_notes.js" "${STAGE_DIR}/wonderswan_notes.js" "${STAGE_DIR}/nes_notes.js" "${STAGE_DIR}/vgm_midi.js" "${STAGE_DIR}/vgm_wav.js" "${STAGE_DIR}/vgm_lilypond.js" \
  "${STAGE_DIR}/spc_noteish.js" "${STAGE_DIR}/spc_noteish_worker.js" "${STAGE_DIR}/snes_notes.js" "${STAGE_DIR}/snes_score.js" \
  "${STAGE_DIR}/osmd_trial.js" "${STAGE_DIR}/note_timeline_worker.js" "${STAGE_DIR}/sample_render.js" "${STAGE_DIR}/sample_core.js" "${STAGE_DIR}/sample_explorer.js" "${STAGE_DIR}/wonderswan_voice_render.js" "${STAGE_DIR}/pwm_samples.js" "${STAGE_DIR}/ym2413_monitor.js" "${STAGE_DIR}/ym2413_notes.js" "${STAGE_DIR}/mgsdrv_mml.js" \
  "${STAGE_DIR}/fm_snapshot.js" "${STAGE_DIR}/vgm_json.js" "${STAGE_DIR}/command_editor.js" "${STAGE_DIR}/ymf262_notes.js" "${STAGE_DIR}/opl_notes.js" "${STAGE_DIR}/msx_notes.js" "${STAGE_DIR}/sbi_export.js" \
  "${STAGE_DIR}/qsound_preview.js" "${STAGE_DIR}/rf5c68_playback.js" "${STAGE_DIR}/pokey_playback.js" "${STAGE_DIR}/pokey_notes.js" "${STAGE_DIR}/pokey_monitor.js"
perl -0pi -e 's#\.\./js/vgm-output-worklet\.js#./js/vgm-output-worklet.js#g' \
  "${STAGE_DIR}/index.html"

node "${ROOT_DIR}/scripts/copy_opna_rhythm.mjs" "${STAGE_DIR}"
perl -0pi -e 's#\.\./playground/playground_vgm_presets\.js#./playground/playground_vgm_presets.js#g; s#../assets/opna-rhythm/#./assets/opna-rhythm/#g' "${STAGE_DIR}/index.html"
node "${ROOT_DIR}/scripts/copy_analyzer_console_songs.mjs" "${STAGE_DIR}"
node "${ROOT_DIR}/scripts/check_analyzer_package.mjs" "${STAGE_DIR}"

(
  cd "${STAGE_DIR}"
  zip -r "${ZIP_PATH}" .
)

echo "created stage: ${STAGE_DIR}"
echo "created zip: ${ZIP_PATH}"
echo "itch.io upload:"
echo "  1. Create/Edit project"
echo "  2. Set Kind of project to HTML"
echo "  3. Upload ${ZIP_PATH}"
echo "  4. Ensure index.html is the entry file"
