// SPDX-License-Identifier: BSD-3-Clause
import {copyFile,cp,mkdir,mkdtemp,readdir,readFile,rm,writeFile} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {copyReadableModules} from './copy_readable_modules.mjs';
import {copyGameboySources} from './copy_gameboy_sources.mjs';
import {copyRuntimeArtifacts} from './runtime_artifacts.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const app='synth-square-gb-sd',slug='tetorica-gb-sound-driver-square-synth';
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
  assert not p.is_symlink() and p.suffix.lower() not in ('.gbs','.gb','.gbc','.vgm','.vgz','.rom','.zip')
  i=zipfile.ZipInfo(p.relative_to(root).as_posix())
  i.create_system=3
  i.external_attr=0o100644<<16
  z.writestr(i,p.read_bytes(),compress_type=zipfile.ZIP_DEFLATED,compresslevel=9)
with zipfile.ZipFile(sys.argv[2]) as z: assert z.testzip() is None
`,stage,file]);
  console.log(file);
}
try{
  const entries=['app.js','lab.js','analyzer/worker.js','vgm_compare_worker.js','style.css'];
  await copyReadableModules({root,stage,entries:entries.map(n=>'docs/'+app+'/'+n),
    factories:['docs/generated/gameboy_apu_wasm.js']});
  await copyRuntimeArtifacts({root,destination:join(stage,'generated'),ids:['gameboy_apu'],includeMetadata:false});
  const monaco='synth-dmg/vendor/monaco';
  await cp(join(root,'docs',monaco),join(stage,monaco),{recursive:true});
  await copy('docs/tetorica_square_gb_sd_synth.webp');
  const notices=['docs/'+app+'/LICENSE','LICENSE','packages/virtual-files/LICENSE',
    'third_party/tetorica-soundchip-native/vendor/mame-gameboy/LICENSE',
    'docs/playground/vendor/fflate-LICENSE','docs/'+monaco+'/LICENSE','docs/'+monaco+'/ThirdPartyNotices.txt'];
  const licenses=await Promise.all(notices.map(async file=>file+'\n\n'+await text(file)));
  await writeFile(join(stage,app,'LICENSES.txt'),licenses.join('\n\n'));
  for(const name of ['project-driver.d.ts','index.html','credits.html','lab.html','README.md','SPEC.md','SOURCES.md','PROBES.md','TODO.md','SURVEY.md','LICENSE']){
    const file='docs/'+app+'/'+name;
    let data=await text(file);
    if(name==='credits.html')data=data.replace('<p><a href="./SOURCES.md">','<p><a href="./LICENSES.txt">Full license texts and notices</a> · <a href="./SOURCES.md">');
    await writeFile(join(stage,app,name),data);
    if(name==='index.html')await writeFile(join(stage,name),data
      .replace(/(href|src)="(?:\.\/)?([^"]+)"/g,(_,attr,path)=>attr+'="./'+(path.startsWith('../')?path.slice(3):app+'/'+path)+'"'));
  }
  const title=(await text('docs/'+app+'/index.html')).match(/<title>(.*?)<\/title>/)[1];
  await writeFile(join(stage,'START.txt'),title+' '+version+'\nhttps://kyorohiro.itch.io/'+slug+
    '\n\nRun python3 -m http.server 8000 --bind 127.0.0.1 here and open http://127.0.0.1:8000/\nOpen Project for original examples or GBS Analyzer for your own files.\nSee '+app+'/LICENSES.txt and '+app+'/SOURCES.md.\n');
  archive('itch');

  await copyGameboySources(stage);
  const recipe=join(stage,'sources/GameBoy.md');
  await writeFile(recipe,(await readFile(recipe,'utf8')).replace(
    'sh gameboy-sdk/scripts/build_gameboy_apu_wasm.sh ../../generated',
    'sh gameboy-sdk/scripts/build_gameboy_apu_wasm.sh "$PWD/../generated"'));
  await copy('docs/js/vgmplayer.js');
  const source='docs/'+app;
  for(const file of await readdir(join(root,source))){
    if(file.endsWith('.mjs')||file.endsWith('.d.ts')||file==='survey.js'||file==='code_driver.js'||file==='code_sequence.js')await copy(source+'/'+file);
  }
  // The repository CLI knows about many unrelated chips. Inject just the
  // local DMG factory into the standalone Node test harness.
  const output=await text(source+'/output.mjs');
  await writeFile(join(stage,app,'output.mjs'),output.replace(
    "import {getNodePlaybackFactory} from '../../tetorica_src/cli/render.js';",
    "import factory from '../generated/gameboy_apu_wasm.js';\nimport {readFileSync} from 'node:fs';\nconst wasmBinary=readFileSync(new URL('../generated/gameboy_apu_wasm.wasm',import.meta.url));\nconst getNodePlaybackFactory=()=>options=>factory({...options,wasmBinary});"));
  await writeFile(join(stage,'package.json'),'{"private":true,"type":"module"}\n');
  await writeFile(join(stage,'START.txt'),'\nEdit '+app+'/app.js and reload. Run node --test '+app+'/*.test.mjs with Node 22+.\nOptional driver tests require local GBS files (see SPEC.md).\nRebuild the APU from this directory with Emscripten using sh sources/gameboy-sdk/scripts/build_gameboy_apu_wasm.sh "$PWD/generated".\n',{flag:'a'});
  const tests=(await readdir(join(stage,app))).filter(n=>n.endsWith('.test.mjs'));
  execFileSync(process.execPath,['--test',...tests],{cwd:join(stage,app),stdio:'inherit'});
  archive('source');
}finally{
  await rm(stage,{recursive:true,force:true});
}
