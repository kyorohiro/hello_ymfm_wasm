// SPDX-License-Identifier: BSD-3-Clause
import {referenceFiles,referencePanel} from '../synth/synth_reference.js';

const intro='Run starts fresh (Ctrl/Cmd+Enter). Apply keeps context and named loops (add Shift). With Auto apply off, save edits before running. CH1–CH6 share one HuC6280. CH5/6 support Noise. Hardware LFO uses CH2 to modulate CH1. The media tabs and Code share their players. Stop restores your edited instrument.';
const examples={
  huc6280:`const pce = await useSoundChip("huc6280");
await pce.noteOn(CH1, "A3");
await beat(1);
await pce.noteOff(CH1);`,
  msm5205:`// First load a sample in MSM5205.
const adpcm = await useSoundChip("msm5205");
await adpcm.play({loop:true});
await adpcm.fadeOut(2.5);`,
  cdda:`// First load a track in CD-DA.
const cd = await useSoundChip("cdda");
await cd.play();
await beat(2);
await cd.pause();`,
};
const calls={
  'pce.noteOn':'await pce.noteOn(CH1, "A3");',
  'pce.noteOff':'await pce.noteOff(CH1);',
  'pce.setVolume':'await pce.setVolume(CH1, 24);',
  'pce.setWaveform':'await pce.setWaveform(CH1, Array.from({length:32}, (_, i) => i));',
  'adpcm.play':'await adpcm.play({rate:12, loop:true});',
  'cd.play':'await cd.play(1, {offset:0, end:2, loop:true});',
  'cd.fadeOut':'await cd.fadeOut(2.5);',
  'adpcm.fadeOut':'await adpcm.fadeOut(6);',
  'liveLoop':'liveLoop("pulse", async () => {\n  await pce.noteOn(CH1, "A3");\n  await beat(0.5);\n  await pce.noteOff(CH1);\n  await beat(0.5);\n});',
};

// Format only the panel. Copy and download preserve Monaco's original types.
function displayEntry(row){
  if(row.title.startsWith('useSoundChip('))return row;
  const syntax=row.syntax.replaceAll('PlaygroundHuc6280Channel','0|1|2|3|4|5')
    .replace(/([,:;])(?=\S)/g,'$1 ').replace(/\s*\|\s*/g,' | ')
    .replace(/\): Promise</g,'):\nPromise<');
  return {...row,syntax,detail:calls[row.title]};
}

const hints={
  setVolume:'Channel level from 0 to 31.',setPan:'Left and right levels from 0 to 15.',
  setWaveform:'Upload 32 values from 0 to 31. Upload resets channel phase.',
  keyOn:'Open the raw hardware gate.',keyOff:'Close the raw hardware gate.',
  setLfo:'CH2 modulates CH1. Depth 0 disables the LFO.',
  setNoise:'Noise is available on CH5 and CH6.',
  writeDda:'Write one 5-bit DAC value.',setFrequency:'Frequency in Hz.',
  getState:'Read the current state without restarting playback.',
  beat:'Wait in beats at the current tempo.',sleep:'Wait in seconds.',
  liveLoop:'Run a named loop. Await beat or sleep inside each iteration.',
  useSoundChip:'Use huc6280, msm5205 or cdda. Await this call before using the player.',
};

// Read public method declarations, including wrapped signatures and overloads.
// The Synth overrides inherited Playground methods with its shared-player API.
export function apiEntries(types){
  const entries=[];
  for(const [chip,label,alias,blocks] of [
    ['huc6280','HuC6280 · PSG','pce',['PlaygroundHuc6280','Huc6280CodeClient']],
    ['msm5205','MSM5205 · ADPCM','adpcm',['PlaygroundMsm5205API','Huc6280MediaFade','Huc6280CodeMsm5205']],
    ['cdda','CD-DA','cd',['PlaygroundCddaAPI','Huc6280MediaFade','Huc6280CodeCdda']],
    ['','Code','',['']],
    ['','Effects · fx','fx',['FXApi']],
  ]){
    const group=chip?label+' · '+alias:label;
    if(chip)entries.push({group,title:'useSoundChip("'+chip+'")',syntax:examples[chip],help:'See /examples/'+chip+'.js in Files.'});
    const methods=new Map();
    for(const block of blocks){
      const body=block?types.match(new RegExp('^(?:interface|type) '+block+'\\b[^\\n]*\\n([\\s\\S]*?)^}', 'm'))?.[1]:types;
      if(!body)continue;
      const pattern=block?/^  (?:\/\*\* ([^]*?)\*\/\s*)?(\w+)(<[^\n(]*>)?(\([^]*?\):[^\n]*;$)/gm:
        /^declare function (\w+)(<[^\n(]*>)?(\([^]*?\):[^\n]*;$)/gm;
      for(const match of body.matchAll(pattern)){
        const [doc,name,generic,args]=block?match.slice(1):['',...match.slice(1)];
        const key=(alias?alias+'.':'')+name;
        const syntax=key+(generic||'')+args;
        const prev=methods.get(key);
        methods.set(key,{group,title:key,syntax:prev&&!chip?prev.syntax+'\n'+syntax:syntax,
          help:doc?.replace(/\n\s*\* ?/g,' ').trim()||hints[name]||prev?.help||''});
      }
    }
    entries.push(...methods.values());
  }
  return entries;
}

export function setupCodeTools(select){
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
        types:{name:'tetorica-huc6280.d.ts',content:types},
        guide:{name:'HuC6280 Synth API',content:[intro,...Object.values(examples),types].join('\n\n')},
      });
      const rows=apiEntries(types).map(displayEntry);
      referencePanel(button,ref,{title:()=>'API Reference',entries:()=>rows,
        start:()=>({help:intro,example:examples.huc6280}),openTypes:()=>files.show('types'),copyGuide:files.copyGuide});
      button.onclick();
    }catch(e){error.textContent='Could not load API Reference. '+e.message;}
    finally{button.disabled=false;}
  };
  return {declarations,dispose(){disposed=true;changes.disconnect();}};
}
