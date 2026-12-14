// SPDX-License-Identifier: BSD-3-Clause
import {readLibrary,saveLibrary,upgradeBlocked} from './sample-files.js';
import {mdxBankName} from './mdx.js';
import {openMusicArchive} from '../vgm_analyzer/archive_import.js';
import {maybeDecodeVgmFile} from '../js/vgm_file.js';
import {Ym2612VGM} from '../js/ym2612vgm.js';
import {validateOki6258Header} from '../js/okim6258audioengine.js';

const $ = id => document.getElementById(id);
const time = s => Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0');
const chipBytes = async name => {
  const response=await fetch(new URL('../generated/'+name+'_wasm.wasm',import.meta.url));
  if (!response.ok) throw Error('Could not load '+name);
  return response.arrayBuffer();
};

export function setupSongPlayer(startAudio,fail,onMonitor,onSeekStart,onActivity,onSongSelect,importOpm) {
  const tracks=[], levels=()=>['fm-level','pcm-level','psg-level'].map(id=>Number($(id).value)/100);
  const muted=new Set(), solo=new Set();
  let muteMask=0;
  for (let i=0;i<12;i++) {
    const row=document.createElement('div'), label=document.createElement('strong');
    label.textContent=i<8?'FM CH'+(i+1):i===8?'MSM6258':'PSG '+ 'ABC'[i-9];
    row.append(label);
    for (const [name,channels] of [['Mute',muted],['Solo',solo]]) {
      const button=document.createElement('button');
      button.textContent=name;
      button.setAttribute('aria-label',name+' '+label.textContent);
      button.setAttribute('aria-pressed','false');
      button.onpointerdown=event=>event.preventDefault();
      button.onclick=()=>{
        if (channels.has(i)) channels.delete(i); else channels.add(i);
        button.setAttribute('aria-pressed',String(channels.has(i)));
        muteMask=0;
        for (let ch=0;ch<12;ch++) {
          const silent=muted.has(ch) || (solo.size>0 && !solo.has(ch));
          if (silent) muteMask|=1<<ch;
          $('songMixer').children[ch].classList.toggle('song-muted',silent);
        }
        node?.port.postMessage({muteMask});
      };
      row.append(button);
    }
    $('songMixer').append(row);
  }
  let node, revision=0, state='idle', duration=0;
  const seek=$('songSeek');
  let dragging=false, seekId=0, waitingForSeek=false, position=0;
  const showPosition=(seconds,pending=false)=>{
    seek.value=String(seconds);
    $('songTime').textContent=(pending?'Seeking ':'')+time(seconds)+' / '+time(duration);
  };
  seek.oninput=()=>{
    dragging=true;
    $('songTime').textContent=time(Number(seek.value))+' / '+time(duration);
  };
  seek.onpointercancel=()=>{
    if (dragging) showPosition(position,waitingForSeek);
    dragging=false;
  };
  seek.onpointerup=()=>{dragging=false;};
  seek.onchange=()=>{
    dragging=false;
    if (!node || seek.disabled) return;
    onSeekStart();
    waitingForSeek=true;
    position=Number(seek.value);
    node.port.postMessage({seek:position,seekId:++seekId,paused:state==='paused'});
    controls(state);
    showPosition(position,true);
  };
  function controls(next) {
    state=next;
    seek.disabled=duration<=0 || !['playing','paused'].includes(next);
    $('playSong').disabled=!tracks.length || next==='loading' || next==='playing' || waitingForSeek;
    $('playSong').textContent=next==='paused'?'Resume':'Play';
    $('pauseSong').disabled=next!=='playing' || waitingForSeek;
    $('stopSong').disabled=next==='idle';
  }
  let cancelCompilation;
  function compileMdx(bytes,bank,request) {
    if (request!==revision) throw Error('Song changed.');
    return new Promise((resolve,reject)=>{
      const worker=new Worker(new URL('./mdx-worker.js',import.meta.url),{type:'module'});
      function finish() {worker.terminate();cancelCompilation=null;}
      cancelCompilation=()=>{finish();reject(Error('Song changed.'));};
      worker.onmessage=({data})=>{finish();if(data.error) reject(Error(data.error));else resolve(data);};
      worker.onerror=event=>{finish();reject(Error(event.message));};
      worker.postMessage({bytes,bank},bank?[bytes.buffer,bank.buffer]:[bytes.buffer]);
    });
  }
  function stop() {
    cancelCompilation?.();
    revision++;
    waitingForSeek=dragging=false;
    position=duration=0;
    seek.max=seek.value='0';
    if (node) {
      node.port.onmessage=node.onprocessorerror=null;
      node.port.postMessage({stop:true});node.disconnect();node.port.close();node=null;
    }
    $('songTime').textContent='';
    onActivity(0);
    onMonitor(null);
    controls('idle');
  }
  const attached=new WeakMap(),bankChoices=new WeakMap();
  const paths=new Map(),usedPaths=new Set();
  function filePath(file) {
    if (!paths.has(file)) {
      const name=file.name.replace(/[/\\]/g,'_'), dot=name.lastIndexOf('.');
      let path=name;
      for (let n=2;usedPaths.has(path.toLowerCase());n++) path=name.slice(0,dot)+' ('+n+')'+name.slice(dot);
      paths.set(file,path);usedPaths.add(path.toLowerCase());
    }
    return paths.get(file);
  }
  function library() {
    const groups=[], files=[...paths.keys()], ids=new Map(files.map((f,i)=>[f,i]));
    const groupIds=new Map();
    const songs=tracks.map(file=>{
      const banks=bankChoices.get(file);
      if (!groupIds.has(banks)) {groupIds.set(banks,groups.length);groups.push(banks.map(b=>ids.get(b)));}
      return [ids.get(file),groupIds.get(banks),ids.get(attached.get(file))??null];
    });
    return {items:files.map(file=>({file,path:paths.get(file),name:file.name,relative:file.webkitRelativePath,root:file.archiveRoot})),groups,songs};
  }
  const storedBytes=new WeakMap();
  let libraryWrite=Promise.resolve();
  async function exportLibrary(snapshot=library()) {
    const items=await Promise.all(snapshot.items.map(async item=>{
      let bytes=storedBytes.get(item.file);
      if (!bytes) {
        bytes=new Uint8Array(await item.file.arrayBuffer());
        storedBytes.set(item.file,bytes);
      }
      return {...item,file:bytes};
    }));
    return {...snapshot,items};
  }
  function rememberLibrary() {
    const snapshot=library();
    libraryWrite=libraryWrite.then(async()=>saveLibrary(await exportLibrary(snapshot))).catch(fail);
  }
  function restoreLibrary(saved) {
    stop();clearBankRequest();tracks.length=0;paths.clear();usedPaths.clear();$('songs').replaceChildren();
    const files=(saved?.items??[]).map(item=>{
      const f=new File([item.file],item.name);
      Object.defineProperties(f,{webkitRelativePath:{value:item.relative??''},archiveRoot:{value:item.root}});
      importId=Math.max(importId,parseInt(item.root)||0);
      paths.set(f,item.path);usedPaths.add(item.path.toLowerCase());return f;
    });
    const groups=(saved?.groups??[]).map(group=>group.map(i=>files[i]));
    for (const [i,g,a] of saved?.songs??[]) {
      const f=files[i];bankChoices.set(f,groups[g]);if (a!==null) attached.set(f,files[a]);
      $('songs').add(new Option(f.name,String(tracks.length)));tracks.push(f);
    }
    updateSongLabels();renderSongFiles();$('referenceSong').hidden=!tracks.length;controls('idle');
  }
  function renderSongFiles() {
    const tree=$('songFiles');
    tree.replaceChildren();
    const indices=new Map(tracks.map((f,i)=>[f,i]));
    for (const file of [...tracks,...[...paths.keys()].filter(f=>!indices.has(f))]) {
      const i=indices.get(file);
      const button=document.createElement('button');
      button.className='file-entry';button.dataset.path='/vgm/'+filePath(file);
      button.textContent=filePath(file);
      button.title=i===undefined?'PDX sample bank':$('songs').options[i].text;
      button.onclick=()=>{
        if (i===undefined) {onSongSelect(button.dataset.path);return;}
        if ($('songs').selectedIndex!==i) {clearBankRequest();stop();$('songs').selectedIndex=i;}
        showSelectedSong();
      };
      tree.append(button);
    }
  }
  let importId=0,missingBank='';
  const bankChoice=$('songBankChoice');
  let pendingBanks=[];
  function clearBankRequest() {
    missingBank='';
    pendingBanks=[];
    bankChoice.hidden=true;
    bankChoice.replaceChildren();
    $('attachBank').hidden=true;
  }
  function showBankRequest(name,candidates) {
    clearBankRequest();
    missingBank=name;
    if (candidates.length) {
      pendingBanks=candidates;
      bankChoice.add(new Option('Choose '+name+'…'));
      for (const [i, candidate] of candidates.entries()) {
        bankChoice.add(new Option(candidate.webkitRelativePath || (i+1)+'. '+candidate.name));
      }
      bankChoice.hidden=false;
    }
    $('attachBank').textContent='Select '+name+' or ZIP…';$('attachBank').hidden=false;
  }
  function useBank(bank) {
    filePath(bank);
    attached.set(tracks[$('songs').selectedIndex],bank);
    renderSongFiles();rememberLibrary();
    clearBankRequest();
    $('playSong').click();
  }
  bankChoice.onchange=()=>{
    const bank=pendingBanks[bankChoice.selectedIndex-1];
    if (bank) useBank(bank);
  };
  $('attachBank').onclick=()=>$('songBankFile').click();
  function importBanks(banks,file,request) {
    if (request!==revision || !missingBank) return;
    const matches=banks.filter(bank=>bank.name.toLowerCase()===missingBank.toLowerCase());
    if (!matches.length) throw Error('Select '+missingBank+'.');
    banks.forEach(filePath);
    bankChoices.get(file).push(...banks);
    if (matches.length===1) {useBank(matches[0]);return;}
    renderSongFiles();rememberLibrary();
    showBankRequest(missingBank,matches);
  }
  $('songBankFile').onchange=async ({target})=>{
    const [bank]=target.files;target.value='';
    if (!bank || !missingBank) return;
    const file=tracks[$('songs').selectedIndex],request=revision;
    target.disabled=true;
    try {
      const banks=/\.zip$/i.test(bank.name)?await openMusicArchive(bank,++importId,/\.pdx$/i):[bank];
      importBanks(banks,file,request);
    } catch(error) {if (request===revision) fail(error);} finally {target.disabled=false;}
  };
  async function loadSong(file,request) {
    const buffer=await file.arrayBuffer();
    if (!/\.mdx$/i.test(file.name)) return {bytes:await maybeDecodeVgmFile(buffer,{maxBytes:64*1024*1024})};
    const bytes=new Uint8Array(buffer),name=mdxBankName(bytes);
    if (!name) return compileMdx(bytes,null,request);
    const matches=(bankChoices.get(file)??[]).filter(bank=>bank.name.toLowerCase()===name.toLowerCase());
    const dir=f=>f.webkitRelativePath?.split('/').slice(0,-1).join('/');
    const archive=matches.filter(bank=>bank.archiveRoot===file.archiveRoot);
    const nearby=archive.filter(bank=>dir(bank)===dir(file));
    const candidates=nearby.length?nearby:archive.length?archive:matches;
    const bank=attached.get(file)??(candidates.length===1?candidates[0]:null);
    if (!bank) {
      if (request===revision) {
        showBankRequest(name,candidates);
      }
      throw Error('Select '+name+' to play '+file.name+'.');
    }
    try {
      const song=await compileMdx(bytes,new Uint8Array(await bank.arrayBuffer()),request);
      if (request===revision) clearBankRequest();
      return song;
    } catch (error) {
      if (request===revision) {
        if (attached.delete(file)) rememberLibrary();
        showBankRequest(name,matches);
      }
      throw error;
    }
  }
  function updateSongLabels() {
    const byName=new Map();
    tracks.forEach((file,index)=>{
      const key=file.name.toLowerCase();
      if (!byName.has(key)) byName.set(key,[]);
      byName.get(key).push(index);
    });
    const options=$('songs').options;
    for (const indices of byName.values()) {
      if (indices.length<2) continue;
      const byPath=new Map();
      for (const index of indices) {
        const file=tracks[index];
        // Archive paths begin with an internal import ID before the ZIP name.
        const path=file.archiveRoot ? file.webkitRelativePath.replace(/^\d+\//,'') : file.webkitRelativePath || file.name;
        const key=path.toLowerCase();
        if (!byPath.has(key)) byPath.set(key,[]);
        byPath.get(key).push({index,path});
      }
      for (const group of byPath.values()) {
        group.forEach(({index,path},i)=>{
          options[index].text=group.length===1 ? path : path+' ('+(i+1)+')';
        });
      }
    }
  }
  async function selectSongs(added,banks=[]) {
    // An older tab can hold the v1 sample database open. That version has no
    // song library to merge, so playback can start while persistence waits.
    await Promise.race([ready,upgradeBlocked]);
    stop();
    clearBankRequest();
    const first=tracks.length;
    // Companion banks belong to songs imported together from the same archive.
    const groups=new Map();
    for (const file of added) {
      $('songs').add(new Option(file.name,String(tracks.length)));
      if (!groups.has(file.archiveRoot)) groups.set(file.archiveRoot,[...banks]);
      bankChoices.set(file,groups.get(file.archiveRoot));
      tracks.push(file);
    }
    added.forEach(filePath);banks.forEach(filePath);
    updateSongLabels();renderSongFiles();rememberLibrary();
    $('songs').selectedIndex=first;
    showSelectedSong();
    $('referenceSong').hidden=false;controls('idle');
  }
  $('chooseSong').onclick=()=>$('songFile').click();
  $('songFile').onchange=async event=>{
    const files=Array.from(event.target.files);
    event.target.value='';
    const input=event.target;
    const song=tracks[$('songs').selectedIndex],request=revision,requestedBank=missingBank;
    input.disabled=true;
    try {
      const added=[],banks=[];
      for (const file of files) {
        const members=/\.zip$/i.test(file.name)?await openMusicArchive(file,++importId,/\.(?:vg[mz]|mdx|pdx)$/i):[file];
        banks.push(...members.filter(f=>/\.pdx$/i.test(f.name)));
        added.push(...members.filter(f=>/\.(?:vg[mz]|mdx)$/i.test(f.name)));
      }
      if (!added.length && banks.length && requestedBank) {
        importBanks(banks,song,request);return;
      }
      if (!added.length) throw Error('No MDX, VGM or VGZ tracks found.');
      await selectSongs(added,banks);
    } catch(error) {fail(error);} finally {input.disabled=false;}
  };
  function showSelectedSong() {
    const option=$('songs').selectedOptions[0];
    if (option) {onSongSelect('/vgm/'+filePath(tracks[option.index]));$('status').textContent='Selected '+option.text;}
  }
  $('songs').onchange=()=>{clearBankRequest();stop();showSelectedSong();};
  $('stopSong').onclick=()=>{
    if (!node) return stop();
    const ending=node;
    node=null;
    ending.disconnect();
    stop();
    const stoppedRevision=revision;
    ending.port.onmessage=({data})=>{
      if (data.ended && revision===stoppedRevision) {
        onMonitor(data);
        onMonitor(null);
      }
      if (data.done) ending.port.close();
    };
    ending.onprocessorerror=()=>ending.port.close();
    ending.port.postMessage({stop:true});
  };
  $('pauseSong').onclick=()=>{node.port.postMessage({paused:true});controls('loading');};
  $('playSong').onclick=async()=>{
    if (state==='paused') {node.port.postMessage({paused:false});controls('loading');return;}
    const request=++revision, file=tracks[$('songs').selectedIndex];
    controls('loading');
    try {
      const audioPromise=startAudio();
      const [audio,{bytes,repeat}]=await Promise.all([audioPromise,loadSong(file,request)]);
      if (request!==revision) return;
      const {header}=new Ym2612VGM(bytes);
      if ((!header.ym2151Clock && !header.okim6258Clock && !header.ay8910Clock) || header.ym2151Clock & 0xc0000000 ||
          Object.entries(header).some(([key,value])=>key.endsWith('Clock') && !['ym2151Clock','okim6258Clock','ay8910Clock'].includes(key) && value))
        throw Error('Choose an X1 or X68000 VGM using YM2151, YM2149/AY PSG or MSM6258.');
      const stereoPcm8=/\.mdx$/i.test(file.name) && Boolean(header.okim6258Clock&0x40000000);
      if(stereoPcm8) header.okim6258Clock&=~0x40000000;
      if (header.okim6258Clock) validateOki6258Header(header);
      const [fmBinary,pcmBinary,psgBinary]=await Promise.all([
        header.ym2151Clock && chipBytes('ym2151'),header.okim6258Clock && chipBytes('okim6258'),header.ay8910Clock && chipBytes('ay8910'),
        audio.context.audioWorklet.addModule(new URL('./song-worklet.js',import.meta.url)),
      ]);
      if (request!==revision) return;
      duration=header.totalSamples/44100;
      seek.max=String(duration);
      node=new AudioWorkletNode(audio.context,'x68-song',{numberOfInputs:0,outputChannelCount:[2],
        processorOptions:{bytes,repeat,header,stereoPcm8,fmBinary,pcmBinary,psgBinary,muteMask,levels:levels()}});
      node.connect(audio.master);
      node.port.onmessage=({data})=>{
        if (request!==revision) return;
        if (data.done) {stop();if(data.error)fail(Error(data.error));}
        else if (data.activity!==undefined) onActivity(data.activity);
        else if (data.ready) {controls('playing');$('status').textContent='Loaded '+$('songs').selectedOptions[0].text;}
        else if (data.monitor) {
          if (!data.ended && waitingForSeek && data.seekId!==seekId) return;
          waitingForSeek=false;
          onMonitor(data);
          position=data.seconds;
          if (!dragging) showPosition(position);
          controls(data.paused?'paused':'playing');
        }
      };
      node.onprocessorerror=()=>{stop();fail(Error('Song playback failed.'));};
    } catch(error) {if(request===revision){stop();fail(error);}}
  };
  for(const id of ['fm-level','pcm-level','psg-level']) $(id).addEventListener('input',()=>node?.port.postMessage({levels:levels()}));
  $('importSongOpm').onclick=async()=>{
    const button=$('importSongOpm'),file=tracks[$('songs').selectedIndex];
    if (!file || button.disabled) return;
    button.disabled=true;
    try {await importOpm(file);} catch(error) {fail(error);} finally {button.disabled=false;}
  };
  const ready=readLibrary().then(saved=>{if(saved && !tracks.length) restoreLibrary(saved);}).catch(fail);
  return {selectSongs,exportLibrary,flushLibrary:()=>libraryWrite,restoreLibrary,ready,sourceFile:path=>[...paths.keys()].find(f=>paths.get(f)===path),sendPreview(command) {if (!waitingForSeek) node?.port.postMessage({preview:command});}};
}
