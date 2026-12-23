// SPDX-License-Identifier: BSD-3-Clause
import {createOkiAuditionRom} from './sequencer/oki-audition.js';
import {duetTable} from './sequencer/dispatch.js';
import {encodeAdpcmMap,decodeAdpcmMap} from './sequencer/adpcm-table.js';
import {samples} from './kit.js';
import {presetDriver} from './preset-driver.js';
import {revisions} from './sequencer/encoding.js';
import {demoFmBank,demoLfoBank,readFm32Table,readFm425Table} from './sequencer/fm-audition.js';
import {readSongHeader} from './sequencer/song-header.js';
import {parseAddress} from './sequencer/image.js';
import {exportTrace} from './sequencer/export.js';
import {createPlaygroundCassetteZip,loadPlaygroundCassette} from '../playground/playground_cassette.js';
import {presetRefs,parseMap,compileMap,refPath} from './sequencer/fm-map.js';
import {defaultDriver,validateExtras,fromRecord} from './sequencer/fm-preset.js';
import {Ym2151VoiceInspector} from '../js/playground_ym2151_inspector.js';
import {maybeDecodeVgmFile} from '../js/vgm_file.js';
import {createSampleBank} from './kit.js';
import {inspectSong,embeddedSongBanks} from './vgm.js';
import {playableSamples} from './sample-view.js';
import {makeAudioBank,writeBankSample} from './audio-bank.js';
import {strToU8,zipSync} from '../playground/vendor/fflate.js';
import {formatOpmVoice,parseOpm} from './opm.js';
import {installProjectTree,base,checkPath,inside} from './project-tree.js';
import {createVirtualFileSystem} from '../js/tetorica_virtual_files/filesystem.js';
import {dirname} from '../js/tetorica_virtual_files/path.js';

const decode=bytes=>new TextDecoder('utf-8',{fatal:true}).decode(bytes);
const voicePatch=({algorithm,feedback,pan,ams,pms,operators})=>({algorithm,feedback,pan,ams,pms,operators});
const voicePath=i=>'presets/ch'+(i+1)+'.fm.json';
const defaultPath='/banks/0_default.rom';
const bankPath=i=>'banks/'+i+'.rom';
const songPath=(i,name)=>'songs/'+i+(/\.vgz$/i.test(name)?'.vgz':'.vgm');
const presetPath=i=>'presets/saved-'+(i+1)+'.fm.json';
const entry='/index.js';
const el=id=>document.getElementById(id);
const report=text=>{el('fileStatus').textContent=text;};
async function loadSong(name,raw,onBank) {
  const bytes=new Uint8Array(await maybeDecodeVgmFile(raw,{maxBytes:16*1024*1024}));
  if(onBank)onBank(embeddedSongBanks(bytes));else inspectSong(bytes);
  return {name,bytes,raw};
}
function validateVoice(patch,validator) {
  if(!Array.isArray(patch?.operators)||patch.operators.length!==4)throw Error('Invalid YM2151 voice.');
  const {keyMask=15,cps1,lfo,...voice}=patch;
  validateExtras(patch);
  if(lfo)validator.invoke('setLFO',[lfo]);
  if(!Number.isInteger(keyMask)||keyMask<0||keyMask>15)throw Error('Invalid operator mask.');
  validator.invoke('setVoice',[0,voice]);return patch;
}

import {setupSynthMonacoEditor} from '../synth/synth_monaco_editor.js';
import {cps1Declarations} from './code-declarations.js';

export function setupFiles({showSnippet,sequencer,sequences,resetCreator,inspector,panel,keyMasks,loadPreset,defaultBank,defaults,initialCode,store,draft,applyBank,stop,playSong,stopSong,openFiles}) {
  let files=new Map(),folders=[],selected=entry,editor=entry,activeBank,presetChannel=null,opmBank=null,revision=0;
  let pending=new Map(),editPath=null,saveTimer;
  let adpcm;
  let sequence = '/sequences/duet.seq';
  const songBanks=new WeakMap();
  const initial=inspector.read(), history=[];
  const stored=Array(8);
  function currentVoice(ch) {
    const state=inspector.read(),voice=voicePatch(state.channels[ch]);
    const saved=stored[ch];
    let cps1=defaultDriver(voice);
    if(saved?.cps1) {
      const operators=saved.cps1.operators.map((op,i)=>{
        const delta=voice.operators[i].tl-(saved.operators[i].tl??voice.operators[i].tl);
        return {...op,tlBase:Math.max(0,Math.min(255,op.tlBase+delta))};
      });
      cps1={...saved.cps1,operators};
    }
    return {...voice,keyMask:keyMasks[ch],lfo:saved?.lfo??state.lfo,cps1};
  }
  const initialVoices=initial.channels.map((_,i)=>currentVoice(i));
  function applyVoice(ch,voice) {
    const {keyMask=15,cps1,lfo,...patch}=voice;
    inspector.invoke('setVoice',[ch,patch]);keyMasks[ch]=keyMask;
    stored[ch]=voice;
    if(cps1?.loadLfo)inspector.invoke('setLFO',[lfo]);
  }
  const fm=()=>{
    document.querySelector('[data-tab="fm"]').click();
    document.querySelector('[data-voice-page="Voice"]').click();
  };
  const items=kind=>[...files].filter(([,v])=>v.kind===kind);
  const songEntries=()=>items('song');
  function script(path,show=true) {
    editor=path;el('editor').disabled=el('run').disabled=!path;
    codeEditor.setSource(files.get(path)?.text??'',path??entry);el('codeFile').value=path??'';
    el('codeEditorHost').hidden=!path;
    if(show)document.querySelector('[data-tab="code"]').click();
  }
  function useBank(path) {
    activeBank=path;const bank=files.get(path)??defaultBank;
    applyBank(bank.bytes,bank.names,path?base(path):'—',bank.voiceSamples);
  }
  const isSequence=file=>file?.kind==='sequence'||file?.kind==='sequenceBinary';
  function open(path) {
    const v=files.get(path);if(!v)return;
    selected=path;opmBank=null;
    if(['channel','voice','opm'].includes(v.kind)){editPath=path;presetChannel=null;}
    if(v.kind==='adpcmTable'){
      document.querySelector('[data-tab="sequence"]').click();
      adpcm={...adpcm,table:path};
      syncAdpcm();
      sequencer.openAdpcmFile();
      persist();
    }
    if(v.kind==='fmTable') {
      document.querySelector('[data-tab="sequence"]').click();
      sequencer.openFmFile(path);
    }
    if(isSequence(v)){
      sequence=path;
      document.querySelector('[data-tab="sequence"]').click();
      persist();
    }
    if(v.kind==='code')script(path);
    if(v.kind==='channel'){panel.selectChannel(v.ch);files.set(path,{...v,voice:currentVoice(v.ch)});fm();}
    if(v.kind==='voice'){presetChannel=panel.getSelectedChannel();applyVoice(presetChannel,v.voice);fm();}
    if(v.kind==='opm'){
      opmBank=v;el('opmVoice').replaceChildren(...v.voices.map((voice,i)=>new Option(voice.name,i)));
      el('opmVoice').onchange();fm();
    }
    if(v.kind==='bank'){stopSong();useBank(path);document.querySelector('[data-tab="pcm"]').click();}
    if(v.kind==='song')stopSong();
    render();
    if(v.kind==='song')el('songs').value=String(songEntries().findIndex(([p])=>p===path));
  }
  function renderPresets(){
    const select=el('fmPreset');
    const choices=[],groups=new Map();
    function option(group,label,read,path=null){
      if(!groups.has(group)){
        const node=document.createElement('optgroup');node.label=group;groups.set(group,node);
      }
      groups.get(group).append(new Option(label,choices.length));
      choices.push({read,path});
    }
    option('Factory','Initial voice',()=>initialVoices[0]);
    for(const [path,file] of files){
      if(file.kind==='channel')option('Channels',base(path),()=>currentVoice(file.ch));
      if(file.kind==='voice')option(dirname(path).replace(/\/?$/,'/'),base(path),()=>files.get(path).voice,path);
      if(file.kind==='opm')file.voices.forEach(({name,patch,mask})=>option(path,name,()=>({...patch,keyMask:mask})));
    }
    select.replaceChildren(new Option('Load preset…',''),...groups.values());
    select.onchange=()=>{
      if(select.value==='')return;
      const {read,path}=choices[Number(select.value)];
      presetChannel=null;
      loadPreset(read());
      if(path){editPath=path;presetChannel=panel.getSelectedChannel();}
      select.selectedIndex=0;select.blur();
    };
  }
  async function copyJs(path){
    let js;
    try {js=sequencer.playbackJs(path);}catch(error){report(error.message);return;}
    try { await navigator.clipboard.writeText(js); }
    catch { showSnippet(js); return; }
    report('Copied JS for '+path);
  }
  el('seqFile').onchange=()=>open(el('seqFile').value);
  const isEffectScore=file=>file?.kind==='sequence' &&
    /^\s*TRACK\s+(?:OKI|FM)/im.test(file.text);
  function renderEffectSources(){
    sequencer.setEffectSources([...files].filter(([,file])=>isEffectScore(file)).map(([path])=>path),
      path=>files.get(path)?.text);
  }
  function renderSequences() {
    const entries=[...files].filter(([,file])=>isSequence(file));
    if(!isSequence(files.get(sequence)))sequence=entries[0]?.[0]??null;
    renderEffectSources();
    const picker=el('seqFile');
    picker.replaceChildren(...entries.map(([path])=>new Option(path,path)));
    picker.disabled=!sequence;
    picker.value=sequence??'';
    const file=files.get(sequence);
    if(file?.kind==='sequenceBinary')return sequencer.setBinary(sequence,file);
    sequencer.setSource(sequence, files.get(sequence)?.text??'', text=>{
      if(selected!==sequence){
        selected=sequence;
        tree();
      }
      editFile(sequence,{kind:'sequence',text});
    });
  }
  function expandFm(docs,path,bytes,dirs=[]) {
    const prefix=path.endsWith('.bin')?'/presets/v4.25':'/presets/sequence';
    if(docs.has('/presets')||docs.has(prefix))throw Error('FM preset folder is occupied.');
    const name=base(path).replace(/\.(bin|json)$/i,'');
    let folder=prefix+'/'+name;
    for(let n=1;dirs.includes(folder)||[...docs.keys()].some(p=>inside(p,folder));n++)folder=prefix+'/'+name+' '+n;
    return readFm425Table(bytes).map((record,i)=>{
      const ref=folder+'/'+i+'.fm.json';
      docs.set(ref,{kind:'voice',voice:fromRecord(record)});
      return ref;
    });
  }
  function expandLegacy(docs,dirs){
    for(const [path,file] of docs){
      if(file.kind==='fmTable'&&file.version==='4.25'&&!file.refs)
        docs.set(path,{...file,refs:expandFm(docs,path,file.bytes,dirs)});
    }
  }
  function writeFm(version,bytes,name) {
    const stem=name.replace(/\.bin$/i,'').replace(/[\x00-\x1f\\<>:"|?*\/]/g,'_')||'import';
    const prefix='fm-tables/v'+version;
    if(files.has('/fm-tables')||files.has('/'+prefix))throw Error('FM table folder is occupied.');
    const path=nextPath(i=>prefix+'/'+stem+(i?' '+i:'')+'.bin');
    const file={kind:'fmTable',version,bytes:bytes.slice()};
    remember();
    if(version==='4.25'){
      const expanded=new Map(files);
      file.refs=expandFm(expanded,path,bytes,folders);
      for(const ref of file.refs)editFile(ref,expanded.get(ref));
      renderPresets();
    }
    selected=path;
    editFile(path,file);
    sequencer.updateFmFile(path,file);
    tree();
    return path;
  }
  const fmPresets={
    refs:folder=>presetRefs(files,folder),
    compile:(file,version)=>compileMap(file.refs,files,currentVoice,file.bytes,version),
    writeMap(path,refs,folder){
      if(!path||files.get(path)?.bytes){
        if(files.has('/fm-tables'))throw Error('FM table folder is occupied.');
        const stem=base(folder)||'presets';
        path=nextPath(i=>'fm-tables/'+stem+(i?' '+i:'')+'.json');
      }
      remember();
      const file={kind:'fmTable',version:'shared',refs};
      selected=path;
      editFile(path,file);
      sequencer.updateFmFile(path,file);
      tree();
      return path;
    },
  };
  // Older cassettes used a private audition ROM and a hard-coded table.
  // Materialize both without overwriting a user file or directory.
  function addAdpcmFiles(docs,dirs=[]) {
    function insert(folder,ext,value){
      const prefix=docs.has('/'+folder)?'/':'/'+folder+'/';
      for(let i=0;;i++){
        const path=prefix+'duet'+(i?' '+i:'')+ext;
        if(dirs.some(p=>inside(p,path))||[...docs.keys()].some(p=>inside(p,path)))continue;
        if(value.kind==='bank')value.name=base(path);
        docs.set(path,value);
        return path;
      }
    }
    const names=Array(12).fill('');
    samples.forEach((name,i)=>names[i]=name);
    names[11]=samples[0];
    const rom=insert('banks','.rom',{kind:'bank',name:'duet.rom',names,voiceSamples:[0,1,2,3],bytes:createOkiAuditionRom()});
    const table=insert('adpcm-tables','.json',{kind:'adpcmTable',bytes:duetTable.slice()});
    return {rom,table};
  }
  const adpcmActions={
    select(rom,table){adpcm={rom,table};persist();},
    write(path,bytes,name='mapping'){
      if(!path){
        if(files.has('/adpcm-tables'))throw Error('ADPCM table folder is occupied.');
        const stem=name.replace(/\.bin$/i,'').replace(/[\x00-\x1f\\<>:"|?*\/]/g,'_')||'mapping';
        path=checkPath(nextPath(i=>'adpcm-tables/'+stem+(i?' '+i:'')+'.json'));
      }
      remember();
      selected=path;
      adpcm={...adpcm,table:path};
      editFile(path,{kind:'adpcmTable',bytes});
      syncAdpcm();
      tree();
    }
  };
  function syncAdpcm(){
    if(files.get(adpcm.rom)?.kind!=='bank')adpcm={...adpcm,rom:items('bank')[0]?.[0]??''};
    if(files.get(adpcm.table)?.kind!=='adpcmTable')adpcm={...adpcm,table:''};
    sequencer.setAdpcmFiles(items('bank'),items('adpcmTable'),adpcm,adpcmActions);
  }
  function render() {
    sequencer.setFmFiles(items('fmTable'),writeFm,fmPresets);
    renderSequences();
    renderPresets();
    tree();
    const banks=items('bank');
    syncAdpcm();
    el('romList').replaceChildren(...banks.map(([path])=>new Option(base(path),path)));
    el('romList').value=activeBank??'';
    el('romList').disabled=!banks.length;
    const oldSong=el('songs').selectedOptions[0]?.dataset.path;
    const songs=songEntries();
    el('songs').replaceChildren(...songs.map(([path,v],i)=>{
      const option=new Option(v.name,i);option.dataset.path=path;option.selected=path===oldSong;return option;
    }));
    el('referenceSong').hidden=!songs.length;el('songs').disabled=el('playSong').disabled=!songs.length;
    el('codeFile').replaceChildren(...items('code').map(([path])=>new Option(path,path)));
    el('codeFile').value=editor;
    el('copyChannelFile').hidden=files.get(selected)?.kind!=='channel';
    el('opmPick').hidden=el('opmGlobals').hidden=!opmBank;
    updateButtons();
  }
  function updateButtons(){
    const v=files.get(selected);
    el('copyChannelFile').hidden=v?.kind!=='channel';
    el('filePath').textContent=selected;
    const marked=new Set();
    for (const path of pending.keys()) {
      for (let item=path;!marked.has(item);item=dirname(item)) {
        marked.add(item);
        if (item==='/') break;
      }
    }
    for (const row of el('fileTree').querySelectorAll('[data-file-path]'))
      row.toggleAttribute('data-draft',marked.has(row.dataset.filePath));
    el('fileSave').disabled=!v;
    el('fileSaveAll').disabled=!pending.size;el('fileDiscard').disabled=!pending.has(selected);
  }
  const storageMode=el('projectStorage'), protection=el('protectFm');
  try {
    const saved=localStorage.getItem('cps1.projectStorage');
    if(['always','deferred','never'].includes(saved)) storageMode.value=saved;
    protection.checked=localStorage.getItem('cps1.protectFm')!=='false';
  } catch {}
  function rememberOption(key,value){
    try {localStorage.setItem(key,value);} catch {}
  }
  protection.onchange=()=>{rememberOption('cps1.protectFm',protection.checked);refreshDriver();};
  let dirtyProject=false;
  storageMode.onchange=()=>{
    rememberOption('cps1.projectStorage',storageMode.value);
    clearTimeout(saveTimer);
    if(dirtyProject && storageMode.value==='always') persist();
  };
  function flush(){
    if(dirtyProject) writeDraft();
  }
  function persist(){
    dirtyProject=true;
    if(storageMode.value!=='always') return;
    clearTimeout(saveTimer);
    saveTimer=setTimeout(writeDraft,180);
  }
  function writeDraft(){
    clearTimeout(saveTimer);saveTimer=null;
    if(storageMode.value==='never'){dirtyProject=true;return;}
    dirtyProject=false;
    persistCode();
    store.write({...capture(),...soundState()}).catch(error=>report('Local save failed: '+error.message));
  }
  function soundState() {
    const state=inspector.read();
    return {voices:state.channels.map((_,i)=>currentVoice(i)),lfo:state.lfo,noise:state.noise,
      auto:el('fileAuto').checked,name:el('cassetteName').textContent};
  }
  function restoreSound(state) {
    state.voices.forEach((voice,ch)=>applyVoice(ch,voice));
    inspector.invoke('setLFO',[state.lfo]);inspector.invoke('setNoise',[state.noise]);
    el('fileAuto').checked=state.auto;el('cassetteName').textContent=state.name;
  }
  window.addEventListener('pagehide',flush);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)flush();});
  function editFile(path,value,previous=files.get(path)) {
    if(!el('fileAuto').checked&&!pending.has(path))pending.set(path,previous);
    files.set(path,value);updateButtons();persist();
    if(isEffectScore(previous)!==isEffectScore(value))renderEffectSources();
  }
  function save(all=false,path=selected){
    if(all)pending.clear();else pending.delete(path);
    updateButtons();writeDraft();report(all?'Saved all files.':'Saved '+path);
  }
  el('fileSave').onclick=()=>save();
  el('fileSaveAll').onclick=()=>save(true);
  el('fileAuto').onchange=()=>{if(el('fileAuto').checked)save(true);else persist();};
  el('fileDiscard').onclick=()=>{
    if(!pending.has(selected))return;
    const saved=pending.get(selected);
    if(!saved){
      const path=selected;
      files.delete(path);pending.delete(path);
      if(path===activeBank)useBank(items('bank')[0]?.[0]??null);
      if(path===editPath){editPath=null;presetChannel=null;}
      selected=dirname(path);opmBank=null;render();persist();return;
    }
    files.set(selected,saved);pending.delete(selected);
    if(saved.kind==='channel' && saved.voice)applyVoice(saved.ch,saved.voice);
    open(selected);persist();
  };
  window.addEventListener('keydown',event=>{
    if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='s'){
      event.preventDefault();
      const path=event.target.closest('#seqEditor,#seqText') ? sequence : selected;
      if(files.has(path)) save(false,path);
    }
  },true);
  function capture(){
    return {adpcm,sequence,sequenceVersion:1,fmTablesVersion:1,liveExamplesVersion:3,starterBanksVersion:1,files:new Map(files),folders:[...folders],selected,editor,activeBank,presetChannel,editPath,pending:new Map(pending)};
  }
  function remember(extra={}){history.push({...capture(),...extra});if(history.length>20)history.shift();}
  function nextPath(make,start=0,pendingFiles) {
    let i=start,path;
    do {path='/'+make(i++);}while(occupied(path)||pendingFiles?.has(path));
    return path;
  }
  function occupied(path) {
    return files.has(path)||folders.includes(path)||[...files.keys()].some(p=>p.startsWith(path+'/'));
  }
  function makeVoice(path) {
    presetChannel=panel.getSelectedChannel();editFile(path,{kind:'voice',voice:currentVoice(presetChannel)});
    selected=editPath=path;opmBank=null;
  }
  function create(action,path) {
    remember();
    if(action==='folder'){folders.push(path);selected=path;}
    if(action==='sequence'){
      files.set(path,{kind:'sequence',text:'TRACK FM1\n    INSTR 0\n    VOL 127\n    GATE 255\n    NOTE 13, 1\n    END\n'});
      open(path);
    }
    if(action==='code'){files.set(path,{kind:'code',text:''});open(path);}
    if(action==='instrument')makeVoice(path);
    render();writeDraft();report('Created '+path);
  }
  function change({from,to,copy=false,moves=[],folders:nextFolders}) {
    remember();
    for(const move of moves) {
      let v=files.get(move.from);
      if(copy && v.kind==='channel')v={kind:'voice',voice:currentVoice(v.ch)};
      if(v.kind==='song'||v.kind==='bank')v={...v,name:base(move.to)};
      files.set(move.to,v);
      if(!copy&&pending.has(move.from))pending.set(move.to,pending.get(move.from));
    }
    const moved=path=>!copy&&inside(path,from)?(to?to+path.slice(from.length):null):path;
    if(!copy)for(const path of [...files.keys()])if(inside(path,from)){files.delete(path);pending.delete(path);}
    if(!copy&&to)for(const [path,file] of items('fmTable')){
      if(!file.refs?.some(ref=>inside(refPath(ref),from)))continue;
      const refs=file.refs.map(ref=>typeof ref==='string'?moved(ref):{...ref,path:moved(ref.path)});
      files.set(path,{...file,refs});
    }
    if(!copy)adpcm={rom:adpcm.rom&&moved(adpcm.rom),table:adpcm.table&&moved(adpcm.table)};
    folders=nextFolders;
    if(!to && !copy)stopSong();
    const bank=moved(activeBank);
    if(!bank)useBank(items('bank')[0]?.[0]??null);
    else if(bank!==activeBank)useBank(bank);
    sequence=moved(sequence);
    const nextEditor=moved(editor)??items('code')[0]?.[0]??null;
    if(nextEditor!==editor)script(nextEditor,false);
    editPath=moved(editPath);selected=to??nextEditor??'/';opmBank=null;
    if(copy&&['code','voice','sequence','sequenceBinary','fmTable','adpcmTable'].includes(files.get(to)?.kind))open(to);else render();
    writeDraft();
    report((copy?'Duplicated ':to?'Moved ':'Deleted ')+from);
  }
  function restoreKit() {
    let path=items('bank').find(([,bank])=>bank.bytes===defaultBank.bytes||(bank.name===defaultBank.name&&bank.bytes.length===defaultBank.bytes.length&&bank.bytes.every((b,i)=>b===defaultBank.bytes[i])))?.[0];
    if(!path){path=nextPath(i=>'banks/0_default'+(i?' ('+i+')':'')+'.rom');files.set(path,{kind:'bank',...defaultBank});}
    useBank(path);
  }
  function undo(){
    const state=history.pop();if(!state)return;
    if(state.voices){revision++;stop();restoreSound(state);}else stopSong();
    adpcm=state.adpcm;sequence=state.sequence;files=state.files;folders=state.folders;selected=state.selected;presetChannel=state.presetChannel;editPath=state.editPath;pending=state.pending;opmBank=null;
    useBank(state.activeBank);script(state.editor,false);render();persist();report('Undid file operation.');
  }
  el('romList').onchange=()=>{open(el('romList').value);persist();};
  el('copyChannelFile').onclick=()=>{applyVoice(panel.getSelectedChannel(),currentVoice(files.get(selected).ch));persist();};
  el('opmVoice').onchange=()=>{
    const voice=opmBank?.voices[Number(el('opmVoice').value)];
    if(voice)applyVoice(panel.getSelectedChannel(),{...voice.patch,keyMask:voice.mask});
  };
  el('opmGlobals').onclick=()=>{
    const v=opmBank?.voices[Number(el('opmVoice').value)];
    if(v){inspector.invoke('setLFO',[v.lfo]);inspector.invoke('setNoise',[v.noise]);}
  };
  el('playSong').onclick=()=>{
    const song=songEntries()[Number(el('songs').value)]?.[1];
    if(!song)return;
    if(!songBanks.has(song.bytes))songBanks.set(song.bytes,embeddedSongBanks(song.bytes));
    const banks=songBanks.get(song.bytes);
    if(!song.bankPaths){
      song.bankPaths=stageSongBanks(song,banks,files,true);
      render();persist();
    }
    playSong({...song,banks});
  };
  el('songs').onchange=stopSong;el('stopSong').onclick=()=>stopSong(true);
  el('codeFile').onchange=()=>open(el('codeFile').value);
  function saveSource(){
    if(!editor)return;
    editFile(editor,{kind:'code',text:el('editor').value});
  };
  function persistCode() {
    try {localStorage.setItem('cps1.scripts.v2',JSON.stringify(items('code').map(([path,v])=>[path,v.text])));} catch {}
  }
  function newBank(bank){
    const ids=playableSamples(bank.bytes);
    return {...bank,voiceSamples:Array.from({length:4},(_,voice)=>ids[voice]??-1)};
  }
  function addBank(bytes,names,name){
    const filename=base(name),dot=filename.lastIndexOf('.');
    const stem=dot>0?filename.slice(0,dot):filename, ext=dot>0?filename.slice(dot):'';
    const path=checkPath(nextPath(i=>'banks/'+stem+(i?' ('+i+')':'')+ext));
    remember();editFile(path,newBank({kind:'bank',bytes,names,name}));open(path);persist();
  }
  function stageSongBanks(song,banks,additions,recover=false){
    const paths={};
    for(const {index,bytes} of banks){
      const stem=song.name.replace(/\.vg[zm]$/i,'')+(banks.length>1||index?'-bank'+index:'');
      const existing=recover && items('bank').find(([path,bank])=>base(path)===stem+'.rom' &&
        bank.bytes.length===bytes.length && bytes.every((b,i)=>b===bank.bytes[i]));
      const path=existing?.[0] || checkPath(nextPath(i=>'banks/'+stem+(i?' ('+i+')':'')+'.rom',0,additions));
      if(!existing)additions.set(path,newBank({kind:'bank',bytes,name:base(path),names:Array(128).fill('')}));
      paths[index]=path;
    }
    return paths;
  }
  async function importFiles(incoming,parent,numbered=false) {
    const epoch=revision, additions=new Map();
    if(incoming.length===1&&/\.cassette\.zip$/i.test(incoming[0].name)){await importCassette(incoming[0]);return;}
    const audioFiles=incoming.filter(file=>/\.(wav|wave|flac)$/i.test(file.name));
    if(audioFiles.length){
      openFiles();report('Encoding MSM6295 samples…');
      const bank=await makeAudioBank(audioFiles);
      const path=nextPath(i=>(numbered?'banks/':parent==='/'?'':parent.slice(1)+'/')+'samples-'+i+'.rom');
      additions.set(path,newBank(bank));
    }
    for(const f of incoming.filter(file=>!audioFiles.includes(file))) {
      if(f.size>16*1024*1024)throw Error('File exceeds 16 MiB.');
      let extracted;
      let path=checkPath((parent==='/'?'':parent)+'/'+f.name),v;
      if(/\.vg[zm]$/i.test(path)){
        v={kind:'song',...await loadSong(f.name,new Uint8Array(await f.arrayBuffer()),bytes=>{extracted=bytes;})};
        if(numbered)path=nextPath(i=>songPath(i,f.name),songEntries().length,additions);
      }else if(/\.opm$/i.test(path)){
        const source=await f.text();v={kind:'opm',source,voices:parseOpm(source)};
        if(numbered)path=nextPath(i=>'presets/'+f.name.slice(0,-4)+(i?' ('+i+')':'')+'.opm',0,additions);
      }else if(/\.m?js$/i.test(path))v={kind:'code',text:await f.text()};
      else if(/\.seq$/i.test(path))v={kind:'sequence',text:await f.text()};
      else if(/\.fm\.json$/i.test(path)){
        v={kind:'voice',voice:validateVoice(JSON.parse(await f.text()),new Ym2151VoiceInspector({dispatch(){}}))};
        if(numbered)path=nextPath(i=>'presets/'+f.name.slice(0,-8)+(i?' ('+i+')':'')+'.fm.json',0,additions);
      }
      else if(/\.(bin|rom)$/i.test(path)&&f.size>=8&&f.size<=0x40000)v=newBank({kind:'bank',bytes:new Uint8Array(await f.arrayBuffer()),names:Array(128).fill('ROM sample'),name:f.name});
      else throw Error('Unsupported file: '+f.name);
      if(occupied(path)||additions.has(path))throw Error('Already exists: '+path);
      additions.set(path,v);
      if(extracted){songBanks.set(v.bytes,extracted);v.bankPaths=stageSongBanks(v,extracted,additions);}
    }
    if(epoch!==revision)return;
    for(const path of additions.keys())if(occupied(path))throw Error('Already exists: '+path);
    remember();
    for(const [path,v] of additions){
      if(['bank','voice','opm'].includes(v.kind))editFile(path,v);
      else files.set(path,v);
    }
    openFiles();open(additions.keys().next().value);persist();report('Imported '+incoming.map(f=>f.name).join(', '));
  }
  const dialog=el('seqImport'), driver=el('seqImportVersion');
  driver.replaceChildren(...Array.from(el('seqVersion').options,o=>o.cloneNode(true)));
  el('chooseSeqBinary').onclick=()=>{
    el('seqImportForm').reset();
    el('seqImportError').textContent='';
    driver.value=el('seqVersion').value;
    dialog.showModal();
  };
  el('seqCancel').onclick=()=>dialog.close();
  el('seqImportForm').onsubmit=async event=>{
    event.preventDefault();
    const button=event.submitter, epoch=revision;
    if(button)button.disabled=true;
    try {
      const file=el('seqBinary').files[0];
      const mapping={version:driver.value,base:parseAddress(el('seqBase').value),headerAddress:parseAddress(el('seqHeader').value)};
      if(file.size>65536)throw Error('Select a mapped window of at most 64 KiB.');
      const bytes=new Uint8Array(await file.arrayBuffer());
      if(!dialog.open||revision!==epoch)return;
      readSongHeader(bytes,mapping);
      if(files.has('/sequences'))throw Error('A file occupies /sequences.');
      const stem=file.name.replace(/\.(bin|rom)$/i,'');
      const path=checkPath(nextPath(i=>'sequences/'+stem+(i?' ('+i+')':'')+'.bin'));
      remember();
      files.set(path,{kind:'sequenceBinary',bytes,mapping});
      dialog.close();
      openFiles();
      open(path);
      report('Imported '+path);
    }catch(error){el('seqImportError').textContent=error.message;}
    finally{if(button)button.disabled=false;}
  };
  for(const [button,input] of [['chooseVgm','vgmFile'],['chooseOpm','importOpm'],['chooseSamples','audioSamples']]) {
    el(button).onclick=()=>el(input).click();
    el(input).onchange=event=>{
      const incoming=[...event.target.files];event.target.value='';
      if(incoming.length)importFiles(incoming,'/',true).catch(error=>report(error.message));
    };
  }
  const tree=installProjectTree({copyJs,select:path=>{selected=path;
    for(const row of el('fileTree').querySelectorAll('[data-file-path]'))row.setAttribute('aria-current',String(row.dataset.filePath===path));
    updateButtons();},root:el('fileTree'),getFiles:()=>files,getFolders:()=>folders,selected:()=>selected,open,
    label:file=>file.kind==='bank'?undefined:file.name,create,change,undo,canUndo:()=>history.length>0,importFiles,report});
  function refreshCodeExamples(docs){
    for(const path of ['/examples/opm-algorithms.js','/examples/sequence-switch.js']){
      const file=docs.get(path),current=defaults.get(path);
      if(file?.kind!=='code'||!current)continue;
      const previous=current.replace(/const (envelope|options) = Object\.freeze\((\{[^\n]+\})\);/,'const $1 = $2;');
      if(file.text===previous)docs.set(path,{...file,text:current});
    }
  }
  // Only migrate untouched starter scores restored from local storage.
  function refreshBendExample(){
    const path='/sequences/fm-bend.seq', file=files.get(path);
    if(file?.kind!=='sequence'||pending.has(path))return;
    const current=sequences.get(path);
    const tied=current.replace('    VOL 127\n','');
    const legacy=tied.replace('GATE 192\n    TOGGLE_TIE','GATE 0')
      .replace('    TOGGLE_TIE\n','').replaceAll(/(BEND \d+\n    )NOTE 13, 1/g,'$1REST 1');
    if(file.text===legacy||file.text===tied)files.set(path,{...file,text:current});
  }
  function addSequences(docs,dirs) {
    if(docs.has('/sequences'))return;
    for(const [path,text] of sequences) {
      if(docs.has(path)||dirs.includes(path)||[...docs.keys()].some(p=>p.startsWith(path+'/')))continue;
      docs.set(path,{kind:'sequence',text});
    }
  }
  function addFmTables(docs) {
    if(docs.has('/fm-tables')||[...docs.values()].some(f=>f.kind==='fmTable'&&f.refs))return;
    for(const mode of ['sine-pair','vibrato','tremolo']) {
      const path='/fm-tables/'+mode+'.json';
      if(docs.has(path))continue;
      const bytes=mode==='sine-pair'?demoFmBank('4.25'):demoLfoBank('4.25',mode);
      docs.set(path,{kind:'fmTable',version:'shared',refs:expandFm(docs,path,bytes)});
    }
  }
  function factory(code=defaults) {
    const docs=new Map([...code].map(([path,text])=>[path,{kind:'code',text}]));
    refreshCodeExamples(docs);
    addSequences(docs,[]);
    addFmTables(docs);
    initialVoices.forEach((_,ch)=>docs.set('/'+voicePath(ch),{kind:'channel',ch}));
    docs.set(defaultPath,{kind:'bank',...defaultBank});
    docs.set('/banks/1_sample.rom',createSampleBank());
    docs.set('/banks/99_empty.rom',{kind:'bank',name:'99_empty.rom',names:[''],bytes:new Uint8Array(0x400),voiceSamples:[0,1,2,3]});
    return {docs,adpcm:addAdpcmFiles(docs),dirs:[],active:defaultPath,voices:initialVoices,lfo:initial.lfo,noise:initial.noise};
  }
  function replace(project) {
    remember(soundState());revision++;resetCreator();stop();files=project.docs;folders=project.dirs;editor=files.has(entry)?entry:items('code')[0]?.[0]??null;selected=editor??'/';editPath=opmBank=presetChannel=null;pending.clear();
    adpcm=project.adpcm;
    sequence=project.sequence??'/sequences/duet.seq';
    project.voices.forEach((v,i)=>applyVoice(i,v));
    inspector.invoke('setLFO',[project.lfo]);inspector.invoke('setNoise',[project.noise]);
    useBank(project.active);script(editor,false);render();persist();el('rom').value='';
  }
  el('newCassette').onclick=()=>{
    if(confirm('Start a new Cassette? This replaces the current voices, sample banks and code.')){
      replace(factory());el('cassetteName').textContent='tetorica-cps1.cassette.zip';writeDraft();report('New Cassette');
    }
  };
  function serialize(){
    const state=inspector.read(),records=[],entries=[];
    for(const [path,v] of files) {
      const record={path,kind:v.kind};let data;
      switch(v.kind) {
        case 'channel':record.ch=v.ch;data=JSON.stringify(currentVoice(v.ch));break;
        case 'voice':data=JSON.stringify(v.voice);break;
        case 'bank':record.names=v.names;record.name=v.name;record.voiceSamples=v.voiceSamples;data=v.bytes;break;
        case 'song':record.bankPaths=v.bankPaths;record.name=v.name;data=v.raw;break;
        case 'opm':data=v.source;break;
        case 'adpcmTable':data=encodeAdpcmMap(v.bytes);break;
        case 'fmTable':
          record.version=v.version;
          if(v.refs&&!v.bytes){
            record.mappingVersion=1;
            data=JSON.stringify({driver:v.version,instruments:{...v.refs}},null,2);
          }else {if(v.refs)record.presetRefs=v.refs;record.example=!!v.example;data=v.bytes;}
          break;
        case 'sequenceBinary':record.mapping=v.mapping;data=v.bytes;break;
        case 'sequence':
        case 'code':data=v.text;break;
      }
      entries.push({path,type:typeof data==='string'?'text':'binary',data});records.push(record);
    }
    const cps1={version:2,adpcm,sequence,sequenceVersion:1,fmTablesVersion:1,records,active:activeBank,voices:state.channels.map((_,i)=>currentVoice(i)),lfo:state.lfo,noise:state.noise};
    return createPlaygroundCassetteZip(entries,{directories:folders,metadata:{cps1}});
  }
  function presetZip(){
    const entries=Object.create(null),used=new Set();
    const {channels,lfo,noise}=inspector.read();
    for(const [path,file] of files){
      if(!['channel','voice','opm'].includes(file.kind))continue;
      const stem=base(path).replace(/(?:\.fm\.json|\.opm)$/i,'');
      let filename=stem+'.opm',suffix=2;
      while(used.has(filename.toLowerCase())){filename=stem+' ('+suffix+').opm';suffix++;}
      used.add(filename.toLowerCase());
      let text=file.source;
      if(file.kind!=='opm'){
        const voice=file.kind==='channel'?{...channels[file.ch],keyMask:keyMasks[file.ch]}:file.voice;
        text=formatOpmVoice(stem,voice,voice.lfo??lfo,{...noise,enabled:file.ch===7 && noise.enabled});
      }
      entries[filename]=strToU8(text);
    }
    if(!used.size)throw Error('No FM presets to export.');
    return zipSync(entries);
  }
  function download(filename,bytes,type='application/zip'){
    const url=URL.createObjectURL(new Blob([bytes],{type}));
    const a=document.createElement('a');a.href=url;a.download=filename;a.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  function downloadZip(filename,makeBytes,message){
    try{download(filename,makeBytes());report(message);}
    catch(error){report(error.message);}
  }
  const exportDialog=el('seqExport');
  for(const [id,withTrace] of [['exportSequence',false],['exportTrace',true]]){
    el(id).onclick=()=>{
      el('seqExportTitle').textContent=withTrace?'Sequence + Register Trace · ZIP':'Sequence Binary';
      el('seqExportPath').textContent=sequence??'Select a sequence first.';
      el('seqTraceOptions').hidden=el('seqTicks').disabled=!withTrace;
      el('seqExportError').textContent='';
      exportDialog.showModal();
    };
  }
  el('seqExportCancel').onclick=()=>exportDialog.close();
  el('seqExportForm').onsubmit=async event=>{
    event.preventDefault();
    const button=event.currentTarget.querySelector('[type=submit]');
    if(button.disabled)return;
    button.disabled=true;
    try{
      const withTrace=!el('seqTraceOptions').hidden;
      const {bytes,options,rom,voice,attenuation}=sequencer.exportWindow(withTrace);
      const stem=base(sequence).replace(/\.(seq|bin)$/i,'');
      if(withTrace){
        const {trace,config}=await exportTrace(bytes,options,rom,voice,attenuation,el('seqTicks').valueAsNumber);
        if(!exportDialog.open)return;
        download(stem+'.trace.zip',zipSync({'sequence.bin':bytes,
          'trace.json':strToU8(JSON.stringify(trace)),
          'config.json':strToU8(JSON.stringify(config,null,2))},{level:1}));
      }else download(stem+'.bin',bytes,'application/octet-stream');
      exportDialog.close();
    }catch(error){el('seqExportError').textContent=error.message;}
    finally{button.disabled=false;}
  };
  el('exportCassette').onclick=()=>downloadZip('tetorica-cps1.cassette.zip',serialize,'Exported Cassette');
  el('exportPresets').onclick=()=>downloadZip('tetorica-cps1-presets.zip',presetZip,'Exported OPM presets');
  async function parseProject(archive) {
    const m=archive.metadata.cps1,validator=new Ym2151VoiceInspector({dispatch(){}});
    const docs=new Map(),read=path=>{
      if(!archive.files.has(path))throw Error('Missing '+path);
      return archive.files.get(path);
    };
    let active,voices;
    if(m?.version===2){
      if(!Array.isArray(m.records)||m.records.length>archive.files.size||m.voices?.length!==8)throw Error('Invalid project records.');
      voices=m.voices.map(v=>validateVoice(v,validator));active=m.active;
      for(const r of m.records) {
        const path=checkPath(r.path),bytes=read(path.slice(1));
        if(docs.has(path))throw Error('Duplicate file: '+path);
        let value;
        switch(r.kind) {
          case 'channel':
            if(!Number.isInteger(r.ch)||r.ch<0||r.ch>7)throw Error('Invalid channel.');
            value={ch:r.ch};break;
          case 'voice':value={voice:validateVoice(JSON.parse(decode(bytes)),validator)};break;
          case 'adpcmTable':value={bytes:decodeAdpcmMap(decode(bytes))};break;
          case 'fmTable': {
            if(r.mappingVersion===1){
              if(!['shared','4.25'].includes(r.version))throw Error('Invalid mapped FM table driver.');
              value={version:r.version,refs:parseMap(decode(bytes),checkPath)};
              break;
            }
            if(!revisions.includes(r.version))throw Error('Unknown FM table driver');
            if(['3.50','4.25'].includes(r.version))readFm425Table(bytes);
            else readFm32Table(bytes);
            value={version:r.version,example:!!r.example,bytes};
            if(r.version==='4.25'&&r.presetRefs){
              value.refs=parseMap(JSON.stringify({driver:r.version,instruments:r.presetRefs}),checkPath);
              if(value.refs.length!==readFm425Table(bytes).length)throw Error('Invalid FM preset count.');
            }
            break;
          }
          case 'sequenceBinary': {
            const {version,base,headerAddress}=r.mapping??{};
            if(!Number.isInteger(base)||!Number.isInteger(headerAddress))throw Error('Missing binary mapping.');
            const mapping={version,base,headerAddress};
            readSongHeader(bytes,mapping);
            value={bytes,mapping};break;
          }
          case 'sequence':
            if(!/\.seq$/i.test(path))throw Error('Invalid sequence path.');
            value={text:decode(bytes)};break;
          case 'code':value={text:decode(bytes)};break;
          case 'opm':{const source=decode(bytes);value={source,voices:parseOpm(source)};break;}
          case 'song':value=await loadSong(r.name,bytes);if(r.bankPaths && Object.values(r.bankPaths).every(p=>typeof p==='string'))value.bankPaths=r.bankPaths;break;
          case 'bank':value={bytes,name:r.name,names:r.names,voiceSamples:r.voiceSamples};break;
          default:throw Error('Unknown CPS1 file type.');
        }
        docs.set(path,{kind:r.kind,...value});
      }
    }else if(m?.version===1){
      const numbers=(n,fn)=>{
        if(!Number.isInteger(n)||n<0||n>archive.files.size)throw Error('Invalid cassette file count.');
        return Array.from({length:n},(_,i)=>fn(i));
      };
      voices=numbers(8,i=>validateVoice(JSON.parse(decode(read(voicePath(i)))),validator));
      for(const [path,text] of defaults)docs.set(path,{kind:'code',text:archive.files.has(path.slice(1))?decode(read(path.slice(1))):text});
      voices.forEach((_,ch)=>docs.set('/'+voicePath(ch),{kind:'channel',ch}));
      numbers(m.presets,i=>docs.set('/'+presetPath(i),{kind:'voice',voice:validateVoice(JSON.parse(decode(read(presetPath(i)))),validator)}));
      numbers(m.opmBanks??0,i=>{
        const path='presets/import-'+i+'.opm',source=decode(read(path));docs.set('/'+path,{kind:'opm',source,voices:parseOpm(source)});
      });
      active='/'+bankPath(m.active);
      m.banks.forEach(({name,names},i)=>docs.set('/'+bankPath(i),{kind:'bank',name,names,bytes:read(bankPath(i))}));
      for(const [i,name] of (m.songs??[]).entries()){
        const path=songPath(i,name);docs.set('/'+path,{kind:'song',...await loadSong(name,read(path))});
      }
    }else throw Error('Unsupported CPS1 cassette.');
    for(const v of docs.values()) {
      if(v.kind==='bank'&&(typeof v.name!=='string'||!Array.isArray(v.names)||v.names.length<1||v.names.length>128||
        !v.names.every(n=>typeof n==='string')||v.bytes.length<8||v.bytes.length>0x40000))throw Error('Invalid sample bank.');
      if(v.kind==='bank' && v.voiceSamples!==undefined && (!Array.isArray(v.voiceSamples) || v.voiceSamples.length!==4 ||
        !v.voiceSamples.every(id=>Number.isInteger(id)&&id>=-1&&id<128)))throw Error('Invalid PCM voice samples.');
      if(v.kind==='song'&&typeof v.name!=='string')throw Error('Invalid song name.');
    }
    if(active!==null&&docs.get(active)?.kind!=='bank')throw Error('Missing active ROM.');
    const dirs=archive.directories.filter(p=>p!=='/').map(checkPath);
    if(!m.sequenceVersion)addSequences(docs,dirs);
    if(!m.fmTablesVersion)addFmTables(docs);
    expandLegacy(docs,dirs);
    const selection=m.adpcm??addAdpcmFiles(docs,dirs);
    for(const [key,kind] of [['rom','bank'],['table','adpcmTable']]){
      if(selection[key]!==''&&docs.get(selection[key])?.kind!==kind)throw Error('Missing ADPCM '+key+'.');
    }
    createVirtualFileSystem().replace(Array.from(docs.keys(),path=>({path,data:''})),dirs);
    validator.invoke('setLFO',[m.lfo]);validator.invoke('setNoise',[m.noise]);
    return {docs,dirs,active,voices,adpcm:selection,sequence:m.sequence,lfo:m.lfo,noise:m.noise};
  }
  async function importCassette(file){
    const epoch=revision;
    if(file.size>16*1024*1024)throw Error('Cassette exceeds 16 MiB.');
    const project=await parseProject(await loadPlaygroundCassette(await file.arrayBuffer()));
    if(epoch!==revision||!confirm('Replace the current voices, sample banks and code with this Cassette?'))return;
    replace(project);el('cassetteName').textContent=file.name;writeDraft();report('Imported '+file.name);
  }
  el('importCassette').onchange=event=>{
    const file=event.target.files[0];event.target.value='';
    if(file)importCassette(file).catch(error=>report(error.message));
  };
  const codeEditor=setupSynthMonacoEditor({
    textarea:el('editor'),editorHost:el('codeEditorHost'),editorNote:el('editorNote'),
    chip:'cps1',transformDeclarations:cps1Declarations,declarationsOnly:true,
    getPath:()=>editor??entry,listFiles:()=>items('code').map(([path,v])=>({path,type:'text',data:v.text})),
    openFile:open,onEdit:saveSource,visible:()=>!el('code').hidden && Boolean(editor),
    run:apply=>el(apply?'applyCode':'run').click(),
  });
  function layoutCode(){if(editor && !el('code').hidden)codeEditor.load().then(()=>codeEditor.layout());}
  const newExamples=['/examples/live-round.js','/examples/scheduled-response.js','/examples/sequence.js','/examples/sequence-switch.js'];
  const start=factory(initialCode);
  function addLiveExamples(from=0){
    if(files.has('/examples'))return;
    for(const path of newExamples.slice(from))if(!occupied(path))files.set(path,{kind:'code',text:defaults.get(path)});
  }
  adpcm=start.adpcm;files=start.docs;folders=start.dirs;activeBank=start.active;script(entry,false);render();
  if(!draft){addLiveExamples();render();}
  if(draft?.files instanceof Map){
    files=draft.files;folders=draft.folders;selected=draft.selected;editPath=draft.editPath;presetChannel=draft.presetChannel;
    if(!draft.starterBanksVersion && files.get('/banks/0.rom')?.kind==='bank'){
      for(const [path,file] of start.docs)if(file.kind==='bank' && path!==start.adpcm.rom && !occupied(path))files.set(path,file);
    }
    if(!draft.liveExamplesVersion)addLiveExamples();
    else if(draft.liveExamplesVersion===1)addLiveExamples(2);
    else if(draft.liveExamplesVersion===2)addLiveExamples(3);
    if(!draft.fmTablesVersion)addFmTables(files);
    expandLegacy(files,folders);
    adpcm=draft.adpcm??addAdpcmFiles(files,folders);
    if(!draft.sequenceVersion)addSequences(files,folders);
    sequence=draft.sequence??'/sequences/duet.seq';
    pending=draft.pending??new Map();restoreSound(draft);
    refreshCodeExamples(files);
    refreshBendExample();
    useBank(draft.activeBank);script(draft.editor,false);el('cassetteName').textContent=draft.name;render();
  }
  function editableBank(){
    if(!activeBank || !files.has(activeBank))restoreKit();
    return files.get(activeBank);
  }
  function assignSample(voice,id){
    const bank=editableBank(),voiceSamples=[...(bank.voiceSamples??Array(4).fill(-1))];
    voiceSamples[voice]=id;
    editFile(activeBank,{...bank,voiceSamples});
  }
  async function loadSampleFile(file,slot){
    const bank=editableBank(),path=activeBank;
    const clip=await makeAudioBank([file]);
    if(path!==activeBank || files.get(path)!==bank)throw Error('Sample bank changed. Select the file again.');
    updateSample(bank,clip,slot);
  }
  function updateSample(bank,clip,slot){
    const path=activeBank;
    const {bytes,names}=writeBankSample(bank,clip,slot);
    remember();
    editFile(path,{...bank,bytes,names});
    applyBank(bytes,names,base(path),bank.voiceSamples,false,slot);
  }
  function keepSongBank(path,bytes,assignments){
    if(!bytes?.length || !path)return false;
    const matches=bank=>bank?.kind==='bank' && (bank.bytes===bytes ||
      bank.bytes.length===bytes.length && bytes.every((b,i)=>b===bank.bytes[i]));
    let bank=files.get(path);
    if(!matches(bank)){
      // A user may have renamed or edited the extracted copy since import.
      const existing=items('bank').find(([,v])=>matches(v));
      if(existing)[path,bank]=existing;
      else {
        const stem=base(path).replace(/\.rom$/i,'');
        path=nextPath(i=>'banks/'+stem+(i?' ('+i+')':'')+'.rom');
        bank=newBank({kind:'bank',bytes,names:Array(128).fill(''),name:base(path)});
        files.set(path,bank);
        render();
      }
    }
    activeBank=path;
    editFile(path,{...bank,voiceSamples:assignments});
    useBank(path);el('romList').value=path;
    return true;
  }
  function codeVoiceState(){
    const presets=Object.create(null);
    for(const [path,file] of files){
      if(file.kind==='opm') presets[path]={masks:file.voices.map(v=>v.mask)};
      if(file.kind==='voice') presets[path]={masks:[file.voice.keyMask??15]};
      if(file.kind==='channel') presets[path]={channel:file.ch};
    }
    return {presets,masks:[...keyMasks]};
  }
  function targetPath(ch){
    if(!protection.checked&&ch===presetChannel&&files.get(editPath)?.kind==='voice')return editPath;
    return items('channel').find(([,file])=>file.ch===ch)?.[0]??'Current channel';
  }
  const refreshDriver=presetDriver(el('fmDriver'),()=>{
    const ch=panel.getSelectedChannel();
    return {voice:currentVoice(ch),path:targetPath(ch)};
  },change=>{
    const ch=panel.getSelectedChannel(),before=currentVoice(ch);
    const voice=structuredClone(before);
    change(voice);
    stored[ch]=voice;
    recordEdit(ch,before);
  });
  function recordEdit(ch,before){
    const path=targetPath(ch),file=files.get(path);
    if(file){
      editFile(path,{...file,voice:currentVoice(ch)},file.kind==='channel'?{...file,voice:before}:file);
    }else persist();
  }
  return {refreshDriver,layoutCode,flush,codeVoiceState,readSequenceFile(path,kind){
    const file=files.get(path);
    if(!['sequence','bank'].includes(kind)||file?.kind!==kind)throw Error('Unknown '+kind+' file: '+path);
    return kind==='sequence'?file.text:file.bytes;
  },loadOpmVoice(ch,path,index=0){
    const file=files.get(path);
    if(file?.kind==='opm' && Number.isInteger(index) && file.voices[index]){
      const {patch,mask}=file.voices[index];
      applyVoice(ch,{...patch,keyMask:mask});
    }else if(index===0 && file?.kind==='channel') applyVoice(ch,currentVoice(file.ch));
    else if(index===0 && file?.kind==='voice') applyVoice(ch,file.voice);
    else throw Error('Unknown FM preset or voice index: '+path+' ['+index+']');
  },rememberPreset(ch,voice){stored[ch]=voice;},
  editLfo(ch){stored[ch]={...stored[ch],lfo:inspector.read().lfo};},
  keepSongBank,persist,addBank,assignSample,loadSampleFile,deleteSample(slot){updateSample(editableBank(),null,slot);},restoreKit(){restoreKit();render();persist();},voiceBeforeEdit(ch){return currentVoice(ch);},recordEdit,copySongVoice(ch,voice,mask){applyVoice(ch,{...voicePatch(voice),keyMask:mask});}};
}
