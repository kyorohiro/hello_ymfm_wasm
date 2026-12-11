// SPDX-License-Identifier: BSD-3-Clause
import {execFileSync} from 'node:child_process';
import {copyFile,link,mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {copyReadableModules} from './copy_readable_modules.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const version=process.argv[2] ?? 'dev';
if (process.argv.length>3 || !/^[a-zA-Z0-9][a-zA-Z0-9._+-]{0,79}$/.test(version))
  throw Error('Usage: sh scripts/package_itch_gba_mp2k_synth.sh VERSION');
const release=join(root,'release');
await mkdir(release,{recursive:true});
const tmp=await mkdtemp(join(release,'.mp2k-'));
const web=join(tmp,'web');
const app='synth-gba-mp2k';
const shared=new Set([
  'js/gameboyapu.js','js/gameboyapuaudioengine.js','js/gameboysynth.js','js/opn_fm_vgm.js',
  'js/vgm_file.js','js/vgmplayer.js','js/ym2612vgm.js','synth-dmg/channel_bank.js','synth-dmg/code_live.js',
  'synth-dmg/code_parameter_edit.js','synth-dmg/preset.js','synth-dmg/song_interaction.js',
  'synth-dmg/song_preview.js','synth-dmg/song_state.js','synth-nitro-ds/2sf_source.js',
  'synth-nitro-ds/nds-skyemu-wasm.js','synth-scsp/ssf_source.js','synth/synth_output_visualizer.js',
  'vgm_analyzer/gsf/renderer.js','vgm_analyzer/gsf/worker.js','synth/reference_transport.js',
  'synth-spu/file_context_menu.js','synth/synth_keyboard.js','synth/synth_monaco_editor.js','js/soundchip_pitch.js','js/megasynth-fm-presets.js',
  'playground/playground_cassette.js','playground/playground_monaco.js','playground/playground_monaco_completion.js',
  'playground/playground_monaco_definitions.js','playground/playground_declarations.js','playground/vendor/fflate.js'
]);
async function copy(source,destination) {
  await mkdir(dirname(join(web,destination)),{recursive:true});
  await copyFile(join(root,source),join(web,destination));
}
try {
  const entries=['browser','worklet','pcm-dmg-worker'].map(name=>'docs/'+app+'/'+name+'.mjs');
  entries.push('docs/vgm_analyzer/gsf/worker.js');
  const {modules}=await copyReadableModules({root,stage:web,entries,factories:['docs/generated/gameboy_apu_wasm.js']});
  for (const {path} of modules) {
    if (!/^synth-gba-mp2k\/(?:browser|worklet|instrument|pcm-[a-z-]+)\.mjs$/.test(path) && !shared.has(path))
      throw Error('Review new browser dependency and its license: '+path);
  }
  for (const name of [app+'/index.html',app+'/index.js',app+'/icon.webp',app+'/synth.css','generated/gameboy_apu_wasm.js','generated/gameboy_apu_wasm.wasm',
    'vgm_analyzer/gsf/skyemu-gsf.wasm','vgm_analyzer/gsf/NOTICES.txt',
    'playground/tetorica-playground-globals.d.ts','playground/vendor/fflate-LICENSE'])
    await copy('docs/'+name,name);
  await copy('third_party/tetorica-soundchip-native/vendor/mame-gameboy/LICENSE','licenses/gameboy-LICENSE');
  await copy('LICENSE','LICENSE');
  await copy('tetorica-gba-mp2k-synth/DISTRIBUTION.md','README.md');
  await writeFile(join(web,'index.html'),`<!doctype html>
<meta charset="utf-8"><title>Tetorica GBA MP2K Synth</title>
<script>location.replace('./synth-gba-mp2k/index.html'+location.search+location.hash)</script>
<a href="./synth-gba-mp2k/index.html">Open Tetorica GBA MP2K Synth</a>
`);
  const zip=join(tmp,'web.zip');
  execFileSync('zip',['-q','-X','-r',zip,'.'],{cwd:web});
  execFileSync('unzip',['-tq',zip]);
  const dest=join(release,'tetorica_gba_mp2k_synth_'+version+'_itch.zip');
  await link(zip,dest);
  console.log(dest);
} finally {
  await rm(tmp,{recursive:true,force:true});
}
