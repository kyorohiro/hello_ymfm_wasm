// SPDX-License-Identifier: BSD-3-Clause
import {createPlaygroundCassetteZip,loadPlaygroundCassette} from '../docs/playground/playground_cassette.js';
import {firstSong,firstScore,validSongName,parseScore} from './pcm-song-files.mjs';
import {outputModes,validVoiceLimit} from './instrument.mjs';
import {validWave} from './pcm-wave.mjs';
import {validSquareAdsr} from './pcm-square.mjs';
import {demoFiles} from './pcm-demo.mjs';

import {voiceNumber,voiceAddress,packVoice,voiceDescriptor} from './pcm-voice-files.mjs';

const additionalExamples=['fixed-vs-pitched','held-bend','split-bend','split-release','pocket-relay','tempo-duet','pattern-round','bgm-effect','scheduled-echo','pitch-lfo','lfo-targets','pcm-trio','reverb'];

export const scriptPath=id=>id.startsWith('/') ? id : id==='index' ? '/index.js' : '/examples/'+id+'.js';

export async function setupProject(files,factoryScripts,snapshot,apply) {
  const el=id=>document.getElementById(id);
  const actions=['new-cassette','export-cassette','import-cassette'].map(el);
  const defaults={scripts:Object.fromEntries(factoryScripts),example:'index',selected:'',rate:'224',voices:'8',keyboard:'60',fretboard:{instrument:'guitar',horizontalFretPosition:0,stringWindowIndex:0,octave:0,piano:false}};
  function validate(session) {
    // These examples were added after the original version 1 cassette format.
    for (const id of session?.layout ? [] : ['index','noise','loop-bass',...additionalExamples]) {
      if (session?.scripts && !Object.hasOwn(session.scripts,id)) session.scripts[id]=factoryScripts.get(id);
    }
    if (!session || !Object.hasOwn(session.scripts ?? {},session.example) || typeof session.selected!=='string' ||
        !outputModes.has(Number(session.rate)) || String(Number(session.rate))!==session.rate ||
        !validVoiceLimit(Number(session.voices)) || String(Number(session.voices))!==session.voices ||
        !['48','60'].includes(session.keyboard) || typeof session.scripts.index!=='string' || Object.values(session.scripts).some(code=>typeof code!=='string'))
      throw Error('Invalid MP2K cassette settings or missing script');
    if (session.layout) {
      const {ids,folders}=session.layout;
      if (!Array.isArray(ids) || !Array.isArray(folders) || ids.length!==Object.keys(session.scripts).length ||
          new Set(ids).size!==ids.length || ids.some(id=>typeof id!=='string' || !Object.hasOwn(session.scripts,id)))
        throw Error('Invalid project script list');
      const roots=new Set(['/','/examples','/files','/presets','/songs']);
      const paths=new Set([...roots,...folders]);
      const validPath=path=>typeof path==='string' && path.startsWith('/') &&
        path.slice(1).split('/').every(part=>part && part.trim()===part && part!=='.' && part!=='..' && !/[\\:\x00-\x1f]/.test(part)) &&
        paths.has(path.slice(0,path.lastIndexOf('/')) || '/');
      if (paths.size!==roots.size+folders.length || folders.some(path=>!validPath(path)))
        throw Error('Invalid project folder list');
      for (const id of ids) {
        const path=scriptPath(id);
        if (!validPath(path) || !path.endsWith('.js') || paths.has(path)) throw Error('Invalid script path');
        paths.add(path);
      }
    }
    const integer=(v,min,max)=>Number.isInteger(v) && v>=min && v<=max;
    if ((session.pcmMaster!==undefined && !integer(session.pcmMaster,0,15)) ||
        (session.reverbDepth!==undefined && !integer(session.reverbDepth,0,127))) throw Error('Invalid PCM sound mode');
    if (session.trackControls!==undefined && (!Array.isArray(session.trackControls) || session.trackControls.length!==16 ||
      session.trackControls.some(c=>!integer(c?.volume,0,127) || !integer(c.pan,0,127) || !integer(c.bend,-64,63) || !integer(c.bendRange,0,127) ||
        (c.echoLevel!==undefined && !integer(c.echoLevel,0,255)) || (c.echoFrames!==undefined && !integer(c.echoFrames,0,255)) ||
        (c.keyShift!==undefined && !integer(c.keyShift,-128,127)) || (c.tune!==undefined && !integer(c.tune,-64,63)))))
      throw Error('Invalid track controls');
    if ((session.keyVelocity!==undefined && !integer(session.keyVelocity,0,127)) ||
      (session.keyPriority!==undefined && !integer(session.keyPriority,0,255))) throw Error('Invalid keyboard velocity or priority');
    const f=session.fretboard;
    if (f!==undefined && (!f || !['guitar','bass','ukulele'].includes(f.instrument) || !Number.isInteger(f.horizontalFretPosition) || f.horizontalFretPosition<0 || f.horizontalFretPosition>24 ||
        !Number.isInteger(f.stringWindowIndex) || f.stringWindowIndex<0 || f.stringWindowIndex>(f.instrument==='guitar'?2:0) ||
        !Number.isInteger(f.octave) || f.octave< -2 || f.octave>2 || typeof f.piano!=='boolean'))
      throw Error('Invalid fretboard settings');
    for (const field of ['mixVolume','apuVolume','masterVolume']) {
      const value=session[field];
      if (value!==undefined && (!Number.isInteger(value) || value<0 || value>480)) throw Error('Invalid '+field);
    }
    if (session.pitchLfo!==undefined && (!Array.isArray(session.pitchLfo) || session.pitchLfo.length!==16 ||
        session.pitchLfo.some(lfo=>!["pan","pitch","volume"].includes(lfo?.target ?? "pitch") || ![lfo?.speed,lfo?.depth,lfo?.delay ?? 0].every(n=>Number.isInteger(n) && n>=0 && n<=127))))
      throw Error('Invalid MP2K pitch LFO settings');
    const invalidVoice=item=>typeof item?.path!=='string' ||
          (item.noiseWidth!==undefined && (![7,15].includes(item.noiseWidth)||item.wave!==undefined||item.squareDuty!==undefined)) ||
          (item.noiseAdsr!==undefined && !validSquareAdsr(item.noiseAdsr)) ||
          (item.waveAdsr!==undefined && !validSquareAdsr(item.waveAdsr)) ||
          (item.wave!==undefined && (!validWave(item.wave) || item.squareDuty!==undefined)) ||
          (item.square!==undefined && ![1,2].includes(item.square)) ||
          (item.squareSweep!==undefined && (!Number.isInteger(item.squareSweep)||item.squareSweep<0||item.squareSweep>127)) ||
          (item.squareAdsr!==undefined && !validSquareAdsr(item.squareAdsr)) ||
          (item.squareDuty!==undefined && (!Number.isInteger(item.squareDuty)||item.squareDuty<0||item.squareDuty>3)) ||
          (item.playbackRate!==undefined && !['pitched','fixed'].includes(item.playbackRate)) ||
          (item.release!==undefined && (!Number.isInteger(item.release)||item.release<0||item.release>255));
    if (session.programs!==undefined && (!session.programs || typeof session.programs!=='object' || Array.isArray(session.programs) ||
      Object.entries(session.programs).some(([key,item])=>{
        const parts=key.split('/');
        return parts.length!==2 || !parts.every(n=>integer(Number(n),0,127) && String(Number(n))===n) || invalidVoice(item);
      }))) throw Error('Invalid MP2K voice group');
    if (session.assignments!==undefined && (!Array.isArray(session.assignments) || session.assignments.length!==16 ||
        session.assignments.some(item=>item!==null && (invalidVoice(item) ||
          ((item.bank!==undefined || item.program!==undefined) &&
            !(integer(item.bank,0,127) && integer(item.program,0,127) && Object.hasOwn(session.programs ?? {},item.bank+'/'+item.program))))) ||
        !Number.isInteger(session.selectedTrack) || session.selectedTrack< -1 || session.selectedTrack>15 ||
        !Number.isInteger(session.followedTrack) || session.followedTrack<0 || session.followedTrack>15))
      throw Error('Invalid MP2K track assignments');
  }
  actions.forEach(b=>b.disabled=true);
  await files.ready;
  const saved=files.session();
  if (saved) {validate(saved);files.select(saved.selected);apply(saved);}
  actions.forEach(b=>b.disabled=false);
  const picker=el('cassette-file');
  const status=el('file-status');
  async function action(run) {
    actions.forEach(b=>b.disabled=true);
    const main=document.querySelector('main');
    main.inert=true;
    try {available();await run();} catch(error) {status.textContent=error.message;}
    finally {main.inert=false;actions.forEach(b=>b.disabled=false);}
  }
  // A loose WAV import and a project replacement must not update Files concurrently.
  const available=()=>{
    if (el('import').disabled) throw Error('Wait for the current import to finish');
  };
  actions[0].onclick=()=>action(async()=>{
    if (!confirm('Replace this project with the factory cassette?')) return;
    await files.replace(demoFiles(),defaults);apply(defaults);status.textContent='New cassette.';
  });
  actions[1].onclick=()=>action(()=>{
    const {scripts,programs,...session}=snapshot();
    session.assignments=session.assignments.map(item=>item?.program===undefined?item:{bank:item.bank,program:item.program,path:''});
    session.selectedSong=files.selectedSong();
    const entries=Object.entries(scripts).map(([id,data])=>({path:scriptPath(id).slice(1),type:'text',data}));
    for (const [key,voice] of Object.entries(programs)) {
      const id=voiceNumber(...key.split('/').map(Number));
      const {doc,bytes}=packVoice(voice,id);
      entries.push({path:'voices/'+id+'.voice.json',type:'text',data:JSON.stringify(doc,null,2)});
      if (bytes) entries.push({path:'voices/'+id+'.voice.dat',type:'binary',data:bytes});
    }
    for (const [name,data] of files.songs()) entries.push({path:'songs/'+name,type:'text',data});
    for (const [path,item] of files.entries()) {
      const binary=item instanceof ArrayBuffer;
      entries.push({path:(binary?'files/':'presets/')+path,type:binary?'binary':'text',data:binary?item:JSON.stringify(item)});
    }
    entries.push({path:'presets/'+files.reedFileName(),type:'text',data:JSON.stringify(files.reedJson(session.reed))});
    const zip=createPlaygroundCassetteZip(entries,{metadata:{mp2k:{version:1,...session}}});
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([zip],{type:'application/zip'}));a.download='tetorica-gba-mp2k.cassette.zip';
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);status.textContent='Cassette exported.';
  });
  actions[2].onclick=()=>picker.click();
  picker.onchange=()=>action(async()=>{
    const file=picker.files[0];picker.value='';
    if (!file) return;
    if (file.size>16*1024*1024) throw Error('Cassette exceeds 16 MiB');
    const archive=await loadPlaygroundCassette(await file.arrayBuffer());
    if (archive.metadata.mp2k?.version!==1) throw Error('Expected a Tetorica GBA MP2K cassette');
    const decoder=new TextDecoder('utf-8',{fatal:true});
    let reed,reedName;
    const voiceDocs=new Map();
    const scripts=Object.create(null), entries=new Map(),songs=new Map();
    for (const [path,bytes] of archive.files) {
      if (path==='metadata.json') continue;
      if (path==='index.js') {scripts.index=decoder.decode(bytes);continue;}
      if (path.endsWith('.js') && archive.metadata.mp2k.layout?.ids?.some(id=>scriptPath(id)==='/'+path)) {
        const id=archive.metadata.mp2k.layout.ids.find(id=>scriptPath(id)==='/'+path);
        scripts[id]=decoder.decode(bytes);continue;
      }
      const [dir,name,...rest]=path.split('/');
      if (rest.length) throw Error('Unexpected cassette path: '+path);
      if ((dir==='code' || dir==='examples') && name.endsWith('.js') && factoryScripts.has(name.slice(0,-3)))
        scripts[name.slice(0,-3)]=decoder.decode(bytes);
      else if (dir==='voices' && /^(0|[1-9]\d*)\.voice\.json$/.test(name)) {
        const address=voiceAddress(Number(name.split('.')[0])).join('/');
        voiceDocs.set(address,JSON.parse(decoder.decode(bytes)));
      }
      else if (dir==='voices' && /^(0|[1-9]\d*)\.voice\.dat$/.test(name)) continue;
      else if (dir==='songs' && validSongName(name)) {
        const text=decoder.decode(bytes);parseScore(text);songs.set(name,text);
      }
      else if (dir==='files' && /\.wav$/i.test(name)) entries.set(name,bytes.slice().buffer);
      else if ((dir==='presets' || dir==='files') && /\.json$/i.test(name)) {
        if (entries.has(name)) throw Error('Duplicate preset: '+name);
        const preset=JSON.parse(decoder.decode(bytes));
        if (preset?.type==='builtin-reed') {
          if (reed || preset.version!==1) throw Error('Invalid built-in Reed preset');
          reed=files.readReedJson(preset);reedName=name;
        } else entries.set(name,preset);
      }
      else throw Error('Unexpected cassette path: '+path);
    }
    if (!archive.metadata.mp2k.layout && !Object.hasOwn(scripts,'loop-bass') && !entries.has('demo-loop-bass.wav') && !entries.has('demo-loop-bass.wav.json')) {
      const factory=demoFiles();
      for (const path of ['demo-loop-bass.wav','demo-loop-bass.wav.json']) entries.set(path,factory.get(path));
    }
    if (!archive.metadata.mp2k.layout && !Object.hasOwn(scripts,'pocket-relay') && !entries.has('pocket-relay.json')) {
      const factory=demoFiles();
      for (const path of ['demo-bass.wav','demo-bass.wav.json','pocket-relay.json']) {
        if (!entries.has(path)) entries.set(path,factory.get(path));
      }
    }
    if (!songs.size && !Object.hasOwn(archive.metadata.mp2k,'selectedSong')) songs.set(firstSong,firstScore);
    const session={...archive.metadata.mp2k,scripts,songs:Object.fromEntries(songs)};
    if (voiceDocs.size) {
      session.programs=Object.fromEntries([...voiceDocs].map(([key,doc])=>{
        const id=voiceNumber(...key.split('/').map(Number));
        return [key,voiceDescriptor(doc,reedName,id,archive.files.get('voices/'+id+'.voice.dat'))];
      }));
      session.assignments=session.assignments?.map(item=>item?.bank===undefined ? item :
        {...session.programs[item.bank+'/'+item.program],bank:item.bank,program:item.program});
    }
    if (reed) session.reed=reed;
    session.selectedSong??=songs.keys().next().value;
    if (!songs.has(session.selectedSong)) throw Error('Missing selected song: '+session.selectedSong);
    validate(session);
    if (!confirm('Replace this project with the imported cassette?')) return;
    await files.replace(entries,session);apply(session);status.textContent='Cassette imported.';
  });
}
