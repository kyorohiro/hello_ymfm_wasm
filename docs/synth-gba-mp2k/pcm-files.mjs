// SPDX-License-Identifier: BSD-3-Clause
import {firstSong,factorySongs,starterCommandSong} from './pcm-song-files.mjs';
import {setupWaveEditor} from './pcm-wave-editor.mjs';
import {demoFiles,squareTom,square2Drum,waveDrum} from './pcm-demo.mjs';
import {reedSource} from './instrument.mjs';
import {decodeWav} from './pcm-wav.mjs';

import {validWave,waveAdsr,waveShapes} from './pcm-wave.mjs';
import {squareAdsr,squareLimits,validSquareAdsr} from './pcm-square.mjs';
import {defaultAdsr} from './pcm-envelope.mjs';

function openLibrary() {
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('tetorica-gba-mp2k-files',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('files');
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
}

export const compareFileNames=(a,b)=>a.localeCompare(b,undefined,{numeric:true});

export function presetKey(path) {
  return path?.replace(/^\/?(?:presets\/)?/,'');
}

function isMapping(item) {
  return item?.type==='drum-kit' || item?.type==='key-split';
}

function resolveSquare(entry) {
  const {square,duty=2,sweep=0,adsr=squareAdsr}=entry;
  if (![1,2].includes(square) || entry.preset!==undefined || entry.wave!==undefined || entry.noiseWidth!==undefined ||
      !Number.isInteger(duty) || duty<0 || duty>3 || !validSquareAdsr(adsr) ||
      !Number.isInteger(sweep) || sweep<0 || sweep>127 || (square===2 && sweep!==0))
    throw Error('Invalid Square sound, duty, sweep or PSG ADSR');
  return {type:'square'+square,duty,sweep,adsr:{...adsr}};
}

function resolveWave(entry) {
  const adsr=entry.adsr ?? waveAdsr;
  if (entry.preset!==undefined || entry.noiseWidth!==undefined || entry.square!==undefined ||
      !validWave(entry.wave) || !validSquareAdsr(adsr))
    throw Error('Expected 32 Wave levels (0–15) and PSG ADSR');
  return {type:'wave',points:[...entry.wave],adsr:{...adsr}};
}

export function resolveSplit(preset,load) {
  if (preset.version!==1 || !Array.isArray(preset.ranges) || !preset.ranges.length) throw Error('Expected split ranges');
  const keys={};
  for (const range of preset.ranges) {
    const {low,high,preset:path}=range ?? {};
    if (!Number.isInteger(low) || !Number.isInteger(high) || low<0 || high>127 || low>high)
      throw Error('Expected inclusive MIDI range');
    if (range.savedWave!==undefined && (!validWave(range.savedWave?.wave) || !validSquareAdsr(range.savedWave?.adsr)))
      throw Error('Invalid saved Wave in split range');
    let sample;
    if (range.noiseWidth!==undefined) {
      const adsr=range.adsr ?? squareAdsr;
      if (![7,15].includes(range.noiseWidth) || path!==undefined || range.square!==undefined ||
          range.wave!==undefined || !validSquareAdsr(adsr))
        throw Error('Expected a 7-bit or 15-bit Noise range and PSG ADSR');
      sample={type:'noise',width:range.noiseWidth,adsr:{...adsr}};
    } else if (range.square!==undefined) {
      sample=resolveSquare(range);
    } else if (range.wave!==undefined) {
      sample=resolveWave(range);
    } else {
      if (typeof path!=='string') throw Error('Expected WAV preset path');
      sample={...load(path),drumPan:64};
    }
    for (let key=low;key<=high;key++) {
      if (keys[key]) throw Error('Overlapping split ranges at key '+key);
      keys[key]={sample,playKey:key};
    }
  }
  return {type:'key-split',keys};
}

export function setupSamples(send,trackIndex) {
  const el=id=>document.getElementById(id);
  const library=demoFiles();
  const status=el('file-status');
  const canvas=el('wave'), ctx=canvas.getContext('2d');
  let name='', source=null, db, peaks, savedSession;
  function reedFileName() {
    let path='reed.json';
    for (let n=2;library.has(path);n++) path='reed-'+n+'.json';
    return path;
  }
  const presetName=wav=>wav ? wav+'.json' : reedFileName();
  const factoryReed={wav:'',rootKey:60,loop:true,loopStart:0,adsr:defaultAdsr};
  let reedSettings=factoryReed;
  const protect=el('protect-presets');
  const protectKey='tetorica-gba-mp2k:protect-presets';
  try {protect.checked=localStorage.getItem(protectKey)!=='off';} catch {}
  protect.onchange=()=>{
    try {localStorage.setItem(protectKey,protect.checked?'on':'off');} catch {}
    showEditTarget();
    if (selectedMapping) showMapping(working(name));
  };
  let channelPath='';
  const selectedPath=()=>channelPath || name;
  const overlay=()=>library.get(channelPath)?.edits;
  function working(key) {
    const edits=overlay();
    return edits && Object.hasOwn(edits,key) ? edits[key] : library.get(key);
  }
  function targetPath() {
    if (!protect.checked) return selectedPath();
    const stem='ch'+(trackIndex()+1);
    let path=stem+'.json';
    for (let n=2;library.has(path) && library.get(path)?.type!=='channel-preset';n++) path=stem+'-'+n+'.json';
    return path;
  }
  function mappedWavLabel() {
    return protect.checked || channelPath ? ' (edit '+targetPath()+')' : ' (shared WAV preset)';
  }
  function showEditTarget() {
    const path=protect.checked || channelPath ? targetPath() : name && (isMapping(library.get(name)) ? name : presetName(name));
    el('preset-target').textContent='Edit target · /presets/'+(path || reedFileName());
    el('pcm-env-target').textContent=(protect.checked || channelPath ? 'Cassette preset' : 'Shared preset')+' · /presets/'+(path || reedFileName());
    el('pcm-env-target').hidden=!!selectedMapping;
  }
  function writeEdits(entries,commit) {
    if (!protect.checked && !channelPath) {
      for (const [key,data] of entries) {
        if (key===':reed') reedSettings=data;
        else library.set(key,data);
        if (commit) stage(key,data);
      }
      return;
    }
    const target=targetPath(),changed=channelPath!==target;
    const base={version:1,type:'channel-preset',source:name,edits:{...overlay()}};
    if (!library.has(target)) save([[target,structuredClone(base)]]);
    for (const [key,data] of entries) base.edits[key]=data;
    channelPath=target;
    library.set(target,base);
    if (commit) stage(target,base);
    if (changed) {
      renderFiles(false);
      send({type:'channelTarget',path:target});
    }
    showEditTarget();
  }
  let editorPath='';
  const settings=()=>editorPath ? working(editorPath) : overlay()?.[':reed'] ?? reedSettings;
  const reedJson=settings=>({...settings,version:1,type:'builtin-reed'});
  function readReedJson(data) {
    if (data.version!==1 || data.wav!=='' || !valid(data,reedSource.samples.length-1)) throw Error('Invalid Reed preset');
    const {version,type,...settings}=data;
    return settings;
  }
  const reedPreset=()=>({...reedSettings,...reedSource});
  let selectedMapping=null;
  const current=()=>selectedMapping ?? (source && {...settings(),...source});
  const controls={};
  const sliders={};
  for (const key of Object.keys(defaultAdsr)) {
    const group=document.createElement('div');
    group.append(key[0].toUpperCase()+key.slice(1));
    const row=document.createElement('span');
    const input=document.createElement('input');
    input.type='number'; input.min='0'; input.max='255';input.setAttribute('aria-label',key);
    controls[key]=input;
    const slider=document.createElement('input');
    slider.type='range'; slider.min='0'; slider.max='255';
    slider.setAttribute('aria-label',key+' amount');
    sliders[key]=slider;
    slider.oninput=()=>{input.value=slider.value;editEnvelope(false);};
    slider.onchange=()=>editEnvelope(true);
    const stepButton=(label,amount)=>{
      const button=document.createElement('button');
      button.textContent=label;
      button.setAttribute('aria-label',(amount>0?'Increase ':'Decrease ')+key);
      button.onclick=()=>{
        input.value=Math.max(0,Math.min(Number(input.max),Number(input.value)+amount));
        slider.value=input.value;editEnvelope(true);
      };
      return button;
    };
    input.onchange=()=>{
      if (!input.value || !input.validity.valid) input.value=currentEnvelope()[key];
      slider.value=input.value;editEnvelope(true);
    };
    row.append(stepButton('−',-1),input,stepButton('+',1));
    group.append(row,slider);el('adsr').append(group);
  }
  const savedFiles=new Map(library);
  savedFiles.set(':reed',factoryReed);
  const pending=new Map();
  const toggle=el('auto-apply');
  const preference='tetorica-gba-mp2k:auto-apply';
  try { toggle.checked=localStorage.getItem(preference)!=='off'; } catch {}
  let selectedFile=':reed';
  function updateActions() {
    for (const button of el('files-pane').querySelectorAll('[data-path],[data-example]')) {
      const path=button.dataset.example ? ':js:'+button.dataset.example : button.dataset.path || ':reed';
      button.toggleAttribute('data-dirty',pending.has(path));
    }
    el('file-save').disabled=el('file-discard').disabled=!pending.has(selectedFile);
    el('file-save-all').disabled=!pending.size;
  }
  function selectFile(path) { selectedFile=path;updateActions(); }
  function persist(entries,deletions=[]) {
    if (!db) return;
    const tx=db.transaction('files','readwrite'),store=tx.objectStore('files');
    for (const [path,data] of entries) store.put(data,path);
    for (const path of deletions) store.delete(path);
    tx.onabort=()=>{status.textContent='Browser storage failed. Changes are available in this session.';};
    tx.commit?.();
  }
  function commit(paths) {
    const entries=[];
    for (const path of paths) {
      if (!pending.has(path)) continue;
      const data=pending.get(path);
      entries.push([path,data]);savedFiles.set(path,data);pending.delete(path);
    }
    persist(entries,entries.map(([path])=>':draft:'+path));
    updateActions();
  }
  function stage(path,data) {
    selectedFile=path;
    if (JSON.stringify(data)===JSON.stringify(savedFiles.get(path))) {
      pending.delete(path);persist([],[':draft:'+path]);
    } else {
      pending.set(path,data);
      if (toggle.checked) {commit([path]);return;}
      persist([[':draft:'+path,data]]);
    }
    updateActions();
  }
  el('file-save').onclick=()=>commit([selectedFile]);
  el('file-save-all').onclick=()=>commit([...pending.keys()]);
  toggle.onchange=()=>{
    if (toggle.checked) commit([...pending.keys()]);
    try {localStorage.setItem(preference,toggle.checked?'on':'off');} catch {}
  };
  el('file-discard').onclick=()=>{
    const path=selectedFile;
    if (!pending.delete(path)) return;
    persist([],[':draft:'+path]);
    const data=savedFiles.get(path);
    if (path.startsWith(':song:')) send({type:'restoreSong',name:path.slice(6)});
    else if (path.startsWith(':js:')) send({type:'restoreScript',id:path.slice(4),data});
    else {
      if (path===':reed') reedSettings=data;
      else library.set(path,data);
      select(selectedPath(),true);
      send({type:'refreshAssignments'});
    }
    updateActions();
  };
  function save(entries,editFile=false) {
    if (editFile) return writeEdits(entries,true);
    for (const [path,data] of entries) {
      library.set(path,data);
      savedFiles.set(path,data);pending.delete(path);
    }
    persist(entries,Array.from(entries,([path])=>[':draft:'+path,':removed:'+path]).flat());
    updateActions();
  }
  function draw() {
    const width=canvas.width,height=canvas.height;
    ctx.clearRect(0,0,width,height);
    ctx.strokeStyle='#b5e0db';ctx.beginPath();
    for (let x=0;x<width;x++) {
      ctx.moveTo(x,height/2-peaks[x*2+1]*height/256);
      ctx.lineTo(x,height/2-peaks[x*2]*height/256+1);
    }
    ctx.stroke();
    if (settings().loop) {
      const length=source.samples.length-1;
      const x=settings().loopStart/length*width;
      const end=(settings().loopEnd ?? length)/length*width;
      ctx.fillStyle='rgba(150,138,174,.27)';ctx.fillRect(x,0,end-x,height);
      ctx.fillStyle='#ffb978';ctx.fillRect(x,0,2,height);
      ctx.fillStyle='#b5e0db';ctx.fillRect(Math.min(width-2,end),0,2,height);
      // Put the two grips on opposite edges so short loops stay distinguishable.
      ctx.fillStyle='#ffb978';ctx.fillRect(Math.min(width-8,x),0,8,8);
      ctx.fillStyle='#b5e0db';ctx.fillRect(Math.max(0,end-8),height-8,8,8);
    }
  }
  let kitKey;
  const notes=['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
  const note=key=>notes[key%12]+(Math.floor(key/12)-1);
  function showSquareFields(range) {
    el('split-square-field').hidden=!range?.square;
    el('split-sweep-field').hidden=range?.square!==1;
    if (range?.square) el('split-duty').value=String(range.duty ?? 2);
    if (range?.square===1) {
      const sweep=range.sweep ?? 0;
      el('split-sweep-period').value=sweep>>4;
      el('split-sweep-down').checked=!!(sweep&8);
      el('split-sweep-shift').value=sweep&7;
    }
  }
  function currentKitEntry() {
    return working(name)?.keys?.[kitKey];
  }
  function editMappedPsg(patch) {
    if (currentKitEntry()) editKitEntry(patch);
    else editRange(patch);
  }
  function showKitKey(key) {
    kitKey=key;
    const entry=working(name)?.keys?.[key];
    el('kit-editor').hidden=!entry;
    const target=currentRange() ?? currentKitEntry();
    showPcmEditor(presetKey(target?.preset));
    el('split-wave-field').hidden=!target?.wave;
    if (target?.wave) renderMappedWave();
    showSquareFields(target);
    showEnvelope(target);
    if (!entry) return;
    el('kit-delete').textContent='Delete '+note(key);
    el('kit-pcm-field').hidden=!entry.preset;
    el('kit-noise-field').hidden=!entry.noiseWidth;
    if (entry.preset) {
      const path=presetKey(entry.preset);
      el('kit-wav').value=path;
      const inherit=entry.drumPan===undefined;
      el('kit-use-wav-pan').checked=inherit;
      el('kit-pan').disabled=inherit;
      el('kit-pan').value=entry.drumPan ?? library.get(path)?.drumPan ?? 64;
      el('kit-pan-value').value=el('kit-pan').value;
    }
    for (const button of el('kit-keys').querySelectorAll('button')) {
      button.setAttribute('aria-pressed',button.dataset.key===key);
    }
    el('kit-play-key').textContent=entry.playKey+' ('+note(entry.playKey)+')';
    el('kit-key-down').disabled=entry.playKey===0;
    el('kit-key-up').disabled=entry.playKey===127;
    for (const width of [7,15]) el('kit-width-'+width).setAttribute('aria-pressed',width===entry.noiseWidth);
  }
  let rangeIndex=0;
  function rangesFor(item) {
    return item?.type==='key-split' ? [...item.ranges].sort((a,b)=>a.low-b.low) : [];
  }
  function currentRange() {
    return rangesFor(working(name))[rangeIndex];
  }
  function boundaryPair(ranges) {
    const right=Math.max(1,rangeIndex);
    const lower=ranges[right-1],upper=ranges[right];
    return upper && lower.high+1===upper.low ? {lower,upper} : null;
  }
  for (const [id,delta] of [['split-down',-1],['split-up',1]]) {
    el(id).onclick=()=>{
      const item=working(name),pair=boundaryPair(rangesFor(item));
      if (!pair) return;
      const boundary=pair.upper.low+delta;
      if (boundary<=pair.lower.low || boundary>pair.upper.high) return;
      saveSplit({...item,ranges:item.ranges.map(range=>{
        if (range===pair.lower) return {...range,high:boundary-1};
        if (range===pair.upper) return {...range,low:boundary};
        return range;
      })});
    };
  }
  const splitDialog=el('split-divide-dialog'),splitPoint=el('split-divide-note');
  let pendingRange;
  el('split-divide').onclick=()=>{
    const range=currentRange();
    if (!range || range.low===range.high) return;
    pendingRange=range;
    splitPoint.replaceChildren();
    for (let key=range.low+1;key<=range.high;key++) splitPoint.add(new Option(note(key),String(key)));
    splitPoint.value=String(Math.ceil((range.low+range.high)/2));
    splitDialog.showModal();
  };
  el('split-divide-cancel').onclick=()=>splitDialog.close();
  el('split-divide-form').onsubmit=event=>{
    event.preventDefault();
    splitDialog.close();
    const item=working(name),range=currentRange(),key=Number(splitPoint.value);
    if (!range || range!==pendingRange || key<=range.low || key>range.high) return;
    rangeIndex++;
    saveSplit({...item,ranges:item.ranges.flatMap(r=>r===range ? [{...r,high:key-1},{...r,low:key}] : [r])});
  };
  function neighbors(ranges,index) {
    const range=ranges[index];
    return ranges.filter(other=>other.high+1===range.low || other.low===range.high+1);
  }
  function rangeLabel(range,low=range.low,high=range.high) {
    const sound=selectedMapping.keys[range.low].sample.wav ?? psgLabel(range);
    return note(low)+'–'+note(high)+' · '+sound;
  }
  const mergeDialog=el('merge-dialog'),neighborSelect=el('merge-neighbor');
  let mergeSource,mergeChoices;
  function mergedBounds(other) {
    return {low:Math.min(mergeSource.low,other.low),high:Math.max(mergeSource.high,other.high)};
  }
  function showMergePreview() {
    if (currentRange()!==mergeSource) {mergeDialog.close();return;}
    const {low,high}=mergedBounds(mergeChoices[neighborSelect.selectedIndex]);
    el('merge-result').value=rangeLabel(mergeSource,low,high);
  }
  el('split-merge').onclick=()=>{
    const ranges=rangesFor(working(name));
    mergeSource=ranges[rangeIndex];
    if (!mergeSource) return;
    mergeChoices=neighbors(ranges,rangeIndex);
    if (!mergeChoices.length) return;
    neighborSelect.replaceChildren(...mergeChoices.map(other=>new Option(
      (other.low<mergeSource.low ? 'Left · ' : 'Right · ')+rangeLabel(other),String(other.low))));
    showMergePreview();
    mergeDialog.showModal();
  };
  neighborSelect.onchange=showMergePreview;
  el('merge-cancel').onclick=()=>mergeDialog.close();
  el('merge-form').onsubmit=event=>{
    event.preventDefault();
    const item=working(name),other=mergeChoices[neighborSelect.selectedIndex];
    mergeDialog.close();
    if (currentRange()!==mergeSource || !item.ranges.includes(other)) return;
    const combined={...mergeSource,...mergedBounds(other)};
    if (other.low<mergeSource.low) rangeIndex--;
    saveSplit({...item,ranges:item.ranges.filter(r=>r!==other).map(r=>r===mergeSource ? combined : r)});
  };
  function saveSplit(updated) {
    selectedMapping=resolveMapping(updated,working);
    save([[name,updated]],true);
    showMapping(updated);
    send({type:'mappingEdited',path:selectedPath()});
  }
  function editRange(patch) {
    const item=working(name),range=currentRange();
    if (range) saveSplit({...item,ranges:item.ranges.map(r=>r===range ? {...r,...patch} : r)});
  }
  const renderMappedWave=setupWaveEditor(el('split-wave'),el('split-wave-point'),{
    identity:()=>JSON.stringify([trackIndex(),name,rangeIndex,kitKey]),
    read:()=>(currentRange() ?? currentKitEntry())?.wave,
    write:wave=>editMappedPsg({wave})
  });
  function psgLabel(range) {
    if (range.noiseWidth) return 'Noise · '+range.noiseWidth+'-bit';
    return range.square ? 'Square '+range.square : 'PSG Wave';
  }
  function currentEnvelope() {
    const range=currentRange() ?? currentKitEntry();
    if (!range) return settings()?.adsr ?? defaultAdsr;
    if (range.square || range.noiseWidth) return range.adsr ?? squareAdsr;
    if (range.wave) return range.adsr ?? waveAdsr;
    return working(presetKey(range.preset))?.adsr ?? defaultAdsr;
  }
  function showEnvelope(range) {
    el('adsr').parentElement.hidden=!source && !range;
    el('mapped-envelope').hidden=!!source || !!range;
    const target=el('split-env-target');
    target.hidden=!range;
    el('envelope-meter').parentElement.hidden=!!range;
    if (range) {
      const keyLabel=range===currentKitEntry() ? note(kitKey)+' · ' : '';
      target.textContent=keyLabel+(range.preset ? 'PCM · '+range.preset+mappedWavLabel() : psgLabel(range)+' · '+name);
    }
    if (!source && !range) return;
    const adsr=currentEnvelope();
    for (const [field,input] of Object.entries(controls)) {
      input.max=sliders[field].max=(range && !range.preset) ? squareLimits[field] : 255;
      input.value=sliders[field].value=adsr[field];
    }
  }
  function editEnvelope(commit) {
    const range=currentRange() ?? currentKitEntry();
    if (!range) return edit(commit);
    const adsr=Object.fromEntries(Object.entries(controls).map(([field,input])=>[field,input.valueAsNumber]));
    if (!range.preset) {
      if (commit) editMappedPsg({adsr});
      return;
    }
    if (!commit) return;
    const path=presetKey(range.preset);
    save([[path,{...working(path),adsr}]],true);
    selectedMapping=resolvePreset(selectedPath());
    send({type:'sharedPresetEdited',channelPath,path});
  }
  function usesPreset(assignment,path) {
    const channel=library.get(assignment);
    if (channel?.type==='channel-preset') {
      if (Object.hasOwn(channel.edits,path)) return false;
      const item=channel.edits[channel.source];
      if (isMapping(item)) return (item.ranges ?? Object.values(item.keys)).some(entry=>presetKey(entry.preset)===path);
      return usesPreset(channel.source,path);
    }
    if (assignment===path || presetName(assignment)===path) return true;
    const item=library.get(assignment);
    const entries=item?.ranges ?? Object.values(item?.keys ?? {});
    return entries.some(entry=>presetKey(entry.preset)===path);
  }
  function rangeSound(value,range={}) {
    const savedWave=range.wave ? {wave:range.wave,adsr:range.adsr ?? waveAdsr} : range.savedWave;
    if (value==='wave') return savedWave ?? {wave:[...waveShapes.triangle],adsr:{...waveAdsr}};
    const keep=savedWave ? {savedWave} : {};
    if (value==='noise') return {...keep,noiseWidth:15,adsr:{...squareAdsr}};
    if (value==='square1' || value==='square2') {
      return {...keep,square:Number(value.at(-1)),duty:range.duty ?? 2,
        adsr:range.square ? range.adsr ?? squareAdsr : {...squareAdsr},
        ...(value==='square1' ? {sweep:range.sweep ?? 0} : {})};
    }
    return {...keep,preset:'/'+value};
  }
  function psgOptions() {
    return [new Option('PSG Wave','wave'),new Option('Square 1','square1'),new Option('Square 2','square2'),new Option('Noise','noise')];
  }
  el('split-sound').onchange=event=>{
    const item=working(name),range=currentRange();
    if (!range) return;
    const updated={low:range.low,high:range.high,...rangeSound(event.target.value,range)};
    saveSplit({...item,ranges:item.ranges.map(r=>r===range ? updated : r)});
  };
  for (const width of [7,15]) el('split-width-'+width).onclick=()=>editRange({noiseWidth:width});
  el('split-duty').onchange=e=>editMappedPsg({duty:Number(e.target.value)});
  for (const id of ['split-sweep-period','split-sweep-shift','split-sweep-down']) {
    el(id).onchange=()=>{
      const period=el('split-sweep-period'),shift=el('split-sweep-shift');
      if (period.value==='' || shift.value==='' || !period.validity.valid || !shift.validity.valid) {
        showMapping(working(name));return;
      }
      editMappedPsg({sweep:(period.valueAsNumber<<4)|(el('split-sweep-down').checked ? 8 : 0)|shift.valueAsNumber});
    };
  }
  function wavPresetChoices() {
    return [...library].filter(([path,file])=>file instanceof ArrayBuffer && library.has(presetName(path)))
      .map(([path])=>presetName(path)).sort();
  }
  function showMapping(item) {
    const list=el('kit-keys');
    el('kit-add').hidden=item?.type!=='drum-kit';
    const ranges=rangesFor(item);
    el('split-editor').hidden=!ranges.length;
    list.hidden=!selectedMapping || !!ranges.length;
    list.replaceChildren();
    if (!selectedMapping) {showKitKey(undefined);return;}
    if (ranges.length) {
      rangeIndex=Math.min(rangeIndex,ranges.length-1);
      const buttons=el('split-ranges');
      while (buttons.children.length>ranges.length) buttons.lastChild.remove();
      ranges.forEach((range,index)=>{
        const button=buttons.children[index] ?? document.createElement('button');
        if (!button.parentNode) {
          button.onclick=()=>{rangeIndex=index;showMapping(working(name));};
          buttons.append(button);
        }
        button.textContent=rangeLabel(range);
        button.setAttribute('aria-pressed',String(index===rangeIndex));
      });
      const range=ranges[rangeIndex],pair=boundaryPair(ranges);
      el('split-boundary').hidden=!pair;
      if (pair) {
        el('split-note').textContent=note(pair.upper.low);
        el('split-down').disabled=pair.lower.low===pair.lower.high;
        el('split-up').disabled=pair.upper.low===pair.upper.high;
      }
      el('split-divide').disabled=range.low===range.high;
      el('split-merge').disabled=!neighbors(ranges,rangeIndex).length;
      const select=el('split-sound'),choices=wavPresetChoices();
      if (select.length!==choices.length+4 || choices.some((path,i)=>select.options[i+4].value!==path))
        select.replaceChildren(...psgOptions(),...choices.map(path=>new Option('PCM · '+path,path)));
      el('split-noise-field').hidden=!range.noiseWidth;
      for (const width of [7,15]) el('split-width-'+width).setAttribute('aria-pressed',String(range.noiseWidth===width));
      select.value=range.noiseWidth ? 'noise' : range.square ? 'square'+range.square : range.wave ? 'wave' : presetKey(range.preset);
      showKitKey(undefined);
      return;
    }
    for (const [key,child] of Object.entries(selectedMapping.keys)) {
      if (list.childNodes.length) list.append(' / ');
      const button=document.createElement('button');
      button.textContent=note(key)+' · '+(child.sample.wav ?? (item.keys[key].noiseWidth ? 'Noise' : psgLabel(item.keys[key])));
      button.dataset.key=key;
      button.onclick=()=>showKitKey(key);
      list.append(button);
    }
    const choices=wavPresetChoices();
    el('kit-wav').replaceChildren(...choices.map(path=>new Option(path,path)));
    const free=el('kit-free-key');
    const available=[];
    for (let key=0;key<128;key++) if (!Object.hasOwn(item.keys,key)) available.push(key);
    free.replaceChildren(...available.map(key=>new Option(note(key)+' ('+key+')',String(key))));
    if (available.length) free.value=String(available.find(key=>key>=60) ?? available[0]);
    else free.add(new Option('All keys assigned',''));
    free.disabled=el('kit-add-confirm').disabled=!available.length;
    el('kit-sound').options[0].disabled=!choices.length;
    if (!choices.length) el('kit-sound').value='noise';
    showKitKey(item.keys[kitKey] ? kitKey : list.querySelector('button')?.dataset.key);
  }
  const newKit=el('kit-new'),dialog=el('kit-new-dialog'),filename=el('kit-new-name');
  const newSplit=el('split-new'), splitFields=el('split-new-fields');
  function openMappingDialog(split) {
    const title=split ? 'New key split' : 'New drum kit';
    el('kit-new-title').textContent=title;
    splitFields.hidden=!split;
    filename.value=split ? 'key-split' : 'drum-kit';
    if (split) {
      const choices=wavPresetChoices();
      const lower=el('split-new-lower'),upper=el('split-new-upper');
      lower.replaceChildren(...choices.map(path=>new Option(path,path)));
      const selected=presetName(name);
      if (choices.includes(selected)) lower.value=selected;
      upper.replaceChildren(...choices.map(path=>new Option('PCM · '+path,path)),...psgOptions());
      upper.value=choices.find(path=>path!==lower.value) ?? 'wave';
      const boundary=el('split-new-note');
      if (!boundary.length) {
        for (let key=1;key<128;key++) boundary.add(new Option(note(key),String(key)));
      }
      boundary.value='60';
    }
    filename.setCustomValidity('');
    dialog.showModal();
    filename.select();
  }
  newKit.onclick=()=>openMappingDialog(false);
  newSplit.onclick=()=>openMappingDialog(true);
  el('kit-new-cancel').onclick=()=>dialog.close();
  filename.oninput=()=>filename.setCustomValidity('');
  el('kit-new-form').onsubmit=event=>{
    event.preventDefault();
    const stem=filename.value.trim().replace(/\.json$/i,'').trim();
    const path=stem+'.json';
    if (!stem || /[\/\\]/.test(stem) || /\.wav$/i.test(stem)) {
      filename.setCustomValidity('Enter a file name. The .wav.json suffix is reserved for WAV presets.');
    } else if (library.has(path)) {
      filename.setCustomValidity('A file with this name already exists.');
    }
    if (!filename.reportValidity()) return;
    dialog.close();
    if (!splitFields.hidden) {
      const upper=el('split-new-upper').value;
      const sound=rangeSound(upper);
      createSplit(path,el('split-new-lower').value,Number(el('split-new-note').value),sound);
    } else {
      save([[path,{version:1,type:'drum-kit',keys:{}}]]);
      select(path);
      el('kit-add').open=true;
    }
  };
  function saveKitKeys(kit,keys,selected) {
    const updated={...kit,keys};
    save([[name,updated]],true);
    kitKey=selected;
    select(selectedPath(),true);
    el('kit-add').open=false;
    send({type:'mappingEdited',path:selectedPath()});
  }
  el('kit-add-confirm').onclick=()=>{
    const kit=working(name),key=el('kit-free-key').value;
    if (kit?.type!=='drum-kit' || !key || Object.hasOwn(kit.keys,key)) return;
    let entry;
    if (el('kit-sound').value==='square1') entry=squareTom();
    else if (el('kit-sound').value==='square2') entry=square2Drum();
    else if (el('kit-sound').value==='wave') entry=waveDrum();
    else if (el('kit-sound').value==='noise') {
      entry={noiseWidth:15,playKey:67,adsr:{attack:0,decay:2,sustain:0,release:1}};
    } else {
      const preset=el('kit-wav').value || el('kit-wav').options[0]?.value;
      if (!preset) return;
      entry={preset:'/'+preset,playKey:library.get(preset).rootKey ?? 60};
    }
    saveKitKeys(kit,{...kit.keys,[key]:entry},key);
  };
  el('kit-delete').onclick=()=>{
    const kit=working(name);
    if (kit?.type!=='drum-kit' || !Object.hasOwn(kit.keys,kitKey)) return;
    const keys={...kit.keys};
    delete keys[kitKey];
    saveKitKeys(kit,keys,undefined);
  };
  function editKitEntry(change) {
    const kit=working(name),entry=kit?.keys?.[kitKey];
    if (!entry) return;
    const child={...entry,...change};
    if (child.drumPan===undefined) delete child.drumPan;
    const updated={...kit,keys:{...kit.keys,[kitKey]:child}};
    selectedMapping=resolveMapping(updated,working);
    save([[name,updated]],true);
    if (change.preset) el('kit-keys').querySelector('[data-key="'+kitKey+'"]').textContent=
      note(kitKey)+' · '+selectedMapping.keys[kitKey].sample.wav;
    showKitKey(kitKey);
    send({type:'mappingEdited',path:selectedPath()});
  }
  for (const [id,delta] of [['kit-key-down',-1],['kit-key-up',1]]) {
    el(id).onclick=()=>editKitEntry({playKey:working(name).keys[kitKey].playKey+delta});
  }
  for (const width of [7,15]) el('kit-width-'+width).onclick=()=>editKitEntry({noiseWidth:width});
  el('kit-use-wav-pan').onchange=e=>editKitEntry({drumPan:e.target.checked ? undefined : el('kit-pan').valueAsNumber});
  el('kit-pan').oninput=e=>{el('kit-pan-value').value=e.target.value;};
  el('kit-pan').onchange=e=>editKitEntry({drumPan:e.target.valueAsNumber});
  el('kit-wav').onchange=event=>editKitEntry({preset:'/'+event.target.value});
  const waveCache=new WeakMap();
  function showPcmEditor(mappedPath) {
    editorPath=mappedPath ?? (selectedMapping || !name ? '' : presetName(name));
    const wav=mappedPath ? settings().wav : name;
    const item=selectedMapping && !mappedPath ? null : wav ? library.get(wav) : reedSource;
    const cached=waveCache.get(item);
    const decoded=item instanceof ArrayBuffer ? cached?.decoded ?? decodeWav(item) : item;
    source=decoded;
    showPlayback({position:null});
    send(inspectWav());
    el('sample-editor').hidden=!source;
    el('compare-wav').hidden=!source || !name || !!mappedPath;
    el('direct-pcm-controls').hidden=!!mappedPath;
    el('kit-wave-target').hidden=!mappedPath;
    if (mappedPath) {
      const range=currentRange();
      const label=range ? note(range.low)+'–'+note(range.high) : note(kitKey);
      el('kit-wave-target').textContent=label+' · /'+mappedPath+mappedWavLabel();
    }
    if (source) {
      const length=source.samples.length-1;
      const width=canvas.width;
      peaks=cached?.peaks ?? new Int8Array(width*2);
      if (!cached) for (let x=0;x<width;x++) {
        const from=Math.floor(x*length/width),end=Math.max(from+1,Math.floor((x+1)*length/width));
        let min=127,max=-128;
        for (let i=from;i<end;i++) {min=Math.min(min,source.samples[i]);max=Math.max(max,source.samples[i]);}
        peaks.set([min,max],x*2);
      }
      if (!cached) waveCache.set(item,{decoded,peaks});
      el('drum-pan').value=settings().drumPan ?? 64;
      el('drum-pan-value').value=el('drum-pan').value;
      el('playback-rate').value=settings().playbackRate ?? 'pitched';
      el('root').disabled=el('playback-rate').value==='fixed';
      el('root').value=settings().rootKey; el('loop').checked=settings().loop;
      el('end').max=length; el('end').value=settings().loopEnd ?? length;
      el('end').min=settings().loopStart+1;
      el('start').max=Number(el('end').value)-1; el('start').value=settings().loopStart;
      draw();
    }
  }
  function select(path,displayOnly=false) {
    const channel=library.get(path);
    channelPath=channel?.type==='channel-preset' ? path : '';
    if (channelPath) path=channel.source;
    const item=path ? working(path) : reedSource;
    selectedMapping=isMapping(item) ? resolveMapping(item,working) : null;
    if (name!==path) {kitKey=undefined;rangeIndex=0;}
    name=path;
    el('sample-name').textContent=name || 'Reed';
    el('export').hidden=false;
    el('copy-preset-js').hidden=!!selectedMapping && !Object.keys(selectedMapping.keys).length;
    el('preset-js').hidden=true;
    el('preset-js').value='';
    showMapping(item);
    send({type:'sample',sample:current(),displayOnly,path:selectedPath()});
    renderFiles(displayOnly);
  }
  function renderFiles(displayOnly) {
    const path=selectedPath();
    showEditTarget();
    const files=el('files');
    const previous=new Map([...files.querySelectorAll('#preset-files > button,#sample-files > button')].map(button=>[button.dataset.path,button]));
    const picker=el('synth-preset');
    const items=[...library.keys()].filter(n=>/\.wav$/i.test(n) || (isMapping(library.get(n)) || library.get(n)?.type==='channel-preset')).sort();
    const lower=el('split-lower'),previousWav=lower.value;
    lower.replaceChildren(...items.filter(n=>library.get(n) instanceof ArrayBuffer).map(n=>new Option(n,n)));
    const preferred=[path,previousWav,'demo-bass.wav'].find(n=>library.get(n) instanceof ArrayBuffer);
    if (preferred) lower.value=preferred;
    el('create-wave-split').disabled=!lower.value;
    newSplit.disabled=newKit.disabled || !lower.value;
    const options=[];
    const counts={presets:0,samples:0};
    for (const wav of ['',...items].sort((a,b)=>compareFileNames(a || reedFileName(),b || reedFileName()))) {
      const mapping=isMapping(library.get(wav)) || library.get(wav)?.type==='channel-preset';
      const preset=wav && !mapping ? presetName(wav) : wav;
      options.push(new Option(preset || reedFileName(),wav));
      for (const path of wav && !mapping ? [wav,preset] : [preset]) {
        const parent=el(path===preset ? 'preset-files' : 'sample-files');
        const button=previous.get(path) ?? document.createElement('button');
        previous.delete(path);
        button.dataset.path=path;button.textContent=path || reedFileName();
        button.dataset.filePath=(path===preset?'/presets/':'/files/')+button.textContent;
        button.setAttribute('aria-pressed',String(selectedPath()===wav));
        button.onclick=()=>select(wav);
        const index=path===preset ? counts.presets++ : counts.samples++;
        if (parent.children[index]!==button) parent.insertBefore(button,parent.children[index] ?? null);
      }
    }
    for (const button of previous.values()) button.remove();
    picker.replaceChildren(...options);
    if (!displayOnly) selectedFile=path && !selectedMapping && !channelPath ? presetName(path) : path || ':reed';
    updateActions();
    picker.value=selectedPath();
    picker.onchange=()=>{select(picker.value);picker.blur();};
  }
  function edit(commit=true) {
    if (!source) return;
    const preset=settings();
    const patch={wav:preset.wav,loop:el('loop').checked,loopStart:el('start').valueAsNumber,loopEnd:el('end').valueAsNumber};
    if (!selectedMapping) {
      patch.adsr=Object.fromEntries(Object.entries(controls).map(([key,input])=>[key,input.valueAsNumber]));
      patch.playbackRate=el('playback-rate').value;
      patch.drumPan=el('drum-pan').valueAsNumber;
      patch.rootKey=el('root').valueAsNumber;
    }
    const updated={...preset,...patch};
    if (!valid(updated,source.samples.length-1)) return;
    el('end').min=patch.loopStart+1;
    el('start').max=patch.loopEnd-1;
    writeEdits([[editorPath || ':reed',updated]],commit);
    send({type:'settings',channelPath,settings:patch});
    draw();
    if (commit) {
      if (selectedMapping) selectedMapping=resolvePreset(selectedPath());
      if (editorPath) send({type:'sharedPresetEdited',channelPath,path:editorPath,mappingsOnly:true});
    }
  }
  function valid(data,length) {
    if (data.playbackRate!==undefined && !['pitched','fixed'].includes(data.playbackRate)) return false;
    if (data.drumPan!==undefined && (!Number.isInteger(data.drumPan) || data.drumPan<0 || data.drumPan>127)) return false;
    const adsr=data.adsr;
    if (adsr!==undefined && !Object.keys(defaultAdsr).every(key=>Number.isInteger(adsr?.[key]) && adsr[key]>=0 && adsr[key]<=255)) return false;
    return Number.isInteger(data.rootKey) && data.rootKey>=0 && data.rootKey<=127 && typeof data.loop==='boolean' &&
      Number.isInteger(data.loopStart) && data.loopStart>=0 && data.loopStart<(data.loopEnd ?? length) &&
      (data.loopEnd===undefined || (Number.isInteger(data.loopEnd) && data.loopEnd<=length));
  }
  el('playback-rate').onchange=()=>{
    el('root').disabled=el('playback-rate').value==='fixed';
    edit();
  };
  el('drum-pan').oninput=()=>{
    el('drum-pan-value').value=el('drum-pan').value;
    edit(false);
  };
  for (const id of ['drum-pan','root','loop','start','end']) el(id).onchange=()=>edit();
  let handle;
  function move(e,choose=false) {
    const rect=canvas.getBoundingClientRect();
    const length=source.samples.length-1;
    const pos=Math.round((e.clientX-rect.left)/rect.width*length);
    if (choose) {
      const start=el('start').valueAsNumber,end=el('end').valueAsNumber;
      const grip=8*length/canvas.width;
      const y=(e.clientY-rect.top)/rect.height*canvas.height;
      if (settings().loop && y<=8 && Math.abs(pos-start)<=grip) handle='start';
      else if (settings().loop && y>=canvas.height-8 && Math.abs(pos-end)<=grip) handle='end';
      else handle=Math.abs(pos-end)<Math.abs(pos-start) ? 'end' : 'start';
    }
    const field=el(handle);
    field.value=Math.max(Number(field.min),Math.min(Number(field.max),pos));
    el('loop').checked=true; edit(false);
  }
  canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);move(e,true);};
  canvas.onpointermove=e=>{if (canvas.hasPointerCapture(e.pointerId)) move(e);};
  canvas.onlostpointercapture=()=>edit();
  el('copy-preset-js').onclick=async()=>{
    const path=channelPath || (selectedMapping ? name : presetName(name));
    const note=selectedMapping ? Number(Object.keys(selectedMapping.keys)[0]) : settings().rootKey;
    const ch='CH'+(trackIndex()+1);
    const code=[
      'const pcm = await useSoundChip("mp2k");',
      'pcm.setPreset('+ch+', '+JSON.stringify('/presets/'+path)+');',
      'pcm.noteOn('+ch+', '+note+');',
      'await sleep(0.5);',
      'pcm.noteOff('+ch+', '+note+');'
    ].join('\n');
    const fallback=el('preset-js');
    try {
      await navigator.clipboard.writeText(code);
      fallback.hidden=true;
      status.textContent='Preset JavaScript copied.';
    } catch {
      fallback.value=code;fallback.hidden=false;fallback.focus();fallback.select();
      status.textContent='Copy the selected JavaScript.';
    }
  };
  el('export').onclick=()=>{
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([JSON.stringify(channelPath ? library.get(channelPath) : selectedMapping ? library.get(name) : name ? settings() : reedJson(settings()),null,2)+'\n'],{type:'application/json'}));
    a.download=channelPath || (selectedMapping ? name : presetName(name));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  };
  const input=el('import');
  input.disabled=true;
  const ready=openLibrary().then(async result=>{
    db=result;
    await new Promise((resolve,reject)=>{
      const req=db.transaction('files').objectStore('files').openCursor();
      req.onsuccess=()=>{
        const c=req.result;
        if (!c) return resolve();
        if (c.key===':session') savedSession=c.value;
        else if (c.key.startsWith(':removed:')) {library.delete(c.key.slice(9));savedFiles.delete(c.key.slice(9));}
        else if (c.key.startsWith(':draft:')) pending.set(c.key.slice(7),c.value);
        else {
          savedFiles.set(c.key,c.value);
          if (c.key===':reed') reedSettings=c.value;
          else if (!c.key.startsWith(':')) library.set(c.key,c.value);
        }
        c.continue();
      };
      req.onerror=()=>reject(req.error);
    });
  }).catch(()=>{status.textContent='Browser storage unavailable. Samples will last for this session.';})
    .finally(()=>{
      if (![...savedFiles.keys()].some(key=>key.startsWith(':song:'))) {
        const entries=Object.entries(factorySongs).map(([name,score])=>[':song:'+name,score]);
        entries.push([':selectedSong',starterCommandSong]);
        for (const [key,text] of entries) savedFiles.set(key,text);
        persist(entries);
      }
      for (const [path,data] of pending) {
        if (path===':reed') reedSettings=data;
        else if (!path.startsWith(':')) library.set(path,data);
      }
      input.disabled=newKit.disabled=false;
      select('');
    });
  input.onchange=async()=>{
    const files=[...input.files];input.value='';input.disabled=newKit.disabled=newSplit.disabled=true;
    const pending=new Map();
    let selected='';
    try {
      for (const file of files.filter(f=>/\.wav$/i.test(f.name))) {
        const buffer=await file.arrayBuffer();decodeWav(buffer);
        pending.set(file.name,buffer);
        pending.set(presetName(file.name),{version:1,wav:file.name,playbackRate:'pitched',drumPan:64,rootKey:60,loop:false,loopStart:0,adsr:{...defaultAdsr}});
        selected ||= file.name;
      }
      const mappings=[];
      let importedReed;
      for (const file of files.filter(f=>/\.json$/i.test(f.name))) {
        const data=JSON.parse(await file.text());
        if (data.type==='builtin-reed') {importedReed=readReedJson(data);continue;}
        if (isMapping(data) || data.type==='channel-preset') {
          if (/\.wav\.json$/i.test(file.name)) throw Error('Mapping name conflicts with a WAV preset');
          mappings.push([file.name,data]);continue;
        }
        const buffer=pending.get(data.wav) ?? library.get(data.wav);
        if (data.version!==1 || !(buffer instanceof ArrayBuffer) || !valid(data,decodeWav(buffer).samples.length-1))
          throw Error('Check the matching WAV, root key, loop, playback rate, drum pan and ADSR bytes (0–255)');
        const {version,wav,rootKey,loop,loopStart,loopEnd,playbackRate='pitched',drumPan=64,adsr=defaultAdsr}=data;
        pending.set(presetName(wav),{version,wav,rootKey,loop,loopStart,loopEnd,playbackRate,drumPan,adsr});selected=wav;
      }
      for (const [path,kit] of mappings) {pending.set(path,kit);selected=path;}
      for (const [path,kit] of mappings) resolveFile(kit,key=>pending.get(key) ?? library.get(key),path);
      if (!selected && !importedReed) throw Error('Choose a WAV or its preset JSON');
      if (importedReed) {reedSettings=importedReed;stage(':reed',reedSettings);}
      save(pending);select(selected);status.textContent='';
    } catch(e) {status.textContent=e.message;}
    finally {input.disabled=newKit.disabled=false;newSplit.disabled=!wavPresetChoices().length;}
  };
  const decodedFiles=new WeakMap();
  function resolvePreset(path) {
    if (typeof path!=='string') throw Error('Expected a preset JSON path');
    if (presetKey(path)===reedFileName()) return reedPreset();
    const preset=library.get(presetKey(path));
    return resolveFile(preset,key=>library.get(key),path);
  }
  function resolveFile(file,get,path) {
    if (file?.type==='channel-preset') {
      if (file.version!==1 || typeof file.source!=='string' || !file.edits || typeof file.edits!=='object' || Array.isArray(file.edits))
        throw Error('Invalid channel preset: '+path);
      const read=key=>Object.hasOwn(file.edits,key) ? file.edits[key] : get(key);
      if (get(file.source)?.type==='channel-preset') throw Error('Nested channel preset: '+path);
      if (!file.source) {
        const reed=read(':reed') ?? reedSettings;
        if (reed.wav!=='' || !valid(reed,reedSource.samples.length-1)) throw Error('Invalid channel Reed preset');
        return {...reed,...reedSource};
      }
      if (isMapping(get(file.source)) && isMapping(read(file.source))) return resolveMapping(read(file.source),read);
      const preset=read(presetName(file.source));
      if (!(get(file.source) instanceof ArrayBuffer) || preset?.wav!==file.source) throw Error('Invalid channel source: '+path);
      const sample=resolveSample(preset,get,path);
      if (!valid(preset,sample.samples.length-1)) throw Error('Invalid channel PCM settings: '+path);
      return sample;
    }
    return isMapping(file) ? resolveMapping(file,get) : resolveSample(file,get,path);
  }
  function resolveMapping(kit,get) {
    if (kit.type==='key-split') return resolveSplit(kit,path=>resolveSample(get(presetKey(path)),get,path));
    if (kit.version!==1 || !kit.keys || typeof kit.keys!=='object' || Array.isArray(kit.keys)) throw Error('Invalid drum kit keys');
    const keys={};
    for (const [key,entry] of Object.entries(kit.keys)) {
      if (!/^(0|[1-9]\d{0,2})$/.test(key) || Number(key)>127 ||
          !Number.isInteger(entry?.playKey) || entry.playKey<0 || entry.playKey>127)
        throw Error('Expected a MIDI key and playKey');
      if (entry.drumPan!==undefined && (typeof entry.preset!=='string' || !Number.isInteger(entry.drumPan) || entry.drumPan<0 || entry.drumPan>127))
        throw Error('Expected PCM drum pan from 0 to 127');
      let sample;
      if (entry.wave!==undefined) sample=resolveWave(entry);
      else if (entry.square!==undefined) sample=resolveSquare(entry);
      else if (entry.noiseWidth!==undefined) {
        const adsr=entry.adsr ?? squareAdsr;
        if (entry.preset!==undefined || ![7,15].includes(entry.noiseWidth) || !validSquareAdsr(adsr))
          throw Error('Expected Noise width 7 or 15 and PSG ADSR');
        sample={type:'noise',width:entry.noiseWidth,adsr:{...adsr}};
      } else {
        if (typeof entry.preset!=='string') throw Error('Expected a WAV preset path');
        sample=resolveSample(get(presetKey(entry.preset)),get,entry.preset);
        if (entry.drumPan!==undefined) sample.drumPan=entry.drumPan;
      }
      keys[key]={playKey:entry.playKey,sample};
    }
    return {type:'drum-kit',keys};
  }
  function resolveSample(preset,get,path) {
    const buffer=get(preset?.wav);
    if (!(buffer instanceof ArrayBuffer)) throw Error('Preset not found in Files: '+path);
    let decoded=decodedFiles.get(buffer);
    if (!decoded) {
      decoded=decodeWav(buffer);
      decodedFiles.set(buffer,decoded);
    }
    return {...preset,...decoded};
  }
  function createSplit(path,lower,boundary,upper) {
    const split={version:1,type:'key-split',ranges:[
      {low:0,high:boundary-1,preset:'/'+lower},
      {low:boundary,high:127,...upper}
    ]};
    resolveMapping(split,key=>library.get(key));
    save([[path,split]]);
    rangeIndex=0;
    select(path);
  }
  function createWaveSplit(points,adsr) {
    let path='pcm-wave-split.json';
    for (let i=2;library.has(path);i++) path='pcm-wave-split-'+i+'.json';
    createSplit(path,presetName(el('split-lower').value),60,{wave:[...points],adsr:{...adsr}});
  }
  function validateLibrary(entries,selected) {
    for (const [path,item] of entries) {
      if (item instanceof ArrayBuffer) {
        const length=decodeWav(item).samples.length-1;
        const preset=entries.get(presetName(path));
        if (preset?.version!==1 || preset.wav!==path || !valid(preset,length))
          throw Error('Invalid or missing preset for '+path);
      } else if (isMapping(item) || item?.type==='channel-preset') {
        resolveFile(item,key=>entries.get(key),path);
      } else if (path!==presetName(item?.wav) || !(entries.get(item.wav) instanceof ArrayBuffer)) {
        throw Error('Missing matching WAV for '+path);
      }
    }
    if (selected && !(entries.get(selected) instanceof ArrayBuffer) && !isMapping(entries.get(selected)) && entries.get(selected)?.type!=='channel-preset')
      throw Error('Missing selected instrument');
  }

  async function replace(entries,session) {
    validateLibrary(entries,session.selected);
    const reed=session.reed ?? factoryReed;
    if (reed.wav!=='' || !valid(reed,reedSource.samples.length-1)) throw Error('Invalid Reed preset');
    for (const item of [...(session.assignments ?? []),...Object.values(session.programs ?? {})]) {
      if (item?.path && !(entries.get(item.path) instanceof ArrayBuffer) && !isMapping(entries.get(item.path)) && entries.get(item.path)?.type!=='channel-preset')
        throw Error('Missing assigned instrument: '+item.path);
    }
    if (db) await new Promise((resolve,reject)=>{
      const tx=db.transaction('files','readwrite'), store=tx.objectStore('files');
      tx.oncomplete=resolve; tx.onabort=()=>reject(tx.error);
      store.clear();
      for (const key of demoFiles().keys()) if (!entries.has(key)) store.put(true,':removed:'+key);
      for (const [path,data] of entries) store.put(data,path);
      for (const [name,text] of Object.entries(session.songs ?? factorySongs)) store.put(text,':song:'+name);
      store.put(session.selectedSong ?? (session.songs ? firstSong : starterCommandSong),':selectedSong');
      store.put(session,':session');store.put(reed,':reed');
    });
    savedSession=session;
    savedFiles.clear();pending.clear();
    for (const [name,text] of Object.entries(session.songs ?? factorySongs)) savedFiles.set(':song:'+name,text);
    savedFiles.set(':selectedSong',session.selectedSong ?? (session.songs ? firstSong : starterCommandSong));
    for (const [path,data] of entries) savedFiles.set(path,data);
    savedFiles.set(':reed',reed);
    reedSettings=reed;
    library.clear();
    for (const [path,data] of entries) library.set(path,data);
    select(session.selected);
  }
  function inspectWav() {
    const range=currentRange();
    const key=currentKitEntry()?.preset ? Number(kitKey) : undefined;
    return {type:'inspectWav',wav:source ? settings().wav : undefined,low:range?.low ?? key,high:range?.high ?? key};
  }
  function showPlayback({wav,position,stage,level,playbackRate,track,slot,key,playKey,hz}) {
    const active=source && wav===settings().wav && position!==null;
    const summary=active ? 'CH'+(track+1)+' · Voice '+(slot+1)+' · '+note(key)+
      (playKey===key ? '' : ' → '+note(playKey))+' · '+(wav || 'Reed')+' · '+playbackRate+
      ' · '+hz.toFixed(2)+' Hz read rate' : 'Idle';
    const label=el('wave-voice');
    if (label.textContent!==summary) label.textContent=summary;
    const marker=el('playhead');
    marker.hidden=!active;
    if (active) marker.style.left=Math.min(100,100*position/(source.samples.length-1))+'%';
    const value=active ? level : 0;
    el('voice-rate').textContent=active ? playbackRate : '';
    el('envelope-stage').textContent=active ? stage : 'idle';
    el('envelope-meter').value=value;
    el('envelope-value').textContent=value;
  }
  return {reedFileName,reedJson,readReedJson,current,inspectWav,usesPreset,createWaveSplit,reedPreset,reedSettings:()=>savedFiles.get(':reed'),
    fileContents(path) {
      const key=presetKey(path);
      if (path==='/presets/'+reedFileName()) return reedJson(reedSettings);
      return library.get(path.startsWith('/files/') ? path.slice(7) : key);
    },
    storedVoices:()=>savedFiles.get(':voices'),
    layout:()=>savedFiles.get(':layout'),
    updateWorkspace(entries=[],removed=[]) {
      for (const key of removed) {pending.delete(key);savedFiles.delete(key);}
      for (const [key,data] of entries) {pending.delete(key);savedFiles.set(key,data);}
      persist(entries,[...removed,...[...removed,...entries.map(([key])=>key)].map(key=>':draft:'+key)]);
      updateActions();
    },
    editAsset(action,path,dest,inUse) {
      const leaf=path.split('/').pop();
      const preset=path.startsWith('/presets/');
      const reed=preset && leaf===reedFileName();
      const key=preset && library.get(leaf)?.wav ? library.get(leaf).wav : leaf;
      const sample=library.get(key) instanceof ArrayBuffer;
      const source=reed?'':key;
      const adding=action==='new' || action==='duplicate';
      const entries=[],removed=[];
      if (action!=='delete' && (library.has(dest) || dest===reedFileName())) throw Error('Name already exists');
      if (action==='new' || (action==='duplicate' && (reed || (sample && preset)))) {
        const origin=action==='new'?selectedPath():source;
        const selected=library.get(origin);
        const data=selected?.type==='channel-preset'?structuredClone(selected):{
          version:1,type:'channel-preset',source:origin,
          edits:!origin?{':reed':structuredClone(reedSettings)}:
            {[isMapping(selected)?origin:presetName(origin)]:structuredClone(isMapping(selected)?selected:library.get(presetName(origin)))}
        };
        entries.push([dest,data]);
      } else {
        if (!adding && (reed || (sample && preset))) throw Error('Manage the matching WAV in samples/');
        if (!adding && inUse(key)) throw Error('This instrument is assigned to a channel or Voice Group');
        if (action!=='delete') {
          entries.push([dest,structuredClone(library.get(key))]);
          if (sample) {
            if (library.has(presetName(dest))) throw Error('Matching preset already exists');
            entries.push([presetName(dest),{...library.get(presetName(key)),wav:dest}]);
          }
        }
        if (!adding) removed.push(key,...(sample?[presetName(key)]:[]));
      }
      const next=new Map(library);
      for (const key of removed) next.delete(key);
      for (const [key,value] of entries) next.set(key,value);
      validateLibrary(next,'');
      if (!adding && savedSession?.selected===key) {
        savedSession={...savedSession,selected:dest ?? ''};
      }
      for (const key of removed) {library.delete(key);savedFiles.delete(key);pending.delete(key);}
      for (const [key,value] of entries) {library.set(key,value);savedFiles.set(key,value);}
      persist([...entries,...removed.map(key=>[':removed:'+key,true]),...(savedSession?[[':session',savedSession]]:[])],
        [...removed,...removed.map(key=>':draft:'+key),...entries.map(([key])=>':removed:'+key)]);
      if (action==='new') select(dest);
      else select(removed.includes(selectedPath())?(dest ?? ''):selectedPath(),true);
    },
    selectFile,stage,
    songs:()=>[...savedFiles].filter(([k])=>k.startsWith(':song:')).map(([k,v])=>[k.slice(6),v]).sort(([a],[b])=>compareFileNames(a,b)),
    songText:name=>pending.get(':song:'+name) ?? savedFiles.get(':song:'+name),
    createSong(name,text) {savedFiles.set(':song:'+name,text);persist([[':song:'+name,text]]);},
    selectedSong:()=>savedFiles.get(':selectedSong') ?? firstSong,
    selectSong(name) {savedFiles.set(':selectedSong',name);persist([[':selectedSong',name]]);selectFile(':song:'+name);},
    savedScript:(id,fallback)=>savedFiles.get(':js:'+id) ?? fallback,
    workingScript:(id,fallback)=>pending.get(':js:'+id) ?? savedFiles.get(':js:'+id) ?? fallback,
    initScript:(id,data)=>{if (!savedFiles.has(':js:'+id)) savedFiles.set(':js:'+id,data);},resolvePreset,ready,replace,select,showPlayback,
    entries:()=>[...savedFiles].filter(([path])=>!path.startsWith(':')),selected:selectedPath,showEditTarget,session:()=>savedSession};

}
