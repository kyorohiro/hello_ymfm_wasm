// SPDX-License-Identifier: BSD-3-Clause
import {macroPointers} from '../driver/legend_apu.js';

export function macroAddress(tables,selector){
  const a=macroPointers[selector>>6]+2*(selector&63);
  tables.access('driver',a,2);
  return tables.bank[a]|tables.bank[a+1]<<8;
}

const roles=['volume','vibrato','duty','pan'];
export const legendRole=path=>/^(volume|vibrato|wave|duty|pan)_/i.exec(path.split('/').pop())?.[1].toLowerCase();

export function legendPath(name){
  const role=legendRole(name);
  return '/tables/'+(['volume','vibrato','wave'].includes(role)?role:'driver')+'/'+name+'.dat';
}

// Project symbols always resolve to existing driver bytes. In I a stream
// cannot be selected unless a macro pointer or fixed wave slot reaches it.
export function legendSymbols(tables,profile){
  const symbols=new Map(),first=profile==='ffl1';
  const selectors=new Map();
  if(first)for(let s=0;s<256;s++){
    const p=macroPointers[s>>6]+2*(s&63);
    if(!tables.find('driver',p)||!tables.find('driver',p+1))continue;
    const key=roles[s>>6]+'/'+macroAddress(tables,s);
    if(!selectors.has(key))selectors.set(key,s);
  }
  for(const {path,base,kind} of tables.files){
    const role=legendRole(path),name=path.split('/').pop().slice(0,-4);
    if(kind!=='driver'||!role||!/^\w+$/.test(name))continue;
    const key=name.toUpperCase();
    const value=!first?base:role==='wave'?(base-0x69bd)/16:selectors.get(role+'/'+base);
    const valid=(!first||Number.isInteger(value)&&value>=0&&value<=255)&&
      (role!=='wave'||tables.find('driver',base+15));
    symbols.set(key,symbols.has(key)?null:{name,path,role,base,value:valid?value:undefined});
  }
  return symbols;
}

const named=t=>typeof t==='string'&&/^[A-Z_]\w*$/i.test(t);
function fields(profile,ch,op,args){
  if(profile==='ffl1')return op==='MACRO'?[['macro',0]]:op==='WAVE'?[['wave',0]]:[];
  if(profile!=='ffl3')return [];
  if(op==='SETUP'){
    const i=ch===2?1:0;
    return [['vibrato',i],[ch===3?'wave':'volume',i+(named(args[i])?1:2)+(ch===3?1:0)]];
  }
  const role={ENVELOPE:'volume',E_ENVELOPE:'volume',MODULATION:'vibrato',WAVE:'wave'}[op];
  return role?[[role,0]]:[];
}
const matches=(s,role)=>role==='macro'?roles.includes(s.role):role===s.role;
function resolve(symbols,role,token){
  const s=symbols.get(token.toUpperCase());
  if(s===null)throw Error('Ambiguous table '+token+' · use its numeric operand');
  if(!s||!matches(s,role))throw Error('Unknown '+role+' table '+token);
  if(s.value===undefined)throw Error('No driver slot for '+token);
  return s;
}
export function expandLegendTables(profile,ch,op,args,symbols){
  for(const [role,i] of fields(profile,ch,op,args).reverse()){
    if(!named(args[i]))continue;
    const {value}=resolve(symbols(),role,args[i]);
    args.splice(i,1,...(profile==='ffl1'?[value]:[value&255,value>>8]));
  }
}

export function legendSuggestions(symbols,entry,line,column){
  if(!entry?.profile||line.slice(0,column).includes(';'))return [];
  const start=column-/\w*$/.exec(line.slice(0,column))[0].length;
  const end=column+/^\w*/.exec(line.slice(column))[0].length;
  const [op,...args]=line.slice(0,start).trim().split(/[\s,]+/).filter(Boolean);
  if(line[start-1]==='$'||op?.toUpperCase()!==entry.name)return [];
  const role=fields(entry.profile,entry.ch,entry.name,args).find(([,i])=>i===args.length)?.[0];
  if(!role)return [];
  return [...symbols().values()].filter(s=>s&&s.value!==undefined&&matches(s,role))
    .map(s=>({label:s.name,detail:s.path,start,end}));
}

export function legendTableAt(tables,profile,ch,line,column,symbols=()=>legendSymbols(tables,profile)){
  const tokens=Array.from(line.split(';')[0].matchAll(/[^,\s]+/g));
  const op=tokens.shift()?.[0].toUpperCase();
  const args=tokens.map(([v])=>/^\$[\da-f]{1,2}$/i.test(v)?parseInt(v.slice(1),16):/^\d+$/.test(v)?Number(v):v);
  for(let [kind,i] of fields(profile,ch,op,args)){
    const token=args[i],first=profile==='ffl1',width=first||named(token)?1:2;
    const last=tokens[i+width-1];
    if(!last)continue;
    const from=tokens[i].index,end=last.index+last[0].length;
    if(column<from||column>end)continue;
    let address;
    if(named(token)){
      const s=resolve(symbols(),kind,token);
      kind=s.role;address=s.base;
    }else{
      if(args.slice(i,i+width).some(v=>!Number.isInteger(v)||v>255))continue;
      if(!first)address=token|args[i+1]<<8;
      else if(kind==='wave')address=0x69bd+16*token;
      else {kind=roles[token>>6];address=macroAddress(tables,token);}
    }
    const file=tables.find('driver',address);
    if(file)return {kind,path:file.path,offset:address-file.base,from,end};
  }
}

// Preserve the fixed addresses consumed by the I driver, including unused
// selector slots. Return the pointer separately so callers can save it or preview it.
export function allocateLegend(regions,first,role,size){
  const wave=role==='wave';
  const free=(base,size)=>regions.every(f=>base+size<=f.base||base>=f.end);
  let base=0x4000;
  if(first&&wave){
    if(size!==16)throw Error('Expected one complete 16-byte wave');
    base=0x69bd;
    while(base+size<=0x79bd&&!free(base,size))base+=16;
    if(base+size>0x79bd)throw Error('No free wave slot');
  }else{
    const reserved=first?[{base:macroPointers[0],end:0x79bd}]:[];
    for(const f of [...regions,...reserved].sort((a,b)=>a.base-b.base)){
      if(base+size<=f.base)break;
      base=Math.max(base,f.end);
    }
    if(base+size>0x8000)throw Error('No free table space');
    if(first){
      const slot=role==='volume'?0:1,limit=macroPointers[slot?3:1];
      const start=macroPointers[slot];
      let p=start;
      while(p+1<limit&&!free(p,2))p+=2;
      if(p+1>=limit)throw Error('No unused '+role+' macro pointer');
      return {base,pointer:p,slot,index:(p-start)/2};
    }
  }
  return {base};
}

// A named III operand occupies one text field but emits two bytes. Keep
// Monaco's next argument (especially duty and routing) aligned with the text.
export function legendSignature(entry,prefix){
  if(entry?.profile!=='ffl3')return entry;
  const tokens=prefix.trim().split(/[,\s]+/),args=entry.args.slice();
  for(const [role,i] of fields(entry.profile,entry.ch,entry.name,tokens)){
    if(named(tokens[i]))args.splice(i,2,role);
  }
  return {...entry,args,syntax:entry.name+' '+args.join(', ')};
}
