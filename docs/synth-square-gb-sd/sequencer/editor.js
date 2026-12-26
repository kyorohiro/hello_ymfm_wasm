// SPDX-License-Identifier: BSD-3-Clause
import {compilePart} from './draft.js';

export async function createEditor(host,onChange){
  const {loadMonacoRuntime}=await import('../../playground/playground_monaco.js');
  const url=new URL('../../synth-dmg/vendor/monaco/vs/loader.js',import.meta.url);
  const m=await loadMonacoRuntime(url.href);
  const language='square-gb-sequence';
  m.languages.register({id:language});
  m.languages.setMonarchTokensProvider(language,{ignoreCase:true,tokenizer:{root:[
    [/;.*/,'comment'],[/[a-z_]\w*:/,'type'],[/\$[0-9a-f]+|[+-]?\d+/,'number'],
    [/\b(note|rest|hold|octave|shift|tempo|stereo|volume|duty|wave|vibrato|counter2?|repeat2?|jumpif|jump|end)\b/,'keyword']
  ]}});
  const editor=m.editor.create(host,{model:null,theme:'vs-dark',automaticLayout:true,
    minimap:{enabled:false},scrollBeyondLastLine:false,fontSize:14,lineHeight:23,
    ariaLabel:'Edited GB sequence',glyphMargin:false,lineNumbersMinChars:3});
  const marker=editor.createDecorationsCollection();
  const models=new Map(),states=new Map();
  return {
    clear(){
      editor.setModel(null);
      for(const model of models.values())model.dispose();
      models.clear();states.clear();
    },
    select(part,ch){
      const prev=editor.getModel();
      if(prev)states.set(prev,editor.saveViewState());
      if(!models.has(part)){
        const model=m.editor.createModel(part.text,language);
        models.set(part,model);
        function validate(){
          const errors=[];
          try{compilePart(part,ch);}
          catch(error){
            const n=Number(/^Line (\d+)/.exec(error.message)?.[1]??1);
            errors.push({severity:m.MarkerSeverity.Error,message:error.message,startLineNumber:n,
              endLineNumber:n,startColumn:1,endColumn:model.getLineMaxColumn(n)});
          }
          m.editor.setModelMarkers(model,language,errors);
        }
        model.onDidChangeContent(()=>{
          part.text=model.getValue();
          validate();onChange(part);
        });
        validate();
      }
      const next=models.get(part);
      editor.setModel(next);
      if(states.has(next))editor.restoreViewState(states.get(next));
      editor.layout();
    },
    highlight(n,follow){
      marker.clear();
      if(!n)return;
      marker.set([{range:new m.Range(n,1,n,1),options:{isWholeLine:true,className:'draftPlaying'}}]);
      if(follow)editor.revealLineInCenterIfOutsideViewport(n);
    }
  };
}
