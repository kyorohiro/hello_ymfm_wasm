// SPDX-License-Identifier: BSD-3-Clause
const lengths=[...Array.from({length:25},(_,i)=>i),28,30,32,36,40,42,44,48,52,54,56,60,64,66,68,72,76,78,80,84,88,90,92,96];
const lengthCode=n=>String(n).padStart(2,'0');
export const instructions=['PRIO','VOICE','VOL','PAN','TEMPO','KEYSH','TUNE','BEND','BENDR','LFOS','LFODL','MOD','MODT','REPT','GOTO','PATT','PEND','TIE','EOT','FINE',...lengths.map(n=>'W'+lengthCode(n)),...lengths.slice(1).map(n=>'N'+lengthCode(n))];
const labelName=/^[A-Za-z_][A-Za-z_0-9]*$/;
function fail(line,message) {
  throw Object.assign(Error('Line '+line+': '+message),{line});
}
export function parseCommands(source) {
  if (typeof source!=='string' || source.length>65536) throw Error('Expected up to 64 KiB of track text');
  const labels=new Map(),code=[];
  for (const [index,raw] of source.split(/\r?\n/).entries()) {
    const line=index+1,text=raw.split(/[;#]/,1)[0].trim();
    if (!text) continue;
    if (text.endsWith(':')) {
      const label=text.slice(0,-1);
      if (!labelName.test(label) || labels.has(label)) fail(line,'Invalid or duplicate label '+label);
      labels.set(label,code.length);
      continue;
    }
    const [,name,args]=/^(\S+)\s*(.*)$/.exec(text);
    const op=name.toUpperCase();
    if (!instructions.includes(op)) fail(line,'Unknown instruction '+name);
    const item={line,op};
    if (op.startsWith('N') || op==='TIE' || op==='EOT') {
      const release=op==='EOT';
      if (args) {
        const operands=args.split(',').map(part=>part.trim());
        const key=/^([A-G])([ns])(M?[0-8])$/i.exec(operands[0]);
        const maxOperands=release?1:op==='TIE'?2:3;
        if (!key || operands.length>maxOperands) fail(line,release?'Expected a key, e.g. Cn3':'Expected a key and velocity, e.g. Cn3, v096');
        const octave=Number(key[3].toUpperCase().replace('M','-'));
        const sharp=key[2].toLowerCase()==='s';
        item.key=12*(octave+2)+({C:0,D:2,E:4,F:5,G:7,A:9,B:11})[key[1].toUpperCase()]+Number(sharp);
        if (item.key<0 || item.key>127 || (sharp && /[EB]/i.test(key[1]))) fail(line,'Invalid MP2K key');
        if (operands.length>=2) {
          const velocity=/^v(\d{1,3})$/i.exec(operands[1]);
          if (!velocity || Number(velocity[1])>127) fail(line,'Invalid MP2K velocity');
          item.velocity=Number(velocity[1]);
        }
        if (operands.length===3) {
          const gate=/^(?:gtp)?(\d{1,3})$/i.exec(operands[2]);
          if (!gate || Number(gate[1])>127) fail(line,'Expected 0–127 extra gate ticks, e.g. gtp2');
          item.extraTicks=Number(gate[1]);
        }
      }
    } else if (op==='PRIO') {
      if (!/^\d{1,3}$/.test(args) || Number(args)>255) fail(line,'Expected 0–255');
      item.value=Number(args);
    } else if (op==='TEMPO') {
      if (!/^\d{1,3}$/.test(args) || Number(args)<11 || Number(args)>255)
        fail(line,'Expected 11–255 (half the BPM)');
      item.value=Number(args);
    } else if (op==='MODT') {
      if (!/^[012]$/.test(args)) fail(line,'Expected 0 (pitch), 1 (volume) or 2 (pan)');
      item.value=Number(args);
    } else if (op==='KEYSH') {
      if (!/^[+-]?\d{1,3}$/.test(args) || Number(args)<-128 || Number(args)>127) fail(line,'Expected -128 to +127');
      item.value=Number(args);
    } else if (op==='BEND' || op==='TUNE') {
      if (!/^[+-]?\d{1,3}$/.test(args) || Number(args)<-64 || Number(args)>63) fail(line,'Expected -64 to +63');
      item.value=Number(args);
    } else if (['VOL','PAN','VOICE','BENDR','LFOS','LFODL','MOD'].includes(op)) {
      if (!/^\d{1,3}$/.test(args) || Number(args)>127) fail(line,'Expected 0–127');
      item.value=Number(args);
    } else if (op==='REPT') {
      const match=/^(\d{1,3})\s*,\s*([A-Za-z_]\w*)$/.exec(args);
      if (!match || Number(match[1])>255) fail(line,'Expected a repeat count (0–255) and a label');
      item.count=Number(match[1]);
      item.label=match[2];
    } else if (op==='GOTO' || op==='PATT') {
      if (!labelName.test(args)) fail(line,'Expected a label');
      item.label=args;
    } else if (args) fail(line,'Unexpected operand');
    code.push(item);
  }
  for (const item of code) if (item.label && !labels.has(item.label)) fail(item.line,'Unknown label '+item.label);
  return {code,labels};
}

// Expand each track independently for the requested preview window (24 ticks per beat).
export function commandPreview(song,monitor=false) {
  const {commandTracks,previewTicks=384,bank=0}=song;
  if (song.version!==1 || !Array.isArray(commandTracks) || !commandTracks.length || commandTracks.length>16 ||
      !Number.isInteger(previewTicks) || previewTicks<1 || previewTicks>1536 ||
      !Number.isInteger(bank) || bank<0 || bank>127) throw Error('Invalid command song header');
  const tempoByTick=new Map();
  let budget=65536;
  const tracks=commandTracks.map((source,channel)=>{
    try {
      const {code,labels}=parseCommands(source);
      const notes=[],changes=[],visited=new Set();
      const returns=[],locations=[];
      const held=new Map();
      const lfo={speed:0,depth:0};
      let priority;
      let tick=0,pc=0,program=0,lastKey=0,lastVelocity=0,repeatCount=0;
      while (pc<code.length && tick<previewTicks) {
        const item=code[pc];
        const state=pc+':'+repeatCount+':'+returns.join(',');
        if (visited.has(state)) fail(item.line,'Loop needs a positive wait');
        if (--budget<0) fail(item.line,'Preview instruction limit exceeded');
        visited.add(state);
        pc++;
        const {op}=item;
        if (op==='FINE') break;
        if (op==='GOTO') pc=labels.get(item.label);
        else if (op==='REPT') {
          if (!item.count || ++repeatCount<item.count) pc=labels.get(item.label);
          else repeatCount=0;
        } else if (op==='PATT') {
          if (returns.length===3) fail(item.line,'Pattern calls exceed three levels');
          returns.push(pc);
          pc=labels.get(item.label);
        } else if (op==='PEND') {
          if (returns.length) pc=returns.pop();
        } else if (op.startsWith('W')) {
          const wait=Number(op.slice(1));
          if (monitor && wait) locations.push({tick,line:item.line,calls:returns.map(next=>code[next-1].line)});
          tick+=wait;
          if (wait) visited.clear();
        } else if (op==='TIE' || op.startsWith('N')) {
          lastKey=item.key ?? lastKey;
          lastVelocity=item.velocity ?? lastVelocity;
          const remaining=previewTicks-tick;
          const duration=op==='TIE'?remaining:Math.min(Number(op.slice(1))+(item.extraTicks ?? 0),remaining);
          const note={tick,program,note:lastKey,duration,velocity:lastVelocity};
          if (priority!==undefined) note.priority=priority;
          notes.push(note);
          if (op==='TIE') {
            if (!held.has(lastKey)) held.set(lastKey,[]);
            held.get(lastKey).push(note);
          }
        } else if (op==='PRIO') {
          priority=item.value;
        } else if (op==='LFOS' || op==='LFODL' || op==='MOD' || op==='MODT') {
          if (op==='LFOS') lfo.speed=item.value;
          else if (op==='LFODL') lfo.delay=item.value;
          else if (op==='MOD') lfo.depth=item.value;
          else lfo.target=['pitch','volume','pan'][item.value];
          changes.push({tick,control:'pitchLfo',value:{...lfo}});
        } else if (op==='TEMPO') {
          tempoByTick.set(tick,item.value*2);
        } else if (op==='EOT') {
          lastKey=item.key ?? lastKey;
          const note=held.get(lastKey)?.pop();
          if (note) note.duration=tick-note.tick;
        } else {
          if (op==='VOICE') program=item.value;
          changes.push({tick,control:{VOICE:'program',VOL:'volume',PAN:'pan',KEYSH:'keyShift',TUNE:'tune',BEND:'bend',BENDR:'bendRange'}[op],value:item.value});
        }
      }
      if (monitor) locations.push({tick:Math.min(tick,previewTicks),line:0,calls:[]});
      return {channel,bank,notes,changes,...(monitor ? {locations} : {})};
    } catch(error) {throw Object.assign(Error('Track '+(channel+1)+' · '+error.message),{line:error.line,track:channel});}
  });
  const tempos=Array.from(tempoByTick,([tick,bpm])=>({tick,bpm})).sort((a,b)=>a.tick-b.tick);
  return {version:1,ppq:24,bpm:song.bpm,tempos,endTick:previewTicks,tracks};
}
