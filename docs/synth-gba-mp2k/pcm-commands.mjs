// SPDX-License-Identifier: BSD-3-Clause
const lengths=[...Array.from({length:25},(_,i)=>i),28,30,32,36,40,42,44,48,52,54,56,60,64,66,68,72,76,78,80,84,88,90,92,96];
const lengthCode=n=>String(n).padStart(2,'0');
export const instructions=['VOICE','VOL','PAN','GOTO','PATT','PEND','FINE',...lengths.map(n=>'W'+lengthCode(n)),...lengths.slice(1).map(n=>'N'+lengthCode(n))];
const labelName=/^[A-Za-z_][A-Za-z_0-9]*$/;
function fail(line,message) {
  throw Object.assign(Error('Line '+line+': '+message),{line});
}
export function parseCommands(source) {
  if (typeof source!=='string' || source.length>65536) throw Error('Expected up to 64 KiB of track text');
  const labels=new Map(),code=[];
  for (const [index,raw] of source.split(/\r?\n/).entries()) {
    const line=index+1,text=raw.split(';')[0].trim();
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
    if (op.startsWith('N')) {
      const m=/^([A-G])([ns])(M?[0-8])\s*,\s*v(\d{1,3})$/i.exec(args);
      if (!m) fail(line,'Expected a key and velocity, e.g. Cn3, v096');
      const octave=Number(m[3].toUpperCase().replace('M','-'));
      const sharp=m[2].toLowerCase()==='s';
      item.key=12*(octave+2)+({C:0,D:2,E:4,F:5,G:7,A:9,B:11})[m[1].toUpperCase()]+Number(sharp);
      item.velocity=Number(m[4]);
      if (item.key<0 || item.key>127 || item.velocity>127 || (sharp && /[EB]/i.test(m[1]))) fail(line,'Invalid MP2K key or velocity');
    } else if (['VOL','PAN','VOICE'].includes(op)) {
      if (!/^\d{1,3}$/.test(args) || Number(args)>127) fail(line,'Expected 0–127');
      item.value=Number(args);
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
  let budget=65536;
  const tracks=commandTracks.map((source,channel)=>{
    try {
      const {code,labels}=parseCommands(source);
      const notes=[],changes=[],visited=new Set();
      const returns=[],locations=[];
      let tick=0,pc=0,program=0;
      while (pc<code.length && tick<previewTicks) {
        const item=code[pc];
        const state=pc+':'+returns.join(',');
        if (visited.has(state)) fail(item.line,'Loop needs a positive wait');
        if (--budget<0) fail(item.line,'Preview instruction limit exceeded');
        visited.add(state);
        pc++;
        const {op}=item;
        if (op==='FINE') break;
        if (op==='GOTO') pc=labels.get(item.label);
        else if (op==='PATT') {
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
        } else if (op.startsWith('N')) notes.push({tick,program,note:item.key,duration:Math.min(Number(op.slice(1)),previewTicks-tick),velocity:item.velocity});
        else {
          if (op==='VOICE') program=item.value;
          changes.push({tick,control:{VOICE:'program',VOL:'volume',PAN:'pan'}[op],value:item.value});
        }
      }
      if (monitor) locations.push({tick:Math.min(tick,previewTicks),line:0,calls:[]});
      return {channel,bank,notes,changes,...(monitor ? {locations} : {})};
    } catch(error) {throw Object.assign(Error('Track '+(channel+1)+' · '+error.message),{line:error.line,track:channel});}
  });
  return {version:1,ppq:24,bpm:song.bpm,endTick:previewTicks,tracks};
}
