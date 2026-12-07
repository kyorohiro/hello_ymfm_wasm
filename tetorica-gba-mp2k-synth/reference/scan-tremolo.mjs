// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {stimulus,titleHash} from './stimulus.mjs';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {basename} from 'node:path';
import {openMusicArchive} from '../../docs/vgm_analyzer/archive_import.js';
import {assembleTwoSf} from '../../docs/synth-nitro-ds/2sf_source.js';

const profiles=new Map([
  ['80c22a63c22c23878bc073b1b9d98a7648a01944932e2f152da07a03e54b69cf','be8j'],
  ['5b1ad4f8b8540e4d3aa2d420817cfcea8ff3549d407a0e9fb133ad2639255799','a2ce'],
  ['6bbc3847b2092251c65bf1a864a164ad9bce82633b4772ceda976d437c1cb70c','bmxe'],
  ['e0dc1ca12095f606f098c99d279e33ef58ae7c5a83f01fe6a51083651eb15f51','ae7j'],
  ['27e1ed04cf035c5abd02d4fb3661921c39dad38cdefd5434e9f62290241a7adb','bpee'],
  ['5c2e4ecd8a6864915976f89b4307c5f87b1d645a8b68792ad37b29816eef71dc','agxe'],
  ['c69e6d8b142105546ded11df8bf9e8c1946458cf067dfb8a8eddd1e958cd9a4c','baee'],
  ['f9cc39dc1bb79ced7996381cef078d1e2ed0c55c31e3e58a8c52ab377555aa01','akle'],
]);
const probe=fileURLToPath(new URL('../../build/mp2k-reference/fifo-probe',import.meta.url));
async function scan(rom,profile,frames) {
  const child=spawn(probe,[String(frames),'scan-song'],{env:{...process.env,MP2K_REFERENCE_PROFILE:profile},stdio:['pipe','pipe','inherit']});
  const done=new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',resolve);});
  child.stdin.end(rom);
  const slots=[],counts={rows:0,unowned:0,target1:0,target2:0,nonzeroDelay:0,phaseChanges:0,gainCycles:0,volumeWrites:0,candidates:0};
  const hits=[];
  for await (const line of createInterface({input:child.stdout})) {
    const [frame,i,status,key,wave,hz,env,r,l,owner,velocity,volume,pan,target,mod,phase,delay]=line.split(',').map(Number);
    assert.ok(Number.isInteger(delay),'Rebuild the reference probe for track delay observations');
    counts.rows++;
    if (volume<0) counts.unowned++;
    if (target===1) counts.target1++;
    if (target===2) counts.target2++;
    if (delay>0) counts.nonzeroDelay++;
    const id=[status,key,wave,hz,env,owner,velocity,pan,target].join('/');
    let s=slots[i];
    if (!s || frame!==s.frame+1 || id!==s.id) {
      s=slots[i]={id,frame,start:frame,last:r+l,dir:0,turns:0,volume,mod,phase};
    }
    if (phase!==s.phase) counts.phaseChanges++;
    if (volume!==s.volume) s.written=true;
    if (mod!==s.mod) s.modulated=true;
    const direction=Math.sign(r+l-s.last);
    if (direction && s.dir && direction!==s.dir && ++s.turns===3) {
      counts.gainCycles++;
      if (s.written) counts.volumeWrites++;
      if (!s.written && s.modulated && target===1) {
        counts.candidates++;
        hits.push({slot:i+1,from:s.start,to:frame,key});
      }
    }
    if (direction) s.dir=direction;
    Object.assign(s,{last:r+l,frame,volume,mod,phase});
  }
  const status=await done;
  if (status!==0) throw Error(profile+' scan failed with probe status '+status);
  return {frames,...counts,trackRamObserved:counts.rows>counts.unowned,hits};
}
const args=process.argv.slice(2);
const selection=args.indexOf('--tracks');
const archives=selection<0?args:args.slice(0,selection);
const names=new Set(selection<0?[]:args.slice(selection+1));
if (!archives.length || (selection>=0 && (archives.length!==1 || !names.size)))
  throw Error('Pass GSF ZIP archives, or one ZIP followed by --tracks and miniGSF names');
for (const path of archives) {
  const members=await openMusicArchive(new File([await readFile(path)],basename(path)),0);
  const lib=members.find(f=>/\.gsflib$/i.test(f.name));
  const profile=profiles.get(createHash('sha256').update(Buffer.from(await lib.arrayBuffer())).digest('hex'));
  if (!profile) throw Error('Unrecognized reference library');
  const entries=members.map(f=>({path:f.webkitRelativePath,size:f.size,arrayBuffer:()=>f.arrayBuffer()}));
  for (const e of entries.filter(f=>/\.minigsf$/i.test(f.path))) {
    if (selection>=0 && !names.delete(basename(e.path))) continue;
    const {rom,tags}=await assembleTwoSf(e.path,entries,{gsf:true});
    if (profile==='akle' && basename(e.path)==='01b Title.minigsf') {
      const hash=createHash('sha256').update(rom).digest('hex');
      assert.equal(hash,titleHash);
      const control=await scan(stimulus(rom,hash,1,'scan-volume-control'),profile,90);
      assert.equal(control.volumeWrites,1);
      assert.equal(control.candidates,0);
    }
    const time=tags.get('length')?.split(':').reduce((a,b)=>a*60+Number(b),0);
    if (!(time>0)) throw Error('Missing duration: '+e.path);
    const frames=Math.ceil(time*16777216/280896);
    console.log(JSON.stringify({profile,track:basename(e.path),...await scan(rom,profile,frames)}));
  }
}
if (names.size) throw Error('Tracks missing from archive: '+[...names].join(', '));
