// SPDX-License-Identifier: BSD-3-Clause
export function soundPaths(line,column,files) {
  const prefix=line.slice(0,column-1);
  const match=prefix.match(/\.(?:(fm|psg)\s*\.setInstrument\s*\([^,]+,|dac\s*\.play\s*\()\s*(['"])([^'"]*)$/);
  if(!match) return [];
  const bank=match[1]??'dac', start=column-match[3].length;
  const tail=line.slice(column-1).match(/^[\w./-]*/)[0];
  const end=column+tail.length;
  const quote=line[end-1]===match[2]?'':match[2];
  const typed=match[3].replace(/^\//,'');
  const folder=typed.startsWith('t')?'tables/':'';
  return [...files].filter(path=>path.startsWith(bank+'/'))
    .map(path=>folder+path).filter(path=>path.startsWith(typed))
    .map(path=>({path,start,end,insertText:path+quote}));
}

export function codeEditor(input,files,run,changed) {
  const host=document.getElementById('jsMonaco'),note=document.getElementById('jsNote');
  let loading,editor;
  input.oninput=changed;
  input.onkeydown=e=>{
    if(e.key==='Enter' && (e.ctrlKey||e.metaKey)) {
      e.preventDefault();
      if(!e.repeat) run(e.shiftKey);
    }
  };
  async function init() {
    note.textContent='Loading Monaco…';
    const {initializePlaygroundMonaco}=await import('../playground/playground_monaco.js');
    let selection;
    await initializePlaygroundMonaco({
      editor:input,editorHost:host,getEditorValue(){
        selection=document.activeElement===input?[input.selectionStart,input.selectionEnd]:null;
        return input.value;
      },
      monacoLoaderUrl:new URL('../synth-dmg/vendor/monaco/vs/loader.js',import.meta.url).href,
      declarationsOnly:true,declarationFiles:['../synth-smps/smps'],requireJavaScriptWorker:true,
      setEditorAdapter(){},
      setEditorNote(message){note.textContent=message.includes('failed')?message:'';},
      onMonacoEditorReady({monaco,monacoEditor,monacoModel}) {
        editor=monacoEditor;
        host.hidden=false;
        editor.layout();
        if(selection && host.getClientRects().length) {
          const [start,end]=selection.map(offset=>monacoModel.getPositionAt(offset));
          editor.setSelection(monaco.Range.fromPositions(start,end));
          editor.focus();
        }
        editor.onDidChangeModelContent(()=>{input.value=editor.getValue();changed();});
        const enter=monaco.KeyMod.CtrlCmd|monaco.KeyCode.Enter;
        editor.addCommand(enter,()=>run(false));
        editor.addCommand(enter|monaco.KeyMod.Shift,()=>run(true));
        const provider=monaco.languages.registerCompletionItemProvider('javascript',{
          triggerCharacters:['"', "'",'/'],
          provideCompletionItems(model,{lineNumber,column}) {
            if(model!==monacoModel) return;
            const paths=soundPaths(model.getLineContent(lineNumber),column,files());
            return {suggestions:paths.map(({path,start,end,insertText})=>({
              label:path,insertText,kind:monaco.languages.CompletionItemKind.File,
              range:new monaco.Range(lineNumber,start,lineNumber,end)
            }))};
          }
        });
        editor.onDidDispose(()=>provider.dispose());
      }
    });
  }
  return {
    show(){
      loading??=init().catch(()=>{note.textContent='Monaco unavailable. Plain text editing enabled.';});
      editor?.layout();
    },
    set(value,reset){
      input.value=value;
      if(editor && (reset || editor.getValue()!==value)) editor.setValue(value);
    }
  };
}
