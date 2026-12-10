// SPDX-License-Identifier: BSD-3-Clause
import {instructions} from './pcm-commands.mjs';

import {formatSequence,parseSequence} from './pcm-sequence-text.mjs';

const pitchClasses=['Cn','Cs','Dn','Ds','En','Fn','Fs','Gn','Gs','An','As','Bn'];
function operands(format,description,preferred) {
  return Array.from({length:128},(_,value)=>({
    label:format(value),detail:description(value),
    sortText:(value===preferred?'0':'1')+String(value).padStart(3,'0')
  }));
}
const keys=operands(value=>{
  const octave=Math.floor(value/12)-2;
  return pitchClasses[value%12]+(octave<0?'M'+(-octave):octave);
},value=>'MP2K key · MIDI '+value,60);
const velocities=operands(value=>'v'+String(value).padStart(3,'0'),()=>'Note velocity · 0–127',96);
const gates=operands(value=>'gtp'+value,()=>'Extra gate duration · 0–127 ticks',1);

function noteOperands(prefix) {
  const match=/^\s*(N\d+|TIE|EOT)\s+(.*)$/i.exec(prefix);
  if (!match) return [];
  const op=match[1].toUpperCase();
  if (!instructions.includes(op)) return [];
  const args=match[2].split(',');
  if (!/^\s*\w*$/.test(args.pop())) return [];
  if (!args.length) return keys;
  if (op==='EOT') return [];
  if (args.length===1) return velocities;
  return args.length===2 && op!=='TIE'?gates:[];
}

function trackBounds(model,line) {
  let first=line,last=line;
  const boundary=n=>/^\s*(?:TRACK|PATTERN|ORDER)\b/i.test(model.getLineContent(n));
  while (first>1 && !boundary(first)) first--;
  while (last<model.getLineCount() && !boundary(last+1)) last++;
  return [first,last];
}

export function setupCommandEditor(loadRuntime,commit,bankVoices) {
  const el=id=>document.getElementById(id);
  const panel=el('command-panel'),select=el('command-track'),text=el('command-source');
  const host=el('command-monaco'),status=el('command-status');
  const drafts=new Map();
  let name,song,applied,editor,monaco,loading=false,setting=false;
  let playing,frame=-1,decorations,lastMark;
  function showPosition() {
    const track=select.selectedIndex;
    let mark;
    if (track>=0 && song?.commandTracks && name===playing?.label && playing?.source && text.value===applied && song.commandTracks?.[track]===playing.source.tracks[track]) {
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
    const offset=mark?.line ? text.value.split(/\r?\n/).findIndex(raw=>new RegExp('^\\s*TRACK\\s+'+(track+1)+'\\s*$','i').test(raw.split(/[;#]/,1)[0]))+1 : 0;
    const lines=mark?.line ? [...mark.calls,mark.line].map(n=>n+offset) : [];
    el('command-position').textContent=lines.length?'Line '+lines.join(' → '):'';
    decorations?.set(lines.map(line=>({
      range:new monaco.Range(line,1,line,1),
      options:{isWholeLine:true,className:line===mark.line+offset?'command-current-line':'command-call-line'}
    })));
  }
  const key=()=>name;
  function validate() {
    showPosition();
    let error;
    try {parseSequence(text.value);} catch(e) {error=e;}
    const line=error?.line ?? 1;
    if (editor) monaco.editor.setModelMarkers(editor.getModel(),'mp2k-track',error?[{
      severity:monaco.MarkerSeverity.Error,message:error.message,startLineNumber:line,endLineNumber:line,
      startColumn:1,endColumn:editor.getModel().getLineMaxColumn(line)
    }]:[]);
    status.textContent=error?.message ?? (drafts.has(key())?'Edited':'');
  }
  function changed() {
    if (!song || setting) return;
    if (text.value===applied) drafts.delete(key());
    else drafts.set(key(),text.value);
    validate();
  }
  function showTrack() {
    setting=true;
    text.value=drafts.get(key()) ?? applied;
    if (editor && editor.getValue()!==text.value) editor.setValue(text.value);
    setting=false;
    validate();
  }
  async function enhance() {
    if (!song || panel.closest('[hidden]')) return;
    if (editor) {editor.layout();return;}
    if (loading) return;
    loading=true;
    try {
      monaco=await loadRuntime();
      if (panel.closest('[hidden]')) return;
      const language='mp2k-track';
      monaco.languages.register({id:language});
      monaco.languages.setLanguageConfiguration(language,{comments:{lineComment:';;'}});
      monaco.languages.setMonarchTokensProvider(language,{
        tokenizer:{root:[[/"(?:\\.|[^"\\])*"/,'string'],[/[A-G]#-?\d+/i,'number'],[/[;#].*$/,'comment']]}
      });
      monaco.languages.registerDefinitionProvider(language,{
        provideDefinition(model,pos) {
          const line=model.getLineContent(pos.lineNumber).split(/[;#]/,1)[0].trimEnd();
          const reference=/^\s*(?:(?:GOTO|PATT)\s+|REPT\s+\d+\s*,\s*)([A-Za-z_]\w*)$/i.exec(line);
          if (!reference) return;
          const label=reference[1],start=line.length-label.length+1;
          if (pos.column<start || pos.column>line.length+1) return;
          const [first,last]=trackBounds(model,pos.lineNumber);
          for (let n=first;n<=last;n++) {
            const definition=model.getLineContent(n);
            if (definition.split(/[;#]/,1)[0].trim()!==label+':') continue;
            const column=definition.indexOf(label)+1;
            return {uri:model.uri,range:new monaco.Range(n,column,n,column+label.length)};
          }
        }
      });
      monaco.languages.registerCompletionItemProvider(language,{
        triggerCharacters:[' ', ','],
        provideCompletionItems(model,pos) {
          const prefix=model.getLineContent(pos.lineNumber).slice(0,pos.column-1);
          if (/[;#]/.test(prefix)) return {suggestions:[]};
          const jump=/^\s*(?:(?:GOTO|PATT)\s+|REPT\s+\d+\s*,\s*)/i.test(prefix);
          const word=model.getWordUntilPosition(pos);
          const suffix=model.getLineContent(pos.lineNumber).slice(pos.column-1).match(/^\w*/)[0];
          const range=new monaco.Range(pos.lineNumber,word.startColumn,pos.lineNumber,pos.column+suffix.length);
          if (song && /^\s*VOICE\s+\w*$/i.test(prefix)) {
            return {suggestions:bankVoices(song.bank ?? 0).map(({program,name})=>({
              label:program+' · '+name,insertText:String(program),range,
              sortText:String(program).padStart(3,'0'),kind:monaco.languages.CompletionItemKind.Value
            }))};
          }
          if (!jump && !/^\s*\w*$/.test(prefix)) {
            return {suggestions:noteOperands(prefix).map(item=>({...item,insertText:item.label,range,
              kind:monaco.languages.CompletionItemKind.Value}))};
          }
          const [first,last]=trackBounds(model,pos.lineNumber);
          const labels=[...model.getLinesContent().slice(first-1,last).join('\n').matchAll(/^\s*([A-Za-z_]\w*):[ \t]*(?:[;#].*)?$/gm)].map(m=>m[1]);
          return {suggestions:(jump?labels:[...instructions,'TRACK','BPM','BANK','PREVIEW','PPQ','AT','PATTERN','ORDER','CALL','LABEL','END','ENDTICK']).map(label=>({label,insertText:label,range,
            kind:jump?monaco.languages.CompletionItemKind.Reference:monaco.languages.CompletionItemKind.Keyword}))};
        }
      });
      text.hidden=true;
      host.hidden=false;
      editor=monaco.editor.create(host,{value:text.value,language,automaticLayout:true,minimap:{enabled:false},
        ariaLabel:'MP2K sequence instructions',scrollBeyondLastLine:false});
      decorations=editor.createDecorationsCollection();
      lastMark=null;
      editor.onDidChangeModelContent(()=>{text.value=editor.getValue();changed();});
      validate();
    } catch {host.hidden=true;text.hidden=false;}
    finally {loading=false;}
  }
  text.oninput=changed;
  select.onchange=()=>{lastMark=undefined;showPosition();};
  const thisEditor={
    show:enhance,
    applyEdits() {
      if (text.value===applied) return;
      const updated=parseSequence(text.value);
      updated.sequenceSource=text.value;
      commit(updated);
      drafts.delete(key());
      thisEditor.load(name,updated);
    },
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
      applied=formatSequence(song);
      if (typeof song.sequenceSource==='string') {
        try {
          if (formatSequence(parseSequence(song.sequenceSource))===applied) applied=song.sequenceSource;
        } catch {} // Imported JSON can have newer edits than its saved source text.
      }
      const tracks=song.commandTracks ?? [];
      select.parentElement.hidden=tracks.length<2;
      select.replaceChildren(...tracks.map((_,i)=>new Option('Track '+(i+1),i)));
      select.selectedIndex=tracks.length?Math.max(0,Math.min(index,tracks.length-1)):-1;
      showTrack();void enhance();
    },
    reset(){drafts.clear();name=undefined;},
    copyDraft(from,to) {
      drafts.delete(to);
      if (drafts.has(from)) drafts.set(to,drafts.get(from));
    },
    discard(id){drafts.delete(id);}
  };
  return thisEditor;
}
