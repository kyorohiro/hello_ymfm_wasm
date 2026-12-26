// SPDX-License-Identifier: BSD-3-Clause
import {instructions,suggestions,hover,signature,branchAt,labelUses} from './language.js';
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
  const dialects=new WeakMap();
  const range=(n,start,end)=>new m.Range(n,start+1,n,end+1);
  m.languages.registerCompletionItemProvider(language,{
    triggerCharacters:[' ', ',', '$'],
    provideCompletionItems(model,{lineNumber:n,column}){
      const entries=dialects.get(model);
      if(!entries)return {suggestions:[]};
      const line=model.getLineContent(n);
      const items=suggestions(line,column-1,entries,()=>model.getLinesContent());
      return {suggestions:items.map(({label,entry,detail,start,end})=>({
        label,insertText:label,
        kind:entry?m.languages.CompletionItemKind.Keyword:m.languages.CompletionItemKind.Value,
        detail:entry?entry.opcode+' · '+entry.syntax:detail,
        documentation:entry?.description,range:range(n,start,end)
      }))};
    }
  });
  m.languages.registerSignatureHelpProvider(language,{
    signatureHelpTriggerCharacters:[' ', ','],
    signatureHelpRetriggerCharacters:[';'],
    provideSignatureHelp(model,{lineNumber:n,column}){
      const entries=dialects.get(model);
      if(!entries)return;
      const value=signature(model.getLineContent(n),column-1,entries);
      if(value)return {value,dispose(){}};
    }
  });
  function branch(model,n,column){
    const entries=dialects.get(model);
    if(entries)return branchAt(model.getLineContent(n),column-1,entries,()=>model.getLinesContent());
  }
  m.languages.registerDefinitionProvider(language,{
    provideDefinition(model,{lineNumber:n,column}){
      const hit=branch(model,n,column);
      if(!hit)return;
      const {line,column:start,name}=hit.dest;
      return {uri:model.uri,range:range(line,start,start+name.length)};
    }
  });
  function uses(model,{lineNumber,column}){
    const entries=dialects.get(model);
    if(entries)return labelUses(model.getLinesContent(),lineNumber,column-1,entries);
  }
  const span=({line,from,end})=>range(line,from,end);
  m.languages.registerReferenceProvider(language,{
    provideReferences(model,position,{includeDeclaration}){
      const hit=uses(model,position);
      if(!hit)return [];
      const locations=includeDeclaration?[hit.definition,...hit.references]:hit.references;
      return locations.map(loc=>({uri:model.uri,range:span(loc)}));
    }
  });
  m.languages.registerRenameProvider(language,{
    resolveRenameLocation(model,position){
      const hit=uses(model,position);
      if(!hit)return {rejectReason:'Select a uniquely defined label or branch target.'};
      const {from,end,word}=hit.token;
      return {range:range(position.lineNumber,from,end),text:word};
    },
    provideRenameEdits(model,position,name){
      const hit=uses(model,position);
      if(!hit)return {edits:[],rejectReason:'Cannot resolve this label.'};
      const rejectReason=hit.conflict(name);
      if(rejectReason)return {edits:[],rejectReason};
      return {edits:[hit.definition,...hit.references].map(loc=>({
        resource:model.uri,versionId:model.getVersionId(),textEdit:{range:span(loc),text:name}
      }))};
    }
  });
  m.languages.registerHoverProvider(language,{
    provideHover(model,{lineNumber:n,column}){
      const entries=dialects.get(model);
      if(!entries)return;
      const target=branch(model,n,column);
      if(target)return {range:range(n,target.from,target.end),contents:[
        {value:'**'+target.dest.name+'** · F12 to go to definition'},
        {value:'`'+target.detail.replaceAll('`','')+'`'}
      ]};
      const hit=hover(model.getLineContent(n),column-1,entries);
      if(!hit){
        const label=uses(model,{lineNumber:n,column});
        if(!label)return;
        const count=label.references.length;
        return {range:span(label.definition),contents:[
          {value:count+' branch reference'+(count===1?'':'s')+' · Shift+F12 to view · F2 to rename'}
        ]};
      }
      const {start,entry}=hit;
      return {range:range(n,start,start+entry.name.length),contents:[
        {value:'**'+entry.opcode+'** · `'+entry.syntax+'`'},{value:entry.description}
      ]};
    }
  });
  const editor=m.editor.create(host,{model:null,theme:'vs-dark',automaticLayout:true,
    wordBasedSuggestions:'off',suggest:{showWords:false},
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
        dialects.set(model,instructions(ch));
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
