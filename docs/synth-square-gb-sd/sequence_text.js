// SPDX-License-Identifier: BSD-3-Clause
// TETORICA notation for the fixed-tempo Loop trace subset.
import {controlOpcode} from './sequence.js';
import {lengthUnits} from './timing.js';

export const lengths=Array.from({length:13},(_,i)=>lengthUnits(i));
export const names=['C','C#','D','D#','E','F','F#','G','G#','A','A#','B','C+','C#+'];
const hex=(n,width=2)=>'$'+n.toString(16).toUpperCase().padStart(width,'0');

export function commands(channel,driver,profile){
  if(![1,2,3].includes(channel))throw Error('Expected CH1–3');
  const ops=new Map([
    ...(driver&&channel===2?[['TEMPO',[0xe7,'byte']]]:[]),
    ...(driver&&channel===2&&profile==='ffa'?
      [['CONTROL_EC',[0xec,'byte']],['CONTROL_FC',[0xfc,'byte']]]:[]),
    ['VOLUME',[0xe0,channel===3?'byte':'word']],
    ['JUMP',[0xe1,'target']],['REPEAT',[0xe2,'target']],['COUNTER',[0xe3,'byte']],
    ['VIBRATO',[0xe4,'word']],
    channel===3?['WAVE',[0xe8,'word']]:['DUTY',[0xe5,'byte']],
    ['STEREO',[0xe6,'byte']],['REPEAT2',[0xe9,'target']],['COUNTER2',[0xea,'byte']],
    ['JUMPIF',[0xeb,'byte','target']],['END',[0xff]]
  ]);
  if(driver)for(const [name,[op,...types]] of [...ops]){
    if(op>=0xe0&&op<=0xeb&&controlOpcode(op+16,channel,profile)===op)
      ops.set('F_'+name,[op+16,...types]);
  }
  return ops;
}

function number(token,min,max){
  const value=/^\$[0-9A-F]+$/.test(token)?parseInt(token.slice(1),16):
    /^[+-]?\d+$/.test(token)?Number(token):NaN;
  if(!Number.isInteger(value)||value<min||value>max)
    throw Error('Expected '+min+'…'+max+', got '+token);
  return value;
}

export function assemble(text,channel,base,lines,{driver=false,profile,resolveTable}={}){
  const ops=commands(channel,driver,profile);
  const labels=new Map(),fixups=[],out=[];
  if(!Number.isInteger(base)||base<0||base>65535)throw Error('Invalid start address');
  for(const [index,raw] of text.split(/\r?\n/).entries()){
    const line=index+1;
    try{
      let code=raw.split(';')[0].trim().toUpperCase();
      const label=/^([A-Z_][A-Z0-9_]*):/.exec(code);
      if(label){
        if(labels.has(label[1]))throw Error('Duplicate label '+label[1]);
        labels.set(label[1],out.length);
        code=code.slice(label[0].length).trim();
      }
      if(!code)continue;
      lines?.set(base+out.length,line);
      const cmd=code.split(/\s/)[0],rest=code.slice(cmd.length).trim();
      const args=rest?rest.split(',').map(s=>s.trim()):[];
      const expect=n=>{
        if(args.length!==n||args.includes(''))throw Error(cmd+' expects '+n+' operand(s)');
      };
      if(['NOTE','HOLD','REST'].includes(cmd)){
        expect(cmd==='NOTE'?2:1);
        const length=lengths.indexOf(number(args.at(-1),3,96));
        if(length<0)throw Error('Lengths · '+lengths.join(', '));
        const key=cmd==='HOLD'?14:cmd==='REST'?15:names.indexOf(args[0]);
        if(key<0)throw Error('Expected pitch C through B, C+ or C#+');
        out.push(length*16+key);
      }else if(cmd==='OCTAVE'){
        expect(1);
        out.push(0xd0+number(args[0],0,7));
      }else if(cmd==='SHIFT'){
        expect(1);
        const n=number(args[0],-4,4);
        if(!n)throw Error('SHIFT cannot be zero');
        out.push((n>0?0xd8:0xdc)+Math.abs(n)-1);
      }else{
        if(!ops.has(cmd))throw Error('Unsupported CH'+channel+' command '+cmd);
        const [op,...types]=ops.get(cmd);
        expect(types.length);
        out.push(op);
        types.forEach((type,i)=>{
          const token=args[i];
          if(type==='target'&&/^[A-Z_][A-Z0-9_]*$/.test(token)){
            fixups.push({line,token,at:out.length});
            out.push(0,0);
          }else if(type==='byte')out.push(number(token,0,255));
          else{
            const value=type==='word'&&resolveTable&&/^[A-Z_]\w*$/.test(token)
              ?resolveTable(cmd.replace(/^F_/,'').toLowerCase(),token):number(token,0,65535);
            out.push(value&255,value>>8);
          }
        });
      }
      if(out.length>4000||base+out.length>65536)throw Error('Track exceeds editor or address limit');
    }catch(error){throw Error('Line '+line+' · '+error.message);}
  }
  if(!out.length)throw Error('Enter a command');
  for(const {line,token,at} of fixups){
    const dest=labels.get(token);
    if(dest===undefined||dest===out.length)throw Error('Line '+line+' · No command at '+token);
    out[at]=(base+dest)&255;
    out[at+1]=(base+dest)>>8;
  }
  return Uint8Array.from(out);
}

// Linear scan through jumps and END so unreachable data is never silently lost.
export function toSource(bytes,channel,base,{driver=false,profile}={}){
  const ops=new Map(Array.from(commands(channel,driver,profile),([cmd,[op,...types]])=>[op,{cmd,types}]));
  const rows=new Map(),targets=new Set();
  for(let i=0;i<bytes.length;){
    const pc=base+i,op=bytes[i++],key=op&15;
    const read=()=>{
      if(i>=bytes.length)throw Error('Truncated operand at '+hex(pc,4));
      return bytes[i++];
    };
    let cmd;
    if(op<0xd0){
      cmd=(key===15?'REST ':key===14?'HOLD ':'NOTE '+names[key]+', ')+lengths[op>>4];
    }else if(op<0xd8)cmd='OCTAVE '+(op&7);
    else if(op<0xe0)cmd='SHIFT '+(op<0xdc?'+':'-')+((op&3)+1);
    else{
      const info=ops.get(op);
      if(!info)throw Error('Unsupported '+hex(op)+' at '+hex(pc,4)+' · use Hex');
      const args=info.types.map(type=>{
        if(type==='byte')return hex(read());
        const word=read()+256*read();
        if(type==='target')targets.add(word);
        return hex(word,4);
      });
      cmd=[info.cmd,args.join(', ')].filter(Boolean).join(' ');
    }
    rows.set(pc,cmd);
  }
  return Array.from(rows,([pc,cmd])=>{
    const label=targets.has(pc)?'L'+hex(pc,4).slice(1)+':\n':'';
    const line=cmd.replace(/^((?:F_)?(?:JUMP |JUMPIF \$.., |REPEAT2? ))\$([A-F0-9]{4})$/,(_,prefix,addr)=>
      prefix+(rows.has(parseInt(addr,16))?'L':'$')+addr);
    return label+line;
  }).join('\n');
}
