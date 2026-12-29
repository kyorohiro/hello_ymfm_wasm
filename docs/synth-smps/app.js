// SPDX-License-Identifier: BSD-3-Clause
import {sonic3Manifest,sonic3Sources,saveSonic3,openSonic3} from './sonic3_zip.js';
import {sonic3Folder,sonic3LockOn} from './sonic3_folder.js';
import {showSfx} from './sonic3_sfx.js';
import {sonic3Edit} from './sonic3_edit.js';
import {mountSonic3} from './sonic3_view.js';
import {reachable} from './instructions.js';
import {sonic1Banks} from './sonic1_banks.js';
import {openCollection,checkSonic1Bank} from './collection.js';
import {projectPath} from './workspace.js';
import {chipView} from './chip_view.js';
import {mountMenus} from './menus.js';
import {liveWrites,formatWrites} from './live_writes.js';
import {mountCode} from './code.js';
import {mountKeyboard} from './keyboard.js';
import {readZipEntries} from '../vgm_analyzer/zip_reader.js';
import {crc32} from '../vgm_analyzer/stored_zip.js';
import {cursor, decode, flags, hex, noteName, parseSonic1, parseSong, step} from './driver.js';
import {advance,startClock} from './clock.js';
import {readDAC,sampleId,musicCommand} from './dac.js';
import {readPSG} from './psg.js';
import {audition} from './audio.js';
import {manifestPath,exportProject,importProject} from './project_zip.js';
import {bindGuide,guide,sonic1Guide} from './guide.js';
import {bindCompletion} from './completion.js';
import {soundLinks,soundReferences} from './sound_links.js';
import {createProject} from './project.js';
import {headerDraft,mountHeader} from './header_editor.js';
import {mountDrum,drumDraft} from './dac_editor.js';
import {voiceDraft} from './voice.js';
import {envelopeDraft,mountEnvelope} from './psg_editor.js';
import {mountVoice} from './voice_editor.js';
import {mountEffects} from './sfx_view.js';
import {createTemplate} from './templates.js';
import {probe,fmProbe} from './demo.js';

const byId = id => document.getElementById(id);
const songs = byId('songs'), address = byId('address'), status = byId('status');
const body = document.querySelector('#inspection tbody');
const sources = [{path:'Instruction probe · synthetic', read:() => probe}];
let revision = 0, song, state, history, count;
function showError(error) {
  status.textContent = error.message;
}
function row(data, index, active = false) {
  const tr = body.insertRow();
  if (active) tr.className = 'active';
  for (const value of [index, '$'+hex(data.pc,4), Array.from(data.raw,x=>hex(x)).join(' '), data.name, data.detail])
    tr.insertCell().textContent = value;
}
function draw() {
  const loops = Array.from(state.loops, ([id,n])=>n ? id+'×'+n : '').filter(Boolean);
  byId('pc').textContent = (state.stopped ? 'Halted' : 'PC $'+hex(state.pc,4)) +
    ' · Calls '+state.stack.length+' · Loops '+(loops.join(', ') || '—');
  byId('step').disabled = state.stopped;
  body.replaceChildren();
  history.forEach((data,i)=>row(data,count-history.length+i+1));
  let pc = state.pc;
  for (let i=0; !state.stopped && i<12; i++) {
    try {
      const data = decode(song,pc,state.label);
      row(data,i ? '' : '▶',!i);
      if (data.target != null || [0xe3,0xe4,0xf2].includes(data.op)) break;
      pc = data.next;
    } catch (error) {
      if (!i) { showError(error); byId('step').disabled = true; }
      break;
    }
  }
  const scroller = body.closest('.scroll');
  scroller.scrollTop = 0;
  const active = body.querySelector('.active') ?? body.lastChild;
  if (active) scroller.scrollTop = Math.max(0,active.offsetTop - body.offsetTop - scroller.clientHeight/3);
}
function selectTrack(t) {
  status.textContent = '';
  state = cursor(t);
  history = [];
  count = 0;
  for (const button of byId('tracks').children)
    button.setAttribute('aria-pressed', String(button.textContent === t.label));
  byId('info').textContent = t.label+' · Start $'+hex(t.pc,4)+' · Transpose '+t.transpose+
    ' · Volume $'+hex(t.volume)+(t.envelope == null ? '' : ' · PSG envelope '+t.envelope);
  byId('reset').onclick = () => selectTrack(t);
  draw();
}
byId('step').onclick = () => {
  try {
    const data = step(song,state);
    history.push(data);
    if (history.length > 6) history.shift();
    count++;
    draw();
    if (data.op === 0xe4) status.textContent = 'RESTORE requires previous song state. Trace halted.';
  } catch (error) { showError(error); byId('step').disabled = true; }
};
const bindMenus=mountMenus({showView,showError,download});

async function load() {
  byId('s3Playing').textContent='';
  refreshDocuments=null;
  bindMenus(null);
  effects.bind(null);
  pause();
  byId('code').disabled=byId('keyboard').disabled=true;
  showView('project');
  playbackGuide=null;
  clock = null;
  effects.render();
  disposeEditor?.();
  disposeEditor=null;
  byId('files').replaceChildren();
  byId('s3View').hidden=byId('sequenceView').hidden=true;
  byId('saveProject').disabled=byId('download').disabled=true;
  renderClock();
  const token = ++revision;
  const source = sources[songs.selectedIndex];
  byId('saveProject').title=source.collection?'Save all songs, shared tables, samples and drafts':'Save this song and its sounds';
  byId('songLabel').textContent=source.collection?'Song':'Project';
  const sonic1=source.profile==='sonic1';
  const sonic3=source.profile==='sonic3';
  byId('menuEffects').hidden=sonic3;
  byId('standardRef').hidden=sonic3;
  byId('s3Ref').hidden=!sonic3;
  document.querySelector('#clock > p').hidden=sonic3;
  address.disabled=sonic1||sonic3;
  byId('addressTitle').textContent=sonic3?'S3K file offsets':sonic1?'SMP file offsets':'SM2 load address';
  byId('addressHint').hidden=sonic1||sonic3;
  renderOpcodes(sonic1);
  byId('download').textContent=sonic3?'Export S3K':sonic1?'Export SMP':'Export SM2';
  const knuckles=sonic3 && source.collection.knuckles;
  const s3Title=source.collection?.lockOn?'Sonic 3 & Knuckles':knuckles?'Sonic & Knuckles':'Sonic 3';
  byId('s3RefTitle').textContent=s3Title+' · Z80 track editing';
  byId('s3EffectTitle').textContent=s3Title+' · SFX requests';
  byId('skNotice').hidden=!knuckles;
  byId('driverLabel').textContent=sonic3?'SMPS Z80 · '+s3Title+' · Preview':sonic1?'SMPS 68000 · Sonic 1 · Experimental':'SMPS Z80 Sequencer · Sonic 2 · Experimental';
  const value = address.value.trim();
  status.textContent = '';
  byId('tracks').replaceChildren();
  body.replaceChildren();
  for (const id of ['info','header','pc']) byId(id).textContent = '';
  byId('step').disabled = byId('reset').disabled = true;
  try {
    if(sonic3) {
      const {collection:folder,musicId}=source;
      song={...folder.songs.get(musicId),folder,musicId,psg:true,dac:folder.drums};
      resetClock();
      const edit=source.edit??=sonic3Edit(folder,musicId);
      byId('saveProject').disabled=false;
      byId('saveProject').onclick=()=>{
        try {
          download(s3Title+'.smps.zip',saveSonic3(sources,source));
          status.textContent='Project ZIP · '+folder.songs.size+' songs with drafts and original assets';
        } catch(error) { showError(error); }
      };
      byId('download').onclick=()=>download(source.path,song.bytes);
      playbackGuide=mountSonic3(song,(id,key)=>{
        list(sources.findIndex(s=>s.collection===folder && s.musicId===id));
        if(key) playbackGuide?.openSound(key);
      },()=>showView('project'),edit,modified=>{source.modified=modified;},resetClock,{volume,mix,showError});
      disposeEditor=playbackGuide.dispose;
      showView('project');
      return;
    }
    if (value && !/^[0-9a-f]{1,4}$/i.test(value)) throw Error('Enter a hexadecimal Z80 address.');
    // ZIP reader accounts for expanded bytes cumulatively, including rereads.
    const bytes = await (source.pending ??= source.read());
    if (token !== revision) return;
    song = sonic1 ? parseSonic1(bytes) : parseSong(bytes, source.path, value ? parseInt(value,16) : undefined);
    if(source.project && song.base!==source.project.song.base) {
      // Address experiments are independent of the parsed collection.
      sources.push({path:source.path+' @ $'+value,read:()=>bytes,address:value,
        psg:source.psg,dac:source.dac,initialTL:source.initialTL,effects:source.project.effects});
      list(sources.length-1);
      return;
    }
    song.psg=source.psg;
    song.musicId=source.musicId;
    song.initialTL=source.initialTL;
    source.dacInfo ??= '';
    song.dac=song.tracks.some(t=>t.label==='FM6') ? null : source.dac;
    const existing=source.projects?.get(song.base);
    if(existing) { existing.song.origin=song.origin; song=existing.song; }
    source.address=value;
    showEditor(true);
    displaySong();
    showView('project');
  } catch (error) { if (token === revision) showError(error); }
}
function displaySong() {
  byId('tracks').replaceChildren();
  const source=sources[songs.selectedIndex];
  byId('header').textContent = 'Base $'+hex(song.base,4)+' ('+song.origin+') · Divider '+song.divider+
    ' · Tempo $'+hex(song.tempo)+' · Voice pointer $'+hex(song.voice,4)+(song.psg?' · PSG bank loaded':'')+
    (song.dac?' · DAC bank loaded':song.tracks.some(t=>t.label==='FM6')?' · FM6 replaces DAC':source.dacInfo);
  for (const t of song.tracks) {
    const button = document.createElement('button');
    button.textContent = t.label;
    button.onclick = () => selectTrack(t);
    byId('tracks').append(button);
  }
  resetClock();
  effects.render();
  byId('reset').disabled = false;
  selectTrack(song.tracks.find(t=>t.label==='FM1') ?? song.tracks[0]);
  openProject();
}
function list(index) {
  songs.replaceChildren(...sources.map(s=>new Option(s.path)));
  songs.selectedIndex = index;
  address.value = sources[index].address ?? '';
  load();
}
byId('open').onclick = () => byId('file').click();
byId('folder').onclick = () => byId('directory').click();
byId('openSonic1').onclick=()=>byId('s1Files').click();
byId('openSonic1Folder').onclick=()=>byId('s1Folder').click();
byId('openSonic3').onclick=()=>byId('s3Folder').click();
const lockOn=byId('lockOn'),lockSK=byId('lockSK'),lockS3=byId('lockS3'),combine=byId('combine');
const folderFiles=files=>Array.from(files,f=>[f.webkitRelativePath.split('/').slice(1).join('/'),f]);
byId('openLockOn').onclick=byId('fromLockOn').onclick=()=>{
  templates.close();
  lockSK.disabled=lockS3.disabled=false;
  lockSK.value=lockS3.value='';
  combine.disabled=true;
  byId('lockStatus').textContent='';
  lockOn.showModal();
};
lockSK.onchange=lockS3.onchange=()=>{combine.disabled=!lockSK.files.length || !lockS3.files.length;};
let lockRequest;
lockOn.onclose=()=>{lockRequest=null;lockSK.value=lockS3.value='';};
combine.onclick=async()=>{
  const request=lockRequest={};
  combine.disabled=lockSK.disabled=lockS3.disabled=true;
  byId('lockStatus').textContent='Reading both sound banks…';
  try {
    const collection=await sonic3LockOn(folderFiles(lockSK.files),folderFiles(lockS3.files));
    if(lockRequest!==request || !lockOn.open) return;
    pause();
    replaceImports(sonic3Sources(collection));
    lockOn.close();
  } catch(error) {
    if(lockRequest===request) byId('lockStatus').textContent=error.message;
  } finally {
    if(lockRequest===request) combine.disabled=lockSK.disabled=lockS3.disabled=false;
  }
};
const importButtons=['openLockOn','fromLockOn','fromSonic3','openSonic3','fromSonic1','fromSonic','open','folder','openSonic1','openSonic1Folder'].map(byId);
for(const id of ['s3Folder','directory','file','s1Folder','s1Files']) byId(id).onchange=importSongs;

async function importSongs(e) {
  const folder = e.target.hasAttribute('webkitdirectory');
  const sonic1 = e.target.id==='s1Folder' || e.target.id==='s1Files';
  let files = [...e.target.files];
  e.target.value = '';
  if (!files.length) return;
  for(const button of importButtons) button.disabled=true;
  pause();
  try {
    if(e.target.id==='s3Folder') {
      status.textContent='Reading S3K folder…';
      const collection=await sonic3Folder(folderFiles(files));
      status.textContent='';
      replaceImports(sonic3Sources(collection));
      return;
    }
    if(sonic1) {
      const paths=new Map(files.map(f=>[(f.webkitRelativePath?.split('/').slice(1).join('/') || f.name).toLowerCase(),f]));
      const selected=files.filter(f=>!f.name.startsWith('._') && /\.smp$/i.test(f.name) &&
        (!folder || f.webkitRelativePath.split('/').length===2))
        .sort((a,b)=>a.name.localeCompare(b.name,'en',{numeric:true}));
      if(!selected.length) throw Error('Choose the Sonic 1 folder containing retail .smp files.');
      const banks=await sonic1Banks(paths);
      const entries=selected.map(file=>({path:file.name,...banks,read:async()=>{
        if(file.size>65536) throw Error('Choose a Sonic 1 .smp file up to 64 KiB.');
        return new Uint8Array(await file.arrayBuffer());
      }}));
      if(!folder && entries.length===1) {
        const song=Object.assign(parseSonic1(await entries[0].read()),banks);
        checkSonic1Bank(song);
        const project=createProject(song);
        project.selectTrack('Source');
        addProject(entries[0].path,project);
      } else await importCollection(entries,'sonic1');
      return;
    }
    const entries = [];
    let driverBytes;
    const samples=new Map();
    const driver=path=>/(^|\/)Z80Drv_0925_Final\.bin$/i.test(path);
    let effectFiles=[];
    const finalEffect=path=>/(^|\/)SFX_Final\/[^/]+\.sfx$/i.test(path) &&
      !/(^|\/)__MACOSX\//i.test(path) && !/\/\._/.test(path);
    if (folder) {
      // Keep final SFX together. Earlier revisions can use different addresses.
      const game=files.find(f=>/(^|\/)Sonic The Hedgehog 2\/[^/]+\.sm2$/i.test(f.webkitRelativePath)
        && isMusic(f.webkitRelativePath));
      if(game) {
        const prefix=game.webkitRelativePath.slice(0,-game.name.length);
        files=files.filter(f=>f.webkitRelativePath.startsWith(prefix));
      }
      effectFiles=files.filter(f=>finalEffect(f.webkitRelativePath) && (game || /^[^/]+\/SFX_Final\//i.test(f.webkitRelativePath)));
      files = files.filter(f=>isMusic(f.webkitRelativePath) || driver(f.name) || sampleId(f.webkitRelativePath));
      files.sort((a,b)=>a.name.localeCompare(b.name,'en',{numeric:true}));
    }
    if ([...files,...effectFiles].reduce((n,f)=>n+f.size,0)>16*1024*1024) throw Error('Select up to 16 MiB.');
    for (const file of files) {
      if (/\.zip$/i.test(file.name)) {
        const items = await readZipEntries(new Uint8Array(await file.arrayBuffer()),crc32);
        if(items.some(e=>e.path===sonic3Manifest)) {
          if(files.length!==1) throw Error('Open one Project ZIP at a time.');
          const {entries,index}=await openSonic3(items);
          const offset=sources.length;
          sources.push(...entries);
          list(offset+index);
          return;
        }
        if(items.some(e=>e.path===manifestPath)) {
          if(files.length!==1) throw Error('Open one Project ZIP at a time.');
          const project=await importProject(items);
          addProject(file.name,project);
          return;
        }
        const firstSong=items.find(e=>isMusic(e.path))?.path;
        const root=firstSong?.slice(0,firstSong.lastIndexOf('/')+1);
        if(root!==undefined) for(const entry of items) {
          if(finalEffect(entry.path) && entry.path.startsWith(root) &&
            /^SFX_Final\//i.test(entry.path.slice(root.length))) {
            const bytes=await entry.read();
            effectFiles.push(new File([bytes],entry.path.split('/').pop()));
          }
        }
        const binary=items.find(e=>driver(e.path));
        if(binary) driverBytes=await binary.read();
        for(const item of items) {
          const id=sampleId(item.path);
          if(id) samples.set(id,await item.read());
        }
        entries.push(...items.filter(e=>isMusic(e.path)));
      } else if (driver(file.name)) {
        driverBytes=new Uint8Array(await file.arrayBuffer());
      } else if(sampleId(file.name)) {
        samples.set(sampleId(file.name),new Uint8Array(await file.arrayBuffer()));
      } else if (/\.sm2$/i.test(file.name)) {
        entries.push({path:file.name,read:async()=>new Uint8Array(await file.arrayBuffer())});
      }
    }
    if(!entries.length && driverBytes) {
      newTone(readPSG(driverBytes),samples.size ? readDAC(driverBytes,samples) : null);
      return;
    }
    if (!entries.length || entries.length>512) throw Error('Select 1–512 SM2 files.');
    const psg=driverBytes && readPSG(driverBytes);
    const dac=driverBytes && samples.size===7 ? readDAC(driverBytes,samples) : null;
    const dacInfo=driverBytes ? ' · DAC files '+samples.size+'/7' : ' · FM only';
    for(const entry of entries) {
      Object.assign(entry,{psg,dac,dacInfo,initialTL:driverBytes?.slice(0,4)});
      if(driverBytes) entry.musicId=musicCommand(driverBytes,entry.path);
    }
    const group=effectFiles.length ? await effects.prepare(effectFiles.sort((a,b)=>a.name.localeCompare(b.name))) : null;
    for(const entry of entries) entry.effects=group;
    if(folder || (group && entries.length>1)) await importCollection(entries,'sonic2');
    else replaceImports(entries);
  } catch (error) { showError(error); }
  finally { for(const button of importButtons) button.disabled=false; }
}

async function importCollection(entries,profile) {
  status.textContent='Reading '+entries.length+' songs…';
  await new Promise(resolve=>requestAnimationFrame(resolve));
  const group=await openCollection(entries,(i,total)=>{status.textContent='Reading songs · '+i+' / '+total;},profile);
  status.textContent='';
  replaceImports(group.entries);
}

function replaceImports(imported) {
  if(sources.slice(1).some(s=>s.modified || s.collection?.sounds && [...s.collection.sounds.values()].some(v=>v.dirty||v.changed)) && !confirm('Replace all imported and new projects, including edits?')) return;
  sources.splice(1,Infinity,...imported);
  list(1);
}
songs.onchange = () => { address.value = sources[songs.selectedIndex].address ?? ''; load(); };
byId('load').onclick = load;

// Accept a full rip tree, a game folder, or an independent folder of probes.
function isMusic(path) {
  return /\.sm2$/i.test(path) &&
    !/(^|\/)(Music_[^/]*|Compressed_Data|__MACOSX)\//i.test(path) &&
    (!/(^|\/)smps-rips[^/]*\//i.test(path) ||
      /\/Z80\/Sonic The Hedgehog 2\/[^/]+$/i.test(path));
}

let clock, timer, player, paused=false, busy=false;
const play=byId('play'), volume=byId('volume');
const mix={fm:1,psg:1};

let pendingWrites=false;
function scheduleWrites() {
  if(pendingWrites || byId('chipPanel').hidden) return;
  pendingWrites=true;
  requestAnimationFrame(()=>{
    pendingWrites=false;
    if(!byId('chipPanel').hidden) showLiveWrites();
  });
}
const codeWrites=liveWrites(scheduleWrites), keyWrites=liveWrites(scheduleWrites);
const code=mountCode({volume,mix,pause,renderClock,trace:codeWrites});
const keyboard=mountKeyboard({volume,mix,showError,trace:keyWrites,renderClock});
for(const key of ['fm','psg']) {
  const input=byId(key+'Gain');
  input.oninput=()=>{
    mix[key]=input.valueAsNumber/100;
    byId(key+'Value').textContent=input.value+'%';
  };
}
let preview=null;
volume.oninput=()=>{
  player?.volume(volume.value/100);
  preview?.volume(volume.value/100);
};
function stopPreview() {
  if(!preview) return;
  preview.close();
  byId('s3Playing').textContent='';
  byId('s3Stop').disabled=true;
  byId('effectStatus').textContent='Stopped';
  preview=null;
  byId('previewEffect').textContent='Play SFX';
}
byId('s3Stop').onclick=stopPreview;
byId('s3OneUp').onclick=()=>{
  try {
    if(player?.interruptSonic3()) byId('s3Playing').textContent='Triggered 1UP';
  } catch(error) {byId('s3Playing').textContent=error.message;}
};
async function playSonic3Effect(effect) {
  const status=byId('s3Playing');
  if(player) {
    if(busy || paused) {status.textContent='Resume music or stop it to preview.';return;}
    try {
      status.textContent=player.triggerSonic3(effect)
        ?'Triggered '+effect.effectName:'1UP ignores SFX. Stop music to audition separately.';
    } catch(error) {status.textContent=error.message;}
    return;
  }
  if(preview?.canTriggerSonic3()) {
    try {
      preview.triggerSonic3(effect);
      status.textContent='Triggered '+effect.effectName;
    } catch(error) {status.textContent=error.message;}
    return;
  }
  stopPreview();
  const finish=error=>{
    if(preview!==session) return;
    stopPreview();
    status.textContent=error?.message??'Finished SFX';
  };
  const session=preview=audition({profile:'sonic3',folder:song.folder,psg:true,soloEffect:effect},
    volume.value/100,null,finish,null,mix);
  byId('s3Stop').disabled=false;
  status.textContent='Loading '+effect.effectName;
  try {
    await session.start();
    if(session===preview) status.textContent='Playing '+effect.effectName;
  } catch(error) {finish(error);}
}
async function previewEffect(effect,bank) {
  if(preview) {stopPreview();return;}
  const message=byId('effectStatus');
  let session=null;
  const finish=error=>{
    if(preview!==session) return;
    stopPreview();
    message.textContent=error?error.message:'Finished '+effect.name;
  };
  try {
    const solo={profile:song?.profile,psg:song?.psg,initialTL:song?.initialTL,tracks:[],tempo:0};
    session=preview=audition(solo,volume.value/100,null,finish,null,mix);
    byId('previewEffect').textContent='Stop SFX';
    message.textContent='Loading '+effect.name;
    await session.start({effect,bank});
    if(preview===session) message.textContent='Playing '+effect.name;
  } catch(error) { finish(error); }
}
function stopAudio() {
  player?.close();
  player=null;
  busy=paused=false;
}
play.onclick=async()=>{
  stopPreview();
  const starting=!player;
  if(starting) resetClock();
  const finish=error=>{
    if(player!==session) return;
    stopAudio();
    clock.ended=true;
    if(error) showError(error);
    renderClock();
  };
  let session=player;
  try {
    if(starting) session=player=audition(song,volume.value/100,snapshot=>{
      clock=snapshot;
      renderClock();
    },finish,null,mix);
    busy=true;
    renderClock();
    if(starting) await session.start();
    else if(paused) await session.resume();
    else await session.pause();
    if(session!==player) return;
    paused=!starting && !paused;
    busy=false;
    renderClock();
  } catch(error) { finish(error); }
};
function pause() {
  stopPreview();
  code.stop();
  keyboard.stop();
  disposeEditor?.stop?.();
  if(player) {
    stopAudio();
    clock=startClock(song);
    renderClock();
  }
  cancelAnimationFrame(timer);
  timer = undefined;
  byId('run').textContent = 'Run trace';
}
// The 68000 rip has no music IDs in its SMP header. Resolve the retail
// filename only within this collection, including after a ZIP round trip.
function oneUpSource() {
  if(!song?.psg || song.profile==='sonic3') return;
  if(song.profile==='sonic1') {
    const current=sources[songs.selectedIndex];
    if(!current?.collection) return;
    return sources.find(s=>s!==current && s.collection===current.collection && /^08 1-Up\.smp$/i.test(s.path));
  }
  if(song.musicId!==0x98) return sources.find(s=>s.musicId===0x98 && s.psg===song.psg);
}
function renderClock() {
  playbackGuide?.update(clock);
  const tbody = document.querySelector('#clock tbody');
  play.disabled=busy || !clock || !song.voice;
  play.textContent=busy?'Loading…':!player?'Play':paused?'Resume':'Pause';
  byId('soundMode').textContent=!clock?'':!song.voice?'Silent trace only':
    'FM'+(song.psg?' + PSG':'')+(song.dac?' + DAC':'');
  for (const id of ['run','frame']) byId(id).disabled = !!player || !clock || clock.ended;
  byId('restart').disabled = !code.active && !keyboard.active && (!clock || (!player && !clock.frame && timer===undefined));
  if(!byId('chipPanel').hidden) showWrites();
  const oneUpButton=byId('playOneUp');
  oneUpButton.hidden=!oneUpSource();
  oneUpButton.disabled=!player || paused || busy || cueSession===player || (song?.profile==='sonic1' && !!clock?.oneUp);
  const s3Button=byId('s3OneUp');
  s3Button.hidden=song?.profile!=='sonic3' || song.musicId===0xaa || !song.folder.songs.has(0xaa);
  s3Button.disabled=!player || paused || busy || !!(clock?.oneUp || clock?.fadeFrames || clock?.ended);
  effects.sync(!!player && !paused && !busy,clock?.ended?undefined:clock?.slots,clock?.oneUp,clock?.fadeFrames);
  byId('time').textContent = clock ? 'Frame '+clock.frame+' · Tick '+clock.ticks+
    ' · Tempo $'+hex(clock.tempo)+(song.profile==='sonic1'?' · Countdown $':' · Acc $')+hex(clock.accumulator)+
    (clock.oneUp && !clock.ended ? ' · 1UP' : clock.fadeFrames ? ' · BGM fade-in' : clock.restore ? ' · Restore requested' : clock.ended ? ' · Halted' : '') : '';
  if (!clock) { tbody.replaceChildren(); return; }
  while(tbody.rows.length>clock.tracks.length) tbody.deleteRow(-1);
  clock.tracks.forEach((t,i)=>{
    const tr=tbody.rows[i] ?? tbody.insertRow();
    const event = t.last?.name==='NOTE' ? 'NOTE '+noteName(t.last.op) : t.last?.name ?? '—';
    tr.classList.toggle('changed',!t.stopped && t.last && t.lastFrame===clock.frame);
    const cells=[t.noise?'Noise':t.label,t.last ? '$'+hex(t.last.pc,4) : '—',event,t.drum?'$'+hex(t.drum):t.voiceId ?? (t.voice instanceof Uint8Array ? null : t.voice) ?? t.envelope ?? '—',t.key==null?'—':t.key?'On':'Off',t.level ?? '—',
      t.stopped ? '—' : t.wait || 256,t.divider,t.stopped ? '—' : '$'+hex(t.pc,4),t.depth ?? t.stack.length];
    cells.forEach((value,j)=>{
      const cell=tr.cells[j] ?? tr.insertCell();
      if(cell.textContent!==String(value)) cell.textContent=value;
    });
  });
}
function resetClock() {
  pause();
  status.textContent='';
  clock=startClock(song);
  document.querySelector('#clock tbody').replaceChildren();
  renderClock();
}
function frame() {
  try { advance(clock); }
  catch(error) { clock.ended=true; showError(error); }
  if(clock.ended) pause();
  renderClock();
}
byId('run').onclick = () => {
  if (timer !== undefined) return pause();
  byId('run').textContent='Pause';
  let previous=performance.now(), fraction=0;
  function update(now) {
    // Keep the nominal rate independent of display refresh. Cap background catch-up.
    fraction += Math.min(Math.max(now-previous,0),100) * 60 / 1000;
    previous=now;
    while (fraction>=1 && !clock.ended) {
      frame();
      fraction--;
    }
    if (!clock.ended) timer=requestAnimationFrame(update);
  }
  timer=requestAnimationFrame(update);
};
byId('frame').onclick = () => { pause(); frame(); };
byId('restart').onclick = resetClock;
let cueSession=null;
byId('playOneUp').onclick=async()=>{
  const session=player;
  const source=oneUpSource();
  if(!source || !session || paused || busy || cueSession===session) return;
  cueSession=session;
  renderClock();
  try {
    if(song.profile==='sonic1') {
      const cue=source.project.song;
      if(!cue.tracks.some(t=>[...reachable(cue,t,cue.voice).values()].some(row=>row.op===0xe4)))
        throw Error('The 1UP cue needs a reachable RESTORE command.');
      session.oneUp({...cue,musicId:0x88});
      return;
    }
    const bytes=await (source.pending ??=source.read());
    if(player!==session || paused || busy) return;
    const cue=parseSong(bytes,source.path);
    Object.assign(cue,{musicId:source.musicId,psg:source.psg,dac:source.dac,initialTL:source.initialTL});
    session.oneUp(source.projects?.get(cue.base)?.song ?? cue);
  } catch(error) {
    if(player===session) byId('effectStatus').textContent=error.message;
  } finally {
    if(cueSession===session) cueSession=null;
    if(player===session) renderClock();
  }
};
const effects=mountEffects(byId('effectPanel'),()=>clock?song:null,(fx,bank,report)=>player.trigger(fx,bank,report),group=>{
  const source=sources[songs.selectedIndex];
  const project=source?.projects?.get(song?.base);
  if(!project) return;
  project.effects=group;
  source.modified=true;
  refreshDocuments?.();
},previewEffect,stopPreview);
let refreshDocuments;
const monitors={};
function updateChip(id,state) {
  const root=byId(id);
  root.hidden=!state;
  if(state) (monitors[id]??=chipView(root))(state);
}
function showLiveWrites() {
  for(const [id,trace] of [['codeTrace',codeWrites],['keyTrace',keyWrites]]) {
    const block=byId(id);
    block.hidden=!trace.active;
    updateChip(id+'View',trace.active && trace.chip);
    block.querySelector('output').textContent=trace.active?trace.summary:'';
    const log=block.querySelector('pre'),text=formatWrites(trace.writes);
    if(log.textContent!==text) log.textContent=text;
  }
}
function showWrites() {
  updateChip('songView',clock?.frame && clock.chip);
  byId('writes').textContent=formatWrites(clock?.writes??[]);
  byId('songTrace').hidden=!clock?.writes?.length && !clock?.samples;
  byId('dacWrites').textContent='DAC bytes this frame · '+(clock?.samples ?? 0);
}
const views={project:'sequenceView',effects:'effectPanel',chip:'chipPanel',monitor:'clock',
  mixer:'mixerPanel',setting:'settingPanel',reference:'referencePanel',keyboard:'keyboardPanel',code:'codePanel'};
function showView(id) {
  const sonic3=clock && song?.profile==='sonic3';
  byId('s3Effects').hidden=id!=='effects'||!sonic3;
  if(sonic3 && id==='effects') showSfx(song.folder,playSonic3Effect);
  byId('s3View').hidden=id!=='project'||!sonic3;
  byId('documentPanel').hidden=id!=='document';
  if(id!=='keyboard' && id!=='chip') keyboard.stop();
  if(id!=='project') disposeEditor?.stop?.();
  for(const [tab,panel] of Object.entries(views)) {
    byId(panel).hidden=id!==tab || (tab==='effects' && sonic3) || (tab==='project' && (!clock || sonic3));
    byId(tab).setAttribute('aria-pressed',String(id===tab));
  }
  for(const file of byId('files').querySelectorAll('button')) {
    file.setAttribute('aria-pressed',String(id==='code'?file.id==='indexJS':id==='project' && file.dataset.path===currentFile));
  }
  byId('content').scrollTop=0;
  if(id==='chip') {showWrites(); showLiveWrites();}
  if(id==='code') code.show();
  if(id==='project') playbackGuide?.update(clock,true);
}
function showEditor(edit) {
  if(!edit) disposeEditor?.stop?.();
  byId('inspection').hidden=edit;
  byId('projectPanel').hidden=!edit;
  byId('edit').setAttribute('aria-pressed',String(edit));
  byId('inspect').setAttribute('aria-pressed',String(!edit));
  if(edit) playbackGuide?.update(clock,true);
}
for(const id of Object.keys(views)) byId(id).onclick=()=>showView(id);
function reference(js) {
  byId('sequenceRef').hidden=js;
  byId('jsRef').hidden=!js;
  byId('refSequence').setAttribute('aria-pressed',String(!js));
  byId('refJS').setAttribute('aria-pressed',String(js));
}
byId('refSequence').onclick=()=>reference(false);
byId('refJS').onclick=()=>reference(true);
byId('jsHelp').onclick=()=>{reference(true);showView('reference');};
byId('copyTypes').onclick=async()=>{
  try {
    const response=await fetch('./smps.d.ts');
    if(!response.ok) throw Error('Missing declarations');
    await navigator.clipboard.writeText(await response.text());
    byId('copyStatus').textContent='Copied';
  } catch { byId('copyStatus').textContent='Copy unavailable. Download smps.d.ts instead.'; }
};
byId('inspect').onclick=()=>showEditor(false);
byId('edit').onclick=()=>showEditor(true);
byId('toggleFiles').onclick=()=>{
  const hidden=byId('workspace').classList.toggle('compact');
  byId('toggleFiles').setAttribute('aria-pressed',String(!hidden));
};
function renderOpcodes(sonic1) {
  const commands=sonic1?sonic1Guide:guide;
  byId('opcodes').replaceChildren();
  for(const row of [['$00–7F','DURATION',1],['$80','REST','1–2'],['$81–DF','NOTE','1–2'],['$81–DF','DRUM','1–2'],
    ...flags.map(([name,n],i)=>['$'+hex(i+224),name.replaceAll(' ','_'),n])]) {
    if(sonic1 && row[0]==='$ED') row.splice(1,2,'CLEAR_PUSH',1);
    if(sonic1 && row[0]==='$EE') row.splice(1,2,'STOP_SPECIAL_FM4',1);
    const tr=byId('opcodes').insertRow();
    for(const value of [...row,commands[row[1]]]) tr.insertCell().textContent=value;
  }
}
let serial=0;
function addProject(path,project) {
  if(project.collection) {
    const group=project.collection.entries;
    const index=sources.length+group.findIndex(e=>e.project===project);
    sources.push(...group);
    list(index);
    return;
  }
  const {base,bytes,psg,dac,initialTL}=project.song;
  sources.push({path,profile:project.song.profile,address:hex(base,4),read:()=>bytes,psg,dac,initialTL,
    projects:new Map([[base,project]])});
  list(sources.length-1);
}
const templates=byId('templates');
function showTemplates(show) {
  byId('projectChoices').hidden=show;
  byId('templateChoices').hidden=!show;
  if(templates.open) (show ? byId('backToChoices') : byId('fromTemplate')).focus();
}
byId('newProject').onclick=()=>{ showTemplates(false); templates.showModal(); };
byId('fromTemplate').onclick=()=>showTemplates(true);
byId('backToChoices').onclick=()=>showTemplates(false);
byId('fromSonic3').onclick=()=>{ templates.close(); byId('s3Folder').click(); };
byId('fromSonic1').onclick=()=>{ templates.close(); byId('s1Folder').click(); };
byId('fromSonic').onclick=()=>{ templates.close(); byId('directory').click(); };
for(const button of templates.querySelectorAll('[data-template]')) {
  button.onclick=()=>{
    templates.close();
    try {
      const kind=button.dataset.template;
      if(kind==='tone') return newTone();
      addProject((kind==='empty'?'Empty':'Lanterns')+' '+(++serial),createTemplate(kind));
    } catch(error) { showError(error); }
  };
}
function newTone(psg,dac) {
  sources.push({path:'Tone '+(++serial)+'.0000.sm2',read:()=>fmProbe(),newTone:true,psg,dac});
  list(sources.length-1);
}
function bindSoundLinks(editor,listing,buttons) {
  const bar=byId('sounds'), menu=byId('soundLinks'), edit=byId('openSound');
  bar.hidden=true;
  editor.onclick=editor.onkeyup=editor.onselect=null;
  menu.onchange=edit.onclick=byId('findSound').onclick=null;
  menu.replaceChildren();
  if(!listing) return ()=>{};
  let links=[];
  const current=()=>links[menu.selectedIndex];
  function sync() {
    const pos=editor.selectionStart;
    const index=links.findIndex(link=>pos>=link.start && pos<=link.end);
    if(index>=0) menu.selectedIndex=index;
    edit.disabled=!buttons.has(current()?.path);
  }
  function refresh() {
    const selected=menu.selectedIndex;
    links=soundLinks(editor.value,listing.label==='Source');
    menu.replaceChildren(...links.map(({line,command,path})=>{
      const target=!path?'No envelope':buttons.has(path)?path:path+' (missing)';
      return new Option('L'+line+' · '+command+' → '+target);
    }));
    bar.hidden=!links.length;
    const index=selected<0?listing.position?.sound:selected;
    if(index>=0 && index<links.length) menu.selectedIndex=index;
    sync();
  }
  function locate() {
    const link=current();
    if(!link) return;
    editor.focus();
    editor.setSelectionRange(link.start,link.end);
    editor.scrollTop=(link.line-1)*parseFloat(getComputedStyle(editor).lineHeight)-editor.clientHeight/3;
    editor.scrollLeft=0;
  }
  editor.onclick=editor.onkeyup=editor.onselect=sync;
  menu.onchange=()=>{ edit.disabled=!buttons.has(current()?.path); };
  byId('findSound').onclick=locate;
  edit.onclick=()=>buttons.get(current()?.path)?.click();
  refresh();
  return refresh;
}

let disposeEditor, playbackGuide, currentFile;
function openProject() {
  const source=sources[songs.selectedIndex];
  source.projects ??= new Map();
  if(!source.projects.has(song.base)) {
    const fresh=createProject(song);
    try { fresh.selectTrack('Source'); }
    catch(error) { showError(new Error('Opened Hex. Source unavailable · '+error.message)); }
    source.projects.set(song.base,fresh);
  }
  const sonic1=song.profile==='sonic1';
  const project=source.projects.get(song.base);
  project.effects??=source.effects;
  effects.bind(project.effects);
  project.documents??=new Map();
  const editor=byId('editor'), files=byId('files');
  byId('saveProject').disabled=byId('download').disabled=false;
  files.replaceChildren();
  const modes=byId('sequenceModes');
  function changeStructure(action) {
    try {
      const label=action();
      if(label===false) return;
      source.modified=true;
      song=project.song;
      displaySong();
      if(label?.removed) {
        status.textContent=label.removed+' removed · shared instructions kept';
      } else if(label) {
        const pos=editor.value.lastIndexOf('    END');
        editor.focus();
        editor.setSelectionRange(pos,pos);
        editor.scrollTop=editor.scrollHeight;
        status.textContent=label+' added · insert events before END'+
          (label.startsWith('PSG') && !song.psg?' · PSG playback needs the driver period table':'');
      } else status.textContent='Selected '+project.selected;
    } catch(error) { showError(error); }
  }
  function actionButton(title,action,disabled=false) {
    const button=document.createElement('button');
    button.textContent=title;
    button.disabled=disabled;
    button.onclick=()=>changeStructure(action);
    modes.append(button);
  }
  const buttons=new Map();
  let selectInitial;
  const back=byId('backSequence');
  for(const [path,original] of project.files) {
    const sequence=path==='sequence.hex';
    const fm=path.startsWith('fm/'), psg=path.startsWith('psg/');
    const dac=path.startsWith('dac/');
    const hexMode=dac?'dacHex':psg?'psgHex':'voiceHex';
    let file=sequence && project.listing || original;
    const button=document.createElement('button');
    function mark() {
      button.textContent=path.split('/').pop()+(file.draft===file.text?'':' *');
    }
    mark();

    buttons.set(path,button);
    button.dataset.filePath=projectPath(path,project.folder);
    button.dataset.path=path;
    const select=()=>{
      currentFile=path;
      files.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed','false');
      button.setAttribute('aria-pressed','true');
      if(sequence) file=project.listing ?? original;
      project.selected=path;
      byId('path').textContent=projectPath(path,project.folder);
      for(let d=button.closest('details');d;d=d.parentElement.closest('details')) d.open=true;
      disposeEditor?.();
      disposeEditor=null;
      const panel=byId(dac?'dacPanel':psg?'psgPanel':'voicePanel');
      byId('headerPanel').hidden=byId('voicePanel').hidden=byId('psgPanel').hidden=byId('dacPanel').hidden=true;
      byId('editArea').hidden=editor.hidden=false;
      modes.hidden=!sequence && !fm && !psg && !dac;
      modes.replaceChildren();
      if(sequence) {
        for(const label of ['','Source','Header',...song.tracks.map(t=>t.label)]) {
          const mode=document.createElement('button');
          mode.textContent=label || 'Hex';
          mode.setAttribute('aria-pressed',String(label===(project.header?'Header':project.listing?.label ?? '')));
          mode.onclick=()=>{
            try {
              project.selectTrack(label);
              file=project.listing ?? original;
              status.textContent='';
              select();
            } catch(error) { showError(error); }
          };
          modes.append(mode);
        }
        if(project.listing?.label==='Source') {
          const fm=song.bytes[2], psg=song.bytes[3];
          if(fm && fm<7) actionButton('+ FM'+fm,()=>project.addTrack('FM'));
          if(psg<3) actionButton('+ PSG'+(psg+1),()=>project.addTrack('PSG'));
          for(const label of [fm>1 && 'FM'+(fm-1),psg && 'PSG'+psg]) {
            if(!label || fm+psg===1) continue;
            actionButton('Remove '+label,()=>{
              if(!confirm('Remove '+label+' and its exclusive instructions? Shared code and instrument files will stay.')) return false;
              project.removeTrack(label);
              return {removed:label};
            });
          }
        }
      } else if(fm || psg || dac) {
        for(const name of [dac?'Sample':psg?'Envelope':'Parameters','Hex']) {
          const mode=document.createElement('button');
          mode.textContent=name;
          mode.setAttribute('aria-pressed',String((name==='Hex')===!!project[hexMode]));
          mode.onclick=()=>{
            project[hexMode]=name==='Hex';
            status.textContent='';
            select();
          };
          modes.append(mode);
        }
      }
      if(fm) {
        const count=(song.base+song.bytes.length-song.voice)/25;
        actionButton('Duplicate as VOICE $'+hex(count),project.duplicateVoice,count>=256);
        if(count>1 && path==='fm/'+hex(count-1)+'.hex')
          actionButton('Remove VOICE $'+hex(count-1),project.removeVoice);
      }
      const hint=file.hint ?? 'Keep byte lengths · shared edits affect all listed tracks';
      byId('hint').textContent=sequence && project.listing?.label==='Source' && source.newTone
        ? 'Play the tone, edit NOTE and press Apply & play. Open fm/00.hex to change VOICE $00.'
        : sequence && project.listing && project.listing.label!=='DAC'
        ? 'NOTE C4, 12 · F#4 or Gb4 · before transpose · '+hint : hint;
      const uses=byId('uses'), list=byId('useList'), go=byId('goUse');
      uses.hidden=sequence;
      go.onclick=null;
      if(!sequence) {
        const {refs,scope}=soundReferences(project,path);
        list.replaceChildren(...refs.map(ref=>new Option(ref.title)));
        if(!refs.length) list.add(new Option(scope==='Source' || song.tracks.some(t=>t.label===scope)
          ? 'No explicit references in '+scope : scope));
        list.disabled=go.disabled=!refs.length;
        go.onclick=()=>{
          const ref=refs[list.selectedIndex];
          try {
            if(ref.view!==project.listing?.label) project.selectTrack(ref.view);
            buttons.get('sequence.hex').click();
            if(ref.track) {
              byId('headerPanel').querySelector('[aria-label="'+ref.track+' Envelope"]').focus();
            } else {
              const menu=byId('soundLinks');
              menu.selectedIndex=ref.index;
              byId('findSound').click();
            }
          } catch(error) { showError(error); }
        };
      }
      editor.value=file.draft;
      const listing=sequence && project.listing;
      byId('hint').hidden=!!listing;
      bindCompletion(editor,byId('complete'),byId('suggestions'),listing?.label==='Source'?project.files:null,sonic1);
      const refresh=bindSoundLinks(editor,listing,buttons);
      back.hidden=sequence;
      back.textContent='← '+(project.listing?.label ?? 'Sequence');
      back.onclick=()=>buttons.get('sequence.hex').click();
      if(listing?.position) {
        const {start,end,top,left}=listing.position;
        editor.focus({preventScroll:true});
        editor.setSelectionRange(start,end);
        editor.scrollTop=top;
        editor.scrollLeft=left;
      }
      playbackGuide=bindGuide(byId('guide'),editor,listing,song,byId('hint').textContent);
      playbackGuide?.update(clock,true);
      editor.oninput=()=>{
        file.draft=editor.value;
        refresh();
        playbackGuide?.refresh();
        source.modified=true;
        mark();
      };
      byId('revert').onclick=()=>{
        editor.value=file.draft=file.text;
        refresh();
        playbackGuide?.refresh();
        status.textContent='';
        mark();
        if(!panel.hidden || (sequence && project.header)) select();
      };
      const onDraft=text=>{
        editor.value=text;
        editor.oninput();
      };
      if(sequence && project.header) {
        let draft;
        try { draft=headerDraft(project); }
        catch(error) {
          project.selectTrack('');
          select();
          showError(error);
          return;
        }
        byId('editArea').hidden=editor.hidden=true;
        const header=byId('headerPanel');
        header.hidden=false;
        byId('hint').textContent='Initial values · transpose in semitones · attenuation 0 = loudest. Track commands can change these during playback.';
        mountHeader(header,draft,onDraft);
      }
      if((fm || psg || dac) && !project[hexMode]) {
        let draft;
        try { draft=dac?drumDraft(file.draft,project.samples,sonic1):psg?envelopeDraft(file.draft):voiceDraft(file.draft,sonic1); }
        catch(error) {
          project[hexMode]=true;
          select();
          showError(error);
          return;
        }
        byId('editArea').hidden=editor.hidden=true;
        panel.hidden=false;
        byId('hint').textContent=dac
          ? 'DRUM $'+path.slice(4,6)+' · preview the draft here, then Apply to use it in the sequence.'
          : psg
          ? 'PSG_ENV $'+path.slice(4,6)+' · one step per driver update · shared by all tracks using this envelope'
          : 'Drag values or use − / +. Select OP1–OP4 to edit its envelope guide. Apply to update the voice.';
        disposeEditor=dac
          ? mountDrum(panel,draft,onDraft,{key:parseInt(path.slice(4,6),16),samples:project.samples,volume,mix,showError})
          : psg?mountEnvelope(panel,draft,onDraft,{volume,mix,showError,periods:song.psg.periods})
          : mountVoice(panel,draft,onDraft,{volume,mix,showError,sonic1});
      }
    };
    button.onclick=()=>{
      if(project.selected==='sequence.hex' && project.listing) {
        project.listing.position={start:editor.selectionStart,end:editor.selectionEnd,
          top:editor.scrollTop,left:editor.scrollLeft,sound:byId('soundLinks').selectedIndex};
      }
      status.textContent='';
      showView('project');
      showEditor(true);
      select();
    };
    if(project.selected===path) selectInitial=select;
  }
  const js=document.createElement('button');
  js.id='indexJS';
  js.dataset.filePath='index.js';
  js.textContent='index.js';
  js.onclick=()=>showView('code');
  files.prepend(js);
  refreshDocuments=bindMenus({project,buttons,changeStructure,effects,
    async switchSong(target,id) {
      const entry=project.collection.entries.find(e=>e.project===target);
      const sidebar=byId('sidebar'),top=sidebar.scrollTop;
      target.selected=id;
      songs.selectedIndex=sources.indexOf(entry);
      address.value=entry.address??'';
      await load();
      if(sources[songs.selectedIndex]!==entry) return;
      sidebar.scrollTop=top;
      sidebar.querySelector('button[aria-pressed=true]')?.scrollIntoView({block:'nearest'});
    },mark:()=>{source.modified=true;}});
  refreshDocuments();
  code.bind(project,()=>{source.modified=true;});
  keyboard.bind(project,buttons);
  selectInitial?.();
  const apply=listen=>{
    try {
      const scroll=editor.scrollTop, caret=editor.selectionStart;
      song=project.apply();
      displaySong();
      editor.setSelectionRange(caret,caret);
      editor.scrollTop=scroll;
      if(listen) {
        play.click();
      } else status.textContent='Applied '+project.selected;
    } catch(error) {
      showError(error);
      playbackGuide?.error(error.message);
    }
  };
  byId('apply').onclick=()=>apply(false);
  byId('listen').disabled=!song.voice;
  byId('listen').onclick=()=>apply(true);
  byId('download').onclick=()=>download(sonic1?'edited.smp':'edited.'+hex(song.base,4)+'.sm2',song.bytes);
  byId('saveProject').onclick=()=>{
    try {
      const name=source.path.split('/').pop().replace(/(\.smps\.zip|\.sm2|\.smp)$/i,'');
      download((project.collection?'SMPS collection':name)+'.smps.zip',exportProject(project));
      status.textContent=project.collection?'Project ZIP · '+project.collection.songs.length+' songs with drafts':'Project ZIP prepared · includes drafts';
    } catch(error) { showError(error); }
  };
}
function download(name,data) {
    const link=document.createElement('a');
    link.download=name;
    link.href=URL.createObjectURL(new Blob([data]));
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}
newTone();
