import {renderFileTree} from '../playground/playground_file_tree.js';
import {createSynthProject,synthStatePath,isSynthTonePath,isSynthStatePath,isPsgPresetPath,isPcmPresetPath} from './synth_project.js?v=fm-channel-presets-1';
import {isPsgPreset} from './synth_psg_preset.js?v=psg-envelope-1';
import {isPcmPreset} from './synth_pcm.js?v=pcm-live-draw-1';
import {createVirtualFileSystem,isCheckpointPath} from '../js/tetorica_virtual_files/filesystem.js';
import {createCddaWavTrackSource,parseCddaTrackManifest} from '../js/cdda_source.js';
import {createToneRecovery, parseToneRecovery} from './synth_recovery.js?v=fm-channel-presets-1';
import {openSynthDraftStore} from './synth_draft_store.js?v=draft-reconnect-1';
import {addDacPwmDemo} from './synth_dac_pwm_demo.js';
import {addFmCodeExamples} from './synth_code_examples.js?v=megacd-cdda-1';

const basename = path => path.split('/').pop();
const dirname = path => path.slice(0, path.lastIndexOf('/')) || '/';
const inside = (path, directory) => path === directory || path?.startsWith(directory + '/');
const RECOVERY_KEY = 'tetorica-fm2612-synth-pending-tone';
const kindOfPath=path=>isPcmPresetPath(path)?'pcm':isPsgPresetPath(path)?'psg':'fm';
const kindOfPreset=preset=>isPcmPreset(preset)?'pcm':isPsgPreset(preset)?'psg':'fm';
const validKind=kind=>{if(!['fm','psg','pcm'].includes(kind))throw Error('Invalid instrument editor kind');return kind;};
const extensionForKind=kind=>kind==='pcm'?'.pcm.json':kind==='psg'?'.psg.json':'.vgi';
const toneExtension=path=>String(path).match(/\.(?:fm|psg|pcm)\.json$|\.(?:tfi|vgi)$/i)?.[0].toLowerCase();
const isCodePath=path=>/\.m?js$/i.test(String(path))&&!String(path).split('/').includes('.git')&&!isCheckpointPath(path);
const newWorkspaceId = () => globalThis.crypto?.randomUUID?.() || `synth-${Date.now()}-${Math.random().toString(36).slice(2)}`;

export function channelPresetPath(kind,target){
  const name=target==='synth'?'auto':kind==='psg'?(target===3?'noise':'tone'+(target+1)):'ch'+(target+1);
  return '/presets/'+name+'.'+kind+'.json';
}

export function setupSynthFiles({project,getPreset,getPresetId,applyPlayingChannelPreset=()=>false,applyPreset,applySnapshot,onSaved,onListChanged,onWorkspaceReplaced,onBeforeWorkspaceReplace=async()=>{},onApplySaved=async()=>{},onAutoApplyChanged=async()=>{},getDefaultPreset=()=>null,
  getPresetTarget=()=>null,getBuiltin=()=>null,applyChannel=async()=>{},validateTarget=()=>{},selectAuto=()=>{},
  getEditorKind=()=> 'fm',setEditorKind=()=>{},getDefaultPresetId=()=> 'one-op-basic',getPresetKind=()=>null,isObserving=()=>false,
  canEditObservation=()=>false,canEditPsgObservation=()=>false,canEditPcmObservation=()=>false,canEditPcmSample=()=>false,canLoadWhileObserving=()=>false,isChipModeLocked=()=>false,stopAllNotes,setStatus}) {
  const byId = id => document.getElementById(id);
  const captureFormat = byId('synthFmCaptureFormat');
  const captureFormatKey = 'tetorica-fm2612-synth-fm-capture-format';
  captureFormat.value = 'fm.json';
  try {
    const saved = localStorage.getItem(captureFormatKey);
    if (['tfi','vgi','fm.json'].includes(saved)) captureFormat.value = saved;
  } catch {}
  captureFormat.addEventListener('change', () => {
    try { localStorage.setItem(captureFormatKey,captureFormat.value); } catch {}
    captureFormat.blur();
  });
  const protect = byId('synthProtectFmPresets');
  const protectionKey = 'tetorica-fm2612-synth-protect-fm-presets';
  if (protect) {
    try { protect.checked = localStorage.getItem(protectionKey) !== 'off'; } catch {}
    protect.addEventListener('change', () => {
      try { localStorage.setItem(protectionKey,protect.checked?'on':'off'); } catch {}
    });
  }
  const panel = byId('synthFilesPanel'), tree = byId('synthFilesTree');
  const toggle = byId('synthFilesToggle'), workspace = byId('synthWorkspace');
  const nameDialog = byId('synthFileNameDialog'), nameInput = byId('synthFileNameInput');
  const syncButton = byId('synthFileSaveButton'), revertButton = byId('synthFileRevertButton');
  const announcement = byId('synthSyncAnnouncement');
  const menu = byId('synthFileContextMenu');
  const make = (tag,id,text) => {const node=document.createElement(tag);if(id)node.id=id;if(text)node.textContent=text;return node;};
  const newCassetteDialog=make('dialog','synthNewCassetteDialog');
  newCassetteDialog.className='synth-file-dialog';
  newCassetteDialog.setAttribute('aria-labelledby','synthNewCassetteTitle');
  const newCassetteTitle=make('h2','synthNewCassetteTitle','Create a new Cassette?');
  const newCassetteDescription=make('p',null,'This replaces the current browser project and stops its performance. The new Cassette contains default sounds, starter Code and examples. Code will not run automatically. You can restore the previous project with Files Undo.');
  const newCassetteError=make('p','synthNewCassetteError');newCassetteError.hidden=true;newCassetteError.setAttribute('role','alert');
  const newCassetteActions=make('div');newCassetteActions.className='synth-file-dialog-actions';
  const newCassetteCancel=make('button','synthNewCassetteCancel','Cancel');
  const newCassetteExport=make('button','synthNewCassetteExport','Export current & create');
  const newCassetteCreate=make('button','synthNewCassetteCreate','Create without export');
  for(const button of [newCassetteCancel,newCassetteExport,newCassetteCreate]){button.type='button';button.className='toolbar-button';}
  newCassetteActions.append(newCassetteCancel,newCassetteExport,newCassetteCreate);
  newCassetteDialog.append(newCassetteTitle,newCassetteDescription,newCassetteError,newCassetteActions);document.body.append(newCassetteDialog);
  const expanded = new Map([['/presets', true]]);
  const history = [];
  let activeTonePath = null, selectedPath = null, dirty = false;
  let busy = true, importGeneration = 0, visibilityTouched = false, draftLoaded = false;
  let basePresetId = getPresetId(), basePreset = structuredClone(getPreset());
  let editorKind=validKind(getEditorKind());
  const editorContexts=new Map(),savedEditorPresets=new Map();
  for(const kind of ['fm','psg','pcm']){const preset=getDefaultPreset(kind);if(preset)savedEditorPresets.set(kind,structuredClone(preset));}
  savedEditorPresets.set(editorKind,structuredClone(getPreset()));
  let draftStore = null, saveTimer = null, restoring = false;
  let renderedFiles = null;
  let syncFeedback = null, syncFeedbackTimer = null;
  let workspaceId = newWorkspaceId(), generation = 0, pendingTone = null;
  let unprotectedChanges = false, recoveryWarningShown = false;
  let codeControls=null,savedCodeState=null;

  function editorContext() {
    return {activeTonePath,preset:structuredClone(getPreset()),presetId:getPresetId(),basePresetId,basePreset:structuredClone(basePreset),dirty};
  }
  function rememberEditor() {editorContexts.set(editorKind,editorContext());}
  function savedEditors() {rememberEditor();return Object.fromEntries([...editorContexts].map(([kind,value])=>[kind,structuredClone(value)]));}
  function validateEditorContext(value,kind) {
    validKind(kind);
    if(!value||typeof value!=='object'||typeof value.presetId!=='string'||typeof value.basePresetId!=='string'||typeof value.dirty!=='boolean')throw Error('Invalid saved editor context');
    for(const preset of [value.preset,value.basePreset]) {
      if(!preset||kindOfPreset(preset)!==kind)throw Error('Saved instrument belongs to a different editor');
      createSynthProject().createTone(preset,'Editor validation');
    }
    const next=structuredClone(value),path=next.activeTonePath;
    if(path!==null&&(typeof path!=='string'||!isSynthTonePath(path)||kindOfPath(path)!==kind))throw Error('Invalid saved editor instrument path');
    if(path&&!project.fs.has(path)) {next.activeTonePath=null;next.presetId='custom';}
    else if(path)project.readTone(path);
    if(next.presetId.startsWith('vfs:')&&next.presetId!=='vfs:'+next.activeTonePath)throw Error('Saved editor points at a different instrument');
    return next;
  }
  function activateEditor(kind,restoreSound=true) {
    validKind(kind);
    if(kind===editorKind)return;
    rememberEditor();
    const saved=editorContexts.has(kind)?validateEditorContext(editorContexts.get(kind),kind):null;
    editorKind=kind;setEditorKind(kind);
    activeTonePath=saved?.activeTonePath??null;dirty=saved?.dirty??false;
    if(saved) {
      basePresetId=saved.basePresetId;basePreset=structuredClone(saved.basePreset);
      if(restoreSound)applySnapshot(saved.preset,saved.presetId,{restoreEditor:true});
    } else setBaseline();
    selectedPath=activeTonePath||project.selectedPath;
    if(activeTonePath)reveal(activeTonePath);
  }
  function remapEditors(source,destination=null) {
    for(const value of editorContexts.values()) {
      if(!inside(value.activeTonePath,source))continue;
      if(destination) {
        const old=value.activeTonePath;value.activeTonePath=destination+old.slice(source.length);
        for(const key of ['presetId','basePresetId'])if(value[key]==='vfs:'+old)value[key]='vfs:'+value.activeTonePath;
      } else {value.activeTonePath=null;value.presetId='custom';value.dirty=false;}
    }
  }

  // The full Cassette stays in IndexedDB. Only the edited tone and its original
  // saved version go into a small synchronous journal, protecting the last knob
  // movement even when navigation aborts an IndexedDB transaction.
  function protectCurrentTone() {
    generation++;
    unprotectedChanges = true;
    try {
      pendingTone = createToneRecovery(project, activeTonePath, workspaceId, generation);
      localStorage.setItem(RECOVERY_KEY, pendingTone);
      unprotectedChanges = false;
    } catch (error) {
      if (!recoveryWarningShown) {
        recoveryWarningShown = true;
        setStatus(`Immediate recovery unavailable: ${error.message}. Keep this page open until the local draft is recorded, or Export Cassette.`);
      }
      void remember(true).catch(report);
    }
  }

  async function writeDraft() {
    const savedWorkspace=workspaceId,savedGeneration=generation,savedPending=pendingTone;
    await draftStore.save({project:project.snapshot(),activeTonePath,editorKind,editorContexts:savedEditors(),savedEditorPresets:Object.fromEntries(savedEditorPresets),codeState:codeControls?.captureState?.()??savedCodeState,filesVisible:!panel.hidden,workspaceId:savedWorkspace,generation:savedGeneration});
    if(workspaceId===savedWorkspace&&generation===savedGeneration&&pendingTone===savedPending) {
      unprotectedChanges=false;
      if(savedPending) {
        try{if(localStorage.getItem(RECOVERY_KEY)===savedPending)localStorage.removeItem(RECOVERY_KEY);}catch{}
        pendingTone=null;
      }
      updateButtons();
    }
    return true;
  }
  function remember(immediate=false) {
    if (restoring || !draftLoaded || !draftStore) return Promise.resolve(false);
    clearTimeout(saveTimer);
    if(immediate){saveTimer=null;return writeDraft();}
    saveTimer = setTimeout(() => {
      saveTimer = null;
      void writeDraft().catch(error=>setStatus(`Could not save the local draft: ${error.message}. Export Cassette to keep this project.`));
    }, 500);
    return Promise.resolve(true);
  }

  function capture() {
    return {project:project.snapshot(),activeTonePath,selectedPath,preset:structuredClone(getPreset()),presetId:getPresetId(),basePresetId,basePreset:structuredClone(basePreset),dirty,editorKind,editorContexts:savedEditors(),savedEditorPresets:Object.fromEntries(savedEditorPresets),codeState:codeControls?.captureState?.()??savedCodeState};
  }
  function pushUndo(snapshot = capture()) {
    history.push(snapshot);
    if (history.length > 20) history.shift();
    const size = item => item.project.files.reduce((sum,file)=>sum+(typeof file.data==='string'?file.data.length*2:file.data.byteLength),0);
    while(history.length>1&&history.reduce((sum,item)=>sum+size(item),0)>32*1024*1024)history.shift();
  }
  function setBaseline() {basePresetId=getPresetId();basePreset=structuredClone(getPreset());}
  function reveal(path) {
    let directory = dirname(path);
    while (directory !== '/') {expanded.set(directory, true); directory = dirname(directory);}
  }
  function report(error) {setStatus(`File operation failed: ${error.message}`);}
  function closeMenu() {menu.hidden = true;}
  function currentFilePath(){
    return selectedPath&&(project.fs.has(selectedPath)||project.savedFs.has(selectedPath))?selectedPath:
      codeControls?.isCodeMode?.()?codeControls.activePath:activeTonePath;
  }
  function getSavedEditorPreset(kind=editorKind){
    const active=kind===editorKind?activeTonePath:editorContexts.get(kind)?.activeTonePath,path=active?project.getSavedPath(active):null;
    if(path&&project.savedFs.has(path))return structuredClone(project.readTone(path,{version:'saved'}).preset);
    const preset=savedEditorPresets.get(kind)??getDefaultPreset(kind);return preset?structuredClone(preset):null;
  }
  function rememberSavedPresets(){for(const kind of ['fm','psg','pcm']){const preset=getSavedEditorPreset(kind);if(preset)savedEditorPresets.set(kind,preset);}}
  async function notifySaved(paths,options={}){rememberSavedPresets();await onApplySaved({paths,all:false,auto:false,...options});}
  function clearSyncFeedback() {
    clearTimeout(syncFeedbackTimer);syncFeedbackTimer=null;syncFeedback=null;
    syncButton.textContent='Save';delete syncButton.dataset.feedback;
  }
  function showSyncFeedback(path) {
    clearSyncFeedback();syncFeedback={path,revision:path?project.fs.getRevision(path):null};
    syncButton.textContent='✓ Saved';syncButton.dataset.feedback='success';
    announcement.textContent=`Saved ${path||'all files'}.`;syncFeedbackTimer=setTimeout(clearSyncFeedback,1800);
  }
  function updateButtons() {
    const readOnly=isObserving(),path=currentFilePath(),modified=Boolean(path&&project.isFileModified(path));
    if(syncFeedback&&(syncFeedback.path!==path||path&&syncFeedback.revision!==project.fs.getRevision(path)))clearSyncFeedback();
    syncButton.disabled=busy||!path;syncButton.textContent=syncFeedback?'✓ Saved':'Save';
    syncButton.title='Save the selected file (Ctrl/Cmd+S)';revertButton.hidden=false;
    revertButton.disabled=busy||!path||!modified;revertButton.textContent='Discard';revertButton.title='Discard changes to the selected file';
    if(byId('synthFileSaveAllButton'))byId('synthFileSaveAllButton').disabled=busy||!project.getDirtyPaths().length;
    if(byId('synthAutoApplyToggle')){byId('synthAutoApplyToggle').checked=project.autoApply;byId('synthAutoApplyToggle').disabled=busy;}
    if(byId('synthFileDirty')){byId('synthFileDirty').textContent='';byId('synthFileDirty').title='';}
    byId('synthActiveFilePath').hidden=Boolean(draftLoaded&&path&&/\.js$/i.test(path));
    byId('synthActiveFilePath').textContent=!draftLoaded?'Restoring local project…':path||'Built-in instrument';
    byId('synthFileUndoButton').disabled=busy||!history.length;
    document.querySelector('.synth-editor').setAttribute('aria-busy', String(busy));
    for (const id of ['commonControls','operatorControls']) byId(id).inert = busy || readOnly&&!canEditObservation();
    byId('channel3SpecialControls').inert=busy||readOnly||isChipModeLocked();
    if(byId('synthPsgSettings'))byId('synthPsgSettings').inert=busy||readOnly&&!canEditPsgObservation();
    if(byId('synthPsgPresetSelect'))byId('synthPsgPresetSelect').disabled=busy||readOnly&&!canLoadWhileObserving()&&!canEditPsgObservation();
    if(byId('synthPcmSettings'))byId('synthPcmSettings').inert=busy||readOnly&&!canEditPcmObservation();
    if(byId('synthPcmCanvas'))byId('synthPcmCanvas').inert=busy||readOnly&&!canEditPcmSample();
    if(byId('synthPcmEditModeControls'))byId('synthPcmEditModeControls').inert=busy||readOnly&&!canEditPcmSample();
    if(byId('synthPcmPresetSelect'))byId('synthPcmPresetSelect').disabled=busy||readOnly&&!canLoadWhileObserving();
    for (const id of ['synthFileDuplicateButton','synthFileRenameButton','synthFileDeleteButton']) {
      byId(id).disabled = busy || !selectedPath || selectedPath === '/';
    }
    byId('synthFileNewButton').disabled = busy || readOnly;
    byId('synthFileNewFolderButton').disabled = busy;
    if(byId('synthFileNewCodeButton'))byId('synthFileNewCodeButton').disabled=busy;
    byId('importPresetButton').disabled=busy;
    byId('importCassetteButton').disabled=busy;
    byId('exportCassetteButton').disabled=busy;
    if(byId('newCassetteButton'))byId('newCassetteButton').disabled=busy;
    newCassetteCancel.disabled=newCassetteExport.disabled=newCassetteCreate.disabled=busy;
    byId('presetSelect').disabled=busy||readOnly&&!canLoadWhileObserving()&&!canEditObservation();
    codeControls?.setBusy?.(busy);
  }
  function updateVisibility() {
    workspace.classList.toggle('has-files',!panel.hidden);
    document.body.classList.toggle('synth-files-open',!panel.hidden);
    toggle.setAttribute('aria-expanded',String(!panel.hidden));
    toggle.classList.toggle('is-selected',!panel.hidden);
  }
  function setVisible(visible,{persist=true}={}) {
    visibilityTouched=true;panel.hidden=!visible;updateVisibility();
    if(persist)remember();
    return !panel.hidden;
  }
  function render() {
    document.body.classList.toggle('synth-files-open',!panel.hidden);
    if (selectedPath && !project.fs.has(selectedPath) && !project.fs.listDirectories().includes(selectedPath)) selectedPath = activeTonePath;
    const entries=project.listEntries().filter(entry=>entry.path!=='/'&&!entry.path.split('/').includes('.git')&&!isCheckpointPath(entry.path)&&!isSynthStatePath(entry.path));
    // Knob edits change contents, not file names. Keep the tree and preset
    // options intact while dragging; rebuild only for structural changes.
    const revision=JSON.stringify(entries.map(entry=>[entry.path,entry.type]));
    if(revision!==renderedFiles){
      renderFileTree(tree, entries, {
      selectedPath, expanded,
      onOpen: path => void selectFile(path),
      onTransfer: (source, destination, copy) => void transfer(source, destination, copy),
      onImport: (files, directory) => {
        if(files.length===1&&/\.cassette\.zip$/i.test(files[0].name))void importCassette(files[0]);
        else void importInstruments(files,directory||'/');
      },
      });
      renderedFiles=revision;
      onListChanged();
    }else{
      for(const item of tree.querySelectorAll('[data-file-path]')){
        item.setAttribute('aria-current',String(item.dataset.filePath===selectedPath));
        if(item.tagName==='SUMMARY'&&expanded.has(item.dataset.filePath))item.parentElement.open=expanded.get(item.dataset.filePath);
      }
    }
    for(const item of tree.querySelectorAll('button[data-file-path]')){
      const path=item.dataset.filePath,changed=project.isFileModified(path),old=item.querySelector('.synth-file-unsaved');
      if(changed&&!old){const dot=document.createElement('span');dot.className='synth-file-unsaved';dot.textContent=' ●';dot.setAttribute('aria-label','Unsaved changes');item.append(dot);}
      else if(!changed&&old)old.remove();
      item.dataset.unsaved=String(changed);
    }
    byId('synthCassetteName').textContent = project.cassetteName + '.cassette.zip';
    updateButtons();
  }

  function askName(title, initial, validate) {
    stopAllNotes();
    byId('synthFileNameTitle').textContent = title;
    byId('synthFileNameError').textContent = '';
    nameInput.value = initial;
    nameDialog.returnValue = '';
    nameDialog.showModal();
    nameInput.focus();
    nameInput.select();
    return new Promise(resolve => {
      const finish = value => {nameDialog.close(); cleanup(); document.activeElement?.blur?.(); resolve(value);};
      const cancel = () => finish(null);
      const confirm = () => {
        const value = nameInput.value.trim();
        try {validate?.(value); finish(value);}
        catch (error) {byId('synthFileNameError').textContent = error.message; nameInput.focus();}
      };
      const key = event => {if (event.key === 'Enter') {event.preventDefault(); confirm();}};
      const escape = event => {event.preventDefault(); cancel();};
      const cleanup = () => {
        nameDialog.querySelector('[data-file-name-confirm]').removeEventListener('click', confirm);
        nameDialog.querySelector('[data-file-name-cancel]').removeEventListener('click', cancel);
        nameInput.removeEventListener('keydown', key);
        nameDialog.removeEventListener('cancel', escape);
      };
      nameDialog.querySelector('[data-file-name-confirm]').addEventListener('click', confirm);
      nameDialog.querySelector('[data-file-name-cancel]').addEventListener('click', cancel);
      nameInput.addEventListener('keydown', key);
      nameDialog.addEventListener('cancel', escape);
    });
  }
  function validName(value) {
    if (!value || value === '.' || value === '..' || /[\\/\x00-\x1f:*?"<>|]/.test(value)) throw Error('Enter a name without a folder path or reserved characters.');
    if(value==='.git')throw Error('That name is reserved for Git data.');
  }
  function validateDestination(directory, value) {
    validName(value);
    if(directory==='/'&&value==='.tet.ss')throw Error('That name is reserved for file checkpoints.');
    if(directory==='/'&&['metadata.json','cassette.metadata.js'].includes(value))throw Error('That name is reserved for Cassette metadata.');
    const path = `${directory === '/' ? '' : directory}/${value}`;
    if (project.fs.has(path) || project.fs.listDirectories().includes(path)) throw Error('That name already exists in this folder.');
    return path;
  }
  function ensureTonePath() {
    if(getEditorKind()!==editorKind||kindOfPreset(getPreset())!==editorKind||kindOfPreset(basePreset)!==editorKind||
      activeTonePath&&kindOfPath(activeTonePath)!==editorKind)throw Error('Instrument editor and active file differ; open the instrument again before saving.');
    if (editorKind==='fm' && protect?.checked) return channelPresetPath(editorKind,'synth');
    if (activeTonePath) return activeTonePath;
    const name = String(basePresetId || 'Instrument').replace(/^vfs:/, '').split('/').pop()
      .replace(/\.(?:fm|psg|pcm)\.json$|\.(?:tfi|vgi)$/i, '').replace(/[^\p{L}\p{N}._ -]/gu, '_') || 'Instrument';
    const path = project.uniquePath('/presets/' + name + extensionForKind(editorKind));
    project.writeTone(path, basePreset, {overwrite:false, baselinePreset:basePreset});
    activeTonePath = selectedPath = path;
    onSaved(path); reveal(path);
    return path;
  }
  function persistCurrentTone() {
    if (!dirty) return true;
    try {
      const path = ensureTonePath();
      project.writeTone(path, getPreset(), {baselinePreset:basePreset});
      dirty = false; activeTonePath = selectedPath = path; codeControls?.reloadFile?.(path); reveal(path); onSaved(path);
      protectCurrentTone();
      render(); remember();
      return true;
    } catch (error) {report(error); updateButtons(); return false;}
  }
  function saveChannelEdit(channel,preset,kind='fm') {
    if (busy || !draftLoaded) return;
    const path = kind!=='fm'||protect?.checked||!activeTonePath||editorKind!=='fm'
      ? channelPresetPath(kind,channel) : activeTonePath;
    try {
      project.writeTone(path,preset,{select:false});codeControls?.reloadFile?.(path);
      selectedPath=path;
      generation++;
      reveal(path);render();remember();
    } catch(error) { report(error); }
  }
  async function flushEdits() {
    if(await codeControls?.flush?.()===false)return false;
    if (!persistCurrentTone()) return false;
    // Do not replace tone A's recovery journal with tone B until A is durable.
    if ((pendingTone || unprotectedChanges) && !await remember(true)) {
      throw Error('Local draft storage is unavailable. Export Cassette before leaving the current instrument.');
    }
    return true;
  }

  async function saveCurrent(all=false){
    clearSyncFeedback();
    if(await codeControls?.flush?.({persist:false})===false){setStatus('File save was not completed.');return false;}
    if(!persistCurrentTone())return false;
    const path=currentFilePath();if(!all&&!path)return false;
    const before=capture(),paths=all?project.saveAll():project.saveFiles([path]);pushUndo(before);
    if(activeTonePath&&(paths.includes(activeTonePath)||paths.includes(synthStatePath(activeTonePath)))){setBaseline();protectCurrentTone();}
    if(codeControls?.activePath&&paths.includes(codeControls.activePath))await codeControls.flush({persist:false});
    await notifySaved(paths,{all});
    let durable=false,error=null;
    try{durable=await remember(true);}catch(reason){error=reason;}
    render();showSyncFeedback(all?null:path);
    setStatus(`Saved ${all?'all files':path}.${durable?'':` Local draft ${error?'failed: '+error.message:'unavailable'}. Export Cassette to keep this project.`}`);
    return true;
  }
  async function discardCurrent(){
    clearSyncFeedback();if(await codeControls?.flush?.({persist:false})===false||!persistCurrentTone())return false;
    const path=currentFilePath();if(!path||!project.isFileModified(path))return false;
    const before=capture(),restorePath=project.getSavedPath?.(path)??path,paths=project.discardFiles([path]);pushUndo(before);
    if(restorePath!==path){remapEditors(path,restorePath);codeControls?.pathChanged?.(path,restorePath);}
    if(activeTonePath===path){
      activeTonePath=project.fs.has(restorePath)?restorePath:null;dirty=false;
      if(activeTonePath){applySnapshot(project.readTone(activeTonePath).preset,'vfs:'+activeTonePath,{restoreEditor:true});onSaved(activeTonePath);}else applySnapshot(getSavedEditorPreset(editorKind),getDefaultPresetId(editorKind),{restoreEditor:true});
      setBaseline();
      if(activeTonePath)protectCurrentTone();
      else{try{if(localStorage.getItem(RECOVERY_KEY)===pendingTone)localStorage.removeItem(RECOVERY_KEY);}catch{}pendingTone=null;}
    }
    selectedPath=project.fs.has(restorePath)?restorePath:activeTonePath;
    await codeControls?.reloadFile?.(codeControls.activePath);
    render();await remember(true);setStatus(`Discarded changes to ${path}.`);return true;
  }
  async function changeAutoApply(enabled){
    if(busy)return false;busy=true;updateButtons();
    try{
      if(await codeControls?.flush?.({persist:false})===false||!persistCurrentTone())return false;
      const paths=enabled?project.getDirtyPaths():[];project.setAutoApply(enabled);rememberSavedPresets();
      await onAutoApplyChanged(enabled);if(enabled)await notifySaved(paths,{all:true,auto:true,modeSwitch:true});
      await remember(true);render();setStatus(enabled?'Auto apply on. Changes are saved and applied automatically.':'Auto apply off. Edit files, then Save to apply changes.');return true;
    }catch(error){report(error);return false;}finally{busy=false;updateButtons();}
  }
  async function selectFile(path,{fromPreset=false}={}) {
    if (busy) return false;
    busy=true;updateButtons();
    try {
      if(!fromPreset&&codeControls?.isCodeTab?.()&&/\.json$/i.test(path)&&isSynthTonePath(path)){
        if(!await codeControls.openFile(path))return false;
        selectedPath=path;project.select(path);reveal(path);render();await remember(true);
        return true;
      }
      // Validate before switching, so a bad file never changes the sound.
      const tone = isSynthTonePath(path) ? project.readTone(path) : null;
      if (tone && fromPreset && applyPlayingChannelPreset('vfs:'+path,tone.preset)) {
        selectedPath=path;project.select(path);reveal(path);render();return true;
      }
      if (tone && isObserving()&&!canLoadWhileObserving()) {setStatus('Choose Synth to edit an instrument.'); return false;}
      if (tone && path !== activeTonePath && !await flushEdits()) return false;
      const reload=tone&&(path!==activeTonePath||canLoadWhileObserving()||isObserving()||codeControls?.activePath===path);
      if(tone&&!fromPreset)selectAuto(kindOfPreset(tone.preset));
      selectedPath = path;
      project.select(path);
      if(isCodePath(path))await codeControls?.openFile?.(path);
      if (reload) {
        stopAllNotes();
        activateEditor(kindOfPreset(tone.preset),false);
        activeTonePath = path;
        dirty = false;
        applyPreset('vfs:' + path);
        setBaseline();
      }else if(tone){stopAllNotes();setEditorKind(editorKind);}
      if(tone)await notifySaved([path],{selection:true,kind:editorKind});
      reveal(path);render();await remember(true);
      byId('synthFileSelectionInfo').textContent = tone || isCodePath(path) ? path : `${path} · kept in Cassette`;
      return true;
    } catch (error) {report(error); return false;}
    finally {busy=false;updateButtons();}
  }
  async function assignPreset(kind,source,id){
    if(busy||!draftLoaded)return false;
    const target=getPresetTarget(kind),auto=target==='synth';
    const path=channelPresetPath(kind,target);
    busy=true;updateButtons();
    try{
      if(!await flushEdits()||target!==getPresetTarget(kind))return false;
      const preset=source?project.readTone(source).preset:getBuiltin(id);
      if(!auto){
        await validateTarget(kind,target,preset);
        if(target!==getPresetTarget(kind))return false;
      }
      if(source!==path){
        if(project.isFileModified(path))throw Error('Save or discard changes to '+path+' before replacing it.');
        project.writeTone(path,preset);
      }
      selectedPath=path;project.select(path);reveal(path);
      codeControls?.reloadFile?.(path);
      const assigned=project.readTone(path).preset;
      if(auto){
        activateEditor(kind,false);activeTonePath=path;
        stopAllNotes();applySnapshot(assigned,'vfs:'+path);setBaseline();onSaved(path);
        if(project.autoApply)await notifySaved([path],{selection:true,kind});
      }else if(project.autoApply)await applyChannel(kind,target,assigned);
      setStatus(project.autoApply?'Preset applied to '+path:'Save '+path+' to apply the preset.');
      return true;
    }catch(error){report(error);return false;}
    finally{busy=false;render();await remember(true);}
  }
  async function selectPreset(id) {
    if (id === 'custom') return true;
    const source=id.startsWith('vfs:')?id.slice(4):null;
    const builtin=source?null:getBuiltin(id);
    const kind=source?kindOfPath(source):builtin?kindOfPreset(builtin):null;
    if(kind&&getPresetTarget(kind)!==null)return assignPreset(kind,source,id);
    if(source)return selectFile(source,{fromPreset:true});
    if (busy) return false;
    busy=true;updateButtons();
    try {
      if (applyPlayingChannelPreset(id)) return true;
      if (isObserving()&&!canLoadWhileObserving()) {setStatus('Choose Synth to edit an instrument.'); return false;}
      if (!await flushEdits()) return false;
      const kind=validKind(getPresetKind(id)??['pcm','psg'].find(candidate=>id===getDefaultPresetId(candidate)&&id!==getDefaultPresetId('fm'))??'fm');
      activateEditor(kind,false);
      activeTonePath = null; dirty = false;
      stopAllNotes();applyPreset(id);setBaseline();savedEditorPresets.set(kind,structuredClone(getPreset()));await notifySaved([],{selection:true,kind});render();await remember(true);return true;
    } catch (error) {report(error);return false;}
    finally {busy=false;updateButtons();}
  }
  async function switchEditor(kind) {
    validKind(kind);
    if(busy||isObserving())return false;
    if(kind===editorKind){setEditorKind(kind);return true;}
    busy=true;updateButtons();
    try {
      if(!await flushEdits())return false;
      stopAllNotes();activateEditor(kind);render();await remember(true);return true;
    } catch(error) {report(error);return false;}
    finally {busy=false;updateButtons();}
  }
  async function createFromPreset(preset,name) {
    if(busy)return false;
    busy=true;updateButtons();
    try {
      if(!await flushEdits())return false;
      pushUndo();
      const tone=project.createTone(preset,name,{fmFormat:captureFormat.value});
      stopAllNotes();
      activateEditor(kindOfPreset(tone.preset),false);
      activeTonePath=selectedPath=tone.path;dirty=false;
      applySnapshot(tone.preset,'vfs:'+tone.path);onSaved(tone.path);
      setBaseline();protectCurrentTone();reveal(tone.path);render();
      await remember(true);
      setStatus(`Copied to ${tone.path}.${project.autoApply?' Changes apply automatically.':' Edit the sound, then Save to apply changes.'}`);
      return true;
    } catch(error) {report(error);return false;}
    finally {busy=false;updateButtons();}
  }
  // Save a detached CH snapshot while the current editor and performance keep
  // running. Unlike Copy from a paused VGM, this never loads the new sound.
  async function saveFromPreset(preset,name) {
    if(busy)return false;
    busy=true;updateButtons();
    try {
      const previous=capture();
      // Encoding and validation finish synchronously, before any asynchronous
      // draft write can observe later Code/register/RAM changes.
      const tone=project.createTone(preset,name,{select:false,fmFormat:captureFormat.value});
      project.saveTone(tone.path);
      pushUndo(previous);generation++;
      reveal(tone.path);render();
      try {
        const durable=await remember(true);
        setStatus(`Saved ${tone.path}. Current sound and performance kept.${durable?'':' Export Cassette to keep this project.'}`);
      } catch(error) {
        setStatus(`Saved ${tone.path} in Files. Local draft failed: ${error.message}. Export Cassette to keep this project.`);
      }
      return true;
    } catch(error) {report(error);return false;}
    finally {busy=false;updateButtons();}
  }
  async function perform(action, path = selectedPath) {
    if (busy) return;
    if (isObserving() && action==='new') {setStatus('Choose Synth to edit an instrument.'); return;}
    busy=true;updateButtons();
    closeMenu();
    try {
      if(action==='sync'||action==='save'){await saveCurrent();return;}
      if(action==='saveAll'){await saveCurrent(true);return;}
      if(action==='revert'||action==='discard'){await discardCurrent();return;}
      if (action === 'undo') {
        if (!await flushEdits()) return;
        clearSyncFeedback();
        if (history.length) {
          const requestGeneration=++importGeneration;
          const previous = history.at(-1);
          if(await codeControls?.workspaceReplaced?.()===false||requestGeneration!==importGeneration)return;
          if(await onBeforeWorkspaceReplace({reason:'undo',isCurrent:()=>requestGeneration===importGeneration})===false||requestGeneration!==importGeneration)return;
          history.pop();
          project.restore(previous.project);
          savedCodeState=previous.codeState??null;
          if(previous.savedEditorPresets){savedEditorPresets.clear();for(const [kind,value]of Object.entries(previous.savedEditorPresets))savedEditorPresets.set(kind,structuredClone(value));}
          await onWorkspaceReplaced?.({reason:'undo'});
          workspaceId = newWorkspaceId(); generation = 0;
          const contexts=Object.entries(previous.editorContexts??{}).map(([kind,value])=>[kind,validateEditorContext(value,kind)]);
          editorContexts.clear();for(const [kind,value]of contexts)editorContexts.set(kind,value);
          editorKind=validKind(previous.editorKind??kindOfPreset(previous.preset));setEditorKind(editorKind);
          activeTonePath = previous.activeTonePath; selectedPath = previous.selectedPath; dirty = previous.dirty;
          basePresetId=previous.basePresetId;basePreset=previous.basePreset;
          stopAllNotes(); applySnapshot(previous.preset, previous.presetId);
          if(savedCodeState)await codeControls?.restoreState?.(savedCodeState);
          await notifySaved([],{initial:true});
        }
        render(); await remember(true); setStatus('Undid file operation.'); return;
      }
      if (!await flushEdits()) return;
      if (action === 'new') {
        const directory = path?.startsWith('/presets') ? (project.fs.listDirectories().includes(path)?path:dirname(path)) : '/presets';
        const filename = await askName('New instrument','Untitled'+extensionForKind(editorKind),value => {
          validateDestination(directory,value);if(!isSynthTonePath(value)||kindOfPath(value)!==editorKind)throw Error(editorKind==='fm'?'Use a .tfi, .vgi or .fm.json file name.':`Use a .${editorKind}.json file name.`);
        });
        if (!filename) return;
        pushUndo();
        const next = `${directory}/${filename}`;
        project.writeTone(next, getPreset(), {overwrite:false});
        activeTonePath = selectedPath = next; dirty = false; onSaved(next);setBaseline();reveal(next);
      } else if(action==='code') {
        const directory=path&&project.fs.listDirectories().includes(path)?path:isCodePath(path)?dirname(path):'/';
        const filename=await askName('New JavaScript file','Untitled.js',value=>{
          validateDestination(directory,value);if(!isCodePath(value))throw Error('Use a .js or .mjs file name.');
        });
        if(!filename)return;
        pushUndo();const next=`${directory==='/'?'':directory}/${filename}`;
        project.fs.writeText(next,'');selectedPath=next;project.select(next);reveal(next);
        await codeControls?.openFile?.(next);
      } else if (action === 'folder') {
        const directory = path && project.fs.listDirectories().includes(path) ? path : path ? dirname(path) : '/presets';
        const name = await askName('New folder', 'New Set', value => validateDestination(directory,value));
        if (!name) return;
        pushUndo(); const next = `${directory === '/' ? '' : directory}/${name}`; project.mkdir(next); selectedPath = next; expanded.set(next,true);
      } else if (action === 'duplicate') {
        pushUndo(); const next = project.duplicate(path); selectedPath = next; reveal(next);
        if (isSynthTonePath(next)) {stopAllNotes();activateEditor(kindOfPath(next),false);activeTonePath=next;dirty=false;applyPreset('vfs:'+next);setBaseline();}
        else if(isCodePath(next))await codeControls?.openFile?.(next);
      } else if (action === 'rename') {
        const nextName = await askName('Rename', basename(path), value => {
          validName(value); if(value!==basename(path))validateDestination(dirname(path),value);
          if(isSynthTonePath(path)&&toneExtension(value)!==toneExtension(path))throw Error('Keep the current instrument file extension.');
          if(isCodePath(path)&&!isCodePath(value))throw Error('Keep a .js or .mjs file extension.');
        });
        if (!nextName || nextName === basename(path)) return;
        pushUndo(); const previous = activeTonePath; const next = project.rename(path,nextName);
        remapEditors(path,next);
        codeControls?.pathChanged?.(path,next);
        selectedPath = next;
        if (inside(previous,path)) {activeTonePath=next+previous.slice(path.length);onSaved(activeTonePath);setBaseline();}
        reveal(next);
      } else if (action === 'delete') {
        pushUndo(); project.delete(path,{recursive:true});
        remapEditors(path);
        codeControls?.pathChanged?.(path,null);
        if (inside(activeTonePath,path)) {activeTonePath=null;dirty=false;stopAllNotes();applyPreset(getDefaultPresetId(editorKind));setBaseline();}
        selectedPath = null;
      }
      render(); await remember(true); setStatus(`${action === 'delete' ? 'Deleted' : 'Updated'} ${selectedPath || path || 'Cassette'}.`);
    } catch (error) {report(error);}
    finally {busy=false;updateButtons();}
  }
  async function transfer(source,destination,copy) {
    if (busy || source === destination) return;
    busy=true;updateButtons();
    try {
      if(!await flushEdits())return;
      pushUndo();
      if(copy)destination=project.duplicate(source,project.uniquePath(destination));
      else project.move(source,destination);
      if(!copy)remapEditors(source,destination);
      if(!copy)codeControls?.pathChanged?.(source,destination);
      else if(isCodePath(destination))await codeControls?.openFile?.(destination);
      if(!copy&&inside(activeTonePath,source)){activeTonePath=destination+activeTonePath.slice(source.length);onSaved(activeTonePath);setBaseline();}
      selectedPath=destination;reveal(destination);render();await remember(true);setStatus(`${copy?'Copied':'Moved'} ${destination}.`);
    }catch(error){report(error);}finally{busy=false;updateButtons();}
  }
  async function importInstruments(files, directory) {
    const selection=Array.from(files || []); if(!selection.length||busy)return;
    busy=true;updateButtons();
    const requestGeneration=++importGeneration;let previous;
    const importError=byId('presetImportError'), notice=byId('presetImportNotice');
    importError.hidden=true;notice.hidden=true;setStatus('Importing files…');
    try{
      if(!await flushEdits())return;
      previous=capture();
      const codeFiles=selection.filter(file=>isCodePath(file.name)),instruments=selection.filter(file=>!isCodePath(file.name));
      const codeEntries=[];const occupied=new Set(project.listEntries().map(entry=>entry.path));
      for(const file of codeFiles) {
        if(file.size>2*1024*1024)throw Error('JavaScript file exceeds 2 MiB.');
        const filename=basename(String(file.name));validName(filename);
        const bytes=file.data??new Uint8Array(await file.arrayBuffer());
        const text=typeof bytes==='string'?bytes:new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
        if(text.length>2*1024*1024)throw Error('JavaScript file exceeds 2 MiB.');
        const path=project.uniquePath(`${directory&&directory!=='/'?directory:''}/${filename}`,occupied);occupied.add(path);
        codeEntries.push({path,data:text});
      }
      const result=instruments.length?await project.importInstrumentFiles(instruments,{...(directory?{directory}:{}),isCurrent:()=>requestGeneration===importGeneration}):{paths:[],sourcePaths:[],failures:[],notices:[]};
      if(result.cancelled)return;
      if(requestGeneration!==importGeneration)return;
      if(codeEntries.length)project.fs.writeFiles(codeEntries);
      const sourcePaths=result.sourcePaths;
      if(result.paths.length||sourcePaths.length||codeEntries.length){
        pushUndo(previous);
        if(result.paths.length){stopAllNotes();activateEditor(kindOfPath(result.paths[0]),false);activeTonePath=selectedPath=result.paths[0];dirty=false;applyPreset('vfs:'+activeTonePath);setBaseline();reveal(activeTonePath);}
        else{selectedPath=sourcePaths[0]??codeEntries[0].path;project.select(selectedPath);}
        if(!result.paths.length&&!sourcePaths.length&&codeEntries.length)await codeControls?.openFile?.(codeEntries[0].path);
        for(const path of sourcePaths)reveal(path);
        for(const entry of codeEntries)reveal(entry.path);
        byId('synthFileSelectionInfo').textContent=result.paths.length?activeTonePath:codeEntries.length&&!sourcePaths.length?selectedPath:`${selectedPath} · Original VGM saved in Cassette`;
        setVisible(true);
      }
      if(result.failures.length){importError.textContent=`Could not load some files:\n${result.failures.join('\n')}${result.paths.length?'':' Previous presets were kept.'}`;importError.hidden=false;}
      notice.textContent=result.notices.join('\n');notice.hidden=!result.notices.length;
      setStatus(`Loaded ${result.paths.length} instrument(s).${codeEntries.length?` Added ${codeEntries.length} code file(s).`:''}${sourcePaths.length?` Saved ${sourcePaths.length} original VGM file(s) in /vgm/.`:''}${result.failures.length?' Some files could not be loaded.':''}`);
      render();await remember(true);
    }catch(error){report(error);}finally{busy=false;updateButtons();document.activeElement?.blur?.();}
  }
  /** Add portable CD audio without interpreting it as an FM instrument or
   * changing the running performance. Validate the entire batch before writes. */
  async function importMediaFiles(files) {
    const selection=Array.from(files??[]);if(!selection.length||busy)return [];
    busy=true;updateButtons();
    try {
      if(!await flushEdits())return [];
      const entries=[],occupied=new Set(project.listEntries().map(entry=>entry.path));
      let total=project.fs.list().reduce((sum,file)=>sum+(typeof file.data==='string'?new TextEncoder().encode(file.data).length:file.data.byteLength),0);
      for(const file of selection) {
        const name=basename(String(file.name));validName(name);
        if(!/\.(wav|json)$/i.test(name))throw Error('Choose CD-DA WAV files or track manifests.');
        if(!Number.isSafeInteger(file.size)||file.size<1||file.size>16*1024*1024)throw Error('Files / Cassette audio is limited to 16 MiB. Use Open session WAVs for longer tracks.');
        const path='/audio/'+name;
        if(occupied.has(path))throw Error(`${path} already exists. Rename it in Files before adding another source with the same name.`);
        occupied.add(path);
        const bytes=new Uint8Array(await file.arrayBuffer());total+=bytes.byteLength;
        if(total>16*1024*1024)throw Error('Files / Cassette exceeds 16 MiB. Use Open session WAVs for longer tracks.');
        if(/\.wav$/i.test(name)){createCddaWavTrackSource(bytes);entries.push({path,type:'binary',data:bytes});}
        else {const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);parseCddaTrackManifest(text);entries.push({path,type:'text',data:text});}
      }
      const previous=capture();project.fs.writeFiles(entries);pushUndo(previous);
      selectedPath=entries[0].path;project.select(selectedPath);for(const entry of entries)reveal(entry.path);
      setVisible(true);render();await remember(true);
      setStatus(`Added ${entries.length} CD audio file(s) to /audio/. Select a source in CD-DA and Load. Cassette export includes these files.`);
      return entries.map(entry=>entry.path);
    } catch(error){report(error);return [];}
    finally{busy=false;updateButtons();}
  }
  async function importCassette(file) {
    if(!file||busy)return;
    busy=true;updateButtons();
    let previous;const requestGeneration=++importGeneration;
    try{
      if(!await flushEdits())return;
      previous=capture();
      // Validate away from the live workspace. The current code/files remain
      // available until its output fade and cleanup have finished successfully.
      const prepared=createSynthProject();
      const result=await prepared.importCassette(new Uint8Array(await file.arrayBuffer()),{name:file.name,isCurrent:()=>requestGeneration===importGeneration});
      if(result.cancelled)return;
      if(await codeControls?.workspaceReplaced?.()===false||requestGeneration!==importGeneration)return;
      if(await onBeforeWorkspaceReplace({reason:'import',isCurrent:()=>requestGeneration===importGeneration})===false||requestGeneration!==importGeneration)return;
      project.restore(prepared.snapshot());
      workspaceId=newWorkspaceId();generation=0;
      savedCodeState=null;
      await onWorkspaceReplaced?.({reason:'import'});
      pushUndo(previous);dirty=false;selectedPath=project.selectedPath;activeTonePath=isSynthTonePath(selectedPath)?selectedPath:null;
      editorContexts.clear();
      savedEditorPresets.clear();for(const kind of ['fm','psg','pcm']){const preset=getDefaultPreset(kind);if(preset)savedEditorPresets.set(kind,structuredClone(preset));}
      if(result.savedEditorPresets)for(const [kind,preset]of Object.entries(result.savedEditorPresets))savedEditorPresets.set(kind,structuredClone(preset));
      stopAllNotes();if(activeTonePath){editorKind=kindOfPath(activeTonePath);setEditorKind(editorKind);applyPreset('vfs:'+activeTonePath);reveal(activeTonePath);}else{setEditorKind(editorKind);applyPreset(getDefaultPresetId(editorKind));}setBaseline();
      await notifySaved([],{initial:true});
      setVisible(true);
      render();await remember(true);setStatus(`Imported ${file.name}.`);
    }catch(error){setStatus(`Failed to import Cassette: ${error.message}`);}finally{busy=false;updateButtons();document.activeElement?.blur?.();}
  }
  function downloadCassette() {
    const bytes=project.exportCassette({includeWorkingState:true,savedEditorPresets:Object.fromEntries(savedEditorPresets)});
    const filename=project.cassetteName.replace(/\.cassette\.zip$/i,'')+'.cassette.zip';
    const url=URL.createObjectURL(new Blob([bytes],{type:'application/zip'}));
    const link=document.createElement('a');link.href=url;link.download=filename;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
    return filename;
  }
  // The menu opens the confirmation dialog. This method is the confirmed action,
  // also exposed for hosts that already own a New Cassette confirmation surface.
  async function newCassette({exportCurrent=false}={}) {
    if(typeof exportCurrent!=='boolean')throw TypeError('exportCurrent must be a boolean.');
    if(busy)return false;
    newCassetteError.hidden=true;
    busy=true;updateButtons();
    const requestGeneration=++importGeneration;
    const current=()=>requestGeneration===importGeneration;
    let previous=null,previousIdentity=null,replaced=false,committed=false;
    const previousVisible=!panel.hidden;
    try {
      // Prepare and validate away from the live project, before stopping audio.
      const starter=codeControls?.getStarterCode?.();
      if(typeof starter!=='string'||starter.length>2*1024*1024)throw Error('Starter Code is unavailable.');
      const prepared=createSynthProject();prepared.fs.writeText('/index.js',starter);addFmCodeExamples(prepared);addDacPwmDemo(prepared);prepared.setAutoApply(project.autoApply);
      if(!await flushEdits())throw Error('Could not save the current local draft. Export Cassette before creating a new project.');
      if(!current())return false;
      // Protect the latest source and all editor drafts before retiring playback.
      if(!await remember(true))throw Error('Local draft storage is unavailable. Export Cassette before creating a new project.');
      previous=capture();
      previousIdentity={workspaceId,generation,pendingTone,unprotectedChanges};
      if(exportCurrent)downloadCassette();
      clearTimeout(saveTimer);saveTimer=null;restoring=true;
      if(await codeControls?.workspaceReplaced?.()===false||!current())return false;
      if(await onBeforeWorkspaceReplace({reason:'new',isCurrent:current})===false||!current())return false;
      replaced=true;
      project.restore(prepared.snapshot());
      workspaceId=newWorkspaceId();generation=0;pendingTone=null;unprotectedChanges=false;
      savedCodeState=null;activeTonePath=selectedPath=null;dirty=false;editorContexts.clear();
      stopAllNotes();
      // Each editor owns its own authored sound. Reset all of them, ending on FM.
      for(const kind of ['psg','pcm','fm']) {
        editorKind=kind;setEditorKind(kind);applyPreset(getDefaultPresetId(kind));setBaseline();savedEditorPresets.set(kind,structuredClone(getPreset()));rememberEditor();
      }
      expanded.clear();expanded.set('/presets',true);renderedFiles=null;
      setVisible(true,{persist:false});
      await onWorkspaceReplaced?.({reason:'new'});
      await notifySaved([],{initial:true});
      render();
      // Keep autosaves suspended until the new identity and editor states commit.
      if(!draftStore)throw Error('Local draft storage is unavailable.');
      await writeDraft();
      pushUndo(previous);committed=true;newCassetteDialog.close();
      setStatus('New Cassette created. Code was not run. Saved locally. Use Files Undo to restore the previous project.');
      return true;
    } catch(error) {
      const message=`Failed to create Cassette: ${error.message} Previous project kept.`;
      newCassetteError.textContent=message;newCassetteError.hidden=false;setStatus(message);
      return false;
    } finally {
      if(!committed&&previous) {
        try {
          if(replaced)project.restore(previous.project);
          if(previousIdentity)({workspaceId,generation,pendingTone,unprotectedChanges}=previousIdentity);
          savedCodeState=previous.codeState??null;
          if(previous.savedEditorPresets){savedEditorPresets.clear();for(const [kind,value]of Object.entries(previous.savedEditorPresets))savedEditorPresets.set(kind,structuredClone(value));}
          editorContexts.clear();
          for(const [kind,value]of Object.entries(previous.editorContexts??{}))editorContexts.set(kind,validateEditorContext(value,kind));
          if(replaced)for(const [kind,value]of editorContexts) {
            editorKind=kind;setEditorKind(kind);applySnapshot(value.preset,value.presetId,{restoreEditor:true});
          }
          editorKind=validKind(previous.editorKind);setEditorKind(editorKind);
          activeTonePath=previous.activeTonePath;selectedPath=previous.selectedPath;dirty=previous.dirty;
          basePresetId=previous.basePresetId;basePreset=structuredClone(previous.basePreset);
          if(replaced)applySnapshot(previous.preset,previous.presetId,{restoreEditor:true});
          if(savedCodeState)await codeControls?.restoreState?.(savedCodeState);
          await notifySaved([],{initial:true});
          panel.hidden=!previousVisible;updateVisibility();renderedFiles=null;render();
        } catch(error) {setStatus(`Previous Cassette is available in the local draft, but its editor could not be restored: ${error.message}`);}
      }
      restoring=false;busy=false;updateButtons();document.activeElement?.blur?.();
    }
  }
  async function exportCassette() {
    if(busy)return;
    busy=true;updateButtons();
    try{
      // Export is also the recovery path when IndexedDB cannot record a draft.
      // Flush current editor text into Files without requiring a durable save.
      if(await codeControls?.flush?.({persist:false})===false||!persistCurrentTone())return;
      const filename=downloadCassette();
      setStatus(`Exported ${filename}.`);
    }catch(error){setStatus(`Failed to export Cassette: ${error.message}`);}finally{busy=false;updateButtons();}
  }

  toggle.addEventListener('pointerdown',event=>event.preventDefault());
  toggle.addEventListener('click',()=>setVisible(panel.hidden));
  panel.addEventListener('pointerdown',event=>{if(event.target.closest('button'))event.preventDefault();});
  panel.addEventListener('click',event=>{const item=event.target.closest('summary[data-file-path],.file-tree-root[data-file-path]');if(item){selectedPath=item.dataset.filePath;updateButtons();}});
  panel.addEventListener('keydown',event=>{if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight',' ','Enter','Home','End','ContextMenu'].includes(event.key))event.stopPropagation();});
  const actions={synthFileSaveButton:'save',synthFileSaveAllButton:'saveAll',synthFileRevertButton:'discard',synthFileNewButton:'new',synthFileNewCodeButton:'code',synthFileDuplicateButton:'duplicate',synthFileRenameButton:'rename',synthFileDeleteButton:'delete',synthFileUndoButton:'undo',synthFileNewFolderButton:'folder'};
  for(const [id,action]of Object.entries(actions)){
    if(!byId(id))continue;
    byId(id).addEventListener('pointerdown',event=>event.preventDefault());
    byId(id).addEventListener('keydown',event=>{if(event.key===' '||event.key==='Enter')event.stopPropagation();});
    byId(id).addEventListener('click',()=>void perform(action));
  }
  byId('synthAutoApplyToggle')?.addEventListener('change',event=>{
    void changeAutoApply(event.currentTarget.checked);
    event.currentTarget.blur();
  });
  toggle.addEventListener('keydown',event=>{if(event.key===' '||event.key==='Enter')event.stopPropagation();});
  tree.addEventListener('contextmenu',event=>{
    event.preventDefault();event.stopPropagation();const anchor=event.target.closest('[data-file-path]');selectedPath=anchor?.dataset.filePath||'/';
    updateButtons();menu.hidden=false;for(const button of menu.querySelectorAll('[data-file-action]'))button.disabled=selectedPath==='/'&&['rename','delete','duplicate'].includes(button.dataset.fileAction);
    menu.style.left=`${Math.max(4,Math.min(event.clientX,window.innerWidth-menu.offsetWidth-4))}px`;
    menu.style.top=`${Math.max(4,Math.min(event.clientY,window.innerHeight-menu.offsetHeight-4))}px`;
  });
  menu.addEventListener('pointerdown',event=>event.preventDefault());
  menu.addEventListener('keydown',event=>event.stopPropagation());
  menu.addEventListener('click',event=>{const button=event.target.closest('[data-file-action]');if(button)void perform(button.dataset.fileAction);});
  document.addEventListener('pointerdown',event=>{if(!menu.contains(event.target))closeMenu();});
  window.addEventListener('keydown',event=>{if(event.key==='Escape')closeMenu();});
  const cassetteInput=byId('cassetteImportInput');
  byId('importCassetteButton').addEventListener('click',()=>{cassetteInput.value='';cassetteInput.click();});
  cassetteInput.addEventListener('change',()=>void importCassette(cassetteInput.files?.[0]));
  byId('exportCassetteButton').addEventListener('click',()=>void exportCassette());
  byId('newCassetteButton')?.addEventListener('click',()=>{if(!busy){newCassetteError.hidden=true;newCassetteDialog.showModal();newCassetteCancel.focus();}});
  newCassetteCancel.addEventListener('click',()=>{if(!busy)newCassetteDialog.close();});
  newCassetteDialog.addEventListener('cancel',event=>{event.preventDefault();if(!busy)newCassetteDialog.close();});
  newCassetteExport.addEventListener('click',()=>void newCassette({exportCurrent:true}));
  newCassetteCreate.addEventListener('click',()=>void newCassette());
  const instrumentInput=byId('tfiFile');
  instrumentInput.addEventListener('change',()=>{const files=Array.from(instrumentInput.files||[]);instrumentInput.value='';void importInstruments(files);});
  document.addEventListener('keydown',event=>{
    if(!(event.ctrlKey||event.metaKey)||event.altKey||event.shiftKey||event.isComposing||
      (event.code!=='KeyS'&&event.key?.toLowerCase()!=='s')||document.querySelector('dialog[open]'))return;
    event.preventDefault();event.stopImmediatePropagation();
    if(!event.repeat&&!busy)void perform('sync');
  },true);
  document.addEventListener('dragover',event=>{if(Array.from(event.dataTransfer?.types||[]).includes('Files'))event.preventDefault();});
  document.addEventListener('drop',event=>{if(event.defaultPrevented)return;const files=Array.from(event.dataTransfer?.files||[]);if(!files.length)return;event.preventDefault();if(files.length===1&&/\.cassette\.zip$/i.test(files[0].name))void importCassette(files[0]);else void importInstruments(files);});
  const flushDraft = () => {if(saveTimer!==null)void remember(true).catch(report);};
  window.addEventListener('pagehide',flushDraft);
  window.addEventListener('beforeunload',event=>{flushDraft();if(dirty||unprotectedChanges){event.preventDefault();event.returnValue='';}});
  project.onDidChange(()=>{render();remember();});
  render();

  const ready=(async()=>{
    let readComplete=false;
    try{
      draftStore=await openSynthDraftStore();
      const saved=draftStore?await draftStore.load():null;
      readComplete=true;
      workspaceId=saved?.workspaceId||newWorkspaceId();generation=Number.isSafeInteger(saved?.generation)?saved.generation:0;
      savedCodeState=saved?.codeState??null;
      if(saved?.savedEditorPresets)for(const [kind,value]of Object.entries(saved.savedEditorPresets))savedEditorPresets.set(validKind(kind),structuredClone(value));
      restoring=true;
      if(saved?.project){
        project.restore(saved.project);
        // Files are restored even if a user already tried a knob. In that case
        // retain the unsaved sound rather than replacing it with the old tone.
        activeTonePath=!dirty&&saved.activeTonePath&&project.fs.has(saved.activeTonePath)?saved.activeTonePath:null;
        if(!dirty&&saved.editorContexts!==undefined) {
          try {
            if(!saved.editorContexts||typeof saved.editorContexts!=='object'||Array.isArray(saved.editorContexts))throw Error('Invalid saved editor contexts');
            const contexts=Object.entries(saved.editorContexts).map(([kind,value])=>[kind,validateEditorContext(value,kind)]);
            for(const [kind,value]of contexts)editorContexts.set(kind,value);
            const kind=validKind(saved.editorKind??(activeTonePath?kindOfPath(activeTonePath):'fm')),context=editorContexts.get(kind);
            editorKind=kind;setEditorKind(kind);
            if(context) {
              activeTonePath=context.activeTonePath;basePresetId=context.basePresetId;basePreset=structuredClone(context.basePreset);dirty=context.dirty;
              applySnapshot(context.preset,context.presetId);
            }
          } catch(error) {activeTonePath=null;editorContexts.clear();throw error;}
        }
        if(!visibilityTouched)panel.hidden=saved.filesVisible===false;
      }
      let recovered=false;
      try {
        const raw=localStorage.getItem(RECOVERY_KEY);
        if(raw){
          const recovery=parseToneRecovery(raw);
          if((!saved?.project||recovery.workspaceId===workspaceId)&&recovery.generation>generation){
            if(recovery.savedEntries){
              const working=createVirtualFileSystem();working.restore(project.fs.snapshot());working.writeFiles(recovery.entries,{checkpointChanges:false});
              const paths=new Set([recovery.activeTonePath,synthStatePath(recovery.activeTonePath)]),baseline=createVirtualFileSystem();
              baseline.replace([...project.savedFs.list().filter(file=>!paths.has(file.path)),...recovery.savedEntries],project.savedFs.listDirectories());
              const current=project.snapshot(),state={version:1,working:working.snapshot(),saved:baseline.snapshot(),autoSave:recovery.autoSave};
              project.restore({...current,...state.working,version:2,workspace:state});
            }else project.fs.writeFiles(recovery.entries,{checkpointChanges:false});
            workspaceId=recovery.workspaceId;generation=recovery.generation;pendingTone=raw;
            if(!dirty)activeTonePath=recovery.activeTonePath;
            recovered=true;
          }
        }
      }catch(error){setStatus(`Could not restore the last tone edit: ${error.message}. The local Cassette draft is still available.`);}
      addFmCodeExamples(project);
      if (!saved?.project && !recovered) addDacPwmDemo(project);
      selectedPath=activeTonePath||project.selectedPath;
      if(activeTonePath){project.readTone(activeTonePath);editorKind=kindOfPath(activeTonePath);setEditorKind(editorKind);applyPreset('vfs:'+activeTonePath);setBaseline();reveal(activeTonePath);}
      updateVisibility();
      restoring=false;render();
      // Persist an identity before enabling controls, so a subsequent journal
      // cannot be mistaken for an unrelated imported Cassette after a crash.
      if(draftStore)await writeDraft();
      if(recovered)setStatus('Recovered the last instrument edit.');
      else if(saved?.project)setStatus('Restored local Cassette draft.');
      else if(!draftStore)setStatus('Local draft storage is unavailable. Export Cassette to keep your project.');
    }catch(error){
      // If the initial read never committed, saving the default workspace
      // could overwrite an existing draft which we have not safely restored.
      if(!readComplete){draftStore?.close();draftStore=null;}
      restoring=false;setStatus(`Local draft unavailable: ${error.message}. Cassette import/export is still available.`);
    }
    finally{draftLoaded=true;busy=false;if(dirty)persistCurrentTone();render();remember();}
  })();
  return {ready,saveChannelEdit,selectFile,selectPreset,switchEditor,importInstruments,importMediaFiles,createFromPreset,saveFromPreset,newCassette,setVisible,isVisible:()=>!panel.hidden,
    setCodeControls(controls){codeControls=controls;updateButtons();},
    getCodeState:()=>savedCodeState==null?null:structuredClone(savedCodeState),
    rememberCodeState(state){savedCodeState=structuredClone(state);if(state.mode==='code'&&state.path){selectedPath=state.path;project.select(state.path);}updateButtons();remember();},
    codeEdited(path){selectedPath=path;project.select(path);render();remember();},
    getSavedEditorPreset,isAutoApply:()=>project.autoApply,saveCurrent:()=>perform('save'),saveAll:()=>perform('saveAll'),discardCurrent:()=>perform('discard'),setAutoApply:changeAutoApply,
    persistCode:()=>remember(true),get workspaceId(){return workspaceId;},
    get activeTonePath(){return activeTonePath;},
    get dirty(){return dirty||Boolean(activeTonePath&&project.isToneModified(activeTonePath));},
    markDirty(){dirty=true;clearSyncFeedback();if(draftLoaded&&!busy)persistCurrentTone();else updateButtons();}, refresh:render};
}
