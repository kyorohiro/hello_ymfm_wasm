// SPDX-License-Identifier: BSD-3-Clause
import {legendSuggestions} from '../project/legend_tables.js';
import {legendInstructions} from '../project/legend.js';
import {instructions,suggestions,hover,signature,branchAt,labelUses} from './language.js';
import {bindReferences} from './references.js';
import {compilePart} from './draft.js';

export async function createEditor(host,onChange,onLine,tables){
  const {loadMonacoRuntime}=await import('../../playground/playground_monaco.js');
  const url=new URL('../../synth-dmg/vendor/monaco/vs/loader.js',import.meta.url);
  const m=await loadMonacoRuntime(url.href);
  const language='square-gb-sequence-'+host.id;
  m.languages.register({id:language});
  m.languages.setMonarchTokensProvider(language,{ignoreCase:true,tokenizer:{root:[
    [/;.*/,'comment'],[/[a-z_]\w*:/,'type'],[/\$[0-9a-f]+|[+-]?\d+/,'number'],
    [/\b(note|noise|level|macro|wave_level|envelope|modulation|setup|skip|entry|limit|jeq|jz|wait_0f|control_f5|control_ec|control_fc|e_\w+|rest|hold|octave|shift|tempo|stereo|volume|duty|wave|vibrato|counter2?|repeat2?|jumpif|jump|end)\b/,'keyword']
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
      const entry=entries.get(line.trimStart().split(/\s/)[0].toUpperCase());
      if(entry?.profile&&tables?.symbols){
        try{items.unshift(...legendSuggestions(tables.symbols,entry,line,column-1));}
        catch{/* Keep opcode completion available while repairing invalid table bytes. */}
      }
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
  const tableAt=(model,n,column)=>tables?.lookup(model.getLineContent(n),column-1);
  // Cmd-hover and Peek ask Monaco to read the target before navigation.
  // These models are previews only. Project Files remain the source of truth.
  const previews=new Map();
  function definition(table,n){
    const uri=m.Uri.from({scheme:'square-gb-table',path:table.path,fragment:String(table.offset)});
    const data=tables.read(table.path);
    let preview=previews.get(uri.toString());
    if(!preview){
      preview=m.editor.createModel(data,'plaintext',uri);
      previews.set(uri.toString(),preview);
    }else if(preview.getValue()!==data)preview.setValue(data);
    const token=Array.from(preview.getValue().matchAll(/\S+/g))[table.offset+1];
    const pos=preview.getPositionAt(token.index);
    return {uri,originSelectionRange:range(n,table.from,table.end),
      range:range(pos.lineNumber,pos.column-1,pos.column+1)};
  }
  m.languages.registerDefinitionProvider(language,{
    provideDefinition(model,{lineNumber:n,column}){
      const table=tableAt(model,n,column);
      if(table)return definition(table,n);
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
      const table=tableAt(model,n,column);
      if(table)return {range:range(n,table.from,table.end),contents:[
        {value:'`'+table.path+'` · Go to Definition or right-click to open'}
      ]};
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
  editor.onDidChangeCursorPosition(({position})=>{
    const model=editor.getModel();
    if(model)onLine?.(model.getLineContent(position.lineNumber));
  });
  bindReferences(m,editor,host,uses);
  if(tables){
    const context=editor.createContextKey('squareGBTable','');
    function target(){
      const model=editor.getModel(),pos=editor.getPosition();
      return model&&pos&&tableAt(model,pos.lineNumber,pos.column);
    }
    const note=editor.createContextKey('squareGBNote',false);
    const update=()=>{
      context.set(target()?.kind??'');
      const pos=editor.getPosition();
      const line=pos?editor.getModel()?.getLineContent(pos.lineNumber):'';
      note.set(dialects.has(editor.getModel())&&/^\s*(?:[a-z_]\w*:\s*)?(?:note|noise)\s/i.test(line??''));
    };
    editor.addAction({
      id:'square-gb.audition',label:'Audition Instrument',
      precondition:'squareGBNote',contextMenuGroupId:'navigation',contextMenuOrder:1.5,
      run(){tables.audition(editor.getPosition().lineNumber);}
    });
    editor.onDidChangeCursorPosition(update);
    editor.onDidChangeModelContent(update);
    editor.onDidChangeModel(update);
    for(const kind of ['volume','vibrato','wave','duty','pan']){
      editor.addAction({
        id:'square-gb.open.'+kind,label:'Open '+kind[0].toUpperCase()+kind.slice(1)+' Table',
        precondition:'squareGBTable == '+kind,contextMenuGroupId:'navigation',contextMenuOrder:1.5,
        run(){const hit=target();if(hit?.kind===kind)tables.open(hit);}
      });
    }
    // Definition providers also run on hover. Navigate only when Monaco opens the URI.
    m.editor.registerEditorOpener({
      openCodeEditor(source,uri){
        if(source!==editor||!previews.has(uri.toString())||host.hidden)return false;
        tables.open({path:uri.path,offset:Number(uri.fragment)});
        return true;
      }
    });
  }
  const marker=editor.createDecorationsCollection();
  const models=new Map(),states=new Map(),validators=new Map();
  return {
    lineNumber:()=>editor.getPosition()?.lineNumber,
    saveView:()=>editor.saveViewState(),
    restoreView(state){
      for(const validate of validators.values())validate();
      editor.layout();editor.restoreViewState(state);editor.focus();
    },
    clear(){
      editor.setModel(null);
      for(const model of models.values())model.dispose();
      for(const preview of previews.values())preview.dispose();
      previews.clear();models.clear();states.clear();validators.clear();
    },
    select(part,ch){
      const prev=editor.getModel();
      if(prev)states.set(prev,editor.saveViewState());
      if(!models.has(part)){
        const model=m.editor.createModel(part.text,language);
        dialects.set(model,part.profile?legendInstructions(part.profile,ch):instructions(ch,part.driverProfile));
        models.set(part,model);
        function validate(){
          const errors=[];
          try{if(part.compile)part.compile(ch);else compilePart(part,ch);}
          catch(error){
            const n=Number(/^Line (\d+)/.exec(error.message)?.[1]??1);
            errors.push({severity:m.MarkerSeverity.Error,message:error.message,startLineNumber:n,
              endLineNumber:n,startColumn:1,endColumn:model.getLineMaxColumn(n)});
          }
          m.editor.setModelMarkers(model,language,errors);
        }
        validators.set(model,validate);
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
