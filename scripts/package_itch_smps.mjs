// SPDX-License-Identifier: BSD-3-Clause
import {copyFile,cp,mkdir,mkdtemp,readdir,readFile,rm,writeFile} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {copyReadableModules} from './copy_readable_modules.mjs';
import {copySegaPsgSources} from './copy_segapsg_sources.mjs';
import {copyRuntimeArtifacts} from './runtime_artifacts.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const app='synth-smps',slug='tetorica-md-sound-driver-smps-synth';
const version=process.argv[2]??'dev';
if(!/^[a-zA-Z0-9][a-zA-Z0-9._+-]{0,79}$/.test(version))throw Error('Invalid version');
const out=resolve(process.argv[3]??join(root,'release'));
await mkdir(out,{recursive:true});
const stage=await mkdtemp(join(out,slug+'-'));
const text=file=>readFile(join(root,file),'utf8');
async function copy(from,to=from.slice(5)){
  await mkdir(dirname(join(stage,to)),{recursive:true});
  await copyFile(join(root,from),join(stage,to));
}
function archive(kind){
  const file=join(out,slug+'_'+version+'_'+kind+'.zip');
  execFileSync('python3',['-c',`
import pathlib,sys,zipfile
root=pathlib.Path(sys.argv[1])
files=sorted(p for p in root.rglob('*') if p.is_file())
assert len(files)<=1000 and (root/'index.html').is_file()
with zipfile.ZipFile(sys.argv[2],'x') as z:
 for p in files:
  assert not p.is_symlink() and p.suffix.lower() not in ('.s3k','.smp','.sm2','.dpcm','.sfx','.bin','.pcm','.gbs','.gb','.gbc','.vgm','.vgz','.rom','.zip')
  i=zipfile.ZipInfo(p.relative_to(root).as_posix())
  i.create_system=3
  i.external_attr=0o100644<<16
  z.writestr(i,p.read_bytes(),compress_type=zipfile.ZIP_DEFLATED,compresslevel=9)
with zipfile.ZipFile(sys.argv[2]) as z: assert z.testzip() is None
`,stage,file]);
  console.log(file);
}
try{
  const ids=['ym2612','segapsg'];
  await copyReadableModules({root,stage,entries:['docs/'+app+'/app.js'],
    factories:ids.map(id=>'docs/generated/'+id+'_wasm.js')});
  await copyRuntimeArtifacts({root,destination:join(stage,'generated'),ids,includeMetadata:false});
  const monaco='synth-dmg/vendor/monaco';
  await cp(join(root,'docs',monaco),join(stage,monaco),{recursive:true});
  const sdk='third_party/tetorica-soundchip-native/';
  const notices=['docs/'+app+'/LICENSE','LICENSE',sdk+'LICENSE',sdk+'vendor/ymfm/LICENSE',
    'third_party/tetorica_sega_psg/LICENSE','docs/playground/vendor/fflate-LICENSE',
    'docs/'+monaco+'/LICENSE','docs/'+monaco+'/ThirdPartyNotices.txt'];
  const licenses=await Promise.all(notices.map(async file=>file+'\n\n'+await text(file)));
  await writeFile(join(stage,app,'LICENSES.txt'),licenses.join('\n\n'));
  for(const name of ['smps.d.ts','icon.webp','README.md','SOURCES.md','LICENSE','TODO.md'])
    await copy('docs/'+app+'/'+name);
  const html=(await text('docs/'+app+'/index.html')).replace('</a></p>','</a> · <a href="LICENSES.txt">Licenses</a></p>');
  await writeFile(join(stage,app,'index.html'),html);
  await writeFile(join(stage,'index.html'),html.replace('<meta charset="utf-8">','<meta charset="utf-8"><base href="./'+app+'/">'));
  await writeFile(join(stage,'START.txt'),'Tetorica MD Sound Driver Synth — SMPS '+version+
    '\nRun python3 -m http.server 8000 --bind 127.0.0.1 here and open http://127.0.0.1:8000/\nSee synth-smps/README.md, SOURCES.md and LICENSES.txt. Game data is not included.\n');
  archive('itch');

  await copySegaPsgSources(stage);
  for(const file of ['LICENSE','wasm/ym2612_wasm.cpp','scripts/build_ym2612_wasm.sh'])
    await copy(sdk+file,'sources/ym2612-sdk/'+file);
  await cp(join(root,sdk,'vendor/ymfm'),join(stage,'sources/ym2612-sdk/vendor/ymfm'),{recursive:true});
  for(const name of await readdir(join(root,'docs',app)))
    if(/\.m?js$/.test(name))await copy('docs/'+app+'/'+name);
  await writeFile(join(stage,'package.json'),'{"private":true,"type":"module"}\n');
  await writeFile(join(stage,'START.txt'),'Edit synth-smps/app.js and reload. Run node --test synth-smps/*.test.mjs with Node 22+.\nRebuild with Emscripten from here using sh sources/ym2612-sdk/scripts/build_ym2612_wasm.sh "$PWD/generated". See sources/SegaPSG.md for PSG.\n',{flag:'a'});
  const tests=(await readdir(join(stage,app))).filter(n=>n.endsWith('.test.mjs'));
  execFileSync(process.execPath,['--test',...tests],{cwd:join(stage,app),stdio:'inherit'});
  archive('source');
}finally{
  await rm(stage,{recursive:true,force:true});
}
