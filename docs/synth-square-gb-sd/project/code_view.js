// SPDX-License-Identifier: BSD-3-Clause
import {projectRuntime} from './code.js';
import {instrumentPath} from './instruments.js';

export function example(path){
  if(path.endsWith('.sfx'))return `const gb = await useSoundChip("square-gb");
await gb.playSfx(${JSON.stringify(path)});
`;
  return `const gb = await useSoundChip("square-gb");
const instrument = gb.instrument(${JSON.stringify(path)});
const note = instrument.noteOn(60);
await sleep(1);
note.noteOff();
`;
}

export function bindCode(audio,save,stopPlayback){
  const $=id=>document.getElementById(id);
  const run=$('codeRun'),halt=$('codeStop'),status=$('codeStatus');
  const input=$('codeText'),host=$('codeEditor'),paths=$('codeInstrument');
  let fs,adapter,loading,session,switching=false;
  const value=()=>adapter?.getValue()??input.value;
  const changed=()=>{
    if(switching)return;
    const source=value();
    save(source);
    if(session)$('codePending').hidden=source===session.source;
  };
  input.oninput=changed;
  function stop(){
    if(!session)return;
    const old=session;
    session=null;
    $('codePending').hidden=true;
    old.runtime?.stop();
    run.disabled=false;halt.disabled=true;
    status.textContent='Stopped';
  }
  halt.onclick=stop;
  run.onclick=async()=>{
    stopPlayback();
    const source=value(),token=session={source},current=()=>session===token;
    run.disabled=true;halt.disabled=false;
    status.textContent='Loading audio…';
    function fail(error){
      if(!current())return;
      stop();status.textContent=error.message;
    }
    try{
      const ready=await audio(current,2);
      if(!current())return;
      const runtime=token.runtime=projectRuntime(fs,ready,fail,line=>{
        if(current())status.textContent=line;
      });
      status.textContent='Running';
      const result=await runtime.run(source);
      if(current()&&!result.loopNames.length&&!runtime.sounding){
        const message=status.textContent;
        stop();status.textContent=message==='Running'?'Done':message;
      }
    }catch(error){fail(error);}
  };
  paths.onchange=()=>{
    if(!paths.value)return;
    const literal=JSON.stringify(paths.value);
    if(adapter)adapter.insertText(literal);
    else{input.setRangeText(literal,input.selectionStart,input.selectionEnd,'end');input.focus();changed();}
    paths.selectedIndex=0;
  };
  async function init(){
    const {initializePlaygroundMonaco}=await import('../../playground/playground_monaco.js');
    await initializePlaygroundMonaco({
      editor:input,editorHost:host,getEditorValue:value,
      monacoLoaderUrl:new URL('../../synth-dmg/vendor/monaco/vs/loader.js',import.meta.url).href,
      declarationsOnly:true,declarationFiles:['../synth-square-gb-sd/project-driver'],
      setEditorAdapter:a=>{adapter=a;},
      setEditorNote:message=>{if(message.includes('failed'))status.textContent=message;},
      onMonacoEditorReady({monacoEditor}){
        host.hidden=false;monacoEditor.layout();
        monacoEditor.onDidChangeModelContent(changed);
      }
    });
  }
  function show(files){
    fs=files;
    const names=fs.list().map(f=>f.path).filter(p=>instrumentPath.test(p)).sort();
    names.push(...fs.list().map(f=>f.path).filter(p=>p.endsWith('.sfx')).sort());
    paths.replaceChildren(new Option('Insert path…',''),...names.map(p=>new Option(p,p)));
    paths.disabled=!names.length;
    const source=fs.get('/index.js')?.data??(names.length?example(names[0]):'');
    if(!fs.get('/index.js')&&source)save(source);
    switching=true;
    if(adapter){if(adapter.getValue()!==source)adapter.setValue(source);}
    else input.value=source;
    switching=false;
    status.textContent=source?'Ready':'Sequence → right-click NOTE → Audition Instrument → Save instrument…';
    loading??=init().catch(e=>{status.textContent=e.message;});
  }
  return {show,stop};
}
