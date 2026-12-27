// SPDX-License-Identifier: BSD-3-Clause
import {effectPath} from './paths.js';
import {projectRuntime} from './code.js';
import {instrumentPath} from './instruments.js';
import {registerSnapshot} from '../analyzer/gbs_playback.js';
import {example} from './code_examples.js';

// Only offer Project files in the driver's path arguments.
export function pathSuggestions(line,column,paths){
  const before=line.slice(0,column-1),after=line.slice(column-1);
  const match=/\.(setInstrument\(\s*[^,()]+,|instrument\(|playSfx\()\s*(?:(["'])([^"'\\]*))?$/.exec(before);
  if(!match)return [];
  const [,method,quote,prefix='']=match;
  const end=quote?after.indexOf(quote):-1;
  const startColumn=column-prefix.length,endColumn=column+Math.max(0,end);
  const pattern=method==='playSfx('?effectPath:instrumentPath;
  return paths.filter(path=>pattern.test(path)).sort().map(path=>({
    label:path,startColumn,endColumn,
    insertText:quote?path.replaceAll(quote,'\\'+quote)+(end<0?quote:''):JSON.stringify(path)
  }));
}

export function bindCode(audio,save,stopPlayback,chip,openScript,transport){
  const $=id=>document.getElementById(id);
  const apply=$('codeApply');
  const run=$('codeRun'),halt=$('codeStop'),status=$('codeStatus');
  const input=$('codeText'),host=$('codeEditor');
  let fs,script,adapter,loading,session,switching=false;
  const value=()=>adapter?.getValue()??input.value;
  function pending(){
    const dirty=!!session&&value()!==session.source;
    $('codePending').hidden=!dirty;
    apply.disabled=!dirty||!session?.ready;
  }
  const changed=()=>{
    if(switching)return;
    const source=value();
    save(script,source);
    pending();
  };
  input.oninput=changed;
  function stop(){
    if(!session)return;
    const old=session;
    session=null;
    pending();
    old.runtime?.stop();
    run.disabled=false;halt.disabled=true;
    status.textContent='Stopped';
    transport('Stopped');
  }
  halt.onclick=stopPlayback;
  // Mirror actual register writes without resetting the audio engine or running a second driver.
  function observe(ready,token){
    if(!ready||session!==token)return;
    const {apu,context}=ready,values=[],last=[],words=[];
    let scheduled=false;
    chip.output(context);
    return {...ready,apu:{...apu,writeGameboyApu(r,v){
      apu.writeGameboyApu(r,v);
      if(session!==token)return;
      words.push(r<<8|v);
      // Keep the backlog bounded when animation frames are suspended.
      if(words.length>=256){
        registerSnapshot(values,words,3,last);
        words.length=0;
      }
      if(!scheduled){
        scheduled=true;
        requestAnimationFrame(()=>{
          scheduled=false;
          if(session===token)chip.update(registerSnapshot(values,words,3,last));
          words.length=0;
        });
      }
    }}};
  }
  run.onclick=()=>execute(false);
  apply.onclick=()=>execute(true);
  async function execute(update){
    if(!update)stopPlayback();
    const source=value(),token=update?session:(session={source}),current=()=>session===token;
    token.ready=false;
    pending();
    run.disabled=true;halt.disabled=false;
    if(!update)transport('Code','Code running');
    status.textContent=update?'Applying…':'Loading audio…';
    function fail(error){
      if(!current())return;
      stop();status.textContent=error.message;
    }
    try{
      if(!update){
        const ready=observe(await audio(current,2),token);
        if(!current())return;
        token.runtime=projectRuntime(fs,ready,fail,line=>{
          if(current())status.textContent=line;
        },async()=>observe(await audio(current,3),token),chip.channel);
      }
      const {runtime}=token;
      status.textContent='Running';
      const result=await runtime[update?'apply':'run'](source,{path:script});
      if(!current())return;
      token.source=source;
      // Let the final queued release reach the speakers before automatic Stop.
      while(current()&&!result.loopNames.length&&runtime.draining)
        await new Promise(resolve=>setTimeout(resolve,16));
      if(!current())return;
      if(!result.loopNames.length&&!runtime.sounding){
        const message=status.textContent;
        stop();status.textContent=message==='Running'?'Done':message;
      }else{
        token.ready=true;pending();
      }
    }catch(error){
      if(update&&current()){
        token.ready=true;pending();status.textContent=error.message;
      }else fail(error);
    }
  }
  const scripts=$('codeExample');
  scripts.onchange=()=>openScript(scripts.value);
  async function init(){
    const {initializePlaygroundMonaco}=await import('../../playground/playground_monaco.js');
    await initializePlaygroundMonaco({
      editor:input,editorHost:host,getEditorValue:value,
      monacoLoaderUrl:new URL('../../synth-dmg/vendor/monaco/vs/loader.js',import.meta.url).href,
      declarationsOnly:true,declarationFiles:['../synth-square-gb-sd/project-driver'],
      setEditorAdapter:a=>{adapter=a;},
      setEditorNote:message=>{if(message.includes('failed'))status.textContent=message;},
      onMonacoEditorReady({monaco,monacoEditor}){
        const provider=monaco.languages.registerCompletionItemProvider('javascript',{
          triggerCharacters:['"', "'",'/'],
          provideCompletionItems(model,{lineNumber,column}){
            if(model!==monacoEditor.getModel())return;
            const items=pathSuggestions(model.getLineContent(lineNumber),column,fs.list().map(f=>f.path));
            return {suggestions:items.map(({label,startColumn,endColumn,insertText})=>({
              label,insertText,kind:monaco.languages.CompletionItemKind.File,
              range:new monaco.Range(lineNumber,startColumn,lineNumber,endColumn)
            }))};
          }
        });
        monacoEditor.onDidDispose(()=>provider.dispose());
        host.hidden=false;monacoEditor.layout();
        monacoEditor.onDidChangeModelContent(changed);
      }
    });
  }
  function show(files,requested){
    if(files!==fs||requested&&requested!==script)stop();
    script=requested??(files===fs&&files.get(script)?script:'/index.js');
    fs=files;
    if(!fs.get('/index.js'))save('/index.js',example());
    const filesJs=fs.list().map(f=>f.path).filter(p=>p.endsWith('.js')&&p!=='/index.js').sort();
    scripts.replaceChildren(...['/index.js',...filesJs].map(p=>new Option(p,p)));
    scripts.value=script;
    const source=fs.get(script).data;
    switching=true;
    if(adapter){if(adapter.getValue()!==source)adapter.setValue(source);}
    else input.value=source;
    switching=false;
    if(!session)status.textContent=source?'Ready':'Choose an example or enter JavaScript.';
    loading??=init().catch(e=>{status.textContent=e.message;});
  }
  return {show,stop,get active(){return !!session;}};
}
