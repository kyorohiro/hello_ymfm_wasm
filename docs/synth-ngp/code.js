// SPDX-License-Identifier: BSD-3-Clause
import {createPlaygroundCodeRuntime} from '../js/playground_code_runtime.js';
import {setupSynthMonacoEditor} from '../synth/synth_monaco_editor.js';
import {selectCodeHostDeclarations} from '../synth/synth_code_declarations.js';

const declarations = `
type ToneChannel = typeof CH1 | typeof CH2 | typeof CH3;
type PocketPreset = {version:1;period:number;attenuation:[number,number]} &
  ({kind:"tone"} | {kind:"noise";mode:"white"|"periodic";clock:0|1|2|3});
interface PocketPSG {
  readPreset(path:string):PocketPreset;
  setPreset(ch:ToneChannel|typeof CH4,preset:PocketPreset):void;
  setKeyboardChannels(channels:ToneChannel[]):void;
  setAttenuation(ch:ToneChannel|typeof CH4,left:number,right:number):void;
  setPeriod(ch:ToneChannel,period:number):void;
  setNoise(type:"white"|"periodic",period:number):void;
  noteOn(ch:ToneChannel,note:string|number):void;
  keyOn(ch:ToneChannel|typeof CH4):void;
  noteOff(ch:ToneChannel|typeof CH4):void;
}
declare function useSoundChip(name:"t6w28"):Promise<PocketPSG>;
declare function useSoundChip(name:"ngpdac"):Promise<{play(side:"left"|"right",sample:"kick"|"rim"):void}>;
`;
export const examples=['/examples/pocket-groove.js','/examples/noise-clock.js'];
export function draftKey(file){
  const key='tetorica-ngp-t6w28:code';
  return file===examples[0]?key:key+file;
}
export function setupCode({audio,now,chip,dac,stop}){
  const el=id=>document.getElementById(id);
  const drafts=new Map(), source=el('source');
  let path=examples[0], requested=path, initialized;
  let ready=false,busy=false;
  function updateRun(){el('run').disabled=!ready||busy;}
  const runtime=createPlaygroundCodeRuntime({
    ensureReady:audio,now,supportedSoundChips:['t6w28','ngpdac'],
    useSoundChip:name=>name==='t6w28'?chip:dac,stopSoundChips:stop,
    onState(state){
      el('code-status').textContent=state.status;
      busy=state.busy;updateRun();
      el('apply').disabled=!state.running||state.busy;
      el('stop').disabled=!state.running&&!state.busy;
    },
    onLog(line){el('code-log').textContent=line;}
  });
  async function execute(apply){
    if(!ready||busy)return;
    try{await runtime[apply?'apply':'run'](source.value,{path});}
    catch(error){el('code-log').textContent=error.message;}
  }
  const editor=setupSynthMonacoEditor({
    textarea:source,editorHost:el('editor'),editorNote:el('editor-note'),getPath:()=>path,
    listFiles:()=>Array.from(drafts,([path,data])=>({path,type:'text',data})),openFile:openExample,
    onEdit(){
      drafts.set(path,source.value);
      try{localStorage.setItem(draftKey(path),source.value);}catch{}
    },
    run:execute,visible:()=>!el('code-panel').hidden,chip:'t6w28',declarationsOnly:true,
    transformDeclarations:source=>selectCodeHostDeclarations(source,{
      globals:['CH1','CH2','CH3','CH4','useSoundChip','liveLoop','sleep','setBpm','beat','log','stopLoop'],
      apiName:'PocketCodeGlobals',banner:'Tetorica NGP T6W28 Synth',customTypes:declarations})
  });
  async function loadExamples(){
    const entries=await Promise.all(examples.map(async file=>{
      let text;
      try{text=localStorage.getItem(draftKey(file));}catch{}
      if(text==null){
        const response=await fetch(new URL('.'+file,import.meta.url));
        if(!response.ok)throw Error('Could not load '+file);
        text=await response.text();
      }
      return [file,text];
    }));
    for(const [file,text] of entries)drafts.set(file,text);
  }
  function ensureExamples(){
    return initialized??=loadExamples().catch(error=>{initialized=null;throw error;});
  }
  function showPanel(name){
    for(const panel of ['keyboard','code']){
      el(panel+'-panel').hidden=panel!==name;
      el(panel+'-tab').setAttribute('aria-pressed',panel===name);
    }
  }
  async function openExample(file){
    if(!examples.includes(file))return;
    requested=file;
    showPanel('code');
    try{
      source.readOnly=!ready;
      await ensureExamples();
      if(requested!==file)return;
      path=file;
      editor.setSource(drafts.get(path),path);
      el('code-path').textContent=path;
      for(const button of el('example-files').children)
        button.setAttribute('aria-pressed',button.textContent===path);
      ready=true;source.readOnly=false;updateRun();
      await editor.load();editor.layout();
    }catch(error){el('code-log').textContent=error.message;}
  }
  for(const file of examples){
    const button=document.createElement('button');
    button.textContent=file;button.onclick=()=>openExample(file);
    el('example-files').append(button);
  }
  el('keyboard-tab').onclick=()=>showPanel('keyboard');
  el('code-tab').onclick=()=>openExample(requested);
  el('run').onclick=()=>execute(false);
  el('apply').onclick=()=>execute(true);
  el('stop').onclick=()=>runtime.stop();
  return async function listScripts(){
    await ensureExamples();
    return Array.from(drafts,([path,data])=>({path,type:'text',data}));
  };
}
