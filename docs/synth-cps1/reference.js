// SPDX-License-Identifier: BSD-3-Clause
import {cps1Declarations} from './code-declarations.js';
import {suggestions} from './sequencer/language.js';
import {revisions,usesRelativeBranches} from './sequencer/encoding.js';
import {decodeInstruction} from './sequencer/disassembler.js';
import {durationTicks} from './sequencer/track.js';

export const types='// SPDX-License-Identifier: BSD-3-Clause\n'+cps1Declarations().trim()+'\n';
export const chipExample=`opm.noteOn(0, 'C4');
oki.play(0, 0, 2);
await sleep(0.25);
opm.keyOff(0);
oki.stop(0);`;
export const codeExample=`const seq = await cps1.sequence.load('/sequences/duet.seq');
await seq.play();
await sleep(0.45);
console.log(seq.getState());`;
export const scoreExample=`TRACK FM1
    INSTR 0
    VOL 127
    GATE 255
riff:
    NOTE 13, 1
    REST 2
    LOOP 0, 1, riff
    END`;

export function apiEntries(){
  // The ambient declarations use one documented public signature per line.
  const entries=[];
  let prefixes=[],help='';
  for(const line of types.split('\n')){
    if(line.startsWith('interface Cps1Sequencer '))prefixes=['seq.'];
    if(line.startsWith('declare const cps1:'))prefixes=['cps1.sequence.'];
    if(line.startsWith('interface ChipTiming'))prefixes=['opm.','oki.'];
    if(line.startsWith('declare const opm:'))prefixes=['opm.'];
    if(line.startsWith('declare const oki:'))prefixes=['oki.'];
    if(line.startsWith('declare function'))prefixes=[''];
    if(line.startsWith('}'))prefixes=[];
    const doc=line.trim().match(/^\/\*\* (.*) \*\/$/);
    if(doc){help=doc[1];continue;}
    const signature=line.trim().replace(/^declare function /,'');
    const method=signature.match(/^(\w+)\(/);
    if(!method || !help)continue;
    for(const prefix of prefixes){
      const recorder=prefix==='opm.'?'OpmRecorder':'OkiRecorder';
      const timing=prefixes.length===2;
      const detail=timing && method[1]==='build'
        ? 'RecorderTime '+types.split('interface RecorderTime ')[1].split('interface OpmRecorder')[0].trim()+'\n'+recorder+' '+
          types.split('interface '+recorder+' extends RecorderTime ')[1].split('\n}')[0]+'\n}' : '';
      const group=prefix==='seq.'?'seq · Cps1Sequencer':prefix.slice(0,-1)||'Timing';
      entries.push({group,title:prefix+method[1],help,syntax:prefix+(timing?signature.replace(/\bB\b/g,recorder):signature),detail});
    }
    help='';
  }
  const groups=['cps1.sequence','seq · Cps1Sequencer','opm','oki','Timing'];
  return entries.sort((a,b)=>groups.indexOf(a.group)-groups.indexOf(b.group));
}

const hex=n=>'$'+n.toString(16).toUpperCase().padStart(2,'0');
export function opcodeEntries(version){
  const relative=usesRelativeBranches(version);
  const opcodes=new Map();
  for(let op=0;op<=255;op++){
    const row=decodeInstruction(Uint8Array.of(op,0,0,0),0,0,relative,version);
    if(row.status!=='decoded')continue;
    if(!opcodes.has(row.mnemonic))opcodes.set(row.mnemonic,[]);
    opcodes.get(row.mnemonic).push(hex(op));
  }
  return suggestions([''],0,'',{version}).map(({label,detail,documentation})=>{
    const bytes=opcodes.get(label==='LOOP.L'?'LOOP':label);
    let tag=bytes?.join(', ')??'Directive';
    if(label==='NOTE')tag='$21–$FF except REST';
    return {title:label,syntax:detail,help:documentation,tag,bytes};
  });
}

export function durations(version){
  return ['Standard','Triplet','Dotted','Triplet + dotted'].slice(0,usesRelativeBranches(version)?4:3)
    .map((name,i)=>name+' · '+Array.from({length:7},(_,j)=>durationTicks(j+1,[1,0,2,3][i])).join(' ')).join('\n');
}

export const typeName='tetorica-cps1.d.ts';
export const aiName='for-ai.md';
export const intro='Use Code for JavaScript in a worker with top-level await. Use Sequencer for .seq text. Keep the two languages separate. The examples use the default cassette and driver 4.25.';
export const numbering='opm uses channels 0–7 and oki uses voices 0–3. Sequence slots are FM1–FM8 and OKI1–OKI4. seq is a local variable holding the Cps1Sequencer returned by cps1.sequence.create() or await cps1.sequence.load().';
export const notation='Use ;; for comments and put labels on separate lines. NOTE takes a pitch code and a duration selector, not MIDI pitch and ticks. Duration selectors 1–7 index the rows below in ticks. Zero waits have driver-specific timing.';
export function aiGuide(){
  const block=(lang,source)=>'\x60\x60\x60'+lang+'\n'+source.trimEnd()+'\n\x60\x60\x60';
  const lines=['# Tetorica CPS1 Synth',intro,numbering,
    'Use only the declared globals. No DOM or imports. Host calls such as seq.fade are JavaScript operations, not track opcodes. Use an explicit driver version when targeting a different revision.',
    '## Play the chips directly',block('js',chipExample),'## Play a Files score in Code',block('js',codeExample),'## Sequencer',notation,block('text',scoreExample),
    '## Commands by driver revision'];
  const rows=new Map();
  for(const version of revisions){
    for(const {syntax,tag,help} of opcodeEntries(version)){
      const row='**'+syntax+'** ('+tag+') — '+help;
      if(!rows.has(row))rows.set(row,[]);
      rows.get(row).push(version);
    }
  }
  lines.push([...rows].map(([row,v])=>'- '+row+' ['+(v.length===revisions.length?'all':v.join(', '))+']').join('\n'),
    '## Duration selectors 1–7',block('text',durations('5.02')+' (last row only in 5.x)'),
    '## Code type definitions',block('ts',types));
  return lines.join('\n\n')+'\n';
}
