// SPDX-License-Identifier: BSD-3-Clause
import {assembleSong} from './assembler.js';
import {supportsCommand, usesRelativeBranches} from './encoding.js';
import {slotOrder} from './song-header.js';
import {readFm32Table, readFm425Table} from './fm-audition.js';
import {readOkiInstrumentTable} from './oki-phrase.js';

const language = 'cps1-sequence';
const loop = ['slot 0–3','count 0–255','label or address'];
const duration = 'duration 1–7';
const byte = 'byte 0–255';
const commands = new Map([
  ['PRIORITY', [['0–127'], '3.50 header before TRACK. 0 selects music, 1–127 select priority effects. Changes FM master attenuation.']],
  ['TRACK', [['FM1–FM8 or OKI1–OKI4'], 'Start a track with its own labels.']],
  ['NOTE', [['note 1–31',duration], 'Play a note. Duration selects a table entry, in ticks.']],
  ['REST', [[duration], 'Wait using the active duration table.']],
  ['TOGGLE_TABLE', [[], 'Switch between standard and triplet lengths for subsequent notes and rests.']],
  ['TOGGLE_TIE', [[], 'Toggle the tie flag. FM tracks keep the next NOTE legato. OKI skips retrigger once in 1941, repeatedly in SF2CE and 5.x until cleared.']],
  ['NEXT_TABLE', [[], 'Use the dotted table for one NOTE or REST. With triplets active, 5.x uses table 3 instead. In SF2CE and 5.x, dotted selectors 1 and 7 wait one driver update.']],
  ['TOGGLE_OCTAVE', [[], 'Toggle octave flag bit 3.']],
  ['NOTE_STATE', [[byte], 'Mask the old note flags with $97 and merge this byte.']],
  ['TEMPO', [['increment 0–65535'], 'Units of 1/256 tick per audition clock update (5.x 62.422 Hz, earlier previews 62.5 Hz).']],
  ['GATE', [['factor 0–255'], 'FM through 4.25 rounds down to ticks and releases GATE 0 on the next update. 5.x multiplies the fractional wait by factor/256. Zero disables timed release. No timed OKI stop in 1941, SF2CE or 5.x.']],
  ['VOL', [[byte], 'V2.00 writes TL immediately. 3.50, 4.25 and 5.x use 0–127 for carrier TL at NOTE. Driver slots use 0–8 for OKI at default master (8 loudest).']],
  ['INSTR', [['index 0–255'], 'Select an instrument within this track.']],
  ['OCTAVE', [[byte], 'Select the FM octave. 2.00, 3.50 and 4.25 store the semitone offset separately.']],
  ['GLOBAL_TRANSPOSE', [[byte], 'Signed semitones for all FM tracks. $FF means −1.']],
  ['TRANSPOSE', [[byte], 'Signed track transpose. $FF means −1 semitone.']],
  ['BEND', [[byte], 'FM tracks apply signed 1/256-semitone units at the next NOTE. 128 lowers pitch by half a semitone.']],
  ['PORTAMENTO', [[byte], 'FM tracks slide by twice the rate in fractional pitch units per driver update. A rest skips one step. 0 disables the slide. 5.x wraps the doubled rate to a byte, so 128 also disables it.']],
  ['LOOP', [loop, 'Repeat from a local target. 5.x uses a 16-bit relative target.']],
  ['LOOP.L', [loop, 'Alias for LOOP in 5.x.']],
  ['LOOP_BREAK', [['slot 0–3','note state 0–255','label or address'], 'At counter 1, clear the slot, merge note flags and jump.']],
  ['GOTO', [['label or address'], 'Jump to a local label or 16-bit address.']],
  ['END', [[], 'End this track.']],
  ['PAN', [[byte], '1941 FM: 0 mute, 64 left, 128 right, 192 both. Low bits OR into feedback/algorithm. 1941 OKI1–4 write FM1–4 pitch. 3.50, 4.25 and 5.x skip this operand.']],
  ['TL_BIAS', [[byte], '3.50 and 4.25 FM operator level offset on NOTE, weighted by the patch. 4.25 OKI skips the byte.']],
  ['SKIP_BYTE', [[byte], '2.00 and 5.x consume the $19 operand without a sound change.']],
  ['VIB_DEPTH', [[byte], '5.x software vibrato depth table index (low 7 bits).']],
  ['VIB_RATE', [[byte], '5.x software vibrato phase increment.']],
  ['VIB_FLAGS', [[byte], '5.x clears bit 0 then ORs the full operand into the flags.']],
  ['SKIP_1C', [[byte], '5.x skips one operand at $1C. No tremolo in the measured handler.']],
  ['SKIP_1F', [[byte], '5.x skips one operand at $1F.']],
  ['MASTER_VOL', [[byte], '3.50, 4.25 and 5.x share this level across tracks. Next FM attack adjusts carrier TL. Driver slots also apply it to OKI starts.']],
  ['DB', [[byte,'…'], 'Insert raw bytes into the track.']]
]);

function commandHelp(name) {
  const [args, documentation] = commands.get(name);
  return {label:[name,args.join(', ')].join(' ').trim(),documentation,
    parameters:args.map(label=>({label}))};
}

export function suggestions(lines,index,prefix,options) {
  if (prefix.includes(';;')) return [];
  const relative = usesRelativeBranches(options.version);
  if (/^\s*[\w.]*$/.test(prefix)) {
    const headerFree=options.version==='3.50' && !lines.some((line,i)=>
      (i<index && /^\s*TRACK\b/i.test(line)) || (i!==index && /^\s*PRIORITY\b/i.test(line)));
    return [...commands.keys()].filter(name=>(name!=='PRIORITY'||headerFree) && supportsCommand(options.version,name) && (name!=='LOOP.L'||relative)).map(label=>{
      const help = commandHelp(label);
      return {label,detail:help.label,documentation:help.documentation};
    });
  }
  const text = prefix.trimStart().toUpperCase();
  if (/^TRACK\s+\w*$/.test(text)) {
    const used = new Set(lines.map((line,i)=>i!==index && /^\s*TRACK\s+(\w+)/i.exec(line)?.[1].toUpperCase()));
    return slotOrder.filter(slot=>!used.has(slot)).map(label=>({label}));
  }
  const isTrack = line=>/^\s*TRACK\b/i.test(line);
  let first = index;
  while (first>=0 && !isTrack(lines[first])) first--;
  if (first<0) return [];
  if (/^(GOTO\s+|LOOP(?:\.L|_BREAK)?\s+[^,]+,[^,]+,\s*)\w*$/.test(text)) {
    const labels = [];
    for (let i=first+1;i<lines.length && !isTrack(lines[i]);i++) {
      const label = /^\s*([A-Za-z_]\w*):\s*(?:;;.*)?$/.exec(lines[i])?.[1];
      if (label) labels.push({label});
    }
    return labels;
  }
  if (!/^INSTR\s+\d*$/.test(text)) return [];
  const fm = /^\s*TRACK\s+FM[1-8]\b/i.test(lines[first]);
  if (fm && (options.version==='2.00' || options.version?.startsWith('5.')) && options.fmInstrumentTable)
    return readFm32Table(options.fmInstrumentTable).map((record,i)=>({
      label:String(i),detail:'FM · Alg '+(record[7]&7)+' · FB '+((record[7]>>3)&7)
    }));
  if (options.version!=='4.25' && !(fm && options.version==='3.50' && options.fmInstrumentTable)) return fm ? [{label:'0',detail:'Demo FM voice'}] : [];
  if (fm) return readFm425Table(options.fmInstrumentTable).map((record,i)=>({
    label:String(i),detail:'FM · Alg '+(record[5]&7)+' · FB '+((record[5]>>3)&7)
  }));
  if (!options.okiInstrumentTable) return [];
  return readOkiInstrumentTable(options.okiInstrumentTable).flatMap((phrase,i)=>
    phrase>0 && phrase<=127 ? [{label:String(i),detail:'OKI · Phrase '+phrase}] : []);
}

export function installSequenceLanguage(monaco,getOptions) {
  const api = monaco.languages;
  api.register({id:language});
  api.setLanguageConfiguration(language,{comments:{lineComment:';;'},wordPattern:/[\w.]+/g});
  api.setMonarchTokensProvider(language,{
    ignoreCase:true,keywords:[...commands.keys()],
    tokenizer:{root:[
      [/;;.*$/,'comment'],[/[a-z_]\w*:/,'type.identifier'],[/(?:\$|0x)[\da-f]+|\d+/,'number'],
      [/(?:FM[1-8]|OKI[1-4])\b/,'type'],[/[a-z_][\w.]*/,{cases:{'@keywords':'keyword','@default':'type.identifier'}}],
      [/,/,'delimiter']
    ]}
  });
  api.registerCompletionItemProvider(language,{
    triggerCharacters:[' ', ',', '.'],
    provideCompletionItems(model,pos) {
      const prefix = model.getLineContent(pos.lineNumber).slice(0,pos.column-1);
      const word = model.getWordAtPosition(pos);
      const range = new monaco.Range(pos.lineNumber,word?.startColumn??pos.column,pos.lineNumber,word?.endColumn??pos.column);
      const items = suggestions(model.getLinesContent(),pos.lineNumber-1,prefix,getOptions());
      return {suggestions:items.map((item,i)=>({...item,
        label:item.detail && !item.documentation ? {label:item.label,description:item.detail} : item.label,
        insertText:item.label,range,
        sortText:String(i).padStart(3,'0'),kind:item.documentation ? api.CompletionItemKind.Keyword : api.CompletionItemKind.Value}))};
    }
  });
  api.registerHoverProvider(language,{
    provideHover(model,pos) {
      const word = model.getWordAtPosition(pos);
      const name = word?.word.toUpperCase();
      if (!commands.has(name) || !supportsCommand(getOptions().version,name) || model.getLineFirstNonWhitespaceColumn(pos.lineNumber)!==word.startColumn ||
          model.getLineContent(pos.lineNumber)[word.endColumn-1]===':') return;
      const help = commandHelp(name);
      return {contents:[{value:'**'+help.label+'**'},{value:help.documentation}]};
    }
  });
  api.registerSignatureHelpProvider(language,{
    signatureHelpTriggerCharacters:[' ', ','],
    provideSignatureHelp(model,pos) {
      const prefix = model.getLineContent(pos.lineNumber).slice(0,pos.column-1);
      const name = /^\s*([\w.]+)\s/.exec(prefix)?.[1].toUpperCase();
      if (!commands.has(name) || !supportsCommand(getOptions().version,name) || prefix.includes(';;')) return;
      const help = commandHelp(name);
      if (!help.parameters.length) return;
      const activeParameter = Math.min(prefix.split(',').length-1,help.parameters.length-1);
      return {value:{signatures:[help],activeSignature:0,activeParameter},dispose(){}};
    }
  });
  return language;
}

export function validateSequence(monaco,model,options) {
  const markers = [];
  try {
    if (model.getValue().trim()) assembleSong(model.getValue(),options);
  } catch (error) {
    const match = /^Line (\d+): (.*)$/.exec(error.message);
    const line = Number(match?.[1] ?? 1);
    const text = model.getLineContent(line).split(';;')[0].trimEnd();
    markers.push({severity:monaco.MarkerSeverity.Error,message:match?.[2]??error.message,
      startLineNumber:line,endLineNumber:line,startColumn:Math.max(1,text.search(/\S/)+1),endColumn:text.length+1});
  }
  monaco.editor.setModelMarkers(model,language,markers);
}
