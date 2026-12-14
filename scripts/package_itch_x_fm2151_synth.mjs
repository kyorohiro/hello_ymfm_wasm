// SPDX-License-Identifier: BSD-3-Clause
import {execFileSync} from 'node:child_process';
import {cp, link, mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {copyReadableModules} from './copy_readable_modules.mjs';

const version=process.argv[2]??'dev';
if(process.argv.length>3 || !/^[a-zA-Z0-9][a-zA-Z0-9._+-]{0,79}$/.test(version))
  throw Error('Usage: sh scripts/package_itch_x_fm2151_synth.sh VERSION');
const root=fileURLToPath(new URL('../',import.meta.url));
const release=join(root,'release');
const output=join(release,`tetorica_x_fm2151_synth_${version}_itch.zip`);
await mkdir(release,{recursive:true});
const tmp=await mkdtemp(join(release,'.x_fm2151-')),web=join(tmp,'web');
try{
  const entries=[
    'docs/synth-x-fm2151/synth.js','docs/synth-x-fm2151/synth.css',
    'docs/synth-x-fm2151/mdx-worker.js','docs/synth-x-fm2151/code-worker.js','docs/synth-x-fm2151/song-worklet.js',
    'docs/js/playground_ay8910_worklet.js','docs/js/playground_ym2151_worklet.js','docs/js/playground_okim6258_worklet.js',
  ];
  const chips=['ym2151','okim6258','ay8910'];
  await copyReadableModules({root,stage:web,entries,factories:chips.map(chip=>'docs/generated/'+chip+'_wasm.js')});
  async function copy(source,destination){
    await mkdir(dirname(join(web,destination)),{recursive:true});
    await cp(join(root,source),join(web,destination),{recursive:true});
  }
  for(const path of ['tetorica_x68000_synth.png','playground/tetorica-playground-globals.d.ts',
    ...chips.flatMap(chip=>['js','wasm'].map(ext=>'generated/'+chip+'_wasm.'+ext)),
    'playground/vendor/fflate-LICENSE','playground/vendor/es-module-lexer-LICENSE']){
    await copy('docs/'+path,path);
  }
  await copy('LICENSE','LICENSE');
  await copy('third_party/mame-ay8910','third_party/mame-ay8910');
  await copy('third_party/mame-okim6258','third_party/mame-okim6258');
  await copy('third_party/tetorica-soundchip-native/LICENSE','licenses/tetorica-soundchip-native/LICENSE');
  await copy('third_party/tetorica-soundchip-native/vendor/ymfm/LICENSE','licenses/ymfm/LICENSE');
  await copy('packages/virtual-files/LICENSE','licenses/virtual-files/LICENSE');
  const html=(await readFile(join(root,'docs/synth-x-fm2151/index.html'),'utf8'))
    .replace('href="../index.html"','href="https://kyorohiro.github.io/hello_ymfm_wasm/"');
  await writeFile(join(web,'synth-x-fm2151/index.html'),html);
  await writeFile(join(web,'index.html'),html.replace('<meta charset="utf-8">','<meta charset="utf-8"><base href="./synth-x-fm2151/">'));
  const zip=join(tmp,'x_fm2151.zip');
  execFileSync('zip',['-q','-X','-r',zip,'.'],{cwd:web});
  execFileSync('unzip',['-tq',zip]);
  const count=execFileSync('unzip',['-Z1',zip],{encoding:'utf8'}).trimEnd().split('\n').length;
  if(count>1000)throw Error('Browser ZIP exceeds 1000 entries');
  await link(zip,output);
  console.log(output);
}finally{await rm(tmp,{recursive:true,force:true});}
