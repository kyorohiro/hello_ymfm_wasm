// SPDX-License-Identifier: BSD-3-Clause
// Stage an isolated development shell. Only the tested Web archive enters dist.
import {execFileSync} from 'node:child_process';
import {copyFile,mkdir,mkdtemp,readFile,access} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const here=fileURLToPath(new URL('.',import.meta.url));
const root=join(here,'../..');
const output=join(root,'build','square-gb-tauri');
await mkdir(output,{recursive:true});
const stage=await mkdtemp(join(output,'dev-'));
const rust=join(stage,'src-tauri'),dist=join(stage,'dist');
const slug='tetorica-gb-sound-driver-square-synth';
await mkdir(join(rust,'src'),{recursive:true});
await mkdir(join(rust,'icons'));
await mkdir(join(rust,'examples'));
for(const file of ['Cargo.toml','Cargo.lock','tauri.conf.json','build.rs','src/main.rs','examples/smoke.rs']){
  await copyFile(join(here,'src-tauri',file),join(rust,file));
}
await copyFile(join(root,'docs/synth-square-gb-sd/LICENSE'),join(stage,'LICENSE'));
const run=(cmd,args,opts={})=>execFileSync(cmd,args,{cwd:root,stdio:'inherit',...opts});
run(process.execPath,['scripts/package_itch_square_gb_sd.mjs','desktop-dev',stage]);
run('unzip',['-q',join(stage,slug+'_desktop-dev_itch.zip'),'-d',dist]);
for(const path of ['generated/gameboy_apu_wasm.wasm','synth-square-gb-sd/LICENSES.txt','synth-square-gb-sd/app.js']){
  await access(join(dist,path));
}
const index=await readFile(join(dist,'index.html'),'utf8');
if(!index.includes('src="./synth-square-gb-sd/app.js"'))throw Error('Missing desktop entry point');
run('sips',['-s','format','png',join(dist,'tetorica_square_gb_sd_synth.webp'),'--out',join(rust,'icons/icon.png')]);
console.log('Workspace',stage);
const target=join(output,'target');
run('cargo',['build','--bins','--examples','--locked','--offline','--target-dir',target],{cwd:rust});
console.log('Local debug binary',join(target,'debug',slug));
