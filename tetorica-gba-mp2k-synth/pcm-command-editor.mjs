// SPDX-License-Identifier: BSD-3-Clause
import {instructions,parseCommands} from './pcm-commands.mjs';

export function setupCommandEditor(loadRuntime,commit) {
  const el=id=>document.getElementById(id);
  const panel=el('command-panel'),select=el('command-track'),text=el('command-source');
  const host=el('command-monaco'),status=el('command-status');
  const drafts=new Map();
  let name,song,editor,monaco,loading=false,setting=false;
  let playing,frame=-1,decorations,lastMark;
  function showPosition() {
    const track=select.selectedIndex;
    let mark;
    if (song && name===playing?.label && text.value===playing?.source?.tracks[track]) {
      const rows=playing.source.frames[track];
      let low=0,high=rows.length;
      while (low<high) {
        const mid=(low+high)>>>1;
        if (rows[mid].frame<=frame) low=mid+1;
        else high=mid;
      }
      mark=rows[low-1];
    }
    if (mark===lastMark) return;
    lastMark=mark;
    const lines=mark?.line ? [...mark.calls,mark.line] : [];
    el('command-position').textContent=lines.length?'Line '+lines.join(' → '):'';
    decorations?.set(lines.map(line=>({
      range:new monaco.Range(line,1,line,1),
      options:{isWholeLine:true,className:line===mark.line?'command-current-line':'command-call-line'}
    })));
  }
  const key=()=>JSON.stringify([name,select.selectedIndex]);
  function validate() {
    showPosition();
    let error;
    try {parseCommands(text.value);} catch(e) {error=e;}
    const line=error?.line ?? 1;
    if (editor) monaco.editor.setModelMarkers(editor.getModel(),'mp2k-track',error?[{
      severity:monaco.MarkerSeverity.Error,message:error.message,startLineNumber:line,endLineNumber:line,
      startColumn:1,endColumn:editor.getModel().getLineMaxColumn(line)
    }]:[]);
    status.textContent=error?.message ?? (drafts.has(key())?'Edited':'');
  }
  function changed() {
    if (!song || setting) return;
    if (text.value===song.commandTracks[select.selectedIndex]) drafts.delete(key());
    else drafts.set(key(),text.value);
    validate();
  }
  function showTrack() {
    setting=true;
    text.value=drafts.get(key()) ?? song.commandTracks[select.selectedIndex];
    if (editor && editor.getValue()!==text.value) editor.setValue(text.value);
    setting=false;
    validate();
  }
  async function enhance() {
    if (editor || loading) return;
    loading=true;
    try {
      monaco=await loadRuntime();
      const language='mp2k-track';
      monaco.languages.register({id:language});
      monaco.languages.setLanguageConfiguration(language,{comments:{lineComment:';;'}});
      monaco.languages.setMonarchTokensProvider(language,{
        tokenizer:{root:[[/[;#].*$/,'comment']]}
      });
      monaco.languages.registerCompletionItemProvider(language,{
        triggerCharacters:[' ', ','],
        provideCompletionItems(model,pos) {
          const prefix=model.getLineContent(pos.lineNumber).slice(0,pos.column-1);
          if (/[;#]/.test(prefix)) return {suggestions:[]};
          const jump=/^\s*(?:(?:GOTO|PATT)\s+|REPT\s+\d+\s*,\s*)/i.test(prefix);
          if (!jump && !/^\s*\w*$/.test(prefix)) return {suggestions:[]};
          const word=model.getWordUntilPosition(pos);
          const range=new monaco.Range(pos.lineNumber,word.startColumn,pos.lineNumber,pos.column);
          const labels=[...model.getValue().matchAll(/^\s*([A-Za-z_]\w*):[ \t]*(?:[;#].*)?$/gm)].map(m=>m[1]);
          return {suggestions:(jump?labels:instructions).map(label=>({label,insertText:label,range,
            kind:jump?monaco.languages.CompletionItemKind.Reference:monaco.languages.CompletionItemKind.Keyword}))};
        }
      });
      host.hidden=false;
      editor=monaco.editor.create(host,{value:text.value,language,automaticLayout:true,minimap:{enabled:false},
        ariaLabel:'MP2K track instructions',scrollBeyondLastLine:false});
      decorations=editor.createDecorationsCollection();
      lastMark=null;
      text.hidden=true;
      editor.onDidChangeModelContent(()=>{text.value=editor.getValue();changed();});
      validate();
    } catch {host.hidden=true;text.hidden=false;}
    finally {loading=false;}
  }
  text.oninput=changed;
  select.onchange=showTrack;
  el('command-apply').onclick=()=>{
    const updated={...song,commandTracks:[...song.commandTracks]};
    updated.commandTracks[select.selectedIndex]=text.value;
    try {
      commit(updated);
      song=updated;drafts.delete(key());validate();status.textContent='Applied';
    } catch(error) {status.textContent=error.message;}
  };
  return {
    transport(active,state) {
      if (playing!==active) frame=-1;
      playing=active;
      if (state) frame=state.position-1;
      showPosition();
    },
    load(id,value) {
      panel.hidden=!value;
      if (!value) {song=null;showPosition();return;}
      const index=id===name?select.selectedIndex:0;
      name=id;song=value;
      select.replaceChildren(...song.commandTracks.map((_,i)=>new Option('Track '+(i+1),i)));
      select.selectedIndex=Math.max(0,Math.min(index,select.length-1));
      showTrack();void enhance();
    },
    reset(){drafts.clear();name=undefined;},
    discard(id){for (const k of drafts.keys()) if (JSON.parse(k)[0]===id) drafts.delete(k);}
  };
}
