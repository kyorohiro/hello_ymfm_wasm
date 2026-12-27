// SPDX-License-Identifier: BSD-3-Clause
import {legendSignature} from '../project/legend_tables.js';
import {lengths as legendLengths} from '../driver/legend_sequence.js';
import {assemble,commands,lengths,names} from '../sequence_text.js';

const code=n=>'$'+n.toString(16).toUpperCase().padStart(2,'0');
const duration='Driver lengths in units · '+lengths.join(', ')+'. Tempo determines elapsed time.';
const target='Use a label or a command address in this channel.';
const routing=['Mute','Right','Left','Both'];
const levels=['Mute','Full','Half','Quarter'];
const duty=['12.5%','25%','50%','75%'];

export function instructions(ch,profile){
  const entries=new Map();
  function add(name,opcode,args,description){
    entries.set(name,{ch,name,opcode,args,description,syntax:[name,...(args.length?[args.join(', ')]:[])].join(' ')});
  }
  add('NOTE','$00–$CD',['pitch','length'],'Trigger a note. Pitches · '+names.join(', ')+'. '+duration);
  add('HOLD','$xE',['length'],'Continue without retriggering. '+duration);
  add('REST','$xF',['length'],'Silence this channel. '+duration);
  add('OCTAVE','$D0–$D7',['octave'],'Set the octave code for following notes (0–7).');
  add('SHIFT','$D8–$DF',['shift'],'Change octave by −4 to −1 or +1 to +4.');
  const latch='Store one byte (0–255) at $C1C8. Read on tempo carry. No change to the second tick or audio observed.';
  const definitions={
    CONTROL_EC:[['byte'],latch],
    CONTROL_FC:[['byte'],latch],
    TEMPO:[['byte'],'CH2 sets the shared tempo increment per PLAY call (1–255 for advancing time). This value is independent of BPM.'],
    VOLUME:ch===3?[['level'],'Write NR32 and keep the level for the next note. $00 mute, $20 full, $40 half, $60 quarter.']:
      [['address'],'Select a 16-bit volume table address in the original GBS. The driver updates '+(ch===1?'NR12':'NR22')+' from this table.'],
    VIBRATO:[['address'],'Select a 16-bit pitch modulation table address in the original GBS. Updates add signed offsets to the base period.'],
    DUTY:[['duty'],'Write '+(ch===1?'NR11':'NR21')+'. Top two bits select pulse duty. $00 12.5%, $40 25%, $80 50%, $C0 75%.'],
    WAVE:[['address'],'Copy 16 bytes at this GBS address to Wave RAM for CH3.'],
    STEREO:[['routing'],'Route this channel through NR51. 0 mute, 1 right, 2 left, 3 both.'],
    JUMP:[['target'],'Jump unconditionally. '+target],
    JUMPIF:[['byte','target'],'Jump if the first counter equals the byte (0–255), leaving it unchanged. '+target],
    END:[[],'End this channel’s sequence.']
  };
  for(const [name,[op]] of commands(ch,true,profile)){
    if(name.startsWith('F_')){
      const base=entries.get(name.slice(2));
      add(name,code(op),base.args,'Alternate encoding of '+base.name+' ('+base.opcode+'). '+base.description);
      continue;
    }
    const counter=name.endsWith('2')?'second':'first';
    if(name.startsWith('COUNTER'))add(name,code(op),['byte'],'Set the '+counter+' 8-bit repeat counter (0–255).');
    else if(name.startsWith('REPEAT'))add(name,code(op),['target'],'Decrement the '+counter+' counter (0 wraps to 255). Jump if nonzero. '+target);
    else add(name,code(op),...definitions[name]);
  }
  return entries;
}

const label=/^\s*([a-z_]\w*):/i;
function parse(line){
  const body=line.split(';')[0].replace(label,'');
  const name=/^\s*(\w+)/.exec(body)?.[1]??'';
  return {name:name.toUpperCase(),start:line.split(';')[0].length-body.trimStart().length};
}

export function hover(line,offset,entries){
  const {name,start}=parse(line);
  const entry=entries.get(name);
  if(!entry||offset<start||offset>=start+name.length)return;
  // Length, pitch and octave are encoded in the opcode itself.
  if(!entry.profile&&['NOTE','HOLD','REST','OCTAVE','SHIFT'].includes(name)){
    try{
      const [op]=assemble(line,entry.ch,0);
      return {start,entry:{...entry,opcode:code(op)}};
    }catch{/* Keep the syntax hint while operands are incomplete. */}
  }
  return {start,entry};
}

function operand(line,offset,entry,end){
  if(!entry||offset<=end||!/\s/.test(line[end]))return;
  const prefix=line.slice(end,offset);
  if(prefix.includes(';'))return;
  const index=prefix.split(',').length-1;
  if(index<entry.args.length)return {index,prefix};
}

export function signature(line,offset,entries){
  const {name,start}=parse(line);
  const entry=legendSignature(entries.get(name),line.slice(start+name.length,offset));
  const current=operand(line,offset,entry,start+name.length);
  if(!current)return;
  const hints={
    pitch:'Pitch in the current octave · '+names.join(', '),
    length:duration,
    target,
    byte:name.endsWith('JUMPIF')?'First counter value to match (0–255).':entry.description
  };
  const parameters=entry.args.map(label=>({label,documentation:hints[label]??entry.description}));
  return {activeSignature:0,activeParameter:current.index,signatures:[{label:entry.syntax,parameters}]};
}

// Multiple labels can point to one command. Do not resolve a duplicate
// spelling or a label at EOF where the assembler would reject the target.
function destinations(lines){
  const found=new Map();
  let next;
  for(let i=lines.length-1;i>=0;i--){
    const text=lines[i].split(';')[0];
    const command=text.replace(label,'').trim();
    if(command)next={command,line:i+1};
    const match=label.exec(text);
    if(!match)continue;
    const name=match[1],key=name.toUpperCase();
    const column=match[0].indexOf(name);
    found.set(key,found.has(key)||!next?null:{name,column,line:i+1,next});
  }
  return found;
}

function describe(dest){
  return 'Line '+dest.line+' · '+(dest.next.line===dest.line?'':'command on '+dest.next.line+' · ')+dest.next.command;
}

function branchToken(line,entries){
  const {name,start}=parse(line);
  const entry=entries.get(name);
  if(entry?.args.at(-1)!=='target')return;
  const text=line.split(';')[0].trimEnd();
  const args=text.slice(start+name.length).split(',');
  const word=args.at(-1).trim();
  if(args.length!==entry.args.length||!/^[a-z_]\w*$/i.test(word))return;
  return {from:text.length-word.length,end:text.length,word};
}

function contains(token,offset){
  return token&&offset>=token.from&&offset<=token.end;
}

export function branchAt(line,offset,entries,allLines){
  const token=branchToken(line,entries);
  if(!contains(token,offset))return;
  const dest=destinations(allLines()).get(token.word.toUpperCase());
  if(dest)return {...token,dest,detail:describe(dest)};
}

// Keep identifiers local to one model. A label and a branch can share a line.
export function labelUses(lines,n,offset,entries){
  const line=lines[n-1],match=label.exec(line);
  const declaration=match&&{from:match[0].indexOf(match[1]),end:match[0].length-1,word:match[1]};
  const token=contains(declaration,offset)?declaration:branchToken(line,entries);
  if(!contains(token,offset))return;
  const key=token.word.toUpperCase(),labels=destinations(lines),dest=labels.get(key);
  if(!dest)return;
  const definition={line:dest.line,from:dest.column,end:dest.column+dest.name.length};
  const references=[];
  for(const [i,text] of lines.entries()){
    const ref=branchToken(text,entries);
    if(ref&&ref.word.toUpperCase()===key)references.push({line:i+1,...ref});
  }
  function conflict(name){
    if(!/^[a-z_]\w*$/i.test(name))return 'Use letters, digits and underscores. Start with a letter or underscore.';
    const next=name.toUpperCase();
    if(next!==key&&(labels.has(next)||lines.some(s=>branchToken(s,entries)?.word.toUpperCase()===next)))
      return 'That label is already used in this channel.';
  }
  return {token,definition,references,conflict};
}

export function suggestions(line,offset,entries,allLines){
  const before=line.slice(0,offset);
  if(before.includes(';'))return [];
  const {name,start}=parse(line);
  if(offset<start)return [];
  const end=start+name.length;
  if(offset<=end)return [...entries.values()].map(entry=>({start,end,label:entry.name,entry}));
  const entry=legendSignature(entries.get(name),line.slice(start+name.length,offset));
  const current=operand(line,offset,entry,end);
  if(!current)return [];
  const {prefix,index}=current;
  const arg=entry.args[index];
  const a=offset-(/[\w$#+-]*$/.exec(prefix)[0].length);
  const b=offset+/^[\w$#+-]*/.exec(line.slice(offset))[0].length;
  function values(items,details=[]){
    return items.map((value,i)=>({label:String(value),detail:details[i]??arg,start:a,end:b}));
  }
  switch(arg){
    case 'target':{
      const targets=[...destinations(allLines()).values()].filter(Boolean).reverse();
      return values(targets.map(t=>t.name),targets.map(describe));
    }
    case 'lengthCode':{
      const ticks=legendLengths[entry.profile];
      const items=values([...ticks.keys()],ticks.map(t=>t+' ticks'));
      if(entry.profile==='ffl1'&&!(name==='NOTE'&&/^\s*(?:\$)?0+\s*,/.test(prefix)))
        items.push(...values([15],['Ticks from $4412 (0 means 256)']));
      return items;
    }
    case 'key':case 'noiseIndex':return values([...Array(12).keys()]);
    case 'gain':return values(Array.from({length:15},(_,i)=>i+1));
    case 'passes':return values([1,2,3]);
    case 'shiftCode':return values([0,1,2,3,4,5,6,7],['+1','+2','+3','+4','−1','−2','−3','−4']);
    case 'pitch':return values(names);
    case 'length':return values(lengths);
    case 'shift':return values([-4,-3,-2,-1,'+1','+2','+3','+4']);
    case 'octave':return values(entry.profile==='ffl1'?[0,1,2,3,4]:[0,1,2,3,4,5,6,7]);
    case 'routing':return values([0,1,2,3],routing);
    case 'level':return values([0,32,64,96].map(code),levels);
    case 'duty':return values([0,64,128,192].map(code),duty);
    case 'address':{
      const pointers=new Set();
      for(const s of allLines()){
        const text=s.split(';')[0].replace(label,'').trim().split(/\s+/);
        if(text[0].toUpperCase()===name&&/^(\$[\da-f]{1,4}|\d{1,5})$/i.test(text[1]??'')&&s!==line)pointers.add(text[1]);
      }
      return values([...pointers]);
    }
    default:return [];
  }
}
