// SPDX-License-Identifier: BSD-3-Clause
import {addPcEngineCodeExamples} from './cdrom2_examples.js?v=huc-msm-code-1';
// Software scheduling over the existing PSG and shared authored CD media.
import {createPlaygroundCodeRuntime} from '../js/playground_code_runtime.js';
import {setupSynthCodeControls} from '../synth/synth_code_controls.js?v=preset-target-1';
import {setupCodeTools} from './code_tools.js';
import {selectHuc6280CodeDeclarations} from './code_declarations.js?v=huc-msm-code-1';
import {createHuc6280CodeAudio} from './code_audio.js?v=huc-msm-code-1';
import {createHuc6280CodeProject,HUC6280_PROJECT_FILE_BYTES} from './code_project.js?v=huc-msm-code-1';
import {setupHuc6280CodeFiles} from './code_files.js?v=preset-target-1';
import {resolveCddaInputPath,createCddaInputReader} from './cdda_inputs.js';

export const HUC6280_STARTER_CODE=`const pce = await useSoundChip("huc6280");
setBpm(120);

// Use the current sound. Noise belongs to physical CH5 / CH6.
liveLoop("melody", async () => {
  const state = await pce.getState();
  const channel = state.editorSource === "noise" ? CH5 : CH1;
  const note = choose(scale("E3", "minorPentatonic", 2));
  if (state.editorLfoEnabled && state.editorLfoMode === "follow") {
    await pce.setNote(CH2, note); // Hardware LFO source, CH2 -> CH1.
  }
  await pce.noteOn(channel, note);
  await beat(0.24);
  await pce.noteOff(channel); // Software envelope; keyOff is a raw gate.
  await beat(0.5);
});
`;
const aborted=()=>new DOMException('HuC6280 Code stopped','AbortError');
export function setupHuc6280CodeHost({ensureAudio,getAudio,getSettings,applySettings,onPreset,onSoundSelected,
  stopKeyboard,onOpenAdpcm,stopSong=async()=>{},onActivity=()=>{},setStatus=()=>{},msm5205Source,cddaSource,readCddaFile,
  getExportNotice=()=>'',onBeforeWorkspaceReplace:beforeWorkspaceReplace=async()=>{},getAcceptedSettings=()=>null,
  onViewChange=()=>{},onExpandedChange=()=>{}}={}) {
  let disposed=false,epoch=0,modeEpoch=0,runtime=null,controls=null;
  const project=createHuc6280CodeProject({settings:getSettings(),getStarterCode:()=>HUC6280_STARTER_CODE});
  addPcEngineCodeExamples(project);
  const readSaved=(...args)=>project.readSavedFile(...args);
  const cddaFiles=createCddaInputReader({project:{readFile:readSaved},session:{readFile:(path,options)=>{
    if(!readCddaFile)throw Error('Open this session WAV again before using it in Code.');
    return readCddaFile(path,{...options,type:'arrayBuffer'},{path:controls?.executionPath??'/index.js'});
  }},getExecutionPath:()=>controls?.executionPath??'/index.js'});
  const audio=createHuc6280CodeAudio({ensureReady:ensureAudio,getAudio,onLog:line=>controls?.appendLog(line),msm5205Source,cddaSource,
    getRestorePreset:getAcceptedSettings,
    readMsmSelection:path=>project.readSavedMsmSelection(path,controls?.executionPath??'/index.js'),
    readCddaFile:cddaFiles,
    resolveCddaPath:path=>resolveCddaInputPath(path,controls?.executionPath??'/index.js'),
    readFile:path=>project.readSavedFile(path,{type:'arrayBuffer'},{path:controls?.executionPath??'/index.js'})});
  const valid=token=>{if(disposed||token!==epoch)throw aborted();};
  function openOutput(){
    const state=runtime?.getState();
    if(disposed||state?.running||state?.busy||state?.stopping)return false;
    audio.open();return true;
  }
  async function stop() {
    const request=++modeEpoch;
    if(controls)await controls.stop();else if(runtime)await runtime.stop();
    if(!disposed&&request===modeEpoch&&!runtime?.getState().running)audio.open();
    onActivity();
  }
  const files=setupHuc6280CodeFiles({project,onOpenAdpcm,getSettings,applySettings,onPreset,onSoundSelected,setStatus,getExportNotice,
    async onBeforeSoundApply(){if(!runtime?.getState().running)await stopKeyboard();},
    async onBeforeWorkspaceReplace(){
      const results=[];
      for(const action of [stopSong,stop,stopKeyboard,()=>Promise.allSettled([msm5205Source,cddaSource].map(source=>Promise.resolve().then(()=>source?.clear()))).then(items=>{
        const failed=items.find(item=>item.status==='rejected');if(failed)throw failed.reason;
      }),beforeWorkspaceReplace]){try{await action();}catch(reason){results.push(reason);}}
      if(results.length)throw results[0];
    }});
  function getRuntime() {
    if(runtime)return runtime;
    runtime=createPlaygroundCodeRuntime({supportedSoundChips:['huc6280','msm5205','cdda'],
      async ensureReady(){const token=epoch;await ensureAudio();valid(token);await audio.prepare();valid(token);audio.open();onActivity();},
      now:()=>getAudio()?.context.currentTime??0,useSoundChip:name=>audio.useSoundChip(name),fx:audio.fx,
      resolveNoteTarget:audio.resolveNoteTarget,
      readFile:readSaved,prepareSource:(...args)=>project.prepareSavedSource(...args),
      onLog:line=>controls?.appendLog(line),onState:state=>{controls?.setRuntimeState(state);onActivity();},
      beforeStopSoundChips(){epoch++;return audio.beforeStop();},
      async stopSoundChips(){
        const token=epoch,owner=getAudio();await audio.stop();
        if(!getAudio())await stopKeyboard();
        else if(!disposed&&token===epoch&&owner===getAudio()&&!runtime?.getState().running)audio.open();
      },
    });return runtime;
  }
  const tools=setupCodeTools(selectHuc6280CodeDeclarations);
  controls=setupSynthCodeControls({project,files,getRuntime,keepRunningOnKeyboard:true,persistentExpanded:true,
    allowTextFiles:true,maxTextLength:HUC6280_PROJECT_FILE_BYTES,writeText:(path,source)=>project.writeEditorText(path,source),
    editorChip:'huc6280',transformDeclarations:tools.declarations,
    journalKey:'tetorica-huc6280-synth-pending-code',getStarterCode:()=>HUC6280_STARTER_CODE,
    async onBeforeRun(){modeEpoch++;await stopSong();if(!runtime?.getState().running)await stopKeyboard();},
    async onModeChange(){modeEpoch++;openOutput();onActivity();},onViewChange,onExpandedChange,setStatus,
  });
  return {project,files,controls,ready:controls.ready,isCodeMode:()=>controls.isCodeMode(),
    isRunning:()=>Boolean(runtime?.getState().running),getState:()=>runtime?.getState()??{state:'idle',running:false},
    stop,openOutput,markSoundDirty:()=>files.markSoundDirty(),
    async dispose(){if(disposed)return;await stop();disposed=true;epoch++;tools.dispose();controls.dispose();await files.dispose();await audio.dispose();},
  };
}
