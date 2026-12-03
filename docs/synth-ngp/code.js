import {registerFile,removeFile,selectFile,editText,saveText,workingText,modified,registerWriter} from './files.js';
// SPDX-License-Identifier: BSD-3-Clause
import {createPlaygroundCodeRuntime} from '../js/playground_code_runtime.js';
import {setupSynthMonacoEditor} from '../synth/synth_monaco_editor.js';
import {selectCodeHostDeclarations} from '../synth/synth_code_declarations.js';

const declarations = `
type ToneChannel = typeof CH1 | typeof CH2 | typeof CH3;
type PocketPreset = {version:1;period:number;attenuation:[number,number]} &
  ({kind:"tone"} | {kind:"noise";mode:"white"|"periodic";clock:0|1|2|3});
type PocketWrite = {offsetSeconds:number;port:number;value:number};
type PocketPlan = {chip:"t6w28";version:1;referenceSampleRate:number;writes:PocketWrite[]};
interface PocketBuilder {
  atSeconds(offset:number):PocketBuilder;
  atSample(offset:number):PocketBuilder;
  setNoise(type:"white"|"periodic",period:number):PocketBuilder;
  keyOn(ch:ToneChannel|typeof CH4):PocketBuilder;
  keyOff(ch:ToneChannel|typeof CH4):PocketBuilder;
  setPeriod(ch:ToneChannel,period:number):PocketBuilder;
  setAttenuation(ch:ToneChannel|typeof CH4,left:number,right:number):PocketBuilder;
  noteOn(ch:ToneChannel,note:string|number):PocketBuilder;
  noteOff(ch:ToneChannel|typeof CH4):PocketBuilder;
}
interface PocketPSG {
  build(record:(builder:PocketBuilder)=>void,options?:{referenceSampleRate?:number}):PocketPlan;
  compile(plan:PocketPlan):Promise<PocketWrite[]>;
  schedule(plan:PocketPlan,options:{name:string;repeatSeconds?:number}):Promise<unknown>;
  clearSchedule(name:string):Promise<unknown>;
  readPreset(path:string):PocketPreset;
  setPreset(ch:ToneChannel|typeof CH4,preset:PocketPreset):void;
  setKeyboardChannels(channels:ToneChannel[]):void;
  setAttenuation(ch:ToneChannel|typeof CH4,left:number,right:number):void;
  setPeriod(ch:ToneChannel,period:number):void;
  setNoise(type:"white"|"periodic",period:number):void;
  noteOn(ch:ToneChannel,note:string|number):void;
  keyOn(ch:ToneChannel|typeof CH4):void;
  keyOff(ch:ToneChannel|typeof CH4):void;
  noteOff(ch:ToneChannel|typeof CH4):void;
}
declare function useSoundChip(name:"t6w28"):Promise<PocketPSG>;
declare function useSoundChip(name:"ngpdac"):Promise<{play(side:"left"|"right",sample?:string):void;setRate(side:"left"|"right",hz:number):void}>;
`;
export const entryScript='/index.js';
export const examples=[entryScript,'/examples/play-captured-voice.js','/examples/pocket-groove.js','/examples/pocket-title.js','/examples/noise-clock.js','/examples/stereo-pan.js','/examples/dac-files.js','/examples/dac-rate.js','/examples/scheduled-echo.js','/examples/scheduled-noise.js'];
export const userScriptsKey='tetorica-ngp-t6w28:user-scripts';
export function isUserScript(path){
  return typeof path==='string'&&/^\/[\p{L}\p{N}_-][\p{L}\p{N} ._-]*\.js$/u.test(path)&&path!==entryScript&&path!=='/cassette.metadata.js';
}
export function draftKey(file){
  const key='tetorica-ngp-t6w28:code';
  return file==='/examples/pocket-groove.js'?key:key+file;
}
export function setupCode({audio,now,chip,dac,stop}){
  const el=id=>document.getElementById(id);
  const userScripts=new Map();
  let legacyIndex;
  try{
    const saved=JSON.parse(localStorage.getItem(userScriptsKey)??'[]');
    for(const [file,text] of saved){
      if(file===entryScript&&typeof text==='string')legacyIndex=text;
      else if(isUserScript(file)&&typeof text==='string')userScripts.set(file,text);
    }
  }catch(error){el('script-status').textContent='Could not read saved scripts: '+error.message;}
  if(legacyIndex!==undefined&&localStorage.getItem(draftKey(entryScript))===null) localStorage.setItem(draftKey(entryScript),legacyIndex);
  const savedText=new Map(userScripts);
  const drafts=new Map([...userScripts].map(([file,text])=>[file,workingText(file,text)])), source=el('source');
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
    if(modified(path)){el('code-log').textContent='Save '+path+' before Run or Apply.';return;}
    el('code-log').textContent='';
    try{await runtime[apply?'apply':'run'](source.value,{path});}
    catch(error){el('code-log').textContent=error.message;}
  }
  registerWriter('.js',(file,text)=>{
    if(userScripts.has(file)){
      const next=new Map(userScripts).set(file,text);
      localStorage.setItem(userScriptsKey,JSON.stringify([...next]));
      userScripts.set(file,text);
    }else localStorage.setItem(draftKey(file),text);
    savedText.set(file,text);
  },file=>{
    const text=savedText.get(file);
    drafts.set(file,text);
    if(file===path)editor.setSource(text,file);
  });
  document.addEventListener('keydown',event=>{
    if((!event.metaKey&&!event.ctrlKey)||event.shiftKey||event.altKey||event.key.toLowerCase()!=='s'||
        !ready||el('code-panel').hidden||el('performance').hidden)return;
    event.preventDefault();event.stopPropagation();
    try{saveText(path);el('script-status').textContent='Saved '+path;}
    catch(error){el('script-status').textContent=error.message;}
  },true);
  const editor=setupSynthMonacoEditor({
    textarea:source,editorHost:el('editor'),editorNote:el('editor-note'),getPath:()=>path,
    listFiles:()=>Array.from(drafts,([path,data])=>({path,type:'text',data})),openFile:openScript,
    onEdit(){
      drafts.set(path,source.value);
      try{
        editText(path,source.value,savedText.get(path));
      }catch(error){el('script-status').textContent='Could not save '+path+': '+error.message;}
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
    for(const [file,text] of entries){savedText.set(file,text);drafts.set(file,workingText(file,text));}
  }
  function ensureExamples(){
    return initialized??=loadExamples().catch(error=>{initialized=null;throw error;});
  }
  const chips=['psg','dac','mixer','setting'];
  let codeMode=false, lastChip='psg';
  const output=document.querySelector('.bezel');
  const chipSection=el('chip-section');
  function showPanel(name){
    if(codeMode&&(name==='psg'||name==='dac'))el(name+'-panel').prepend(output);
    else chipSection.before(output);
    const instrument=chips.includes(name);
    if(instrument)lastChip=name;
    const group=codeMode?[...chips,'keyboard','code']:instrument?chips:['keyboard','code'];
    for(const panel of group){
      el(panel+'-panel').hidden=panel!==name;
      el(panel+'-tab').setAttribute('aria-pressed',panel===name);
    }
    el('performance').hidden=codeMode&&instrument;
    el('chip-section').classList.toggle('tabs-only',codeMode&&!instrument);
    el('status').hidden=codeMode&&name!=='keyboard';
  }
  function setMode(code){
    codeMode=code;
    document.documentElement.classList.toggle('code-mode',code);
    el('mode-code').setAttribute('aria-pressed',code);
    el('mode-synth').setAttribute('aria-pressed',!code);
    if(code){
      el('workspace-toolbar').prepend(el('chip-tabs'));
      el('chip-tabs').prepend(el('code-tab'));
      el('chip-tabs').append(el('keyboard-tab'));
    }else{
      chipSection.prepend(el('chip-tabs'));
      el('performance-tabs').append(el('keyboard-tab'),el('code-tab'));
      showPanel(lastChip);showPanel('keyboard');
    }
  }
  el('mode-code').onclick=()=>{setMode(true);openScript(requested,false);};
  el('mode-synth').onclick=()=>setMode(false);
  for(const name of chips)el(name+'-tab').onclick=()=>showPanel(name);
  async function openScript(file,fromFiles=true){
    if(!examples.includes(file)&&!userScripts.has(file))return;
    requested=file;
    if(fromFiles)setMode(true);
    showPanel('code');
    try{
      source.readOnly=!ready;
      await ensureExamples();
      if(requested!==file)return;
      path=file;
      editor.setSource(drafts.get(path),path);
      el('code-path').textContent=path;
      selectFile(path);
      ready=true;source.readOnly=false;updateRun();
      await editor.load();editor.layout();
    }catch(error){el('code-log').textContent=error.message;}
  }
  function addFileButton(file){
    registerFile(file,()=>openScript(file));
  }
  for(const file of [...examples,...userScripts.keys()])addFileButton(file);
  el('new-script').onclick=async()=>{
    let suggestion='my-song';
    for(let i=2;userScripts.has('/'+suggestion+'.js');i++)suggestion='my-song-'+i;
    const name=prompt('JavaScript filename',suggestion+'.js')?.trim();
    if(!name)return;
    let file=name.startsWith('/')?name:'/'+name;
    if(!file.endsWith('.js'))file+='.js';
    if(!isUserScript(file)||userScripts.has(file)){
      el('script-status').textContent=userScripts.has(file)?'File already exists: '+file:'Choose a JavaScript filename in the project root.';
      return;
    }
    const text='const psg = await useSoundChip("t6w28");\n\nliveLoop("melody", async () => {\n  psg.noteOn(CH1, "C4");\n  await sleep(0.25);\n  psg.noteOff(CH1);\n  await sleep(0.25);\n});\n';
    try{
      localStorage.setItem(userScriptsKey,JSON.stringify([...userScripts,[file,text]]));
    }catch(error){el('script-status').textContent=error.message;return;}
    userScripts.set(file,text);savedText.set(file,text);drafts.set(file,text);addFileButton(file);
    el('script-status').textContent='';
    await openScript(file);
  };
  el('keyboard-tab').onclick=()=>showPanel('keyboard');
  el('code-tab').onclick=()=>openScript(requested,false);
  el('run').onclick=()=>execute(false);
  el('apply').onclick=()=>execute(true);
  el('stop').onclick=()=>runtime.stop();
  async function editFile(action,file,dest){
    await ensureExamples();
    if(dest){
      if(!isUserScript(dest)||drafts.has(dest))throw Error('Choose an unused JavaScript filename in the project root.');
      savedText.set(dest,drafts.get(file));userScripts.set(dest,drafts.get(file));drafts.set(dest,drafts.get(file));addFileButton(dest);
    }
    if(action!=='duplicate'){
      userScripts.delete(file);savedText.delete(file);drafts.delete(file);
      removeFile(file);
    }
    localStorage.setItem(userScriptsKey,JSON.stringify([...userScripts]));
    if(dest||file===path)await openScript(dest??examples[0]);
  }
  return {editFile,async listScripts(){
    await ensureExamples();
    return Array.from(drafts,([path,data])=>({path,type:'text',data}));
  }};
}
