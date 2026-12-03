// SPDX-License-Identifier: BSD-3-Clause
import { createPlaygroundCodeRuntime } from '../js/playground_code_runtime.js';
import { createSynthCodeProject } from '../synth/synth_code_project.js';
import { setupSynthMonacoEditor } from '../synth/synth_monaco_editor.js';
import { selectCodeHostDeclarations } from '../synth/synth_code_declarations.js';
import { pitchByte } from './keyboard.js';
import { patchFrame } from './frames.js';
import { validatePreset } from './project.js';

const types = `
interface SpeechPreset { version: 1; pitch: number; frames: number[][]; }
interface SpeechFramePatch {
  f1Hz?:number; f2Hz?:number; f3Hz?:number;
  bw1Hz?:number; bw2Hz?:number; bw3Hz?:number; bw4Hz?:number;
  durationMs?:8|16|32|64; amp?:number; delta?:number; noise?:boolean;
}
interface SpeechPresetPatch { pitch?:number; frames?:Record<number,SpeechFramePatch>; }
interface MeaChip {
  selectedPreset(): SpeechPreset;
  readPreset(path: string): Promise<SpeechPreset>;
  setPreset(channel: typeof CH1, preset: SpeechPreset | SpeechPresetPatch): void;
  setFrame(channel: typeof CH1, index:number, params:SpeechFramePatch): void;
  keyOn(channel: typeof CH1): void;
  keyOff(channel: typeof CH1): void;
  noteOn(channel: typeof CH1, note?: string | number, preset?: SpeechPreset): void;
  noteOff(channel: typeof CH1): void;
}
declare function useSoundChip(name: "mea8000"): Promise<MeaChip>;
`;
export function setupCode({workspace, audio, now, currentPreset, start, update, stop, openFile}) {
  const el = id => document.getElementById(id);
  let path = '/index.js';
  const project = createSynthCodeProject({fs:workspace.working,savedFs:workspace.saved},{version:'saved'});
  const checkChannel = channel => { if (channel!==0) throw RangeError('MEA8000 uses CH1.'); };
  function copyPreset(preset,pitch=preset.pitch) {
    return {version:1,pitch,frames:Array.from(preset.frames,row=>Array.from(row))};
  }
  let configured;
  const chip = {
    selectedPreset:currentPreset,
    async readPreset(name) {
      if (typeof name!=='string' || !name.startsWith('/')) throw Error('Use an absolute Files path, e.g. /presets/さ.json.');
      return validatePreset(await project.readFile(name,{type:'json'}));
    },
    setPreset(channel,preset) {
      checkChannel(channel);
      if (!preset || typeof preset!=='object' || Array.isArray(preset)) throw TypeError('Expected a preset or patch.');
      if ('version' in preset || Array.isArray(preset.frames)) {
        configured=copyPreset(validatePreset(preset));
        update(configured.frames);
        return;
      }
      const next=copyPreset(configured ?? currentPreset());
      for(const key of Object.keys(preset)) {
        if(key!=='pitch' && key!=='frames') throw Error('Unknown preset field: '+key);
      }
      if(preset.pitch!==undefined) next.pitch=preset.pitch;
      if(preset.frames!==undefined) {
        if(!preset.frames || typeof preset.frames!=='object') throw TypeError('Expected a frame index map.');
        for(const [key,params] of Object.entries(preset.frames)) {
          const index=Number(key);
          if(!Number.isInteger(index) || index<0 || String(index)!==key || index>=next.frames.length)
            throw RangeError('Frame index outside the configured phrase: '+key);
          next.frames[index]=patchFrame(next.frames[index],params);
        }
      }
      configured=validatePreset(next);
      if(preset.frames!==undefined) update(configured.frames);
    },
    setFrame(channel,index,params) {
      if(!Number.isInteger(index)) throw RangeError('Expected a zero-based frame index.');
      chip.setPreset(channel,{frames:{[index]:params}});
    },
    keyOn(channel) {
      checkChannel(channel);
      const preset=configured ?? currentPreset();
      start(preset.pitch,preset.frames);
    },
    keyOff(channel) { checkChannel(channel); stop(true); },
    noteOn(channel,note,preset=currentPreset()) {
      checkChannel(channel);
      validatePreset(preset);
      const pitch=note===undefined ? preset.pitch : pitchByte(note);
      configured=copyPreset(preset,pitch);
      start(pitch,configured.frames);
    },
    noteOff(channel) { checkChannel(channel); stop(); },
  };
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
    resetPreset:()=>{configured=undefined;},
    get path(){return path;}
  };
}
