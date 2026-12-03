// SPDX-License-Identifier: BSD-3-Clause
import {execFileSync} from 'node:child_process';
import {cp, link, mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {copyReadableModules} from './copy_readable_modules.mjs';

const version=process.argv[2]??'dev';
if(process.argv.length>3 || !/^[a-zA-Z0-9][a-zA-Z0-9._+-]{0,79}$/.test(version))
  throw Error('Usage: sh scripts/package_itch_ngp_t6w28_synth.sh VERSION');
const root=fileURLToPath(new URL('../',import.meta.url));
const release=join(root,'release');
await mkdir(release,{recursive:true});
const tmp=await mkdtemp(join(release,'.ngp-t6w28-'));
const web=join(tmp,'web');
async function copy(from,to){
  await mkdir(dirname(to),{recursive:true});
  await cp(from,to,{recursive:true});
}
try{
  const entries=['synth.js','worklet.js'];
  await copyReadableModules({root,stage:web,entries:entries.map(f=>'docs/synth-ngp/'+f),factories:[]});
  for(const path of ['synth-ngp','tetorica_ngp_t6w28_synth.webp',
    'playground/tetorica-playground-globals.d.ts','playground/vendor/fflate-LICENSE','playground/vendor/es-module-lexer-LICENSE']){
    await copy(join(root,'docs',path),join(web,path));
  }
  for(const path of ['LICENSE','packages/virtual-files/LICENSE']){
    await copy(join(root,path),join(web,path));
  }
  await writeFile(join(web,'index.html'),`<!doctype html>
<meta charset="utf-8"><title>Tetorica NGP T6W28 Synth</title>
<script>location.replace('./synth-ngp/index.html'+location.search+location.hash)</script>
<a href="./synth-ngp/index.html">Open Tetorica NGP T6W28 Synth</a>
`);
  await writeFile(join(web,'package.json'),JSON.stringify({private:true,type:'module'},null,2)+'\n');
  await writeFile(join(web,'README.md'),`# Tetorica NGP T6W28 Synth ${version}

Run \`python3 -m http.server 8000\` from this directory and open
http://localhost:8000/. Run the tests with Node.js 22 or later
using \`node --test synth-ngp/*.test.mjs\`.
Edit the files directly, then reload the browser. No install or build step is required.
The root index opens the editable [Synth interface](synth-ngp/index.html).
Edit [the T6W28 renderer](synth-ngp/t6w28.js), the PCM samples in
[synth-ngp/presets/dac/](synth-ngp/presets/dac/), or the
[JavaScript examples](synth-ngp/examples/). Open Pocket Title in Files and
press Run to play along on CH1.
Monaco uses a CDN. The local text editor also supports Run, Apply and Stop.
To share your edit, zip the contents of this directory with index.html at the root.
Keep the included license notices with redistributed copies.

See [the Synth guide](synth-ngp/README.md) for controls and examples.
`);
  const zip=join(tmp,'itch.zip');
  execFileSync('zip',['-q','-X','-r',zip,'.'],{cwd:web});
  execFileSync('unzip',['-tq',zip]);
  const count=execFileSync('unzip',['-Z1',zip],{encoding:'utf8'}).trimEnd().split('\n').length;
  if(count>1000)throw Error('Browser ZIP exceeds 1000 entries');
  const dest=join(release,`tetorica_ngp_t6w28_synth_${version}_itch.zip`);
  await link(zip,dest);
  console.log(dest+' ('+count+' entries)');
}finally{await rm(tmp,{recursive:true,force:true});}
