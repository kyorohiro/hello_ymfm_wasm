// SPDX-License-Identifier: BSD-3-Clause
import {projectRuntime} from './code.js';
import {instrumentPath} from './instruments.js';

import {example} from './code_examples.js';

export function bindCode(audio,save,stopPlayback,editorChannel,openScript){
  const $=id=>document.getElementById(id);
  const run=$('codeRun'),halt=$('codeStop'),status=$('codeStatus');
  const input=$('codeText'),host=$('codeEditor'),paths=$('codeInstrument');
  let fs,script,adapter,loading,session,switching=false;
  const value=()=>adapter?.getValue()??input.value;
  const changed=()=>{
    if(switching)return;
    const source=value();
    save(script,source);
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
      },()=>audio(current,3),editorChannel);
      status.textContent='Running';
      const result=await runtime.run(source);
      // Let the final queued release reach the speakers before automatic Stop.
      while(current()&&!result.loopNames.length&&runtime.draining)
        await new Promise(resolve=>setTimeout(resolve,16));
      if(current()&&!result.loopNames.length&&!runtime.sounding){
        const message=status.textContent;
        stop();status.textContent=message==='Running'?'Done':message;
      }
    }catch(error){fail(error);}
  };
  const scripts=$('codeExample');
  scripts.onchange=()=>openScript(scripts.value);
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
  function show(files,requested){
    stop();
    script=requested??(files===fs?script:'/index.js');
    fs=files;
    const names=fs.list().map(f=>f.path).filter(p=>instrumentPath.test(p)).sort();
    names.push(...fs.list().map(f=>f.path).filter(p=>p.endsWith('.sfx')).sort());
    paths.replaceChildren(new Option('Insert path…',''),...names.map(p=>new Option(p,p)));
    paths.disabled=!names.length;
    if(!fs.get('/index.js'))save('/index.js',example());
    const filesJs=fs.list().map(f=>f.path).filter(p=>p.startsWith('/examples/')).sort();
    scripts.replaceChildren(...['/index.js',...filesJs].map(p=>new Option(p,p)));
    scripts.value=script;
    const source=fs.get(script).data;
    switching=true;
    if(adapter){if(adapter.getValue()!==source)adapter.setValue(source);}
    else input.value=source;
    switching=false;
    status.textContent=source?'Ready':'Choose an example or enter JavaScript.';
    loading??=init().catch(e=>{status.textContent=e.message;});
  }
  return {show,stop};
}
