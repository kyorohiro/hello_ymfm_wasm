// SPDX-License-Identifier: BSD-3-Clause
import { createPlaygroundCodeRuntime } from '../js/playground_code_runtime.js';
import { createSynthCodeProject } from '../synth/synth_code_project.js';
import { setupSynthMonacoEditor } from '../synth/synth_monaco_editor.js';
import { selectCodeHostDeclarations } from '../synth/synth_code_declarations.js';
import { pitchByte } from './keyboard.js';
import { validatePreset } from './project.js';

const types = `
interface SpeechPreset { version: 1; pitch: number; frames: number[][]; }
interface MeaChip {
  selectedPreset(): SpeechPreset;
  readPreset(path: string): Promise<SpeechPreset>;
  noteOn(channel: typeof CH1, note?: string | number, preset?: SpeechPreset): void;
  noteOff(channel: typeof CH1): void;
}
declare function useSoundChip(name: "mea8000"): Promise<MeaChip>;
`;
export function setupCode({workspace, audio, now, currentPreset, start, stop, openFile}) {
  const el = id => document.getElementById(id);
  let path = '/index.js';
  const project = createSynthCodeProject({fs:workspace.working,savedFs:workspace.saved},{version:'saved'});
  const checkChannel = channel => { if (channel!==0) throw RangeError('MEA8000 uses CH1.'); };
  const chip = {
    selectedPreset:currentPreset,
    async readPreset(name) {
      if (typeof name!=='string' || !name.startsWith('/')) throw Error('Use an absolute Files path, e.g. /presets/さ.json.');
      return validatePreset(await project.readFile(name,{type:'json'}));
    },
    noteOn(channel,note,preset=currentPreset()) {
      checkChannel(channel);
      validatePreset(preset);
      start(note===undefined ? preset.pitch : pitchByte(note),preset.frames.map(row=>Array.from(row)));
    },
    noteOff(channel) { checkChannel(channel); stop(); },
  };
  const runtime = createPlaygroundCodeRuntime({
    ensureReady:audio,now,supportedSoundChips:['mea8000'],useSoundChip:()=>chip,
    prepareSource:project.prepareSource,readFile:project.readFile,
    beforeStopSoundChips:stop,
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
