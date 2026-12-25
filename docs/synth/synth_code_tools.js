// SPDX-License-Identifier: BSD-3-Clause
import {referenceFiles,referencePanel} from './synth_reference.js';

// Read public method declarations, including wrapped signatures and overloads.
// The Synth overrides inherited Playground methods with its shared-player API.
export function referenceEntries(types,{groups,examples,hints={},excluded={},exampleHelp=()=>''}){
  const entries=[];
  for(const [chip,label,alias,blocks] of [
    ...groups,
    ['','Code','',['']],
    ['','Effects · fx','fx',['FXApi']],
  ]){
    const group=chip?label+' · '+alias:label;
    if(chip)entries.push({group,title:'useSoundChip("'+chip+'")',syntax:examples[chip],help:exampleHelp(chip)});
    const methods=new Map();
    for(const block of blocks){
      const seen=new Set();
      const body=block?types.match(new RegExp('^(?:interface|type) '+block+'\\b[^\\n]*\\n([\\s\\S]*?)^}', 'm'))?.[1]:types;
      if(!body)continue;
      const pattern=block?/^  (?:\/\*\* ([^]*?)\*\/\s*)?(\w+)(<[^\n(]*>)?(\([^]*?\):[^\n]*;$)/gm:
        /^declare function (\w+)(<[^\n(]*>)?(\([^]*?\):[^\n]*;$)/gm;
      for(const match of body.matchAll(pattern)){
        const [doc,name,generic,args]=block?match.slice(1):['',...match.slice(1)];
        if(excluded[chip]?.includes(name))continue;
        const key=(alias?alias+'.':'')+name;
        const syntax=key+(generic||'')+args;
        const prev=methods.get(key);
        methods.set(key,{group,title:key,syntax:seen.has(key)?prev.syntax+'\n'+syntax:syntax,
          help:doc?.replace(/\n\s*\* ?/g,' ').trim()||hints[name]||prev?.help||''});
        seen.add(key);
      }
    }
    entries.push(...methods.values());
  }
  return entries;
}

export function setupSynthCodeTools(select,{name,intro,examples,apiEntries,displayEntry=row=>row}){
  const $=id=>document.getElementById(id);
  const toggle=$('codeConsoleToggle'),panel=$('codeConsole'),log=$('synthCodeLog');
  const error=$('synthCodeError'),note=$('synthCodeEditorNote'),badge=$('codeUnread');
  let unread=0;
  function showConsole(show){
    panel.hidden=!show;
    toggle.setAttribute('aria-expanded',String(show));
    if(show){unread=0;badge.textContent='';log.scrollTop=log.scrollHeight;}
  }
  toggle.onclick=()=>showConsole(panel.hidden);
  const changes=new MutationObserver(records=>{
    if(records.some(r=>r.target===note))note.hidden=!note.textContent||note.textContent.startsWith('Monaco editor is active');
    const lines=records.filter(r=>r.target===log&&r.addedNodes.length);
    const failed=records.some(r=>r.target===error&&error.textContent) ||
      lines.some(r=>/^(?:\[error\]|Code error:)/.test(r.addedNodes[0].textContent.split('\n').pop()));
    if(failed)showConsole(true);
    else if(panel.hidden&&lines.length){
      unread+=lines.length;
      badge.textContent=unread>99?'99+':String(unread);
    }
  });
  for(const element of [log,error,note])changes.observe(element,{childList:true});
  const button=$('codeRefToggle'),ref=$('codeRef');
  let types,disposed=false;
  function declarations(source){types=select(source);return types;}
  button.onclick=async()=>{
    button.disabled=true;
    try{
      if(!types){
        const response=await fetch(new URL('../playground/tetorica-playground-globals.d.ts',import.meta.url));
        if(!response.ok)throw Error('HTTP '+response.status);
        declarations(await response.text());
      }
      if(disposed)return;
      const files=referenceFiles($('refDialog'),{
        types:{name:'tetorica-'+name+'.d.ts',content:types},
        guide:{name:name+' Synth API',content:[intro,...Object.values(examples),types].join('\n\n')},
      });
      const rows=apiEntries(types).map(displayEntry);
      referencePanel(button,ref,{title:()=>'API Reference',entries:()=>rows,
        start:()=>({help:intro,example:Object.values(examples)[0]}),openTypes:()=>files.show('types'),copyGuide:files.copyGuide});
      button.onclick();
    }catch(e){error.textContent='Could not load API Reference. '+e.message;}
    finally{button.disabled=false;}
  };
  return {declarations,dispose(){disposed=true;changes.disconnect();}};
}
