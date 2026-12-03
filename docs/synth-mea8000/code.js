// SPDX-License-Identifier: BSD-3-Clause
import { createPlaygroundCodeRuntime } from '../js/playground_code_runtime.js';
import { createSynthCodeProject } from '../synth/synth_code_project.js';
import { setupSynthMonacoEditor } from '../synth/synth_monaco_editor.js';
import { selectCodeHostDeclarations } from '../synth/synth_code_declarations.js';
import { validatePreset } from './frames.js';
import { createSpeechControls } from './speech-controls.js';
import { speechPlanTools } from './timed-plan.js';
import { attachRegisterTimedClient } from '../js/register_timed_client.js';

const types = `
interface SpeechPreset { version: 1; pitch: number; frames: number[][]; }
interface SpeechFramePatch {
  f1Hz?:number; f2Hz?:number; f3Hz?:number;
  bw1Hz?:number; bw2Hz?:number; bw3Hz?:number; bw4Hz?:number;
  durationMs?:8|16|32|64; amp?:number; delta?:number; noise?:boolean;
}
interface SpeechPresetPatch { pitch?:number; frames?:Record<number,SpeechFramePatch>; }
interface SpeechWrite {offsetSeconds:number; action:"start"|"frames"|"preset"|"release"|"cut"; preset?:SpeechPreset;}
interface SpeechPlan {chip:"mea8000"; version:1; referenceSampleRate:number; writes:SpeechWrite[];}
interface SpeechBuilder extends SpeechControls {
  atSeconds(seconds:number):SpeechBuilder;
  atSample(offset:number):SpeechBuilder;
}
interface MeaChip extends SpeechControls {
  build(record:(builder:SpeechBuilder)=>void,options?:{referenceSampleRate?:number}):SpeechPlan;
  compile(plan:SpeechPlan):Promise<SpeechWrite[]>;
  schedule(plan:SpeechPlan,options:{name:string; repeatSeconds?:number}):Promise<unknown>;
  clearSchedule(name:string):Promise<boolean>;
  selectedPreset(): SpeechPreset;
  readPreset(path: string): Promise<SpeechPreset>;
}
interface SpeechControls {
  setPreset(channel: typeof CH1, preset: SpeechPreset | SpeechPresetPatch): void;
  setFrame(channel: typeof CH1, index:number, params:SpeechFramePatch): void;
  keyOn(channel: typeof CH1): void;
  keyOff(channel: typeof CH1): void;
  noteOn(channel: typeof CH1, note?: string | number, preset?: SpeechPreset): void;
  noteOff(channel: typeof CH1): void;
}
declare function useSoundChip(name: "mea8000"): Promise<MeaChip>;
`;
export function setupCode({workspace, audio, now, currentPreset, start, update, stop, requestTimed, openFile}) {
  const el = id => document.getElementById(id);
  let path = '/index.js';
  const project = createSynthCodeProject({fs:workspace.working,savedFs:workspace.saved},{version:'saved'});
  const chip = createSpeechControls({currentPreset,start,update,stop});
  Object.assign(chip,{
    selectedPreset:currentPreset,
    async readPreset(name) {
      if (typeof name!=='string' || !name.startsWith('/')) throw Error('Use an absolute Files path, e.g. /presets/さ.json.');
      return validatePreset(await project.readFile(name,{type:'json'}));
    },
  });
  attachRegisterTimedClient(chip,requestTimed,speechPlanTools(currentPreset));
  const runtime = createPlaygroundCodeRuntime({
    ensureReady:audio,now,supportedSoundChips:['mea8000'],useSoundChip:()=>chip,
    prepareSource:project.prepareSource,readFile:project.readFile,
    beforeStopSoundChips:()=>stop(),
    onState(state) {
      el('code-status').textContent=state.status;
      el('apply').disabled=!state.running||state.busy;
      el('run').disabled=state.busy;
      el('stop').disabled=!state.running&&!state.busy;
    },
    onLog(line) { el('code-log').textContent=line; }
  });
  async function execute(apply) {
    try {
      await runtime[apply?'apply':'run'](el('source').value,{path});
    } catch(error) { el('code-log').textContent=error.message; }
  }
  const editor = setupSynthMonacoEditor({
    textarea:el('source'),editorHost:el('editor'),editorNote:el('editor-note'),
    getPath:()=>path,listFiles:()=>workspace.working.list(),openFile,visible:()=>!el('code').hidden,
    onEdit:()=>workspace.working.writeText(path,el('source').value),run:execute,chip:'mea8000',declarationsOnly:true,
    transformDeclarations:source=>selectCodeHostDeclarations(source,{
      globals:['CH1','useSoundChip','file','liveLoop','sleep','setBpm','beat','log','stopLoop','parseNoteName'],
      apiName:'MeaCodeGlobals',banner:'Tetorica MEA8000 Synth',customTypes:types})
  });
  el('run').onclick=()=>execute(false);
  el('apply').onclick=()=>execute(true);
  el('stop').onclick=()=>runtime.stop();
  return {
    open(next) { path=next; editor.setSource(workspace.working.get(path).data,path); },
    show() { editor.load().then(()=>editor.layout()); },
    stop:()=>runtime.stop(),
    get path(){return path;}
  };
}
