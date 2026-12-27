// SPDX-License-Identifier: BSD-3-Clause
import {compileParts,compileProject,readSequence} from './files.js';
import {referenceEntries} from '../sequencer/reference_view.js';

// The generated JS is a score. Build it before starting the driver so branches,
// simultaneous channels and tempo changes all use the same clock.
export function sequenceBuilder(fs,profile,track,play){
  const parts={},count=profile==='ffl3'?4:3;
  if(!Number.isSafeInteger(track)||track<0)throw Error('Invalid track number');
  return {
    track(channel,base,bounded=false){
      const ch=channel+1;
      if(!Number.isInteger(channel)||ch<1||ch>count||parts[ch])throw Error('Invalid or duplicate channel');
      if(!Number.isInteger(base)||base<0||base>0x7fff||typeof bounded!=='boolean')throw Error('Invalid channel header');
      const lines=[];
      parts[ch]={base,bounded,driverProfile:profile,get text(){return lines.join('\n');}};
      const api={
        label(name){
          if(typeof name!=='string'||!/^[A-Z_]\w*$/i.test(name))throw Error('Invalid label');
          lines.push(name+':');
        }
      };
      for(const {name} of referenceEntries(profile,ch)){
        api[name]=(...args)=>{
          for(const arg of args){
            if(!Number.isSafeInteger(arg)&&!(typeof arg==='string'&&/^[A-Z_][\w#+]*$/i.test(arg)))
              throw Error('Invalid '+name+' operand on CH'+ch);
          }
          lines.push(name+' '+args.join(', '));
        };
      }
      return api;
    },
    play(){
      if(Object.keys(parts).length!==count)throw Error('Define all '+count+' channels before play()');
      play(compileParts(fs,profile,parts,track));
    }
  };
}

function operand(token){
  if(/^\$[0-9a-f]+$/i.test(token))return '0x'+token.slice(1);
  if(/^[+-]?\d+$/.test(token))return String(Number(token));
  return JSON.stringify(token);
}

export function convertSequence(fs,path){
  const {profile,track}=compileProject(fs,path);
  const parts=readSequence(fs.get(path).data,profile);
  const out=['const gb = await useSoundChip("square-gb");',
    'const seq = gb.createSequence("'+profile+'", '+track+');'];
  for(const [ch,{base,bounded,text}] of Object.entries(parts)){
    const id='ch'+ch;
    out.push('','const '+id+' = seq.track(CH'+ch+', 0x'+base.toString(16)+(bounded?', true':'')+');');
    const names=new Set(referenceEntries(profile,Number(ch)).map(e=>e.name));
    for(const raw of text.split('\n')){
      let line=raw.split(';')[0].trim();
      const label=/^([A-Z_]\w*):/i.exec(line);
      if(label){
        out.push(id+'.label('+JSON.stringify(label[1])+');');
        line=line.slice(label[0].length).trim();
      }
      if(!line)continue;
      const [cmd,...args]=line.split(/[\s,]+/),name=cmd.toUpperCase();
      if(!names.has(name))throw Error('Unsupported command: '+name);
      out.push(id+'.'+name+'('+args.map(operand).join(', ')+');');
    }
  }
  out.push('','seq.play();','');
  const stem=path.slice(0,-4),paths=fs.list().map(f=>f.path.toLowerCase());
  let target=stem+'.js',n=2;
  while(paths.some(p=>p===target.toLowerCase()||p.startsWith(target.toLowerCase()+'/')))
    target=stem+'-'+(n++)+'.js';
  return {path:target,source:out.join('\n')};
}
